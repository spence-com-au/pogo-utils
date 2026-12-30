/** The number each card in the results shows of a Pokémon, by the sort: what puts the card where it is. */

import { h } from 'preact';
import { expect, onTestFinished, test, vi } from 'vitest';

import { inventoryStore } from '../inventory-store.js';
import { sorted } from '../search/results.js';
import type { GroupField } from '../search/view.js';
import { drawn } from '../testing/drawn.js';
import { JUDGE, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { all, keys } from '../testing/search.js';
import { Results } from './search-results.js';

// They measure the page, which wants a browser.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useLayoutEffect() {} }));

/** The first card of the fixture's results in `sort`, grouped by `group`: the figures on it, and its label. */
function firstCard(sort: string, group: GroupField[] = []) {
  vi.stubGlobal('window', {});
  vi.stubGlobal('history', { state: null });
  vi.stubGlobal('document', { baseURI: 'https://example.com/' });
  onTestFinished(() => {
    inventoryStore.rows = null;
    vi.unstubAllGlobals();
  });
  inventoryStore.rows = ROWS;

  const page = drawn(
    h(Results, {
      query: '',
      tree: all(),
      filters: new Map(),
      view: { group, sort: keys(sort) },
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
  const card = page.getElementsByClassName('mon')[0];
  const figures = ['cp', 'figure'].flatMap((name) =>
    [...(card?.getElementsByClassName(name) ?? [])].map(({ textContent }) => textContent),
  );

  return { figures, label: card?.getAttribute('aria-label') ?? '' };
}

/** The Pokémon `sort` puts first. */
const [topCp, topHp, topIvs, topLevel, lowLevel] = ['cp', 'hp', 'iv', 'level', '-level'].map(
  (sort) => sorted(ROWS, keys(sort))[0] ?? ROWS[0],
);

test("a Pokémon's card shows the figure it is sorted by under its CP, and tells a screen reader both", () => {
  const cp = `CP ${topHp?.cp}`;

  expect(firstCard('hp').figures).toEqual([cp, `HP ${topHp?.hp}`]);
  expect(firstCard('hp').label).toContain(`, ${cp}, HP ${topHp?.hp}`);
  expect(firstCard('iv').figures).toEqual([`CP ${topIvs?.cp}`, expect.stringMatching(/^IVs \d+\/45$/)]);
  expect(firstCard('level').figures).toEqual([`CP ${topLevel?.cp}`, `Level ${topLevel?.level}`]);
  expect(firstCard('-level').figures).toEqual([`CP ${lowLevel?.cp}`, `Level ${lowLevel?.level}`]);
});

test("a Pokémon's card shows the first of several figures it is sorted by, and only its CP where there is none", () => {
  expect(firstCard('shiny,level,hp').figures).toEqual([
    expect.stringMatching(/^CP /),
    expect.stringMatching(/^Level /),
  ]);
  expect(firstCard('cp,hp').figures).toEqual([`CP ${topCp?.cp}`, `HP ${topCp?.hp}`]);

  for (const sort of ['recent', 'favourite', 'number', 'name', 'shiny', 'cp']) {
    expect(firstCard(sort).figures).toEqual([expect.stringMatching(/^CP /)]);
  }
});

test("a group's card shows the figure of the Pokémon that puts it where it is, whichever way the sort runs", () => {
  const species: GroupField[] = ['species'];

  expect(firstCard('cp', species).figures).toEqual([`CP ${topCp?.cp}`]);
  expect(firstCard('cp', species).label).toMatch(new RegExp(` Pokémon, CP ${topCp?.cp}$`));
  expect(firstCard('level', species).figures).toEqual([`Level ${topLevel?.level}`]);
  expect(firstCard('-level', species).figures).toEqual([`Level ${lowLevel?.level}`]);
  expect(firstCard('cp,hp', species).figures).toEqual([`CP ${topCp?.cp}`]);

  for (const sort of ['recent', 'favourite', 'number', 'name', 'shiny', 'count']) {
    expect(firstCard(sort, species)).toEqual({ figures: [], label: expect.stringMatching(/Pokémon$/) });
  }
});
