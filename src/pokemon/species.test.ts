import { expect, test } from 'vitest';

import { DATA } from '../testing/game-master.mts';
import { LAST_DEX } from './generations.js';
import { fold } from './names.js';
import { speciesNamed } from './pokedex.js';
import { nameOf, SPECIES } from './species.js';

/**
 * A number is only a name's place in the package's list, so one name missing or out of order would misnumber the rest
 * and say nothing. The game master pairs the two for itself. Folded, since it has some species by id alone: Iron Leaves
 * is `Ironleaves` there.
 */
test('every species has the number the game master gives its name', () => {
  const upstream = new Map(DATA.forms.map(({ dex, species }) => [dex, fold(species)]));
  const paired = SPECIES.filter(({ dex }) => upstream.has(dex));

  expect(paired.filter(({ dex, name }) => upstream.get(dex) !== fold(name))).toEqual([]);

  // All but Basculegion, which the game master has no form of.
  expect(SPECIES.filter(({ dex }) => !upstream.has(dex)).map(({ name }) => name)).toEqual(['Basculegion']);
});

/** The package gains a generation in an update, which this fails until `generations.ts` has it too. */
test('the list ends where the last generation does', () => {
  expect(SPECIES.at(-1)?.dex).toBe(LAST_DEX);
});

test('each species has a constant of its own, which reads back as the name the game displays', () => {
  expect(new Set(SPECIES.map(({ constant }) => constant)).size).toBe(SPECIES.length);
  expect(SPECIES.filter(({ constant }) => !/^[A-Z0-9]+(_[A-Z0-9]+)*$/.test(constant))).toEqual([]);

  // Each thing the constant drops or replaces, as the game writes it: a search spelt otherwise finds nothing.
  for (const [constant, name] of [
    ['NIDORAN_F', 'Nidoran♀'],
    ['NIDORAN_M', 'Nidoran♂'],
    ['FARFETCHD', "Farfetch'd"],
    ['HO_OH', 'Ho-Oh'],
    ['MIME_JR', 'Mime Jr.'],
    ['FLABEBE', 'Flabébé'],
    ['TYPE_NULL', 'Type: Null'],
    ['JANGMO_O', 'Jangmo-o'],
    ['IRON_HANDS', 'Iron Hands'],
  ] as const) {
    expect(nameOf(constant)).toBe(name);
    expect(SPECIES.find((species) => species.constant === constant)?.name).toBe(name);
  }
});

test('a species is asked for by its constant, and a misspelling throws', () => {
  expect(speciesNamed('PIKACHU').dex).toBe(25);
  expect(() => speciesNamed('PIKACHOO')).toThrow('no species is called PIKACHOO');
});
