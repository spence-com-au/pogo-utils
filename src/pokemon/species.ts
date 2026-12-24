/**
 * Every species' name and number, from the `pokemon` package: its English list is the national dex in order, so a
 * name's place in it is its number and neither is written down here. A species added to the games arrives with the
 * package's next version, which Dependabot opens a pull request for.
 *
 * Its own module rather than part of `names.ts`, which every page loads for `contains` and `fold`: only those that know
 * the dex load the list.
 */

import NAMES from 'pokemon/data/en.json' with { type: 'json' };

import { titleise } from './names.ts';

/**
 * The constant a species is known by in the code: its name in capitals, with accents, apostrophes and full stops
 * dropped, the two Nidoran told apart by a letter and an underscore for anything else. `Mr. Mime` is `MR_MIME`.
 */
export const constantOf = (name: string): string =>
  name
    .replace('♀', '_F')
    .replace('♂', '_M')
    .normalize('NFD')
    .replace(/[\p{Mark}'’.]/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_');

/** Every species in dex order, by its constant, its number and the name the game displays. */
export const SPECIES: readonly { constant: string; dex: number; name: string }[] = NAMES.map((name, at) => ({
  constant: constantOf(name),
  dex: at + 1,
  name,
}));

const BY_CONSTANT = new Map(SPECIES.map(({ constant, name }) => [constant, name]));

/**
 * A species' name, from its constant: `IRON_HANDS` is `Iron Hands`, `HO_OH` is `Ho-Oh`. One no species has reads the
 * way `titleise` writes it, as a species the game master names ahead of the package would.
 */
export const nameOf = (constant: string): string => BY_CONSTANT.get(constant) ?? titleise(constant);
