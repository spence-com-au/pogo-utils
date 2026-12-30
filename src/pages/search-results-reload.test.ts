/** The results on Search as a reload draws them, which has the page's history entry alone to go by. */

import { h } from 'preact';
import { expect, onTestFinished, test, vi } from 'vitest';

import { inventoryStore } from '../inventory-store.js';
import { drawn } from '../testing/drawn.js';
import { JUDGE, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { all } from '../testing/search.js';
import { Results } from './search-results.js';

// They measure the page, which wants a browser.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useLayoutEffect() {} }));

/** The results grouped by species, reloaded at a history entry that holds `state`. */
function reloaded(state: object | null) {
  vi.stubGlobal('window', {});
  vi.stubGlobal('history', { state });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  inventoryStore.rows = ROWS;

  return drawn(
    h(Results, {
      query: '',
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
      rows: ROWS,
      data: DATA,
      judge: JUDGE,
    }),
  );
}

const headings = (page: Element) => [...page.getElementsByTagName('h2')].map(({ textContent }) => textContent);

test("a Pokémon's details come back with the group they were opened in, whose Pokémon the arrows step through", () => {
  const pikachu = ROWS.find(({ species }) => species === 'Pikachu');
  const page = reloaded({ mon: pikachu?.id, group: { key: 'Pikachu', top: 0 }, opened: true });

  expect(headings(page)[0]).toBe('Pikachu · 2 Pokémon');
  expect([...page.getElementsByTagName('p')].map(({ textContent }) => textContent)).toContain('2 of 2');

  // With no details open, the groups are on show.
  expect(headings(reloaded(null))[0]).toMatch(/ groups$/);
});
