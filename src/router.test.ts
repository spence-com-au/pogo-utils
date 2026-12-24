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
  arrive,
  fromHash,
  isPage,
  pageOf,
  readFragment,
  replaceQuery,
  toHash,
  type Page,
} from './router.js';

afterEach(() => {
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

test('an arrival at the route the page was handed or at its bare fragment is a new visit, and no other is', () => {
  // The Pokédex opened from its tab and `pika` typed into it: the address reads `?q=pika` by `replaceQuery`, the shell
  // still holds `''`, and clicking the tab again changes the hash back to a route equal to the one held. Without the
  // count the page is handed the same `query`, keeps its filter and leaves the address disagreeing with the screen.
  const opened = { page: 'pokedex' as const, query: '', visit: 0 };

  expect(arrive(opened, toHash('pokedex'))).toEqual({ page: 'pokedex', query: '', visit: 1 });

  // A different query reaches the page as a new prop, and a different page as a new key, so neither needs the count.
  expect(arrive(opened, toHash('pokedex', 'q=char'))).toEqual({ page: 'pokedex', query: 'q=char', visit: 0 });
  expect(arrive(opened, toHash('map'))).toEqual({ page: 'map', query: '', visit: 0 });

  // The Events page opened by a link to an event, which has typed the event's name into its search box. The tab's bare
  // fragment does not tell the page to take the name out again, where a link to a second event replaces it.
  const linked = { page: 'events' as const, query: 'event=x', visit: 0 };

  expect(arrive(linked, toHash('events'))).toEqual({ page: 'events', query: '', visit: 1 });
  expect(arrive(linked, toHash('events', 'event=y'))).toEqual({ page: 'events', query: 'event=y', visit: 0 });
  expect(arrive(linked, toHash('map'))).toEqual({ page: 'map', query: '', visit: 0 });

  // Back from it to a search, which says nothing of what else the link did, such as show an ended event.
  const searched = arrive(linked, toHash('events', 'q=raid'));

  expect(searched).toEqual({ page: 'events', query: 'q=raid', visit: 1 });
  expect(arrive(searched, toHash('events', 'event=x'))).toEqual({ page: 'events', query: 'event=x', visit: 1 });
});

test('a page writes its state over its own fragment, and never over one the shell has not read yet', () => {
  // The browser changes the address a moment before the shell hears of it, and a page can write in between.
  const location = { hash: toHash('pokedex') };

  vi.stubGlobal('location', location);
  vi.stubGlobal('history', { replaceState: (_state: null, _title: string, url: string) => (location.hash = url) });
  readFragment();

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

test('a page writing its query leaves what its history entry holds alone', () => {
  const replaceState = vi.fn();

  // The month open on the Events page's calendar.
  vi.stubGlobal('location', { hash: toHash('events') });
  vi.stubGlobal('history', { state: 24_321, replaceState });
  readFragment();

  replaceQuery('events', 'q=raid');
  expect(replaceState).toHaveBeenCalledExactlyOnceWith(24_321, '', '#/events?q=raid');
});
