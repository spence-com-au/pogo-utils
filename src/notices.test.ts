/**
 * What the list's notices say and what clearing them does. An event's start is matched by pattern rather than spelled
 * out, `dayFmt` following the reader's locale; a relative time is the `Date` the panel words when it draws, so these
 * hold which instant it is rather than the words Intl gives it. Each source is held to its own store, the events one
 * included, whose clear all is one write rather than a loop over the notices' own. The button is drawn with a notice of
 * every kind waiting, for what choosing from its list and clearing it leave there.
 */

import { h, render } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { coinBagReleaseStore } from './coin-bag/release-store.js';
import { eventStore, EventStore } from './event-store.js';
import { eventNotice, noneWaiting, Notices, SOURCES } from './notices.js';
import { pgsharpReleaseStore } from './pgsharp/release-store.js';
import { drawn, press, send } from './testing/drawn.js';
import { installFakeStorage } from './testing/storage.js';

import type { ReleaseStore } from './release-store.js';
import type { VendedRelease } from './release.js';

import type { ParsedEvent } from './event-schedule.js';

// There is nowhere else on the page to press, which would close the list.
vi.mock('./popover.js', async (original) => ({ ...(await original<object>()), useDismiss() {} }));

const event = (over: Partial<ParsedEvent>): ParsedEvent => ({
  eventID: 'community-day',
  name: 'Community Day',
  heading: 'Community Day',
  eventType: 'community-day',
  image: 'https://example.invalid/i.png',
  start: new Date('2026-11-15T14:00:00Z'),
  end: null,
  link: undefined,
  startHasZone: false,
  added: null,
  renamedFrom: [],
  ...over,
});

/** Before the event starts, on the reader's own clock. */
const now = new Date(2026, 10, 10, 9);

test('an event says when the site first vended it, after when it starts', () => {
  const added = new Date('2026-11-09T04:18:09.675Z');

  expect(eventNotice(event({ added }), now).detail).toEqual([
    expect.stringMatching(/^Community Day · from \S/),
    ' · seen ',
    added,
  ]);
});

test('an event not yet stamped says nothing of when it was seen', () => {
  expect(eventNotice(event({}), now).detail).toEqual([expect.stringMatching(/^Community Day · from \S/)]);
});

test('an event with no start says so, and still says when it was seen', () => {
  const added = new Date('2026-11-09T04:18:09.675Z');

  expect(eventNotice(event({ start: null, added }), now).detail).toEqual([
    'Community Day · date unknown',
    ' · seen ',
    added,
  ]);
});

/** With only a day and a month, a start gone by reads as one to come, and next year's as this year's. */
test.each([
  ['began last February and has no end', { start: new Date(2026, 1, 5, 10) }, /· on now$/],
  ['began an hour ago', { start: new Date(2026, 10, 10, 8), end: new Date(2026, 10, 10, 11) }, /· on now$/],
  ['starts in an hour', { start: new Date(2026, 10, 10, 10) }, /· from (?!.*20\d\d)/],
  ['starts next year', { start: new Date(2027, 1, 19, 18) }, /· from .*2027/],
  ['is over', { start: new Date(2026, 1, 5), end: new Date(2026, 10, 9) }, /· ended (?!.*20\d\d)/],
])('the notice for an event that %s says so', (_, dates, said) => {
  expect(eventNotice(event(dates), now).detail).toEqual([expect.stringMatching(said)]);
});

const release = (version: string, url: string): VendedRelease => ({
  version,
  url,
  firstSeen: '2026-10-12T16:00:59.536Z',
});

/** A store holding `current` while the reader has acknowledged `1.0`, so its release is news. */
function news(store: ReleaseStore, current: VendedRelease) {
  store.release = current;
  localStorage.setItem(store.acknowledgedKey, JSON.stringify('1.0'));
}

const acknowledged = (store: ReleaseStore): unknown =>
  JSON.parse(localStorage.getItem(store.acknowledgedKey) ?? 'null');

function source(index: number) {
  const found = SOURCES[index];

  if (!found) {
    throw new Error(`no source ${index}`);
  }

  return found;
}

const apk = release('1.272.2', 'https://dl.pgsharp.com/pgs1.272.2.apk');
const tag = release('r9', 'https://github.com/spence-com-au/pogo-utils/releases/tag/r9');

beforeEach(() => {
  installFakeStorage();
  pgsharpReleaseStore.release = null;
  coinBagReleaseStore.release = null;
  eventStore.events = [];
  eventStore.prefs.seen = { through: null, ids: new Set() };
});

test('a PGSharp release is an external notice that downloads the APK', () => {
  news(pgsharpReleaseStore, apk);

  expect(source(0).notices()).toEqual([
    {
      key: 'pgsharp:1.272.2',
      title: 'PGSharp 1.272.2',
      detail: ['Seen ', new Date(apk.firstSeen), ' · Download the APK'],
      href: apk.url,
      external: true,
      clear: expect.any(Function),
    },
  ]);
});

test('a Coin Bag release is an external notice that opens its page', () => {
  news(coinBagReleaseStore, tag);

  expect(source(1).notices()).toEqual([
    {
      key: 'coin-bag:r9',
      title: 'Coin Bag r9',
      detail: ['Seen ', new Date(tag.firstSeen), ' · See the release'],
      href: tag.url,
      external: true,
      clear: expect.any(Function),
    },
  ]);
});

test('each release source answers only its own store', () => {
  news(pgsharpReleaseStore, apk);

  expect(source(0).notices()).toHaveLength(1);
  expect(source(1).notices()).toEqual([]);
});

test.each([
  ['clearing a notice', (index: number) => source(index).notices()[0]?.clear()],
  ['clearing all', (index: number) => source(index).clearAll()],
])('%s acknowledges the release of its own store alone', (_, clear) => {
  for (const [index, store, current, other] of [
    [0, pgsharpReleaseStore, apk, coinBagReleaseStore],
    [1, coinBagReleaseStore, tag, pgsharpReleaseStore],
  ] as const) {
    news(pgsharpReleaseStore, apk);
    news(coinBagReleaseStore, tag);

    clear(index);

    expect(acknowledged(store)).toBe(current.version);
    expect(acknowledged(other)).toBe('1.0');
  }
});

/** The events the store holds, upcoming so the default reveals let them through. */
function upcoming(...ids: string[]) {
  eventStore.events = ids.map((eventID) => event({ eventID, name: eventID, start: new Date('2099-01-01T10:00:00Z') }));
}

const keys = () =>
  source(2)
    .notices()
    .map((notice) => notice.key);

const seen = () => [...(eventStore.prefs.seen?.ids ?? [])];

test('the events source answers one notice per event the store reports new', () => {
  upcoming('a', 'b');

  expect(keys()).toEqual(['event:a', 'event:b']);
});

test('clearing an event notice acknowledges that event alone', () => {
  upcoming('a', 'b');

  source(2).notices()[0]?.clear();

  expect(seen()).toEqual(['a']);
  expect(keys()).toEqual(['event:b']);
});

test('clearing all acknowledges every event the store reports new, in one write', () => {
  upcoming('a', 'b');
  const writes = vi.spyOn(localStorage, 'setItem');

  source(2).clearAll();

  expect(seen()).toEqual(['a', 'b']);
  expect(source(2).notices()).toEqual([]);
  expect(writes).toHaveBeenCalledTimes(1);
});

test('the events source leaves the release stores alone', () => {
  news(pgsharpReleaseStore, apk);
  upcoming('a');

  source(2).clearAll();

  expect(acknowledged(pgsharpReleaseStore)).toBe('1.0');
});

/**
 * A store whose files are answered by `answer`, by the order they are asked for: the event feed, then the local events.
 */
const storeOf = (answer: (file: number) => Promise<[]>) => {
  let asked = 0;

  return new EventStore(() => answer(asked++ % 2));
};

test('with nothing waiting it is checking until the first load lands, and a refetch does not say so again', async () => {
  const store = storeOf(() => Promise.resolve([]));

  expect(noneWaiting(store)).toBe('Checking…');

  const first = store.load();

  expect(noneWaiting(store)).toBe('Checking…');
  await first;
  expect(noneWaiting(store)).toBe('Nothing new.');

  const refetch = store.load();

  expect(noneWaiting(store)).toBe('Nothing new.');
  await refetch;
});

test.each([
  ['neither events file', () => true],
  ['only one events file', (file: number) => file === 0],
])(
  'with nothing waiting it could not check where %s could be read, and says nothing is new once a retry has',
  async (_, fails) => {
    let down = true;
    const store = storeOf((file) => (down && fails(file) ? Promise.reject(new Error('404')) : Promise.resolve([])));

    await store.load();
    expect(noneWaiting(store)).toBe('Could not check for new events.');

    down = false;
    await store.retry();
    expect(noneWaiting(store)).toBe('Nothing new.');
  },
);

/** The button with its list open on a release of each app and two events, and what to read and press there. */
function opened() {
  for (const { store } of SOURCES) {
    vi.spyOn(store, 'ensureLoaded').mockResolvedValue();
  }

  vi.stubGlobal('document', { activeElement: null });
  news(pgsharpReleaseStore, apk);
  news(coinBagReleaseStore, tag);
  upcoming('a', 'b');

  const page = drawn(h(Notices, {}));
  const button = page.getElementsByTagName('button')[0] as Element;
  const links = () => [...page.getElementsByTagName('a')];
  const titleOf = (link: Element) => link.firstChild?.textContent;

  onTestFinished(() => {
    render(null, page);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  press(button);

  return {
    button,
    titles: () => links().map(titleOf),
    choose: (title: string) => press(links().find((link) => titleOf(link) === title) as Element),
    auxClick: (title: string, which: number) =>
      send(links().find((link) => titleOf(link) === title) as Element, { type: 'auxclick', button: which }),
    clear: (name: string) =>
      press(
        [...page.getElementsByTagName('button')].find(
          (one) => (one.getAttribute('aria-label') ?? one.textContent) === name,
        ) as Element,
      ),
  };
}

const WAITING = ['PGSharp 1.272.2', 'Coin Bag r9', 'a', 'b'];

test('the button says how many notices are in its list, as they are cleared', () => {
  const { button, titles, clear } = opened();

  expect(titles()).toEqual(WAITING);

  for (const [at, title] of WAITING.entries()) {
    const left = WAITING.length - at;

    expect(titles()).toHaveLength(left);
    expect(button.textContent).toBe(`🔔${left}`);
    expect(button.getAttribute('aria-label')).toBe(`Notifications: ${left} new`);
    clear(`Clear “${title}”`);
  }

  expect(titles()).toEqual([]);
  expect(button.textContent).toBe('🔔');
});

test('choosing a release takes it off the list, where an event waits for its page to open', () => {
  const { button, titles, choose } = opened();

  for (const [title, left] of [
    ['a', WAITING],
    ['PGSharp 1.272.2', ['Coin Bag r9', 'a', 'b']],
    ['Coin Bag r9', ['a', 'b']],
  ] as const) {
    choose(title);
    expect(button.getAttribute('aria-expanded'), title).toBe('false');
    expect(titles(), title).toEqual(left);
    press(button);
  }
});

test.each(WAITING)('the ✕ on %s clears that notice alone', (title) => {
  const { titles, clear } = opened();

  clear(`Clear “${title}”`);

  expect(titles()).toEqual(WAITING.filter((one) => one !== title));
});

test('Clear all leaves no notice of any kind', () => {
  const { titles, clear } = opened();

  clear('Clear all');

  expect(titles()).toEqual([]);
});

test('the middle button takes the release it opens off the list, which stays open, and the right one does not', () => {
  const { button, titles, auxClick } = opened();

  for (const title of WAITING) {
    auxClick(title, 2);
  }

  expect(titles()).toEqual(WAITING);

  for (const title of WAITING) {
    auxClick(title, 1);
  }

  // An event goes once its own page has opened.
  expect(titles()).toEqual(['a', 'b']);
  expect(button.getAttribute('aria-expanded')).toBe('true');
});
