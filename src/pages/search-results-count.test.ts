/** What the heading over the results on Search counts, and which day or phone it says the count is from. */

import { h } from 'preact';
import { expect, onTestFinished, test, vi } from 'vitest';

import { inventoryStore } from '../inventory-store.js';
import type { GroupField } from '../search/view.js';
import { drawn } from '../testing/drawn.js';
import { JUDGE, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { all } from '../testing/search.js';
import { Results } from './search-results.js';

// They measure the page, which wants a browser.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useLayoutEffect() {} }));

/** The heading over every Pokémon in the fixture, the results in groups by `group`, at `now`. */
function heading(now: string, group: GroupField[] = []) {
  vi.setSystemTime(now);
  vi.stubGlobal('window', {});
  vi.stubGlobal('history', { state: null });
  onTestFinished(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const results = h(Results, {
    query: '',
    tree: all(),
    filters: new Map(),
    view: { group, sort: [] },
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

  return drawn(results).getElementsByTagName('h2')[0]?.textContent;
}

test('the count says which day it is from once the export is over a day old', () => {
  inventoryStore.rows = ROWS;
  inventoryStore.exportedOn = new Date(2026, 11, 24);

  const count = `${ROWS.length} of ${ROWS.length} match`;

  expect(heading('2026-12-24T21:00:00')).toBe(count);

  // It may have been written an hour before.
  expect(heading('2026-12-25T23:59:00')).toBe(count);
  expect(heading('2026-12-26T00:00:00')).toMatch(new RegExp(`^${count}, as of (24 Dec|Dec 24)$`));
  expect(heading('2027-12-24T12:00:00', ['lucky'])).toMatch(/ match, as of .* 2026 · 2 groups$/);

  // An older export does not say when it was written.
  inventoryStore.exportedOn = null;
  expect(heading('2027-12-24T12:00:00')).toBe(count);
});

test('the count says that it is of the demo phone’s Pokémon', () => {
  const madeUp = vi.spyOn(inventoryStore, 'madeUp', 'get').mockReturnValue(true);

  onTestFinished(() => madeUp.mockRestore());
  inventoryStore.rows = ROWS;
  expect(heading('2026-12-24T21:00:00')).toBe(`${ROWS.length} of ${ROWS.length} match, from the demo`);
});
