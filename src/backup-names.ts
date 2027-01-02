/**
 * What a site backup holds, in the reader's words, for Settings to name what an import brought back and what a save to
 * Drive would lose. Apart from `backup.ts`, which carries every key without knowing any: one left out here still
 * travels, and is named with the settings.
 */

import type { Backup } from './backup.js';
import { INVENTORY } from './storage-names.js';

/** What PGSharp's export goes by, which says whether an import brought one back. */
export const POKEMON = 'Pokémon';

/** The keys and databases with a name of their own, by the name each goes by, in the order they are said. */
const NAMES: ReadonlyMap<string, string> = new Map([
  [INVENTORY, POKEMON],
  ['pokedex:marks:shiny', 'Pokédex marks'],
  ['pokedex:marks:xxl', 'Pokédex marks'],
  ['pokedex:marks:xxs', 'Pokédex marks'],
  ['pokedex:marks:perfect', 'Pokédex marks'],
  ['pokedex:marks:tiles', 'Pokédex marks'],
  ['pokedex:export-marks:shiny', 'Pokédex marks'],
  ['pokedex:export-marks:xxl', 'Pokédex marks'],
  ['pokedex:export-marks:xxs', 'Pokédex marks'],
  ['pokedex:export-marks:perfect', 'Pokédex marks'],
  ['pokedex:export-marks:tiles', 'Pokédex marks'],
  ['pokedex:export-marks:trainer', 'Pokédex marks'],
  ['search:favourites', 'filters'],
  ['pgsharp:filters', 'PGSharp filters'],
]);

/** What the rest goes by: what the reader has hidden, folded, sorted or switched on a page. */
const SETTINGS = 'settings';

/** What the site notes for itself on a first visit, before the reader has saved anything. */
const NOTES: ReadonlySet<string> = new Set(['events:seen', 'coin-bag:acknowledged', 'pgsharp:acknowledged']);

/** Whether nothing is left of a value: a list emptied since, as of filters all removed, or a name taken out. */
const isEmpty = (value: unknown) => value === null || (Array.isArray(value) && value.length === 0);

/** What of the reader's is in `backup`, each name once, but for what is empty. */
export function namesIn({ keys, databases }: Backup): string[] {
  const found = new Set(
    [...keys, ...databases]
      .filter(([key, value]) => !NOTES.has(key) && !(NAMES.has(key) && isEmpty(value)))
      .map(([key]) => NAMES.get(key) ?? SETTINGS),
  );

  return [...new Set([...NAMES.values(), SETTINGS])].filter((name) => found.has(name));
}
