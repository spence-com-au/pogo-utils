/**
 * The search the game can read that stands in for one it cannot, over the made-up export: what it finds is read back
 * from the string as the game would be handed it, so a stand-in that only agrees with itself fails here.
 */

import { JUDGE as judge, NOW, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { treeOf } from '../testing/search.js';
import type { Row } from '../tools/inventory/snapshot.mts';
import { judging } from './judge.js';
import { resultsOf } from './results.js';
import { standIn } from './stand-in.js';
import { expect, test } from 'vitest';

/** The Pokémon a typed search finds, failing loudly where it leaves any unsure. */
function found(query: string, rows: readonly Row[] = ROWS, by = judge) {
  const results = resultsOf(treeOf(query), rows, by);

  if (!('matches' in results)) {
    throw new Error(`\`${query}\` leaves ${results.unchecked.join(', ')} unsure`);
  }

  return results.matches;
}

/** A value the test has made sure of, failing loudly where it has not. */
function only<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error('the fixture has nothing to test this on');
  }

  return value;
}

/** The stand-in for a typed search, as Copy writes it. */
const written = (query: string, rows: readonly Row[] = ROWS, by = judge) =>
  standIn(rows, found(query, rows, by), by)?.query ?? null;

test('a costume the game cannot name is the species and `costume`', () => {
  expect(written('costume(gofest)')).toBe('25&costume');
});

test('Pokémon of two species are found by a clause naming both', () => {
  expect(written('costume(gofest),costume(halloween)')).toBe('costume&25,854');
});

test('the species is reached for before anything that only happens to tell them apart', () => {
  // A 1 ★ search finds the costumed Pikachu alone in one term, but says nothing of what was asked.
  expect(found('1*').map(({ index }) => index)).toEqual(found('costume(gofest)').map(({ index }) => index));
  expect(written('costume(november)')).toBe('700');
});

test('CP, HP and age are taken only where nothing that lasts will do', () => {
  // Two costumed Pikachu, told apart by nothing but their CP.
  const [pikachu] = found('costume(gofest)').map((row) => ({ ...row, index: ROWS.length }));
  const twin = only(pikachu);
  const rows = [...ROWS, { ...twin, cp: twin.cp + 40 }];
  const by = judging({ rows, data: DATA, now: NOW });
  expect(written(`cp${twin.cp}`, rows, by)).toBe(`25&cp${twin.cp}`);
});

test('what a stand-in finds, read back as the game reads it, is what the search found', () => {
  const searches = [
    'costume(gofest)',
    'costume(halloween)',
    'costume(gofest),costume(november)',
    'attack(14)',
    'attack(13)',
    'defense(15)',
    'iv(40-44)',
    'caught(2026)',
    'tag(keep),costume(gofest)',
  ];

  for (const search of searches) {
    const wanted = found(search);
    const query = only(standIn(ROWS, wanted, judge)?.query);

    expect(found(query), `${search} as ${query}`).toEqual(wanted);
  }
});

test('nothing stands in for no Pokémon or for every one', () => {
  expect(standIn(ROWS, [], judge)).toBeNull();
  expect(standIn(ROWS, ROWS, judge)).toBeNull();
});

test('nothing stands in where the export cannot tell a Pokémon left out from one wanted', () => {
  const first = only(ROWS[0]);
  const rows = [...ROWS, { ...first, index: ROWS.length }];
  const by = judging({ rows, data: DATA, now: NOW });

  expect(standIn(rows, [first], by)).toBeNull();
});

test('the judge gives a range its one value only where the export settles it', () => {
  const row = only(ROWS.find(({ bestBuddy }) => !bestBuddy));

  expect(judge.exactly('cp', row)).toBe(row.cp);
  expect(judge.exactly('buddylevel', row)).toBeNull();
  expect(judge.exactly('megalevel', row)).toBeNull();
  expect(judge.exactly('distance', row)).toBeNull();
});
