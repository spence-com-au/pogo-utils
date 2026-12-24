/** Pokédex marks for a test: what the reader has marked as registered, without storage in between. */

import { ENTRIES, HUNTS } from '../pokedex/entries.js';
import type { Marks } from '../pokedex/marks.js';

/** These slots marked, by hunt and `Slot.key`, and nothing else. */
export const marksOf = (keys: Partial<Record<keyof Marks, readonly string[]>> = {}): Marks => ({
  shiny: new Set(keys.shiny),
  xxl: new Set(keys.xxl),
  xxs: new Set(keys.xxs),
  perfect: new Set(keys.perfect),
});

/** Every slot there is, for each hunt named, and nothing for the rest. */
export const allMarked = (...hunts: (keyof Marks)[]): Marks =>
  marksOf(
    Object.fromEntries(
      HUNTS.filter(({ id }) => hunts.includes(id)).map(({ id }) => [
        id,
        ENTRIES.flatMap((entry) => entry.slots[id].map(({ key }) => key)),
      ]),
    ),
  );
