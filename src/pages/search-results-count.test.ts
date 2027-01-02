/**
 * What the heading over the results on Search counts, how old or from which phone it says the count is, and that it is
 * read out whole.
 */

import { h } from 'preact';
import { expect, onTestFinished, test, vi } from 'vitest';

import { inventoryStore } from '../inventory-store.js';
import type { Node } from '../search/tree.js';
import type { GroupField } from '../search/view.js';
import { drawn } from '../testing/drawn.js';
import { JUDGE, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { all, treeOf } from '../testing/search.js';
import { Results } from './search-results.js';

// They measure the page, which wants a browser.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useLayoutEffect() {} }));

/** The heading over what `tree` finds in the fixture, the results in groups by `group`, at `now`. */
function drawnHeading(now: string, group: GroupField[] = [], tree: Node = all()) {
  vi.setSystemTime(now);
  vi.stubGlobal('window', {});
  vi.stubGlobal('history', { state: null });
  onTestFinished(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const results = h(Results, {
    query: '',
    tree,
    filters: new Map(),
    view: { group, sort: [] },
    folded: true,
    onFold() {},
    local: false,
    canCopy: true,
    onOpened() {},
    onPast() {},
    rows: ROWS,
    data: DATA,
    judge: JUDGE,
  });

  return drawn(results).getElementsByTagName('h2')[0];
}

const heading = (...of: Parameters<typeof drawnHeading>) => drawnHeading(...of)?.textContent;

test('the count says how many days ago it is from once that is more than one', () => {
  inventoryStore.rows = ROWS;
  inventoryStore.exportedOn = new Date(2026, 11, 24);

  const count = `${ROWS.length} of ${ROWS.length} match`;

  expect(heading('2026-12-24T21:00:00')).toBe(count);

  // It may have been written an hour before.
  expect(heading('2026-12-25T23:59:00')).toBe(count);
  expect(heading('2026-12-26T00:00:00')).toBe(`${count} (as of 2 days ago)`);
  expect(heading('2027-12-24T12:00:00', ['lucky'])).toBe(`${count} (as of 365 days ago) · 2 groups`);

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

test('the heading is read out whole as part of it changes, for a search that cannot be checked as well', () => {
  inventoryStore.rows = ROWS;

  for (const tree of [all(), treeOf('evolve')]) {
    const one = drawnHeading('2026-12-24T21:00:00', [], tree);

    expect(one?.getAttribute('aria-live')).toBe('polite');
    expect(one?.getAttribute('aria-atomic')).toBe('true');
  }
});
