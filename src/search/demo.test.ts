/**
 * The demo phone's Pokémon, `DEMO_STATS`, held to what they are there for: giving a reader without an account to show,
 * and a pull request's screenshots, something for each search the page offers to find. The rest of the Search tests ask
 * of the export the converter is tested on, `testing/export.ts`, which is chosen for its odd fields instead.
 */

import { ATOMS } from './atoms.js';
import { judging } from './judge.js';
import { builtInTree } from './references.js';
import { isUnknown, shownName } from './results.js';
import { BUILT_IN_FILTERS, CATEGORIES, RANGES } from './terms.js';
import type { Node } from './tree.js';
import { heldAs, offers, roomBeside } from './send.js';
import { DEMO_STATS } from '../generated.js';
import { NOW } from '../testing/export.js';
import { fixture } from '../testing/fixture.mts';
import { DATA } from '../testing/game-master.mts';
import { treeOf, yes } from '../testing/search.js';
import { expanded } from '../testing/with-built-ins.js';
import { placed } from '../tools/inventory/country.mts';
import { gameFavouritesOf, parseSnapshot, rowsOf } from '../tools/inventory/snapshot.mts';
import { expect, test } from 'vitest';

const EXPORT = parseSnapshot(new TextDecoder().decode(fixture(new URL(`../../${DEMO_STATS}`, import.meta.url))));
const ROWS = placed(rowsOf(EXPORT, DATA));
const judge = judging({ rows: ROWS, data: DATA, now: NOW });

/** The most values a range has for each to want a Pokémon of its own: the appraisal bars and Max levels, not CP. */
const FEW = 4;

/** Every search the page offers and can answer, by what a failure calls it. */
const OFFERED: readonly (readonly [name: string, search: Node])[] = [
  ...CATEGORIES.flatMap(({ terms }) => terms)
    .filter(({ leftToGame }) => leftToGame === undefined)
    .map(({ id }) => [id, yes(id)] as const),
  ...RANGES.filter(({ max, leftToGame }) => max <= FEW && leftToGame === undefined).flatMap(({ id, min = 0, max }) =>
    Array.from({ length: max - min + 1 }, (_, index) => min + index).map(
      (value) => [`${id} ${value}`, { kind: 'range', id, from: value, to: value, negated: false }] as const,
    ),
  ),
  ...[...ATOMS.values()].map(({ example }) => [example, expanded(treeOf(example))] as const),
  ...BUILT_IN_FILTERS.map((filter) => [filter.label, builtInTree(filter)] as const),
];

test('every search the page offers and can answer finds one of them', () => {
  const missed = OFFERED.filter(([, search]) => !ROWS.some((row) => judge(search, row) === 'yes'));

  // Nothing is weak to Normal.
  expect(missed.map(([name]) => name)).toEqual(['weaknormal']);
});

test('the game data knows all of every one, so none looks broken to a reader trying the site', () => {
  expect(ROWS.filter(isUnknown).map((row) => shownName(row))).toEqual([]);
});

test('the power-ups of every one neither traded nor purified are the half levels it has gained', () => {
  // With nothing added to its multiplier, each is at the level it was caught at.
  const pokemons = EXPORT.pokemons.map((mon) => ({ ...mon, additionalCpMultiplier: 0, preBoostedCp: 0 }));
  const caughtAt = new Map(rowsOf({ ...EXPORT, pokemons }, DATA).map(({ id, level }) => [id, level]));

  const wrong = ROWS.filter(
    ({ id, tradedAt, purified, powerUps, unboostedLevel }) =>
      tradedAt === null && !purified && powerUps !== (unboostedLevel - (caughtAt.get(id) ?? 0)) * 2,
  );

  expect(wrong.map(({ id }) => id)).toEqual([]);
});

test('its game has one of the filters Send to phone offers, another search under the name of a second, and room', () => {
  const held = gameFavouritesOf(EXPORT) ?? [];

  expect(heldAs(offers([], []), held)).toEqual(
    new Map([
      ['builtin:apex', 'search'],
      ['builtin:nundo', 'name'],
    ]),
  );
  expect(roomBeside(held.length)).toBe(4);
});
