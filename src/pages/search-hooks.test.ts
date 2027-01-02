/**
 * What the Search page has of an open export: its Pokémon with their countries, the judge once they have them, and
 * another judge once that one is an hour old. And what Organise has of it, which wants no countries.
 */

import { h, render } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { loadChunk } from '../chunks.js';
import { inventoryStore } from '../inventory-store.js';
import { drawn } from '../testing/drawn.js';
import { NOW, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { treeOf } from '../testing/search.js';
import type { Row } from '../inventory/snapshot.mts';
import { useExport } from './search-hooks.js';

vi.mock('../chunks.js', () => ({ loadChunk: vi.fn() }));
vi.mock('../core/browser/fetch.js', () => ({ gameData: () => Promise.resolve(DATA) }));

beforeEach(() => {
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));

  // As the store has them.
  inventoryStore.rows = ROWS.map((row) => ({ ...row, country: null }));
});

/** Opens the page, whose borders come as `borders` does. What it answers has the page draw itself again and ask. */
function opened(borders: Promise<unknown>, countries = true) {
  let has: ReturnType<typeof useExport> | undefined;

  const Page = () => {
    has = useExport({ editing: false, countries });

    return null;
  };

  vi.mocked(loadChunk).mockReset().mockReturnValue(borders);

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

  land(await import('../inventory/country.mts'));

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

test('a page that wants no countries has a judge as the game data comes, and loads no borders', async () => {
  const page = opened(new Promise(() => {}), false);

  await vi.waitFor(() => expect(page()?.judge).not.toBeNull());
  expect(page()?.rows).toBe(inventoryStore.rows);
  expect(loadChunk).not.toHaveBeenCalled();
});

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/** Takes the page out of view or brings it back, as the browser tells it. */
function see(hidden: boolean) {
  Object.assign(document, { hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}

/** The page on a clock the test moves on, and the judge it has now. Its first is made as the clock starts. */
async function leftOpen() {
  vi.useFakeTimers({ now: NOW });
  onTestFinished(() => {
    vi.useRealTimers();
  });

  const page = opened(Promise.resolve({ placed: (rows: readonly Row[]) => rows }));

  // Drawn again, so its effects ask for the game data and the borders, which only have to land.
  page();
  await vi.advanceTimersByTimeAsync(0);

  const judge = () => page()?.judge;

  expect(judge()).toBeTypeOf('function');

  return { page, judge };
}

test('a page left open has another judge once its last is an hour old, and no sooner', async () => {
  const { judge } = await leftOpen();
  const first = judge();
  const row = { ...(ROWS[0] as Row), caught: NOW - 23.5 * HOUR };

  expect(first?.(treeOf('age0'), row)).toBe('yes');

  // Brought back into view just short of it.
  vi.advanceTimersByTime(HOUR - 1);
  see(false);
  expect(judge()).toBe(first);

  vi.advanceTimersByTime(1);
  expect(judge()).not.toBe(first);
  expect(judge()?.(treeOf('age0'), row)).toBe('no');
});

test('a page out of view keeps its judge, and has another as it comes back once an hour has gone by', async () => {
  const { judge } = await leftOpen();
  const first = judge();

  see(true);
  vi.advanceTimersByTime(90 * MINUTE);
  expect(judge()).toBe(first);

  see(false);

  const second = judge();

  expect(second).not.toBe(first);

  // The timer goes off two hours in, when this one is half an hour old.
  vi.advanceTimersByTime(30 * MINUTE);
  expect(judge()).toBe(second);

  // Out of view again once it is over an hour old, and before the timer next goes off.
  vi.advanceTimersByTime(35 * MINUTE);
  see(true);
  expect(judge()).toBe(second);
});

/** Has the fixture's Venusaur, whose CP is 3100, a Mega Venusaur of CP 3139 until `until`. */
function evolved(until: number) {
  inventoryStore.rows = ROWS.map((row) =>
    row.dex === 3 ? { ...row, tempEvolution: { kind: 1, until, cp: 3139 } } : row,
  );
}

test('a Pokémon has the CP a search finds it by: its Mega’s until another judge is made once that ends', async () => {
  evolved(NOW + 90 * MINUTE);

  const { page } = await leftOpen();

  /** Its CP, and the first of the two that finds it. */
  const venusaur = () => {
    const { rows, judge } = page() ?? {};
    const row = rows?.find(({ dex }) => dex === 3) as Row;

    return [row.cp, ['cp3100', 'cp3139'].find((typed) => judge?.(treeOf(typed), row) === 'yes')];
  };

  expect(venusaur()).toEqual([3139, 'cp3139']);

  vi.advanceTimersByTime(HOUR);
  expect(venusaur()).toEqual([3139, 'cp3139']);

  vi.advanceTimersByTime(HOUR);
  expect(venusaur()).toEqual([3100, 'cp3100']);

  // The store's own, which what is ticked off in Organise goes by, was never another.
  expect(inventoryStore.rows?.find(({ dex }) => dex === 3)?.cp).toBe(3100);
});

test('the Pokémon stay the same from one visit to the next while a Mega Evolution lasts', async () => {
  evolved(Date.now() + HOUR);

  const visit = async () => {
    const page = opened(new Promise(() => {}), false);

    await vi.waitFor(() => expect(page()?.judge).not.toBeNull());

    return page()?.rows;
  };

  const first = await visit();

  expect(first?.find(({ dex }) => dex === 3)?.cp).toBe(3139);
  expect(await visit()).toBe(first);
});
