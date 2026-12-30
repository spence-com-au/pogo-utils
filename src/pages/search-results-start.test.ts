/** Where the results on Search are in the window once the card over them that holds the search has a new height. */

import { h, render } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { inventoryStore } from '../inventory-store.js';
import { drawn } from '../testing/drawn.js';
import { JUDGE, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { all } from '../testing/search.js';
import { Results } from './search-results.js';

// They measure the page, which wants a browser.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useLayoutEffect() {} }));

/** How far down the window the card is, which is 0 once it is pinned there. */
let above: number;

/** How tall the card is. */
let card: number;

/** How far down the window the results start. */
let top: number;

/** Tells the page of the card's new height, as the browser does once it has laid the page out. */
let resized: () => void;

beforeEach(() => {
  above = 120;
  card = 180;
  top = 300;
  inventoryStore.rows = ROWS;
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  vi.stubGlobal('window', {});
  vi.stubGlobal('history', { state: null, replaceState() {} });
  vi.stubGlobal('document', {
    querySelector: () => ({ getBoundingClientRect: () => ({ bottom: above + card, height: card }) }),
  });
  vi.stubGlobal('getComputedStyle', () => ({ position: 'sticky', rowGap: '0' }));
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('scrollBy', (by: { top: number }) => {
    top -= by.top;
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback;
      }

      observe() {}
    },
  );

  const results = () =>
    h(Results, {
      query: '',
      tree: all(),
      filters: new Map(),
      view: { group: [], sort: [] },
      onGroup() {},
      onSort() {},
      folded: true,
      onFold() {},
      local: false,
      canCopy: true,
      onPast() {},
      rows: ROWS,
      data: DATA,
      judge: JUDGE,
    });

  const page = drawn(results());

  for (const section of page.getElementsByTagName('section')) {
    Object.assign(section, { querySelector: () => null, getBoundingClientRect: () => ({ top }) });
  }

  // Runs the effects of the drawing before, and the browser tells of the height the card starts with.
  render(results(), page);
  resized();

  // The page scrolled to the start of the results, which pins the card at the height it has.
  above = 0;
  top = 180;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('a heading in sight stays so as the search grows for the first time since it was pinned', () => {
  card = 360;
  resized();
  expect(top).toBe(360);
});

test('a heading in sight a little way below the search stays so as it grows, as when its text is pills again', () => {
  card = 100;
  resized();
  expect(top).toBe(180);
  card = 400;
  resized();
  expect(top).toBe(400);
});

test('results scrolled on from their start stay where they are as the search over them grows', () => {
  top = -400;
  card = 360;
  resized();
  expect(top).toBe(-400);
});
