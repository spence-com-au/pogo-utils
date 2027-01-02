/**
 * The fragment the whole site is addressed by, and the two things about it that fail silently.
 *
 * The round trip is the contract every page depends on without being able to see it: a splitter that ate a character,
 * or a formatter that emitted one the splitter reads as a boundary, loses filter state rather than failing — the page
 * renders with controls set to something nobody asked for. Both state modules drop the parts of a fragment they do not
 * recognise by design, which is what makes the loss quiet.
 *
 * The other is the query surviving an unrecognised page name: `q` is a text filter on the Pokédex and nothing on the
 * Events page, so carrying one across a fallback is how a typo'd link arrives somewhere real with foreign state.
 */

import { afterEach, expect, test, vi } from 'vitest';

import {
  HOME,
  PAGES,
  addOpened,
  arrive,
  arriveBeside,
  carryAddress,
  fromHash,
  howToWrite,
  isPage,
  lastQuery,
  pageOf,
  pushQuery,
  readFragment,
  replaceQuery,
  toHash,
  writeQuery,
  writeTitle,
  type Arrival,
  type Page,
} from './router.js';
import { FakeStorage } from './testing/storage.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/**
 * The shapes the pages actually produce, rather than invented ones: a `.`-joined set, a `-` range, a `?` inside a
 * value.
 */
const QUERIES = [
  '',
  'q=pika',
  'n=25',
  'q=pika&g=1&a=in&f=shiny.hunt-xxl&n=25',
  't=a?b',
  'cp=10-100',
  'event=GO%20Fest%202026',
  't=%23legendary&i=shiny.xxl&x=costume',
];

test('a route survives the trip out to a fragment and back, for every page and every query a page emits', () => {
  for (const { name } of PAGES) {
    for (const query of QUERIES) {
      // The assertion is the whole route rather than the query alone, since a splitter that mistook part of the page
      // name for the query would round-trip the query correctly and land on the wrong page.
      expect(fromHash(toHash(name, query)), `${name} with ${query || '(no query)'}`).toEqual({ page: name, query });
    }
  }
});

test('a fragment naming no page lands home with nothing carried over from it', () => {
  // The page half is the obvious assertion; the query half is the one worth writing. `q` filters the Pokédex and means
  // nothing on the Events page, so a fallback that kept it would open the home page holding a foreign page's state.
  expect(fromHash('#/pokdex?q=pika')).toEqual({ page: HOME, query: '' });
  expect(fromHash('#/?q=pika')).toEqual({ page: HOME, query: '' });

  // Every form of "nowhere in particular", including the two old shapes still in the wild: a bare fragment, and the
  // `#event=<id>` the published calendar feed and the old cross-page links used before any of this had a page prefix.
  for (const hash of ['', '#', '#/', '#event=GO-Fest', '#t=legendary', '#//map']) {
    expect(fromHash(hash), hash || '(empty)').toEqual({ page: HOME, query: '' });
  }
});

test('a page name typed with a capital letter or a slash at the end names its page, and keeps its query', () => {
  const query = 'q=A1_Tshiny';

  for (const name of ['Search', 'SEARCH', 'search/', 'Search/']) {
    expect(fromHash(`#/${name}`), name).toEqual({ page: 'search', query: '' });
    expect(fromHash(`#/${name}?${query}`), name).toEqual({ page: 'search', query });
  }
});

test('a page with no state of its own is addressed without a trailing question mark', () => {
  // Not cosmetic: the tab bar links `toHash(name)` and the browser shows the result, so a stray `?` is in every URL a
  // reader copies out of the address bar after clicking a tab.
  expect(toHash('map')).toBe('#/map');
  expect(toHash('map', '')).toBe('#/map');
  expect(toHash('map', 'event=x')).toBe('#/map?event=x');
});

test('the tab table names distinct pages, since a duplicate silently hides one of them', () => {
  const names = PAGES.map(({ name }) => name);

  // Two rows with one name would draw two tabs, both linking the same fragment, and leave the second page unreachable —
  // a nav bar that looks right and is missing a page.
  expect(new Set(names).size).toBe(names.length);

  // `isPage` and the table have to agree in both directions, being the validation and the thing validated.
  expect(names.every(isPage)).toBe(true);
  expect(isPage('pokdex')).toBe(false);
  expect(isPage('')).toBe(false);

  // Every row carries the two strings the shell reads off it, a title for the document and a label for the tab.
  for (const name of names) {
    expect(pageOf(name).title, name).not.toBe('');
    expect(pageOf(name).label, name).not.toBe('');
  }

  // The home page is one of them, which nothing else here would catch: `HOME` is annotated `Page`, so a value that is
  // not one fails to compile — but a `PAGES` edit that removed the home row leaves this file compiling and the site
  // falling back to a page that no longer exists.
  expect(names).toContain(HOME satisfies Page);
});

/** How many times the page has been arrived at again, after a `hashchange` to an entry a link made. */
const visits = (last: Arrival, hash: string) => arrive(last, hash, false).visit;

test('an arrival at the route the page was handed or at its bare fragment is a new visit, and no other is', () => {
  // The Pokédex opened from its tab and `pika` typed into it: the address reads `?q=pika` by `replaceQuery`, the shell
  // still holds `''`, and clicking the tab again changes the hash back to a route equal to the one held. Without the
  // count the page is handed the same `query`, keeps its filter and leaves the address disagreeing with the screen.
  const opened = { page: 'pokedex' as const, query: '', visit: 0, opened: false };

  expect(visits(opened, toHash('pokedex'))).toBe(1);

  // A different query reaches the page as a new prop, and a different page as a new key, so neither needs the count.
  expect(visits(opened, toHash('pokedex', 'q=char'))).toBe(0);
  expect(visits(opened, toHash('map'))).toBe(0);

  // The Events page opened by a link to an event, which has typed the event's name into its search box. The tab's bare
  // fragment does not tell the page to take the name out again, where a link to a second event replaces it.
  const linked = { page: 'events' as const, query: 'event=x', visit: 0, opened: false };

  expect(visits(linked, toHash('events'))).toBe(1);
  expect(visits(linked, toHash('events', 'event=y'))).toBe(0);
  expect(visits(linked, toHash('map'))).toBe(0);
});

test('Back and Forward to another entry of the page are a new visit, except to or from what it opened over itself', () => {
  const back = (last: Arrival, hash: string, opened: boolean) => arrive(last, hash, opened, true).visit;

  // Search opened again from its tab, over a search with a group open, which only a page built again brings back.
  const bare = { page: 'search' as const, query: '', visit: 0, opened: false };

  expect(back(bare, toHash('search', 'q=pikachu'), false)).toBe(1);
  expect(back(bare, toHash('map', 'q=pikachu'), false)).toBe(0);

  const species = { page: 'pokedex' as const, query: 'q=char&n=5', visit: 0, opened: true };

  expect(back(species, toHash('pokedex', 'q=char'), false)).toBe(0);
  expect(back({ ...species, query: 'q=char', opened: false }, toHash('pokedex', 'q=char&n=5'), true)).toBe(0);
});

test('Forward to what a page opened over itself is a new visit where the page has shown another search since', () => {
  const searched = { page: 'search' as const, query: 'q=shiny', visit: 0, opened: false };

  expect(arrive(searched, toHash('search', 'q=shiny'), true, true).visit).toBe(1);
});

/** Two searches for the same thing, which Back goes between without a `hashchange`. */
test('Back to an entry with the same address is a new visit, and going back from what a page opened is not', () => {
  // The query typed since the page was arrived at, which is what it has to be built again from.
  const typed = { page: 'events' as const, query: '', visit: 0, opened: false };
  const hash = toHash('events', 'q=raid');

  expect(arriveBeside(typed, hash, false)).toEqual({ page: 'events', query: 'q=raid', visit: 1, opened: false });

  // A Pokémon's details on Search, which have no address of their own. The page is handed no query it could read again.
  const opened = arriveBeside(typed, hash, true);

  expect(opened).toEqual({ ...typed, opened: true });
  expect(arriveBeside(opened, hash, false)).toEqual(typed);
});

test('opening something over a page and going back from it is not a new visit', () => {
  // A link to Pikachu, closed since with `replaceQuery`, which the shell does not hear of. Pressing the tile adds an
  // entry with the query the shell still holds, and Back from that is to the bare fragment.
  const linked = { page: 'pokedex' as const, query: 'n=25', visit: 0, opened: false };
  const opened = arrive(linked, toHash('pokedex', 'n=25'), true);

  expect(opened).toEqual({ page: 'pokedex', query: 'n=25', visit: 0, opened: true });

  const back = arrive(opened, toHash('pokedex'), false);

  expect(back).toEqual({ page: 'pokedex', query: '', visit: 0, opened: false });

  // The tab, once something has been typed.
  expect(visits(back, toHash('pokedex'))).toBe(1);
});

/** A browser at one history entry, as far as the router reads and writes it, whose fragment the shell has read. */
function browse(hash: string, state: unknown = null) {
  const entries = [{ hash, state }];
  const browser = new EventTarget();
  let at = 0;

  const location = {
    get hash() {
      return entries[at]?.hash ?? '';
    },

    set hash(next) {
      entries.splice(at + 1, Infinity, { hash: next, state: null });
      at += 1;
    },
  };

  const history = {
    get state() {
      return entries[at]?.state;
    },

    pushState(next: unknown, _title: string, url = location.hash) {
      entries.splice(at + 1, Infinity, { hash: url, state: next });
      at += 1;
    },

    replaceState: (next: unknown, _title: string, url = location.hash) => (entries[at] = { hash: url, state: next }),

    back() {
      at -= 1;
      browser.dispatchEvent(new Event('popstate'));
    },
  };

  vi.stubGlobal('addEventListener', browser.addEventListener.bind(browser));
  vi.stubGlobal('location', location);
  vi.stubGlobal('history', history);
  readFragment();

  return { location, history, entries };
}

/** The router as another document has it, which starts with nothing in memory. */
async function freshRouter() {
  vi.resetModules();

  return import('./router.js');
}

test('a page writes its state over its own fragment, and never over one the shell has not read yet', () => {
  // The browser changes the address a moment before the shell hears of it, and a page can write in between.
  const { location } = browse(toHash('pokedex'));

  replaceQuery('pokedex', 'q=p');
  replaceQuery('pokedex', 'q=pi');
  expect(location.hash).toBe('#/pokedex?q=pi');

  // Another page, and another query of this one, each gone to as this page was being drawn.
  for (const gone of [toHash('events'), toHash('pokedex', 'q=char')]) {
    location.hash = gone;
    replaceQuery('pokedex', 'q=pi');
    expect(location.hash).toBe(gone);
  }

  // The shell reads the last of them and hands it to the page, whose own it then is.
  readFragment();
  replaceQuery('pokedex', 'q=char&g=1');
  expect(location.hash).toBe('#/pokedex?q=char&g=1');
});

test('a query pushed over another leaves that one for Back, and what the page writes next goes over the new one', () => {
  const { location, history, entries } = browse(toHash('search', 'q=A1_Npikachu'));

  pushQuery('search', '');
  replaceQuery('search', '');
  replaceQuery('search', 'q=A1_Tshiny');
  expect(entries.map(({ hash }) => hash)).toEqual(['#/search?q=A1_Npikachu', '#/search?q=A1_Tshiny']);

  // Never over an address the reader has gone to and the shell has yet to read.
  history.back();
  pushQuery('search', '');
  expect(location.hash).toBe('#/search?q=A1_Npikachu');
  expect(entries).toHaveLength(2);
});

test('a title gives what is open and then the page, cut short where that is long and left for another address', () => {
  const { location } = browse(toHash('events'));

  vi.stubGlobal('document', { title: '' });
  writeTitle('events', ' Raid Day ');
  expect(document.title).toBe('Raid Day · Events');
  writeTitle('events', '🎉'.repeat(60));
  expect(document.title).toBe(`${'🎉'.repeat(60)} · Events`);
  writeTitle('events', '🎉'.repeat(61));
  expect(document.title).toBe(`${'🎉'.repeat(60)}… · Events`);

  // The reader has gone on to the map, which the shell has yet to read.
  location.hash = toHash('map');
  writeTitle('events');
  expect(document.title).toBe(`${'🎉'.repeat(60)}… · Events`);
  readFragment();
  writeTitle('map');
  expect(document.title).toBe('Map');
});

test('a page is remembered at the last query it was at, and no other page is given it', () => {
  const { location } = browse(toHash('search'));

  replaceQuery('search', 'q=A1_Tshiny');
  location.hash = toHash('pokedex', 'q=pika');
  readFragment();

  // A species opened over the list, whose query is written another way.
  writeQuery('pokedex', 'q=pika&n=25', (query) => query.includes('n='));

  expect(lastQuery('search')).toBe('q=A1_Tshiny');
  expect(lastQuery('pokedex')).toBe('q=pika&n=25');
  expect(lastQuery('battle')).toBe('');

  // The tab of the page already open, which the shell hears of and a page need not write anything after.
  location.hash = toHash('pokedex');
  readFragment();
  expect(lastQuery('pokedex')).toBe('');
  expect(lastQuery('search')).toBe('q=A1_Tshiny');
});

test('a page is remembered through a reload, each at its last query', async () => {
  vi.stubGlobal('sessionStorage', new FakeStorage());

  const { location } = browse(toHash('search'));

  replaceQuery('search', 'q=A1_Tshiny');
  location.hash = toHash('pokedex', 'q=pika');
  readFragment();
  location.hash = toHash('events');
  readFragment();

  const reloaded = await freshRouter();

  reloaded.readFragment();
  expect(PAGES.map(({ name }) => reloaded.lastQuery(name)).filter(Boolean)).toEqual(['q=A1_Tshiny', 'q=pika']);

  // The tab of a page pressed on it, which puts it back to its default state, for the next document as well.
  location.hash = toHash('search');
  reloaded.readFragment();
  expect((await freshRouter()).lastQuery('search')).toBe('');
});

test('a query the browser will not store lasts as long as the document, and leaves no older one to come back', async () => {
  const storage = new FakeStorage();
  vi.stubGlobal('sessionStorage', storage);
  browse(toHash('search', 'q=A1_Tshiny'));

  storage.refusesWrites = true;
  replaceQuery('search', 'q=A1_Tlucky');
  expect(lastQuery('search')).toBe('q=A1_Tlucky');
  expect((await freshRouter()).lastQuery('search')).toBe('');

  // Where storage is blocked it raises for a read as well.
  storage.throws = true;
  replaceQuery('search', 'q=A1_Tshadow');
  expect(lastQuery('search')).toBe('q=A1_Tshadow');
  expect((await freshRouter()).lastQuery('search')).toBe('');
});

test('a page writing its query leaves what its history entry holds alone', () => {
  // The month open on the Events page's calendar.
  const { entries } = browse(toHash('events'), 24_321);

  replaceQuery('events', 'q=raid');
  expect(entries).toEqual([{ hash: '#/events?q=raid', state: 24_321 }]);
});

test.each([
  ['a species is opened', { named: false, now: true, opened: false }, 'add'],
  ['the reader steps to the next', { named: true, now: true, opened: true }, 'replace'],
  ['it is closed', { named: true, now: false, opened: true }, 'back'],
  ['one opened by a link is closed', { named: true, now: false, opened: false }, 'replace'],
  ['a filter is typed', { named: false, now: false, opened: false }, 'replace'],
])('as %s, the address is written the right way', (_, { named, now, opened }, how) => {
  expect(howToWrite(named, now, opened)).toBe(how);
});

test('what a page opens over itself adds one history entry, and closing it takes that off again', () => {
  const { location, entries } = browse(toHash('pokedex'));
  const write = (query: string) => writeQuery('pokedex', query, (one) => one.includes('n='));
  const opened = { opened: true };

  write('q=char');
  write('q=char&n=4');
  write('q=char&n=5');

  expect(entries).toEqual([
    { hash: '#/pokedex?q=char', state: null },
    { hash: '#/pokedex?q=char&n=5', state: opened },
  ]);

  write('q=char');
  expect(location.hash).toBe('#/pokedex?q=char');

  // Written before the shell has read where the reader went back to, then after.
  write('q=charm');
  expect(location.hash).toBe('#/pokedex?q=char');
  readFragment();
  write('q=charm');
  expect(location.hash).toBe('#/pokedex?q=charm');
  expect(entries).toHaveLength(2);
});

test('what closes something open can change the rest of the query too, once and for the entry beneath alone', () => {
  const { location, entries } = browse(toHash('pokedex', 'g=1'));
  const write = (query: string) => writeQuery('pokedex', query, (one) => one.includes('s='));

  write('g=1&s=pgsharp');
  write('g=2');
  expect(entries.map(({ hash }) => hash)).toEqual(['#/pokedex?g=2', '#/pokedex?g=1&s=pgsharp']);

  // Back to another page, later on.
  readFragment();
  location.hash = toHash('events');
  readFragment();
  location.hash = toHash('map');
  history.back();
  expect(location.hash).toBe('#/events');
});

test('what the reader changed while something was open can stay as they go back from it', () => {
  const { location, history, entries } = browse(toHash('search', 'g=species'));
  const under = { groups: 1 };

  history.replaceState(under, '', location.hash);
  addOpened({ group: 'Pikachu' });
  replaceQuery('search', 'g=species&o=cp');
  history.back();
  carryAddress();

  expect(entries).toEqual([
    { hash: '#/search?g=species&o=cp', state: under },
    { hash: '#/search?g=species&o=cp', state: { group: 'Pikachu', opened: true } },
  ]);
});

test('closing what a link opened stays on the site', () => {
  const { entries } = browse(toHash('pokedex', 'n=25'));

  writeQuery('pokedex', '', (query) => query.includes('n='));
  expect(entries).toEqual([{ hash: '#/pokedex', state: null }]);
});

/** A router that has written nothing yet, on a clock a test moves, and a key held on it for some ten seconds. */
async function heldKey() {
  vi.useFakeTimers();

  const router = await freshRouter();

  const hold = (step: (to: number) => void) => {
    for (let to = 1; to <= 300; to++) {
      step(to);
      vi.advanceTimersByTime(33);
    }
  };

  return { router, hold };
}

test('a held arrow key writes the address as often as a browser takes, and leaves it at the last step', async () => {
  const { router, hold } = await heldKey();
  const { location, history, entries } = browse(toHash('pokedex'));
  const written = vi.spyOn(history, 'replaceState');
  const write = (query: string) => router.writeQuery('pokedex', query, (one) => one.includes('n='));

  router.readFragment();
  hold((to) => write(`n=${to}`));

  // Safari's engine refuses the 101st in ten seconds. What the page was last at does not wait.
  expect(written.mock.calls.length).toBeLessThanOrEqual(80);
  expect(router.lastQuery('pokedex')).toBe('n=300');
  vi.advanceTimersByTime(250);
  expect(location.hash).toBe('#/pokedex?n=300');

  // Closed before the last step had its turn, which leaves that entry at it and the next write to the one beneath.
  write('n=301');
  write('');
  expect(entries.map(({ hash }) => hash)).toEqual(['#/pokedex', '#/pokedex?n=301']);
  router.readFragment();
  write('m=shiny');
  vi.advanceTimersByTime(1000);
  expect(entries.map(({ hash }) => hash)).toEqual(['#/pokedex?m=shiny', '#/pokedex?n=301']);
});

test('what a page holds in its entry is written as often as a browser takes too, beside the address', async () => {
  const { router, hold } = await heldKey();
  const { history, entries } = browse(toHash('events'));
  const written = vi.spyOn(history, 'replaceState');

  // The month open on the Events page's calendar, and then a search typed before the last of them has its turn.
  router.readFragment();
  hold((month) => router.replaceHeld({ month }));
  router.replaceHeld({ month: 301 });
  router.replaceQuery('events', 'q=raid');
  expect(written.mock.calls.length).toBeLessThanOrEqual(80);
  vi.advanceTimersByTime(250);
  expect(entries).toEqual([{ hash: '#/events?q=raid', state: { month: 301 } }]);
});

test('a write still waiting as the reader goes to another address is not made over that one', async () => {
  const { router, hold } = await heldKey();
  const { location } = browse(toHash('search'));

  router.readFragment();
  hold((to) => router.replaceQuery('search', `q=A1_Rcp.${to}`));
  router.replaceQuery('search', 'q=A1_Tshiny');
  location.hash = toHash('events');
  router.readFragment();
  vi.advanceTimersByTime(1000);
  expect(location.hash).toBe('#/events');
});

test('stepping on from what a page opened leaves its entry at the last, and the one beneath as it was', async () => {
  const { router, hold } = await heldKey();
  const { history, entries } = browse(toHash('search'));
  const written = vi.spyOn(history, 'replaceState');

  router.readFragment();
  router.addOpened({ mon: '0' });
  hold((to) => router.replaceOpened({ mon: `${to}` }));
  expect(written.mock.calls.length).toBeLessThanOrEqual(80);
  vi.advanceTimersByTime(250);
  expect(entries.map(({ state }) => state)).toEqual([null, { mon: '300', opened: true }]);

  // Gone back from before the next has its turn, to an entry with the same address.
  router.replaceOpened({ mon: '301' });
  router.replaceOpened({ mon: '302' });
  history.back();
  vi.advanceTimersByTime(1000);
  expect(entries[0]).toEqual({ hash: '#/search', state: null });

  // The entry beneath can have something open too.
  router.addOpened({ group: 'Pikachu' });
  router.addOpened({ mon: '0', group: 'Pikachu' });
  hold((to) => router.replaceOpened({ mon: `${to}`, group: 'Pikachu' }));
  history.back();
  vi.advanceTimersByTime(1000);
  expect(entries[1]?.state).toEqual({ group: 'Pikachu', opened: true });
});
