import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { KEYS, loadPrefs, type View } from './event-prefs.js';
import { mergeEvents, timeRange } from './event-schedule.js';
import {
  admits,
  EventStore,
  fetchEvents,
  foldsFor,
  matchesKeptOut,
  NOTHING_REVEALED,
  type CardsFilter,
} from './event-store.js';
import { LOCALE } from './locale.js';
import { installFakeStorage, type FakeStorage } from './testing/storage.js';

import { vendable, type StampedEvent } from './event-feed.js';

let storage: FakeStorage;

beforeEach(() => {
  storage = installFakeStorage();
});

/** A feed entry, upcoming unless the case says otherwise, so the default reveals let it through. */
const feedEvent = (eventID: string, over: Partial<StampedEvent> = {}): StampedEvent => ({
  eventID,
  name: `Event ${eventID}`,
  eventType: 'event',
  heading: 'Events',
  link: 'https://example.invalid/',
  image: '',
  start: '2099-01-01T10:00:00.000',
  end: '2099-01-02T10:00:00.000',
  ...over,
});

/**
 * A store whose fetch answers whatever `feed` holds at the time, with the local file empty, so a case can load once,
 * change the feed and load again — the way a reader comes back to find an event added.
 */
function storeOver(initial: StampedEvent[], local: StampedEvent[] = []) {
  const source = { feed: initial, local };
  const fetchList = vi.fn(async (url: string) => (url.endsWith('events-feed.json') ? source.feed : source.local));

  return { store: new EventStore(fetchList), source, fetchList };
}

/** An event as the page hands one to the store, by the ID it is listed under and those it was before. */
const listed = (eventID: string, ...renamedFrom: string[]) => ({ eventID, renamedFrom });

const ids = (store: EventStore) => store.newlyVisible().map((ev) => ev.eventID);

/** The seen record as this browser has it stored. */
const stored = () => JSON.parse(storage.getItem(KEYS.seen) ?? 'null');

/** A stamp `n` days into the year, so a case can say which events were vended before which. */
const day = (n: number) => new Date(Date.UTC(2026, 0, n)).toISOString();

test('a first visit has nothing new, the seen record starting from the whole feed', async () => {
  const { store } = storeOver([feedEvent('a'), feedEvent('b')]);

  await store.load();

  expect(ids(store)).toEqual([]);
  expect(stored()).toEqual({ through: null, ids: ['a', 'b'] });
});

/**
 * The case #209 is about: a feed whose events all carry stamps is recorded as seen in one instant, however long it is,
 * and an event vended after that instant is still new.
 */
test('a first visit over a stamped feed stores one instant, and an event vended after it is new', async () => {
  const feed = Array.from({ length: 74 }, (_, i) => feedEvent(`e${i}`, { added: day(1 + (i % 5)) }));
  const { store, source } = storeOver(feed);

  await store.load();

  expect(ids(store)).toEqual([]);
  expect(stored()).toEqual({ through: Date.parse(day(5)), ids: [] });

  source.feed = [...feed, feedEvent('later', { added: day(9) })];
  await store.load();

  expect(ids(store)).toEqual(['later']);
  expect(stored()).toEqual({ through: Date.parse(day(5)), ids: [] });
});

/**
 * The instant never covers an event still new, so one acknowledged past it is held by ID until the earlier one is
 * acknowledged too, and then both fold into the instant — in the same write, so **Mark all as seen** leaves no list.
 */
test('acknowledging folds into the instant once nothing earlier is still new', async () => {
  const { store, source } = storeOver([feedEvent('a', { added: day(1) })]);

  await store.load();
  source.feed = [
    feedEvent('a', { added: day(1) }),
    feedEvent('b', { added: day(2) }),
    feedEvent('c', { added: day(3) }),
  ];
  await store.load();

  store.acknowledge([listed('c')]);
  expect(ids(store)).toEqual(['b']);
  expect(stored()).toEqual({ through: Date.parse(day(1)), ids: ['c'] });

  store.acknowledge([listed('b')]);
  expect(ids(store)).toEqual([]);
  expect(stored()).toEqual({ through: Date.parse(day(3)), ids: [] });
});

/**
 * The case the carried stamp alone misses: `b` still new holds the instant back, so the placeholder `p` is seen by its
 * ID and nothing else. It is hidden too, and both follow it to the ID it is renamed to. Once `b` is seen as well, the
 * instant covers all three and no ID is left behind, the first one included.
 */
test('a placeholder seen or hidden by its ID stays so once it is renamed', async () => {
  const { store, source } = storeOver([feedEvent('a', { added: day(1) })]);

  await store.load();
  source.feed = [
    feedEvent('a', { added: day(1) }),
    feedEvent('b', { added: day(2) }),
    feedEvent('p', { added: day(3) }),
  ];
  await store.load();

  store.acknowledge([listed('p')]);
  store.dismiss(listed('p'));
  expect(stored()).toEqual({ through: Date.parse(day(1)), ids: ['p'] });

  source.feed = [
    feedEvent('a', { added: day(1) }),
    feedEvent('b', { added: day(2) }),
    feedEvent('revealed', { added: day(3), renamedFrom: ['p'] }),
  ];
  await store.load();

  expect(ids(store)).toEqual(['b']);
  expect(stored()).toEqual({ through: Date.parse(day(1)), ids: ['p'] });
  expect(store.dismissedIDs).toEqual(new Set(['p', 'revealed']));

  store.acknowledge([listed('b')]);
  expect(ids(store)).toEqual([]);
  expect(stored()).toEqual({ through: Date.parse(day(3)), ids: [] });
});

/** Saved by the first ID, or as a browser may still hold it: by a later one alone, or copied from one to the next. */
test.each([[['p']], [['q']], [['revealed']], [['p', 'q', 'revealed']]])(
  'an event renamed twice is known when saved by %j, and restored for good',
  async (saved) => {
    storage.setItem(KEYS.dismissed, JSON.stringify(saved));
    storage.setItem(KEYS.seen, JSON.stringify({ through: null, ids: saved }));

    const { store } = storeOver([
      feedEvent('b', { added: day(2) }),
      feedEvent('revealed', { added: day(3), renamedFrom: ['p', 'q'] }),
    ]);

    await store.load();

    expect(store.dismissedIDs).toEqual(new Set(['p', 'q', 'revealed']));
    expect(ids(store)).toEqual(['b']);

    store.undismiss(listed('revealed', 'p', 'q'));
    await store.load();

    expect(loadPrefs().dismissed).toEqual(new Set());
  },
);

/** So a tab still on its first name, or its second, knows it too. */
test('a renamed event is saved by its first ID, also where a load missed a file', async () => {
  const fetchList = vi.fn(async (url: string) => {
    if (url.endsWith('events-feed.json')) {
      return [feedEvent('revealed', { renamedFrom: ['p', 'q'] })];
    }

    throw new Error('502 Bad Gateway');
  });
  const store = new EventStore(fetchList);

  storage.setItem(KEYS.seen, JSON.stringify([]));
  await store.load();
  store.acknowledge(store.events);
  store.dismiss(listed('revealed', 'p', 'q'));

  expect(stored().ids).toEqual(['p']);
  expect(loadPrefs().dismissed).toEqual(new Set(['p']));
});

/** A `<pgr:event>` names an event by its ID alone, and one naming an event no list has is still left out. */
test('a dismissal is known by its ID where the events have not loaded', () => {
  const { store } = storeOver([]);

  store.dismiss(listed('a'));

  expect(store.dismissedIDs).toEqual(new Set(['a']));
});

/** An event the vend has yet to stamp is seen by its ID, the way every event was before there were stamps. */
test('an unstamped event is recorded by ID, and folds once it is stamped', async () => {
  const { store, source } = storeOver([feedEvent('a', { added: day(1) })], [feedEvent('local')]);

  await store.load();
  expect(stored()).toEqual({ through: Date.parse(day(1)), ids: ['local'] });

  source.local = [feedEvent('local', { added: day(2) })];
  await store.load();

  expect(ids(store)).toEqual([]);
  expect(stored()).toEqual({ through: Date.parse(day(2)), ids: [] });
});

/** A record stored before stamps, a list of IDs, keeps every mark its reader cleared and folds on the next load. */
test('a list of IDs from before stamps folds into an instant', async () => {
  storage.setItem(KEYS.seen, JSON.stringify(['a', 'b']));

  const { store } = storeOver([
    feedEvent('a', { added: day(1) }),
    feedEvent('b', { added: day(1) }),
    feedEvent('c', { added: day(1) }),
  ]);

  await store.load();

  expect(ids(store)).toEqual(['c']);
  expect(stored()).toEqual({ through: null, ids: ['a', 'b'] });

  store.acknowledge([listed('c')]);
  expect(stored()).toEqual({ through: Date.parse(day(1)), ids: [] });
});

/**
 * A load that found one file and not the other settles nothing. Settled against the feed alone, the instant would climb
 * past a new event the local file carries.
 */
test('a load missing one of its files leaves the seen record as it was', async () => {
  const { store, source, fetchList } = storeOver(
    [feedEvent('a', { added: day(1) })],
    [feedEvent('l', { added: day(1) })],
  );

  await store.load();
  source.feed = [feedEvent('a', { added: day(1) }), feedEvent('b', { added: day(3) })];
  source.local = [feedEvent('l', { added: day(1) }), feedEvent('m', { added: day(2) })];

  // m is new, and stamped before b: settling against the feed alone would move the instant past it.
  fetchList.mockImplementation(async (url: string) => {
    if (url.endsWith('events-feed.json')) {
      return source.feed;
    }

    throw new Error('offline');
  });
  await store.load();
  store.acknowledge([listed('b')]);

  expect(stored()).toEqual({ through: Date.parse(day(1)), ids: ['b'] });

  fetchList.mockImplementation(async (url: string) => (url.endsWith('events-feed.json') ? source.feed : source.local));
  await store.load();

  expect(ids(store)).toEqual(['m']);
  expect(stored()).toEqual({ through: Date.parse(day(1)), ids: ['b'] });
});

test('an event this browser has not seen is new, on any tab', async () => {
  const { store, source } = storeOver([feedEvent('a')]);

  await store.load();
  source.feed = [feedEvent('a'), feedEvent('b')];
  await store.load();

  expect(ids(store)).toEqual(['b']);
});

test('a recurring type is never new', async () => {
  const { store, source } = storeOver([feedEvent('a')]);

  await store.load();
  source.feed = [feedEvent('a'), feedEvent('raidhour', { heading: 'Raid Hour', eventType: 'raid-hour' })];
  await store.load();

  expect(ids(store)).toEqual([]);
});

test("only what the cards view's type filters and reveals let through is new", async () => {
  const { store, source } = storeOver([feedEvent('a')]);

  await store.load();
  source.feed = [
    feedEvent('a'),
    feedEvent('hidden', { heading: 'GO Pass', eventType: 'go-pass' }),
    feedEvent('dismissed'),
    feedEvent('over', { start: '2000-01-01T10:00:00.000', end: '2000-01-02T10:00:00.000' }),
    feedEvent('undated', { start: null, end: null }),
  ];
  await store.load();
  store.prefs.dismissed.add('dismissed');

  expect(ids(store)).toEqual([]);

  store.publish({ reveals: { showPast: true, showUndated: true, showHidden: true }, search: '', now: new Date() });

  expect(ids(store).sort()).toEqual(['dismissed', 'over', 'undated']);
});

test("the cards view's own type filters are the ones counted, whichever view is open", async () => {
  const { store, source } = storeOver([feedEvent('a')]);

  await store.load();
  source.feed = [feedEvent('a'), feedEvent('b')];
  await store.load();

  store.prefs.filterScope = 'view';
  store.prefs.hiddenByView['calendar'] = new Set(['event']);
  expect(ids(store)).toEqual(['b']);

  store.prefs.hiddenByView['cards'] = new Set(['event']);
  expect(ids(store)).toEqual([]);
});

/**
 * The type filters key on the `eventType` slug, so a type survives its heading being reworded upstream, and an event
 * the feed gives no heading is filtered with its own type rather than with every other headingless one.
 */
test('a hidden type is matched by its slug, whatever its heading says', async () => {
  const { store, source } = storeOver([feedEvent('a')]);

  await store.load();
  source.feed = [
    feedEvent('a'),
    feedEvent('renamed', { heading: 'Raid Hour (Reworded)', eventType: 'raid-battles' }),
    feedEvent('bare', { heading: '', eventType: 'research' }),
    feedEvent('kept', { heading: '', eventType: 'wild-area' }),
  ];
  await store.load();
  store.prefs.hiddenTypes = new Set(['raid-battles', 'research']);

  expect(ids(store)).toEqual(['kept']);
});

/**
 * The types an `?event=` link or a search's **Show them** unhid pass the type filters and nothing else: an event of one
 * the reader dismissed stays out, as does one the search does not match, and every other hidden type stays hidden.
 */
test("a filter's unhidden types pass the type filters alone", () => {
  const prefs = loadPrefs();
  const hidden = new Set(['go-pass', 'go-battle-league']);
  const events = mergeEvents(
    [
      feedEvent('pass', { eventType: 'go-pass' }),
      feedEvent('dismissed', { eventType: 'go-pass' }),
      feedEvent('league', { eventType: 'go-battle-league' }),
    ],
    [],
  );

  prefs.dismissed.add('dismissed');

  const admitted = (filter: Pick<CardsFilter, 'search' | 'unhidden'>) =>
    events.filter((ev) => admits(ev, prefs, hidden, { reveals: NOTHING_REVEALED, ...filter })).map((ev) => ev.eventID);

  expect(admitted({ search: '' })).toEqual([]);
  expect(admitted({ search: '', unhidden: new Set(['go-pass']) })).toEqual(['pass']);
  expect(admitted({ search: '', unhidden: new Set(['go-pass', 'go-battle-league']) })).toEqual(['pass', 'league']);
  expect(admitted({ search: 'Event league', unhidden: new Set(['go-pass']) })).toEqual([]);
});

/**
 * What the page offers to show is what the type filters and, in the cards, the status reveals hold back from a search:
 * not an event the search misses, one the reader dismissed, one already on the page or one whose type has been
 * unhidden. With no search there is nothing to offer, both being hidden on purpose.
 */
test('a search counts the matches that only their type or their status hides', () => {
  const prefs = loadPrefs();

  prefs.hiddenTypes = new Set(['raid-hour', 'pokemon-spotlight-hour']);

  const events = mergeEvents(
    [
      feedEvent('day', { name: 'Latios Raid Day', eventType: 'raid-day' }),
      feedEvent('hour', { name: 'Latios Raid Hour', eventType: 'raid-hour' }),
      feedEvent('dismissed', { name: 'Latias Raid Hour', eventType: 'raid-hour' }),
      feedEvent('spotlight', { name: 'Ralts Spotlight Hour', eventType: 'pokemon-spotlight-hour' }),
      feedEvent('over', { name: 'Ho-Oh Tour', eventType: 'event', start: null, end: '2020-01-01T10:00:00' }),
      feedEvent('undated', { name: 'Lugia Tour', eventType: 'event', start: null, end: null }),
      feedEvent('both', { name: 'Lugia Spotlight', eventType: 'raid-hour', start: null, end: null }),
    ],
    [],
  );

  prefs.dismissed.add('dismissed');

  const missed = (filter: Pick<CardsFilter, 'search'> & Partial<CardsFilter>, view: View = 'cards') =>
    matchesKeptOut(events, prefs, view, { reveals: NOTHING_REVEALED, now: new Date(2026, 0, 1), ...filter }).map(
      (ev) => ev.eventID,
    );

  expect(missed({ search: '' })).toEqual([]);
  expect(missed({ search: '  ' })).toEqual([]);
  expect(missed({ search: 'zzzz' })).toEqual([]);
  expect(missed({ search: 'raid day' })).toEqual([]);
  expect(missed({ search: 'raid' })).toEqual(['hour']);
  expect(missed({ search: ' HOUR ' })).toEqual(['hour', 'spotlight']);
  expect(missed({ search: 'hour', unhidden: new Set(['raid-hour']) })).toEqual(['spotlight']);
  expect(missed({ search: 'raid', reveals: { ...NOTHING_REVEALED, showHidden: true } })).toEqual(['hour', 'dismissed']);

  expect(missed({ search: 'tour' })).toEqual(['over', 'undated']);
  expect(missed({ search: 'tour', reveals: { ...NOTHING_REVEALED, showPast: true } })).toEqual(['undated']);
  expect(missed({ search: 'lugia' })).toEqual(['undated', 'both']);
  expect(missed({ search: 'lugia' }, 'tracks')).toEqual(['both']);
});

/**
 * The search box finds a name typed without its accents, its spaces or its punctuation, or with the curly apostrophe a
 * phone writes. A symbol, which folds to nothing, is still looked for as typed rather than found in every name.
 */
test('the search reads a name as a reader types it, and a symbol as itself', () => {
  const names = [
    'Pokémon GO × European Space Agency',
    "New Year's 2027",
    'Ho-Oh in 5-star Raid Battles',
    'GO Pass: December',
  ];
  const [agency, newYear, raids, pass] = names;
  const prefs = loadPrefs();
  const events = mergeEvents(
    names.map((name) => feedEvent(name, { name })),
    [],
  );

  const found = (search: string) =>
    events.filter((ev) => admits(ev, prefs, new Set(), { reveals: NOTHING_REVEALED, search })).map((ev) => ev.name);

  expect(found(' ')).toEqual(names);
  expect(names.map(found)).toEqual(names.map((name) => [name]));

  expect(found('pokemon')).toEqual([agency]);
  expect(found('Poke\u0301mon')).toEqual([agency]);
  expect(found('new year\u2019s')).toEqual([newYear]);
  expect(['5-star', '5 star', 'ho oh'].map(found)).toEqual([[raids], [raids], [raids]]);
  expect(found('go pass december')).toEqual([pass]);

  expect(found('×')).toEqual([agency]);
  expect(found('&')).toEqual([]);
  expect(found('zubat')).toEqual([]);
});

test('the search finds an event by its type and by the countries the Map has places for it in', () => {
  const prefs = loadPrefs();
  const events = mergeEvents(
    [
      feedEvent('museum', { eventType: 'regional-event', heading: 'Regional Event' }),
      feedEvent('rally', { eventType: 'regional-event', heading: '' }),
      feedEvent('raids', { eventType: 'raid-battles', heading: 'Raid Battles' }),
    ],
    [],
  );
  const routeIndex = {
    museum: { routes: 1, waypoints: 1, countries: ['South Korea'] },
    rally: { routes: 0, waypoints: 2, countries: ['Japan', 'Mexico'] },
  };

  const found = (search: string, over: Partial<CardsFilter> = {}) =>
    events
      .filter((ev) => admits(ev, prefs, new Set(), { reveals: NOTHING_REVEALED, search, routeIndex, ...over }))
      .map((ev) => ev.eventID);

  expect(found('regional')).toEqual(['museum', 'rally']);
  expect(found('raid battles')).toEqual(['raids']);
  expect(['south korea', 'japan', 'Mexico', 'Korea'].map((typed) => found(typed))).toEqual([
    ['museum'],
    ['rally'],
    ['rally'],
    ['museum'],
  ]);
  expect(found('Taiwan')).toEqual([]);

  // As before the index has loaded, or where it could not be.
  expect(found('japan', { routeIndex: {} })).toEqual([]);
  expect(found('regional', { routeIndex: {} })).toEqual(['museum', 'rally']);
});

/** A search reads every event the page holds, so one the feed gave no type would stop it for all of them. */
test.each([
  ['no type or heading', {}],
  ['a number for each', { eventType: 7, heading: 7 }],
])('a search misses an event vended with %s, and its name finds it', (_, over) => {
  const prefs = loadPrefs();
  const odd = { ...feedEvent('odd', { name: 'Raid Day' }), eventType: undefined, heading: undefined, ...over };
  const events = mergeEvents(vendable([odd, feedEvent('zubat', { name: 'Zubat Hour' })]), []);

  const found = (search: string) =>
    events.filter((ev) => admits(ev, prefs, new Set(), { reveals: NOTHING_REVEALED, search })).map((ev) => ev.eventID);

  expect(found('zubat')).toEqual(['zubat']);
  expect(found('raid')).toEqual(['odd']);
});

/**
 * The type a link unhid lives in the filter the Events page publishes rather than in the stored set, which every chip
 * writes back whole: the top bar counts it while the page is open, a chip saving the set keeps it hidden, and closing
 * the page puts the count back on what is stored.
 */
test('a type a link unhid is counted while the Events page is open, and a chip keeps it hidden', async () => {
  const { store, source } = storeOver([feedEvent('a')]);

  await store.load();
  source.feed = [feedEvent('a'), feedEvent('pass', { heading: 'GO Pass', eventType: 'go-pass' })];
  await store.load();

  store.publish({ reveals: NOTHING_REVEALED, search: '', now: new Date(), unhidden: new Set(['go-pass']) });
  expect(ids(store)).toEqual(['pass']);

  // Another chip: one more type hidden, and the set written back.
  store.prefs.hiddenTypes.add('season');
  store.commit('hiddenTypes');
  expect(JSON.parse(storage.getItem(KEYS.hiddenTypes) ?? '[]')).toEqual(expect.arrayContaining(['go-pass', 'season']));

  store.publish(null);
  expect(ids(store)).toEqual([]);
});

/**
 * A fold hides a bucket's cards as a type filter does, so the saved folds are ignored while a search or a count narrows
 * the page, which would otherwise count matches over an empty one. An `?event=` link fills the search box, so its event
 * is covered too.
 */
test('narrowing the page opens every bucket the reader had folded, and folds made since stand in for the saved', () => {
  const prefs = loadPrefs();

  prefs.collapsed = new Set(['active', 'ended']);

  expect(foldsFor(prefs, true, new Set())).toEqual(new Set());
  expect(foldsFor(prefs, true, new Set(['upcoming']))).toEqual(new Set(['upcoming']));
  expect(foldsFor(prefs, false, new Set(['upcoming']))).toEqual(new Set(['active', 'ended']));
});

/**
 * Following a notice lands on the Events page searching for that event's name and acknowledges it there. The search
 * narrows what the page shows rather than what is new, so the rest of the list stays.
 */
test('the Events page search leaves the list whole, so following one notice clears only that one', async () => {
  const { store, source } = storeOver([feedEvent('a')]);

  await store.load();
  source.feed = [feedEvent('a'), feedEvent('b'), feedEvent('c')];
  await store.load();

  store.publish({ reveals: NOTHING_REVEALED, search: 'Event c', now: new Date() });
  expect(ids(store)).toEqual(['b', 'c']);

  store.acknowledge([listed('c')]);
  expect(ids(store)).toEqual(['b']);
});

/**
 * **Clear all** asks for no events whenever the other notices were all there was, which can be before any load has
 * settled the seen record. Nothing to record is nothing to write.
 */
test('acknowledging no events writes nothing and tells nobody', () => {
  const { store } = storeOver([feedEvent('a')]);
  const listener = vi.fn();
  store.subscribe(listener);

  store.acknowledge([]);

  expect(storage.snapshot()).toEqual({});
  expect(listener).not.toHaveBeenCalled();
});

test('acknowledging clears the notification through the one seen set, and tells every reader', async () => {
  const { store, source } = storeOver([feedEvent('a')]);

  await store.load();
  source.feed = [feedEvent('a'), feedEvent('b'), feedEvent('c')];
  await store.load();

  const listener = vi.fn();
  store.subscribe(listener);
  store.acknowledge([listed('b')]);

  expect(ids(store)).toEqual(['c']);
  expect(listener).toHaveBeenCalledTimes(1);
  expect(stored()).toEqual({ through: null, ids: ['a', 'b'] });

  // A second store reading the same storage, as the next page load would, agrees.
  const { store: next } = storeOver(source.feed);
  await next.load();
  expect(ids(next)).toEqual(['c']);
});

test('a refetch that finds neither file keeps the events already loaded, so no tab loses its count', async () => {
  const { store, source, fetchList } = storeOver([feedEvent('a')]);

  await store.load();
  source.feed = [feedEvent('a'), feedEvent('b')];
  await store.load();
  fetchList.mockRejectedValue(new Error('offline'));
  await store.load();

  expect(store.failed).toBe('offline');
  expect(ids(store)).toEqual(['b']);
});

test('once the computer is in another time zone, an event is at its local time there', async () => {
  const { store, fetchList } = storeOver([
    feedEvent('local'),
    feedEvent('worldwide', { start: '2099-01-01T20:00:00Z', end: '2099-01-02T20:00:00Z' }),
  ]);

  const times = () => store.events.map((ev) => timeRange(ev, new Date()));

  /** A time with this one in it, as this machine's own English writes it. */
  const at = (hour: number) =>
    expect.stringContaining(new Date(2099, 0, 1, hour).toLocaleTimeString(LOCALE, { timeStyle: 'short' }));

  onTestFinished(() => void vi.unstubAllEnvs());
  vi.stubEnv('TZ', 'America/Denver');
  await store.load();
  expect(times()).toEqual([at(10), at(13)]);

  vi.stubEnv('TZ', 'America/Los_Angeles');
  store.followZone();
  expect(times()).toEqual([at(10), at(12)]);

  // A refresh finds the zone changed as well, also one that finds neither file.
  vi.stubEnv('TZ', 'America/New_York');
  fetchList.mockRejectedValue(new Error('offline'));
  await store.load();
  expect(times()).toEqual([at(10), at(15)]);
});

test('the shell and the Events page opening together fetch once', async () => {
  const { store, fetchList } = storeOver([feedEvent('a')]);

  await Promise.all([store.ensureLoaded(), store.ensureLoaded()]);
  await store.ensureLoaded();

  // One call per file.
  expect(fetchList).toHaveBeenCalledTimes(2);

  await store.load();
  expect(fetchList).toHaveBeenCalledTimes(4);
});

test('a first load that failed is tried again by the next ensureLoaded', async () => {
  const { store, fetchList } = storeOver([feedEvent('a')]);

  fetchList.mockRejectedValue(new Error('offline'));
  await store.ensureLoaded();
  expect(store.failed).toBe('offline');
  expect(fetchList).toHaveBeenCalledTimes(2);

  fetchList.mockReset();
  fetchList.mockResolvedValue([feedEvent('a')]);
  await store.ensureLoaded();

  expect(store.failed).toBeNull();
  expect(fetchList).toHaveBeenCalledTimes(2);
});

/** What the Events page asks for as the connection comes back, and what opening it again asks for. */
test.each(['retry', 'ensureLoaded'] as const)(
  '%s tries a failed refetch again, and not a load that worked',
  async (ask) => {
    const { store, fetchList } = storeOver([feedEvent('a')]);

    await store.load();
    await store[ask]();
    expect(fetchList).toHaveBeenCalledTimes(2);

    fetchList.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'));
    await store.load();
    expect(store.failed).toBe('offline');

    await store[ask]();
    expect(store.failed).toBeNull();
    expect(fetchList).toHaveBeenCalledTimes(6);
  },
);

/** The events that did load are drawn, so `failed` stays null and only `complete` says that some are missing. */
test.each(['retry', 'ensureLoaded'] as const)('%s tries again for the one file a load missed', async (ask) => {
  const { store, fetchList } = storeOver([feedEvent('a')], [feedEvent('l')]);

  fetchList.mockRejectedValueOnce(new Error('offline'));
  await store.load();

  expect(store.events.map((ev) => ev.eventID)).toEqual(['l']);
  expect(store.failed).toBeNull();
  expect(store.complete).toBe(false);

  await store[ask]();

  expect(store.events.map((ev) => ev.eventID)).toEqual(['a', 'l']);
  expect(store.complete).toBe(true);
  expect(fetchList).toHaveBeenCalledTimes(4);
});

/** The connection can come back while a load that started without it is still on its way to failing. */
test('a retry waits for the load in flight, and tries again only if that fails', async () => {
  const { store, fetchList } = storeOver([feedEvent('a')]);

  fetchList.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'));
  await Promise.all([store.load(), store.retry(), store.retry()]);

  expect(store.failed).toBeNull();
  expect(fetchList).toHaveBeenCalledTimes(4);

  await Promise.all([store.load(), store.retry()]);
  expect(fetchList).toHaveBeenCalledTimes(6);
});

/**
 * The Events page announces an awaited load and rebuilds its cards as one lands, which drops the focus from the card
 * the reader is on. So the ten-minute refetch is not one, unless they press **Refresh** while it is in flight.
 */
test('a load behind the events already here is awaited only once Refresh is pressed', async () => {
  const { store, fetchList } = storeOver([feedEvent('a')]);

  await store.load();
  expect(store.generation).toBe(1);

  const refetch = store.load();
  expect(store.awaited).toBe(false);
  await refetch;
  expect(store.generation).toBe(1);

  void store.load();
  const refresh = store.refresh();
  expect(store.awaited).toBe(true);
  await refresh;
  expect(store.awaited).toBe(false);
  expect(store.generation).toBe(2);
  expect(fetchList).toHaveBeenCalledTimes(6);
});

/** With no events yet there is nothing else to say, whoever asked for the load. */
test('a load is awaited for as long as there are no events', async () => {
  const { store, fetchList } = storeOver([feedEvent('a')]);

  fetchList.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'));
  await store.load();
  expect(store.awaited).toBe(false);

  const again = store.load();
  expect(store.awaited).toBe(true);
  await again;
  expect(store.generation).toBe(1);
});

test('reloading the preferences keeps the object every reader holds', () => {
  const store = new EventStore(async () => []);
  const held = store.prefs;

  held.hiddenTypes.delete('season');
  store.reloadPrefs();

  expect(store.prefs).toBe(held);
  expect(held.hiddenTypes.has('season')).toBe(true);
});

test('reloading keeps what a full store refused to save, not what was never saved, until a save lands', () => {
  const store = new EventStore(async () => []);

  storage.refusesWrites = true;
  store.prefs.dismissed.add('a');
  store.commit('dismissed');
  store.prefs.dismissed.add('unsaved');
  store.reloadPrefs();

  expect(store.prefs.dismissed).toEqual(new Set(['a']));

  storage.refusesWrites = false;
  store.commit('dismissed');
  storage.setItem(KEYS.dismissed, JSON.stringify(['b']));
  store.reloadPrefs();

  expect(store.prefs.dismissed).toEqual(new Set(['b']));
});

test('blocked storage keeps the seen record through a reload, so the next load marks nothing new', async () => {
  const { store, source } = storeOver([feedEvent('a')]);

  storage.throws = true;
  await store.load();
  store.reloadPrefs();
  source.feed = [feedEvent('a'), feedEvent('b')];
  await store.load();

  expect(ids(store)).toEqual(['b']);
});

test('an import wins over a change storage refused to save', () => {
  const store = new EventStore(async () => []);

  storage.refusesWrites = true;
  store.prefs.dismissed.add('a');
  store.commit('dismissed');
  storage.refusesWrites = false;
  storage.setItem(KEYS.dismissed, JSON.stringify(['b']));
  store.restored();

  expect(store.prefs.dismissed).toEqual(new Set(['b']));
});

test('an import re-reads storage, settles a seen set the file left out, and tells every reader', async () => {
  const { store } = storeOver([feedEvent('a'), feedEvent('b')]);

  await store.load();

  const held = store.prefs;
  const listener = vi.fn();
  store.subscribe(listener);

  // What an import writes: a file from a browser that hid Events and had not yet stored a seen set.
  storage.setItem(KEYS.hiddenTypes, JSON.stringify(['event']));
  storage.removeItem(KEYS.seen);
  store.restored();

  expect(store.prefs).toBe(held);
  expect(held.hiddenTypes.has('event')).toBe(true);
  expect(store.restores).toBe(1);
  expect(stored()).toEqual({ through: null, ids: ['a', 'b'] });
  expect(listener).toHaveBeenCalled();
});

/**
 * A second store over the one storage is a second browser tab with the page open. Each hears of the other's saves the
 * way `src/main.tsx` has the document's store hear them, the fake storage firing no `storage` event of its own.
 */
test('a dismissal and a type filter each keep what another open tab has saved', () => {
  const one = new EventStore(async () => []);
  const two = new EventStore(async () => []);
  const held = two.prefs;
  const listener = vi.fn();

  two.subscribe(listener);
  one.dismiss(listed('red'));
  one.prefs.hiddenTypes.add('regional-event');
  one.commit('hiddenTypes');
  two.savedElsewhere();

  expect(two.prefs).toBe(held);
  expect(listener).toHaveBeenCalled();

  two.dismiss(listed('green'));
  two.prefs.hiddenTypes.add('research');
  two.commit('hiddenTypes');
  one.savedElsewhere();

  for (const { dismissed, hiddenTypes } of [one.prefs, loadPrefs()]) {
    expect(dismissed).toEqual(new Set(['red', 'green']));
    expect([...hiddenTypes]).toEqual(expect.arrayContaining(['regional-event', 'research']));
  }
});

test('a refetch keeps the events another tab has marked as seen', async () => {
  const { store: one, source, fetchList } = storeOver([feedEvent('a')]);

  await one.load();
  source.feed = [feedEvent('a'), feedEvent('b'), feedEvent('c', { added: day(2) })];
  await one.load();

  const two = new EventStore(fetchList);

  await two.load();
  two.acknowledge(two.newlyVisible());
  one.savedElsewhere();
  await one.load();

  const three = new EventStore(fetchList);

  await three.load();
  expect(ids(three)).toEqual([]);
});

/** A page other than Events keeps the feed it opened with, so its list can lack an event another tab has seen since. */
test('acknowledging in a tab holding an older feed keeps what a newer one has seen', async () => {
  const { store: older, source, fetchList } = storeOver([feedEvent('a', { added: day(1) })]);

  await older.load();
  source.feed = [feedEvent('a', { added: day(1) }), feedEvent('b', { added: day(2) })];
  await older.load();
  source.feed = [...source.feed, feedEvent('c', { added: day(3) }), feedEvent('d', { added: day(4) })];

  const newer = new EventStore(fetchList);

  await newer.load();
  newer.acknowledge([listed('d')]);
  older.savedElsewhere();
  older.acknowledge([listed('b')]);
  newer.savedElsewhere();

  expect(ids(newer)).toEqual(['c']);
});

/**
 * The other way round: the list this tab holds is the older one, and names two events as they were before the feed
 * renamed them and one it has since dropped. Restoring one in the newer tab reaches both, and lasts past its next load.
 */
test('a tab holding an older feed keeps hiding what a newer one has renamed, and marks nothing new again', async () => {
  const before = [feedEvent('a', { added: day(1) }), feedEvent('b', { added: day(2) })];
  const { store: older, source, fetchList } = storeOver(before.slice(0, 1));

  await older.load();
  source.feed = [...before, ...['hidden', 'seen', 'dropped'].map((id) => feedEvent(id, { added: day(3) }))];
  await older.load();
  older.dismiss(listed('hidden'));
  older.acknowledge([listed('seen'), listed('dropped')]);
  source.feed = [
    ...before,
    feedEvent('hidden-revealed', { added: day(3), renamedFrom: ['hidden'] }),
    feedEvent('seen-revealed', { added: day(3), renamedFrom: ['seen'] }),
  ];

  const newer = new EventStore(fetchList);

  await newer.load();
  older.savedElsewhere();

  expect(ids(newer)).toEqual(['b']);
  expect(ids(older)).toEqual(['b']);

  newer.undismiss(listed('hidden-revealed', 'hidden'));
  older.savedElsewhere();
  await newer.load();

  expect(ids(newer)).toEqual(['b', 'hidden-revealed']);
  expect(ids(older)).toEqual(['b', 'hidden']);
});

/** Each tab knows the event by the ID in its own list, so what either does has to be saved by one both know. */
test('what one tab does to a renamed event reaches a tab with the older or the newer feed, and lasts', async () => {
  const before = [feedEvent('a', { added: day(1) }), feedEvent('b', { added: day(2) })];
  const { store: older, source, fetchList } = storeOver(before.slice(0, 1));

  await older.load();
  source.feed = [...before, feedEvent('p', { added: day(3) })];
  await older.load();
  source.feed = [...before, feedEvent('revealed', { added: day(3), renamedFrom: ['p'] })];

  const newer = new EventStore(fetchList);

  const fresh = async () => {
    const store = new EventStore(fetchList);

    await store.load();

    return ids(store);
  };

  await newer.load();
  newer.dismiss(listed('revealed', 'p'));
  older.savedElsewhere();

  expect(ids(older)).toEqual(['b']);
  expect(await fresh()).toEqual(['b']);

  older.undismiss(listed('p'));
  newer.savedElsewhere();

  expect(ids(newer)).toEqual(['b', 'revealed']);
  expect(await fresh()).toEqual(['b', 'revealed']);

  newer.acknowledge([listed('revealed', 'p')]);
  older.savedElsewhere();

  expect(ids(older)).toEqual(['b']);
  expect(await fresh()).toEqual(['b']);
});

/** The record holds an instant for it by then, which says nothing of an event whose stamp this tab has not read. */
test.each(['older', 'newer'] as const)(
  'an event stamped since one tab loaded it is seen there too, once cleared in the %s',
  async (where) => {
    const seen = feedEvent('seen', { added: day(1) });
    const { store: older, source, fetchList } = storeOver([seen]);
    const newer = new EventStore(fetchList);

    await older.load();
    source.local = [feedEvent('rally')];
    await older.load();
    expect(ids(older)).toEqual(['rally']);

    if (where === 'older') {
      older.acknowledge(older.newlyVisible());
    }

    source.local = [feedEvent('rally', { added: day(2) })];
    await newer.load();
    newer.acknowledge(newer.newlyVisible());
    expect(stored()).toEqual({ through: Date.parse(day(2)), ids: [] });

    older.savedElsewhere();
    await older.ensureLoaded();
    expect(ids(older)).toEqual([]);
    expect(stored()).toEqual({ through: Date.parse(day(2)), ids: [] });

    // With the stamp read there is nothing more to ask for.
    fetchList.mockClear();
    older.savedElsewhere();
    expect(fetchList).not.toHaveBeenCalled();
  },
);

/** Each tab is on a view of its own, and a write here would be heard by the tab that saved, and answered. */
test("what another tab saves leaves this tab's view alone, and nothing is written for it", () => {
  const one = new EventStore(async () => []);
  const two = new EventStore(async () => []);

  expect(two.prefs.view).toBe('cards');
  one.prefs.view = 'calendar';
  one.commit('view');
  one.prefs.collapsed.add('live');
  one.commit('collapsed');

  const saved = storage.snapshot();

  two.savedElsewhere();

  expect(two.prefs.view).toBe('cards');
  expect(two.prefs.collapsed).toEqual(new Set(['live']));
  expect(storage.snapshot()).toEqual(saved);
  expect(two.reloadPrefs().view).toBe('calendar');
});

test('a load that finds only one file keeps the seen set the other file earned', async () => {
  const source = { feed: [feedEvent('a'), feedEvent('b')], local: [feedEvent('c')], feedFails: false };
  const fetchList = vi.fn(async (url: string) => {
    if (!url.endsWith('events-feed.json')) {
      return source.local;
    }

    if (source.feedFails) {
      throw new Error('502 Bad Gateway');
    }

    return source.feed;
  });
  const store = new EventStore(fetchList);

  await store.load();
  source.feedFails = true;
  await store.load();

  expect(store.events.map((ev) => ev.eventID)).toEqual(['c']);
  expect(stored()).toEqual({ through: null, ids: ['a', 'b', 'c'] });

  source.feedFails = false;
  await store.load();

  expect(ids(store)).toEqual([]);
});

test('a first visit that finds only one file seeds nothing, so the other is not marked new when it arrives', async () => {
  const source = { local: [feedEvent('c')], feedFails: true };
  const fetchList = vi.fn(async (url: string) => {
    if (!url.endsWith('events-feed.json')) {
      return source.local;
    }

    if (source.feedFails) {
      throw new Error('502 Bad Gateway');
    }

    return [feedEvent('a')];
  });
  const store = new EventStore(fetchList);

  await store.load();
  store.settle();

  expect(storage.getItem(KEYS.seen)).toBeNull();

  source.feedFails = false;
  await store.load();

  expect(ids(store)).toEqual([]);
  expect(stored()).toEqual({ through: null, ids: ['a', 'c'] });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('fetchEvents answers the list the feed holds', async () => {
  vi.stubGlobal('fetch', async () => Response.json([feedEvent('a')]));
  await expect(fetchEvents('events-feed.json')).resolves.toEqual([feedEvent('a')]);
});

/** A status the server refused on names itself, so a 404 from a missing file reads differently from a 503. */
test('fetchEvents refuses a response the server would not give', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 503, statusText: 'Service Unavailable' }));
  await expect(fetchEvents('events-feed.json')).rejects.toThrow('503 Service Unavailable');
});

/** `Response#json` answers `any`, so this guard is the whole of what says the feed is a list. */
test.for([
  { body: 'a bare string', value: 'events' },
  { body: 'an object', value: { events: [] } },
  { body: 'null', value: null },
])('fetchEvents refuses $body', async ({ value }) => {
  vi.stubGlobal('fetch', async () => Response.json(value));
  await expect(fetchEvents('events-feed.json')).rejects.toThrow('not a list of events');
});
