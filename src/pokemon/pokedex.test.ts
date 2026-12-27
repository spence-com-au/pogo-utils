import { expect, test } from 'vitest';

import { classesOf, type PokemonClass } from '../core/game-master.mts';
import { ENTRY_BY_DEX } from '../pokedex/entries.js';
import { placeOf } from '../pokedex/owned.js';
import { siteGameMaster } from '../testing/game-master.mts';
import CLASSES from './classes.json' with { type: 'json' };
import { speciesNamed } from './pokedex.ts';
import { ALOLA, HISUI } from './regions.ts';

/**
 * The site's game master rather than the tests' copy in `testing/game-master.mts`: the classes are vended from it, so
 * they are held to the file they came from, which a re-vend writes together with them.
 */
const DATA = siteGameMaster();

test('every form of a species has the same class', () => {
  const grouped = new Map<number, Set<PokemonClass | null>>();

  for (const form of DATA.forms) {
    grouped.set(form.dex, (grouped.get(form.dex) ?? new Set()).add(form.pokemonClass ?? null));
  }

  expect([...grouped].filter(([, found]) => found.size > 1).map(([dex]) => dex)).toEqual([]);
});

test('the classes are the vended game master’s', () => {
  // Written by the same script, so apart they are a hand edit or half a re-vend, and `pnpm vend:game-master` mends it.
  expect(CLASSES).toEqual(classesOf(DATA.forms));
});

test('a species’ class reaches it, its forms and its regional variants', () => {
  // One of each class, and one of none.
  expect([speciesNamed('MEWTWO').legendary, speciesNamed('MEW').mythical, speciesNamed('NIHILEGO').ultraBeast]).toEqual(
    [true, true, true],
  );
  expect([
    speciesNamed('PIKACHU').legendary,
    speciesNamed('PIKACHU').mythical,
    speciesNamed('PIKACHU').ultraBeast,
  ]).toEqual([false, false, false]);

  expect(speciesNamed('DEOXYS').form('SPEED').mythical).toBe(true);
  expect(speciesNamed('ARTICUNO').region('Galarian').legendary).toBe(true);
});

test('a species that comes only from Eggs, research and the GO Pass does not spawn, in any form', () => {
  const indeedee = speciesNamed('INDEEDEE');
  const spawning = [
    ...['SNOM', 'FROSMOTH', 'FLITTLE', 'ESPATHRA'].map(speciesNamed),
    indeedee,
    indeedee.form('MALE'),
    indeedee.form('FEMALE'),
  ].filter(({ spawns }) => spawns);

  expect(spawning.map(String)).toEqual([]);
});

test('a form made of a caught Pokémon does not spawn, and the one it is caught in does', () => {
  // What the game master says a species turns into in battle alone.
  const inBattle = DATA.forms
    .filter(({ battleOnly }) => battleOnly)
    .flatMap(({ dex, form }) => {
      const entry = ENTRY_BY_DEX.get(dex);

      return entry?.variants.filter(({ key }) => key === placeOf(entry, form)).map(({ pokemon }) => pokemon) ?? [];
    });

  expect(inBattle).toContain(speciesNamed('AEGISLASH').form('BLADE_FORME'));
  expect(inBattle.filter(({ spawns }) => spawns).map(String)).toEqual([]);

  // The news of Fashion Week 2021 has Furfrou in the wild in its Natural Form, and each trim as a change of form.
  const caught = [speciesNamed('FURFROU').form('NATURAL_FORM'), speciesNamed('AEGISLASH').form('SHIELD_FORME')];
  const trims = speciesNamed('FURFROU').variants.filter(({ form }) => form !== 'NATURAL_FORM');

  expect(caught.map(({ spawns }) => spawns)).toEqual([true, true]);
  expect(trims.map(({ pokemon }) => pokemon.spawns)).toEqual(Array(9).fill(false));
});

test('what spawns is what the game’s own news puts in the wild, in events alone or not', () => {
  // Each under "Wild Encounters": Twilight Wishes, Spark’s Caretaking Quest, Tropical Paradise and Final Justice.
  const wild = [
    speciesNamed('ROCKRUFF'),
    speciesNamed('RAICHU').region(ALOLA),
    speciesNamed('EXEGGUTOR').region(ALOLA),
    speciesNamed('SNEASEL').region(HISUI),
  ];

  expect(wild.filter(({ spawns }) => !spawns).map(String)).toEqual([]);

  // Each among those "not normally found in the wild" in the news of the 30th anniversary.
  const elsewhere = ['SHEDINJA', 'ZOROARK', 'LARVESTA', 'VOLCARONA', 'MUDSDALE', 'MORPEKO', 'MAUSHOLD', 'DUDUNSPARCE']
    .map(speciesNamed)
    .flatMap((species) => [species, ...species.variants.map(({ pokemon }) => pokemon)]);

  expect(elsewhere.filter(({ spawns }) => spawns).map(String)).toEqual([]);
});
