/**
 * The game's names as the export's parser in `snapshot.mts` and the pages both read them. A module of its own so that a
 * page wanting one loads none of the parser, nor the borders it places a Pokémon by: esbuild puts a file in one chunk
 * whole, so a page reading anything from `snapshot.mts` would load all that `snapshot.mts` imports.
 */

import { type Form } from '../../core/game-master.mts';
import { fold } from '../../core/ocr.mts';

/**
 * The balls a Pokémon is caught in, by their number in the game's `Item` enum, which is what `pokeball` holds, named
 * as the game's English strings name them. `snapshot.test.mts` holds the numbers to the enum in the protocol package,
 * which types `pokeball` as one. 7 and 8 are both the GO Safari Ball of the GO Wild Area events, 8 the one a raid or a
 * Max Battle hands out as it would a Premier Ball, and the game names the two alike.
 *
 * The user's export fits, as #1354 found it: its Master Ball catches are wild, its Premier Ball ones all came from a
 * raid, Team GO Rocket or a Max Battle, its 8s from a raid or a Max Battle, and none is in a Beast Ball.
 */
export const BALLS = {
  1: 'Poké Ball',
  2: 'Great Ball',
  3: 'Ultra Ball',
  4: 'Master Ball',
  5: 'Premier Ball',
  6: 'Beast Ball',
  7: 'GO Safari Ball',
  8: 'GO Safari Ball',
} as const satisfies Record<number, string>;

export type Ball = (typeof BALLS)[keyof typeof BALLS];

/**
 * Drop everything two form names differ by but the letters and digits: the spaces, case, punctuation and the accents
 * `fold` folds, so `AdventureHat2020` meets `Adventure Hat 2020` and the export's ASCII `Flabebe` meets the game
 * master's `Flabébé`, whose prefix would otherwise never strip. Exported for the Pokédex's owned-form reconciliation,
 * which squashes a resolved form name the same way to match it against the dex's own spelling.
 */
export const squash = (text: string): string => fold(text).replace(/[^a-z0-9]/g, '');

/**
 * The plainest form among a dex's that is not a costume: the ordinary form where there is one, the shortest-named
 * otherwise. Exported for the Search box, which gives each costume of the game master the form a Pokémon wearing it is
 * read as having here.
 *
 * Where a costume is given, only the forms it could sit on count. The game master does not say which those are, but it
 * gives a costume the types and stats of its base: Corsola's `Spring 2026` is Ghost with 116/182/155, as Galarian
 * Corsola is. The types come first, and settle it alone for a costume with stats of its own, as Armored Mewtwo's `A`
 * has. Sinistea and Polteageist have no ordinary form, only `Antique` and `Phony`, whose types and stats are the same,
 * and their costumes are named for the base they sit on — `A Halloween 2026 01`, `P Halloween 2026 01` — so there the
 * base is the form whose name shares the costume's first letter.
 */
export function baseForm(candidates: readonly Form[], costume: Form | null): Form | null {
  const plain = candidates.filter((form) => !form.costume);
  const typed = plain.filter((form) => form.types.join() === costume?.types.join());
  const alike = typed.filter(
    ({ attack, defense, stamina }) =>
      attack === costume?.attack && defense === costume.defense && stamina === costume.stamina,
  );
  const bases = [alike, typed, plain].find((forms) => forms.length > 0) ?? [];
  const ordinary = bases.find((form) => form.form === null);

  if (ordinary) {
    return ordinary;
  }

  const letter = costume === null ? null : squash(costume.form ?? '').charAt(0);
  const shared = letter === null ? undefined : bases.find((form) => squash(form.form ?? '').charAt(0) === letter);

  return shared ?? [...bases].sort((a, b) => (a.form?.length ?? 0) - (b.form?.length ?? 0))[0] ?? null;
}
