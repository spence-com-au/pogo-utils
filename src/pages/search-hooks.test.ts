/** What the Search page has of an open export: its Pokémon with their countries, and the judge once they have them. */

import { h, render } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { loadChunk } from '../chunks.js';
import { inventoryStore } from '../inventory-store.js';
import { drawn } from '../testing/drawn.js';
import { ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { useExport } from './search-hooks.js';

vi.mock('../chunks.js', () => ({ loadChunk: vi.fn() }));
vi.mock('../core/browser/fetch.js', () => ({ gameData: () => Promise.resolve(DATA) }));

beforeEach(() => {
  vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {} });

  // As the store has them.
  inventoryStore.rows = ROWS.map((row) => ({ ...row, country: null }));
});

/** Opens the page, whose borders come as `borders` does. What it answers has the page draw itself again and ask. */
function opened(borders: Promise<unknown>) {
  let has: ReturnType<typeof useExport> | undefined;

  const Page = () => {
    has = useExport(false);

    return null;
  };

  vi.mocked(loadChunk).mockReturnValue(borders);

  const root = drawn(h(Page, {}));

  onTestFinished(() => {
    render(null, root);
    inventoryStore.rows = null;
    vi.unstubAllGlobals();
  });

  return () => {
    render(h(Page, {}), root);

    return has;
  };
}

test('nothing is judged until every Pokémon has its country, though the box has them at once', async () => {
  let land: (borders: unknown) => void = () => {};
  const page = opened(new Promise((resolve) => (land = resolve)));

  await vi.waitFor(() => expect(page()?.data).toBe(DATA));
  expect(page()).toMatchObject({ rows: inventoryStore.rows, judge: null });

  land(await import('../tools/inventory/country.mts'));

  await vi.waitFor(() => expect(page()?.judge).not.toBeNull());
  expect(page()?.rows).toEqual(ROWS);
  expect(page()?.owned.country).toContain('Spain');
});

test('an export is still searched where the borders do not load, with no countries', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const page = opened(Promise.reject(new Error('Failed to fetch')));

  await vi.waitFor(() => expect(page()?.judge).not.toBeNull());
  expect(page()?.rows).toBe(inventoryStore.rows);
  expect(error).toHaveBeenCalledExactlyOnceWith('the borders: Failed to fetch — no countries to show');
});
