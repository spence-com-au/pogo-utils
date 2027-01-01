/**
 * Where PvPoke keeps its data, what its game master and its rankings say of a species and how that species is matched
 * to a form of the game's, for all that read it: the battle tool and `pnpm vend:meta` for its rankings, and
 * `pnpm vend:availability` for which Pokémon are in the game.
 */

import type { Form, GameData } from './game-master.mts';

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

/** A league or cup as PvPoke's `formats` lists it, `cp` being 10000 for no cap. */
export interface Format {
  title: string;
  cup: string;
  cp: number;
}

/** One species' entry in a rankings file, as much of it as is read. */
export interface Ranking {
  speciesId: string;
  moves: { fastMoves: readonly RankedMove[]; chargedMoves: readonly RankedMove[] };
  moveset: readonly string[];
}

export interface RankedMove {
  moveId: string;
  uses: number;
}

/** As much of PvPoke's game master as matches its ids to the game's. */
export interface PvPokeData {
  formats: readonly Format[];
  pokemon: readonly PvPokeSpecies[];
  moves: readonly { moveId: string; name: string }[];
}

/** Whether a form of the game master's is of the dex number and base stats that PvPoke gives a species. */
export const sharesStats = (form: Form, { dex, baseStats }: PvPokeSpecies): boolean =>
  form.dex === dex && form.attack === baseStats?.atk && form.defense === baseStats.def && form.stamina === baseStats.hp;

/**
 * The game master's Mega that a species of PvPoke's is, and undefined for one that is no Mega. It is told from the rest
 * of its dex by its stats: each of the 63 PvPoke tags `mega`, the Primals among them, has the stats of one of the game
 * master's.
 */
export const megaOf = (data: Pick<GameData, 'megas'>, species: PvPokeSpecies): Form | undefined =>
  species.tags?.includes('mega') ? data.megas.find((form) => sharesStats(form, species)) : undefined;
