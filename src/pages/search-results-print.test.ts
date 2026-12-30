/** What is on paper of the results on Search, whose grid otherwise holds the cards near the window alone. */

import { h, options } from 'preact';
import type { useLayoutEffect } from 'preact/hooks';
import { expect, onTestFinished, test, vi } from 'vitest';

import { inventoryStore } from '../inventory-store.js';
import { judging } from '../search/judge.js';
import { drawn } from '../testing/drawn.js';
import { NOW, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { all } from '../testing/search.js';
import { Results } from './search-results.js';

// The rest of them measure the page, which wants a browser. The one that listens for the printing runs once.
vi.mock('preact/hooks', async (original) => {
  const hooks = await original<{ useLayoutEffect: typeof useLayoutEffect }>();

  return {
    ...hooks,
    useLayoutEffect(effect: () => void, inputs?: unknown[]) {
      if (inputs?.length === 0) {
        hooks.useLayoutEffect(effect, inputs);
      }
    },
  };
});

test('every Pokémon found is drawn by the time the browser lays out the paper, and only until it is printed', () => {
  const browser = new EventTarget();

  vi.stubGlobal('addEventListener', browser.addEventListener.bind(browser));
  vi.stubGlobal('window', {});
  vi.stubGlobal('history', { state: null });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });

  const rows = Array.from({ length: 100 }, (_, index) => ({ ...ROWS[0], index }) as (typeof ROWS)[number]);

  inventoryStore.rows = rows;

  const page = drawn(
    h(Results, {
      query: '',
      tree: all(),
      filters: new Map(),
      view: { group: [], sort: [] },
      onGroup() {},
      onSort() {},
      folded: false,
      onFold() {},
      local: false,
      canCopy: true,
      onPast() {},
      rows,
      data: DATA,
      judge: judging({ rows, data: DATA, now: NOW }),
    }),
  );

  const [grid] = [...page.getElementsByTagName('ul')].filter((list) => list.getAttribute('class') === 'mons');
  const cards = () => grid?.getElementsByTagName('li').length;
  const near = cards();

  Object.assign(grid as Element, { querySelector: () => null });
  expect(near).toBeLessThan(100);

  // The page's other changes wait to be drawn, and this one does not.
  browser.dispatchEvent(new Event('beforeprint'));
  expect(cards()).toBe(100);

  options.debounceRendering = (draw) => draw();
  browser.dispatchEvent(new Event('afterprint'));
  expect(cards()).toBe(near);
});
