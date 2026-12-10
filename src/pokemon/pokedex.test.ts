import { expect, test } from 'vitest';

import { type GameData, type PokemonClass } from '../core/game-master.mts';
import { fixture } from '../testing/fixture.mts';
import POKEMON from './pokedex.ts';

/**
 * The site's game master rather than the tests' copy in `testing/game-master.mts`: the point is to fail when upstream
 * moves a species' class and the hand-kept flags in `pokedex.ts` do not follow.
 */
const DATA = JSON.parse(
  new TextDecoder().decode(fixture(new URL('../../data/game-master.json', import.meta.url))),
) as GameData;

/** The classes each species' forms carry, by dex number, null standing for none. */
const GROUPED = new Map<number, Set<PokemonClass | null>>();

for (const form of DATA.forms) {
  GROUPED.set(form.dex, (GROUPED.get(form.dex) ?? new Set()).add(form.pokemonClass ?? null));
}

/** Each species' class, which the first test holds to one per species. */
const CLASSES = new Map([...GROUPED].map(([dex, found]) => [dex, [...found][0] ?? null]));

test('every form of a species has the same class', () => {
  expect([...GROUPED].filter(([, found]) => found.size > 1).map(([dex]) => dex)).toEqual([]);
});

test('the Legendary, Mythical and Ultra Beast flags are the game master’s', () => {
  const flagged = (pokemon: (typeof POKEMON)[keyof typeof POKEMON]): PokemonClass | null =>
    pokemon.legendary ? 'legendary' : pokemon.mythical ? 'mythical' : pokemon.ultraBeast ? 'ultraBeast' : null;

  // A species the game master does not list yet has nothing to be held to.
  const disagree = Object.entries(POKEMON)
    .filter(([, pokemon]) => CLASSES.has(pokemon.dex) && flagged(pokemon) !== CLASSES.get(pokemon.dex))
    .map(([name, pokemon]) => `${name}: ${flagged(pokemon)} in pokedex.ts, ${CLASSES.get(pokemon.dex)} upstream`);

  expect(disagree).toEqual([]);
});

test('the game master gives classes at all', () => {
  // None at all would be the field renamed or moved upstream, which would pass the test above only for the species
  // nobody flagged. Mewtwo, Mew and Nihilego, one of each.
  expect([CLASSES.get(150), CLASSES.get(151), CLASSES.get(793)]).toEqual(['legendary', 'mythical', 'ultraBeast']);
});
