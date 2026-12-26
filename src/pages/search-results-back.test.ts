/** What Back and the page's own buttons shut of the results on Search, and the history entry each has. */

import { h, render } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { inventoryStore } from '../inventory-store.js';
import { drawn, send } from '../testing/drawn.js';
import { JUDGE, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { all } from '../testing/search.js';
import { Results } from './search-results.js';

// They measure the page, which wants a browser.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useLayoutEffect() {} }));

/** The states of the history's entries, and which of them the reader is at. */
let entries: unknown[];
let at: number;
let page: Element;

const results = () =>
  h(Results, {
    query: 'g=species',
    tree: all(),
    filters: new Map(),
    view: { group: ['species'], sort: [] },
    onGroup() {},
    onSort() {},
    folded: false,
    onFold() {},
    local: false,
    canCopy: true,
    onPast() {},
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
  location.hash = '#/search?g=species';
  redraw();
}

beforeEach(() => {
  const browser = new EventTarget();

  entries = [null];
  at = 0;
  inventoryStore.rows = ROWS;
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', { activeElement: null, querySelector: () => null });
  vi.stubGlobal('addEventListener', browser.addEventListener.bind(browser));
  vi.stubGlobal('removeEventListener', browser.removeEventListener.bind(browser));
  vi.stubGlobal('history', {
    get state() {
      return entries[at];
    },
    pushState(state: unknown) {
      at += 1;
      entries.splice(at, Infinity, state);
    },
    replaceState(state: unknown) {
      entries[at] = state;
    },
    back() {
      at -= 1;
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

test('Back from another page returns to the open group', () => {
  choose('2Pikachu');
  open();
  expect(shown()).toEqual(['2 Pokémon', false]);
  expect(at).toBe(1);
});
