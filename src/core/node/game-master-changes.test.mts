import { expect, test } from 'vitest';
import type { GameData } from '../game-master.mts';
import { gameMasterChanges } from './game-master-changes.mts';

const MOVE = { type: 'Rock', power: 45, energy: -45, turns: 1 };

const before = {
  moves: [{ name: 'Ancient Power', fast: false }],
  combat: { 'Ancient Power': MOVE },
  costumes: { 74: { name: 'Fall 2022', evolves: true } },
  costumeIcons: [],
  backgrounds: { 28: 'special' },
  backgroundNames: { 28: 'Honolulu World Championships 2024' },
  backgroundImages: { 28: 'lc_wcs2024' },
  backgroundEffects: {},
  profileBackgrounds: [],
  types: ['Rock'],
} satisfies Partial<GameData>;

test('a game master that has not moved has no changes', () => {
  expect(gameMasterChanges(before, structuredClone(before))).toEqual([]);
});

test('a move, a costume and a background are named with what moved, over every field that says it', () => {
  expect(
    gameMasterChanges(before, {
      ...before,
      combat: { 'Ancient Power': { ...MOVE, power: 60 } },
      costumes: { ...before.costumes, 75: { name: 'Fall 2022', evolves: false } },
      backgroundImages: { 28: 'lc_Wcs2024_honolulu' },
      profileBackgrounds: [28],
    }),
  ).toEqual([
    'changed move: Ancient Power, power 45 → 60',
    'changed background: Honolulu World Championships 2024 (28), picture lc_wcs2024 → lc_Wcs2024_honolulu, ' +
      'profile false → true',
    'added costume: Fall 2022 (75)',
  ]);
});

test('a move that changes kind or gains one is named so, whatever else of the moves changed in the same vend', () => {
  const ball = (type: string) => ({ name: 'Weather Ball', fast: false, type });

  expect(
    gameMasterChanges(
      { ...before, moves: [...before.moves, { name: 'Ember', fast: true }, ball('Fire')] },
      {
        ...before,
        moves: [...before.moves, { name: 'Ember', fast: false }, ball('Fire'), ball('Ghost')],
        combat: { 'Ancient Power': { ...MOVE, power: 60 } },
      },
    ),
  ).toEqual([
    'changed move: Ancient Power, power 45 → 60',
    'changed move: Ember, kinds +charged -fast',
    'changed move: Weather Ball, kinds +charged Ghost',
  ]);
});

test('a field nothing is named from is named itself, as one is that only changed order', () => {
  const moves = [...before.moves, { name: 'Rock Throw', fast: true }];

  expect(
    gameMasterChanges({ ...before, moves }, { ...before, moves: moves.toReversed(), types: ['Ghost'], adventure: [] }),
  ).toEqual(['changed field: moves', 'changed field: types', 'changed field: adventure']);
});
