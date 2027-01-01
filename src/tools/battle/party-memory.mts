/**
 * The party named with `--party`, remembered from run to run: its Pokémon seldom change between battles, and reading
 * three cards off the selection screen takes 33s or more. A card is remembered as the party screen showed it, by the
 * species its silhouette read as and its CP, so a Pokémon swapped or powered up is read again of itself. A move changed
 * shows on neither, nor does one Pokémon swapped for another at the league's cap where neither's silhouette names it,
 * which is what `--recheck` is for.
 */

import type { GameData } from '../../core/game-master.mts';
import { fold } from '../../core/ocr.mts';
import { said } from '../../errors.ts';
import type { Mode } from './menus.mts';
import type { Card } from './party.mts';
import { ownMoves } from './strategy.mts';

/** A party card as it was tried on the selection screen: what the party screen showed of it, and what was read. */
export interface Tried {
  /** The species its silhouette read as, which its panel can have named otherwise in `card`. */
  species: string | null;
  cp: number;
  card: Card;
}

/** A party's cards, left to right, null for one there is nothing to remember of. */
export type Remembered = readonly (Tried | null)[];

/** What is remembered of the party a run is to play, and what it is told of each time cards are read. */
export interface PartyMemory {
  known: Remembered;
  keep(party: Remembered): void;
}

/** Where parties are kept between runs: a file each for `pnpm battle`, and IndexedDB for the Battle tab. */
export interface Shelf {
  get(key: string): Promise<unknown>;
  put(key: string, value: Remembered): Promise<unknown>;
}

/**
 * Whether a card was read whole: its species, its fast move and every charged move it has. One read in part is not
 * remembered, so that the next run tries it again.
 */
export const isWhole = (data: GameData, { card }: Tried): boolean =>
  card.species !== null && typeof card.moves?.fast === 'string' && ownMoves(data, card) !== undefined;

/** Whether `value`, off a shelf anything could have written to, is a card read. */
function isTried(value: unknown): value is Tried {
  const { species, cp, card } = (value ?? {}) as Partial<Tried>;
  const charged: unknown = card?.moves?.charged;

  return (
    (species === null || typeof species === 'string') &&
    typeof cp === 'number' &&
    typeof card?.species === 'string' &&
    typeof card.moves?.fast === 'string' &&
    Array.isArray(charged) &&
    charged.every((move) => typeof move === 'string')
  );
}

/**
 * What `shelf` holds of the party `mode` names, or `undefined` where it names none. Kept apart by phone, which may be
 * of another account, and by league, which can have a party of the same name. Nothing is known where the run is to
 * recheck it, nor where the shelf cannot be read, and the cards are then read as they are the first time. One that
 * cannot be written is told to `say`, the run playing on.
 */
export async function partyMemory(
  mode: Mode,
  serial: string,
  shelf: Shelf,
  say: (line: string) => void,
): Promise<PartyMemory | undefined> {
  if (mode.mode !== 'gbl' || mode.party === undefined) {
    return undefined;
  }

  const key = [serial, fold(mode.league), fold(mode.party)].join('/');
  const stored = mode.recheck ? undefined : await shelf.get(key).catch(() => undefined);

  return {
    known: Array.isArray(stored) ? stored.map((one: unknown) => (isTried(one) ? one : null)) : [],
    keep: (party) =>
      void shelf
        .put(key, party)
        .catch((error: unknown) => say(`Party not remembered, so the next run reads it again: ${said(error)}`)),
  };
}
