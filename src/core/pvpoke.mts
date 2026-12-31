/**
 * Where PvPoke keeps its data and what its game master says of a species, for all that read it: the battle tool and
 * `pnpm vend:meta` for its rankings, and `pnpm vend:availability` for which Pokémon are in the game.
 */

/** The directory of its data files, which its rankings are in as well. */
export const PVPOKE = 'https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data';

export const PVPOKE_GAME_MASTER = `${PVPOKE}/gamemaster.json`;

/**
 * One species in PvPoke's game master, as much of it as is read, where a form, a Mega and a Shadow are each a species
 * of their own.
 */
export interface PvPokeSpecies {
  speciesId: string;
  dex: number;
  released: boolean;
  baseStats?: { atk: number; def: number; hp: number };

  /** What kind it is, as `mega` or `shadow`, and a regional variant's region, as `hisuian`. */
  tags?: readonly string[];

  /** In lower case, and always two, the second `none` for a species of one type. */
  types?: readonly string[];
}
