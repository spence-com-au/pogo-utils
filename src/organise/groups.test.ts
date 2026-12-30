/** The groups a plan is worked through by: their order, and that there is none with nothing to do. */

import { expect, test } from 'vitest';

import type { Plan } from './default-strategy.js';
import { sectionsOf, transferOf } from './groups.js';
import { ROWS } from '../testing/export.js';

const [ONE, TWO] = [ROWS.slice(0, 1), ROWS.slice(1, 2)];

const NOTHING: Plan = {
  create: [],
  remove: [],
  add: [],
  favourite: [],
  unfavourite: [],
  name: [],
  sparePerfect: [],
  unvalued: [],
  tooNew: [],
  transfer: [],
  unknown: [],
};

test('the groups come in the order they are worked through, each with a key of its own', () => {
  const sections = sectionsOf({
    ...NOTHING,
    remove: [{ tag: 'Hundo', rows: ONE }],
    add: [
      { tag: 'Hundo', rows: TWO },
      { tag: 'Shadow', rows: ONE },
    ],
    favourite: ONE,
    unfavourite: TWO,
    name: ONE,
    sparePerfect: ONE,
    unvalued: TWO,
  });

  expect(sections.map((section) => [section.title, ...section.groups.map(({ title }) => title)])).toEqual([
    ['Remove tags', 'Hundo'],
    ['Add tags', 'Hundo', 'Shadow'],
    ['Favourites', 'Add to favourites', 'Remove from favourites'],
    ['Reserved', 'Add a nickname'],
    ['For you to decide', 'Spare 100%s', 'No trade value set'],
  ]);

  const groups = sections.flatMap((section) => section.groups);

  expect(new Set(groups.map(({ key }) => key)).size).toBe(groups.length);
  expect(groups.map(({ change }) => change)).toEqual([
    { on: false, tag: 'Hundo' },
    { on: true, tag: 'Hundo' },
    { on: true, tag: 'Shadow' },
    { on: true },
    { on: false },
    undefined,
    undefined,
    undefined,
  ]);
});

test('a group with no Pokémon is left out, and so is a heading with no group', () => {
  expect(sectionsOf(NOTHING)).toEqual([]);
  expect(sectionsOf({ ...NOTHING, unfavourite: ONE }).map(({ groups }) => groups.map(({ rows }) => rows))).toEqual([
    [ONE],
  ]);
});

test('what could be transferred is not among the changes', () => {
  const plan = { ...NOTHING, transfer: ONE };

  expect(sectionsOf(plan)).toEqual([]);
  expect(transferOf(plan).rows).toBe(ONE);
});
