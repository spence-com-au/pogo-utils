/**
 * What Back and the page's own buttons shut of the results on Search, and the history entry each has. And what an open
 * group is sorted by and has copied for it.
 */

import { h, render } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { inventoryStore } from '../inventory-store.js';
import type { Node } from '../search/tree.js';
import type { SortKey } from '../search/view.js';
import { drawn, send } from '../testing/drawn.js';
import { JUDGE, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { all, keys, treeOf } from '../testing/search.js';
import { Results } from './search-results.js';

// They measure the page, which wants a browser.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useLayoutEffect() {} }));

/** The history's entries, and which of them the reader is at. */
let entries: { state: unknown; hash: string }[];
let at: number;
let page: Element;
let query: string;
let tree: Node;
let sort: readonly SortKey[];

const results = () =>
  h(Results, {
    query,
    tree,
    filters: new Map(),
    view: { group: ['species'], sort },
    onGroup() {},
    onSort(change) {
      sort = change(sort);
    },
    folded: false,
    onFold() {},
    local: false,
    canCopy: true,
    onPast() {},
    rows: ROWS,
    data: DATA,
    judge: JUDGE,
  });

/** Draws the page again, which runs the effects of the drawing before. */
function redraw() {
  for (const element of page.getElementsByTagName('*')) {
    Object.assign(element, { querySelector: () => null, closest: () => null, showModal() {}, close() {} });
  }

  render(results(), page);
}

/** Opens the page at the entry the reader is at, in a document loaded at `since`. */
function open(since = 0) {
  vi.stubGlobal('performance', { now: () => 0, timeOrigin: since });
  page = drawn(results());
  location.hash = `#/search?${query}`;
  redraw();
}

beforeEach(() => {
  const browser = new EventTarget();

  query = 'g=species';
  tree = all();
  sort = [];
  entries = [{ state: null, hash: `#/search?${query}` }];
  at = 0;
  inventoryStore.rows = ROWS;
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', { activeElement: null, querySelector: () => null });
  vi.stubGlobal('addEventListener', browser.addEventListener.bind(browser));
  vi.stubGlobal('removeEventListener', browser.removeEventListener.bind(browser));
  vi.stubGlobal('history', {
    get state() {
      return entries[at]?.state;
    },
    pushState(state: unknown, _: string, hash = location.hash) {
      at += 1;
      entries.splice(at, Infinity, { state, hash });
      location.hash = hash;
    },
    replaceState(state: unknown) {
      entries[at] = { state, hash: location.hash };
    },
    back() {
      at -= 1;
      location.hash = entries[at]?.hash ?? '';
      browser.dispatchEvent(new Event('popstate'));
    },
  });
  open();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** What the heading counts, and whether a Pokémon's details are open. */
const shown = () => [
  page.getElementsByTagName('h2')[0]?.textContent.replace(/^.* · /, ''),
  page.getElementsByTagName('dl').length > 0,
];

/** Presses the card or button whose words start with `words`. */
function choose(words: string) {
  const button = [...page.getElementsByTagName('button')].find(({ textContent }) => textContent.startsWith(words));

  send(button as Element, {
    type: 'click',
    detail: 1,
    currentTarget: { getBoundingClientRect: () => ({ top: 0 }) },
  });
  redraw();
}

function back() {
  history.back();
  query = location.hash.slice('#/search?'.length);
  redraw();
}

/** Puts another search in place of the one there, as Clear does. It finds the same here, whatever it says. */
function replace(search: string) {
  query = search;
  history.pushState(null, '', `#/search?${query}`);
  redraw();
  redraw();
}

test('Back closes the details, and then the group', () => {
  expect(shown()).toEqual(['11 groups', false]);
  choose('2Pikachu');
  expect(shown()).toEqual(['2 Pokémon', false]);
  choose('CP 7');
  expect(shown()).toEqual(['2 Pokémon', true]);
  back();
  expect(shown()).toEqual(['2 Pokémon', false]);
  back();
  expect(shown()).toEqual(['11 groups', false]);
  expect(at).toBe(0);
});

/** The keys the sort shows, each with its arrow or its word. */
const pills = () =>
  [...page.getElementsByTagName('button')]
    .filter((one) => one.getAttribute('class') === 'turn')
    .map(({ textContent }) => textContent);

/** What the card of the first group, or of the first Pokémon of an open one, says. */
const first = () => page.getElementsByTagName('li')[0]?.textContent;

test('an open group leaves Count out of its sort, and a press there leaves the biggest group first', () => {
  sort = keys('count');
  open();
  expect(pills()).toEqual(['Count ↓']);
  expect(first()).toBe('2Pikachu');

  choose('2Pikachu');
  expect(pills()).toEqual(['Recent: newest']);
  choose('Recent');
  expect(pills()).toEqual(['Recent: oldest']);
  expect(sort).toEqual(keys('count,-recent'));

  back();
  expect(pills()).toEqual(['Count ↓', 'Recent: oldest']);
  expect(first()).toBe('2Pikachu');
});

test('an open group sorts by what its Pokémon differ by, and a press there leaves the groups in Pokédex order', () => {
  const offered = () =>
    [...(page.getElementsByTagName('fieldset')[1]?.getElementsByTagName('button') ?? [])].map(
      ({ textContent }) => textContent,
    );

  sort = keys('-number,shiny');
  open();
  expect(pills()).toEqual(['Pokédex ↓', 'Shiny ↓']);
  expect(offered()).toEqual(['Recent', 'Favourite', 'HP', 'CP', 'Name', 'IVs', 'Level', 'Count']);

  const groups = first();

  // Two Pikachu of one level, neither of them shiny nor with a nickname.
  choose('2Pikachu');
  expect(pills()).toEqual(['Recent: newest']);
  expect(offered()).toEqual(['Favourite', 'HP', 'CP', 'IVs']);

  const newest = first();

  choose('Recent');
  expect(pills()).toEqual(['Recent: oldest']);
  expect(first()).not.toBe(newest);

  back();
  expect(pills()).toEqual(['Pokédex ↓', 'Shiny ↓', 'Recent: oldest']);
  expect(first()).toBe(groups);

  // One Pokémon has no order to be in.
  choose('1Charmander');
  expect(pills()).toEqual([]);
  expect(offered()).toEqual([]);
});

test('Copy a search for these keeps the search the open group is in', async () => {
  const writeText = vi.fn(async () => {});

  vi.stubGlobal('window', { isSecureContext: true });
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  tree = treeOf('!shiny & !favorite & !costume & !#');
  open();
  choose('1Charmander');
  choose('Copy a search for these');
  await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('4&!shiny&!favorite&!costume&!#'));
});

test('a search put in place of another keeps the group open for Back from the details, and Back from it undoes it', () => {
  choose('2Pikachu');
  replace('q=A1_Npikachu&g=species');
  expect(shown()).toEqual(['2 Pokémon', false]);
  choose('CP 7');
  expect(shown()).toEqual(['2 Pokémon', true]);
  back();
  expect(shown()).toEqual(['2 Pokémon', false]);
  back();
  expect(shown()).toEqual(['2 Pokémon', false]);
  expect(query).toBe('g=species');
  back();
  expect(shown()).toEqual(['11 groups', false]);
  expect(at).toBe(0);
});

test('← All groups after a search put in place of another leaves that search', () => {
  choose('2Pikachu');
  replace('q=A1_Npikachu&g=species');
  choose('← All groups');
  expect(shown()).toEqual(['11 groups', false]);
  expect(entries[at]).toEqual({ state: null, hash: '#/search?q=A1_Npikachu&g=species' });
});

test('← All groups and a reload take the entry of the group off', () => {
  choose('2Pikachu');
  expect(at).toBe(1);
  choose('← All groups');
  expect(shown()).toEqual(['11 groups', false]);
  expect(at).toBe(0);

  choose('2Pikachu');
  expect(at).toBe(1);
  open(1);
  expect(shown()).toEqual(['11 groups', false]);
  expect(at).toBe(0);
});

test('← All groups is in one row with Copy a search for these', () => {
  choose('2Pikachu');

  const [leave, copy] = ['← All groups', 'Copy a search for these'].map((words) =>
    [...page.getElementsByTagName('button')].find(({ textContent }) => textContent === words),
  );

  expect(copy).toBeDefined();
  expect(copy?.parentNode).toBe(leave?.parentNode);
});

test('Back from another page returns to the open group', () => {
  choose('2Pikachu');
  open();
  expect(shown()).toEqual(['2 Pokémon', false]);
  expect(at).toBe(1);
});

test('a reload with the details open keeps the group behind them, for Back to close one at a time', () => {
  choose('2Pikachu');
  choose('CP 7');
  open(1);
  expect(shown()).toEqual(['2 Pokémon', true]);
  back();
  expect(shown()).toEqual(['2 Pokémon', false]);
  back();
  expect(shown()).toEqual(['11 groups', false]);
  expect(at).toBe(0);
});
