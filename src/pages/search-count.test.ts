/** The count of what a search finds, beside the box of the Search page. */

import { h } from 'preact';
import { beforeEach, expect, test, vi } from 'vitest';

import { toFragment, emptyState } from '../search/query.js';
import type { Node as Search } from '../search/tree.js';
import type { Row } from '../tools/inventory/snapshot.mts';
import { drawn } from '../testing/drawn.js';
import { JUDGE, ROWS } from '../testing/export.js';
import { all, treeOf } from '../testing/search.js';
import { installFakeStorage } from '../testing/storage.js';
import SearchPage from './search.js';

let rows: Row[] | null;

// Its own waits for the game data, and the panels below the box want more of a browser than there is here.
vi.mock('./search-hooks.js', async (original) => ({
  ...(await original<object>()),
  useExport: () => ({ rows, data: null, restoring: false, owned: {}, judge: rows && JUDGE }),
}));
vi.mock('./search-filters.js', async (original) => ({ ...(await original<object>()), FiltersPanel: () => null }));
vi.mock('./search-results.js', () => ({ Results: () => null }));

beforeEach(() => {
  installFakeStorage();
  rows = ROWS;
});

/** What the row of buttons under the box says of `search` that is not on a button, and whether it is read out. */
function counted(tree: Search) {
  const page = drawn(h(SearchPage, { query: toFragment({ ...emptyState(), tree }) }));

  return [...page.getElementsByClassName('matching')].map((count) => [
    count.textContent,
    count.getAttribute('aria-hidden') !== 'true',
  ]);
}

test('the count of what a search finds is beside the box, and read out from the results alone', () => {
  const pikachu = ROWS.filter(({ species }) => species === 'Pikachu').length;

  expect(counted(all())).toEqual([[`${ROWS.length} of ${ROWS.length} match`, false]]);
  expect(counted(treeOf('pikachu'))).toEqual([[`${pikachu} of ${ROWS.length} match`, false]]);
});

test('no count is beside the box for a search the export cannot settle, or with no export open', () => {
  expect(counted(treeOf('evolve'))).toEqual([]);

  rows = null;
  expect(counted(all())).toEqual([]);
});
