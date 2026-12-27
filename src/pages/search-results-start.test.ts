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

/** How tall the card is, which is pinned to the top of the window. */
let card: number;

/** How far down the window the results start. */
let top: number;

/** Tells the page of the card's new height, as the browser does once it has laid the page out. */
let resized: () => void;

beforeEach(() => {
  card = 180;
  top = 180;
  inventoryStore.rows = ROWS;
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  vi.stubGlobal('window', {});
  vi.stubGlobal('history', { state: null, replaceState() {} });
  vi.stubGlobal('document', { querySelector: () => ({ getBoundingClientRect: () => ({ bottom: card }) }) });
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
      data: DATA,
      judge: JUDGE,
    });

  const page = drawn(results());

  for (const section of page.getElementsByTagName('section')) {
    Object.assign(section, { querySelector: () => null, getBoundingClientRect: () => ({ top }) });
  }

  // Runs the effects of the drawing before.
  render(results(), page);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('a heading in sight stays below the search as it grows, as it does once its text is pills again', () => {
  card = 360;
  resized();
  expect(top).toBe(360);

  // Opened for typing it is shorter again, with the results a little way below it, and then taller than it was.
  card = 180;
  resized();
  expect(top).toBe(360);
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
