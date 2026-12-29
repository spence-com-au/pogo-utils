/**
 * What a site backup holds, in the reader's words, for Settings to name what an import brought back. Apart from
 * `backup.ts`, which carries every key under the namespace without knowing any: one left out here still travels, and is
 * named with the settings.
 */

import type { Backup } from './backup.js';
import { KEY_PREFIX } from './storage-namespace.js';

/** What PGSharp's export goes by, which says whether an import brought one back. */
export const POKEMON = 'Pokémon';

/** The keys and databases with a name of their own, by the name each goes by, in the order they are said. */
const NAMES: ReadonlyMap<string, string> = new Map([
  [`${KEY_PREFIX}inventory`, POKEMON],
  [`${KEY_PREFIX}pokedex:marks:shiny`, 'Pokédex marks'],
  [`${KEY_PREFIX}pokedex:marks:xxl`, 'Pokédex marks'],
  [`${KEY_PREFIX}pokedex:marks:xxs`, 'Pokédex marks'],
  [`${KEY_PREFIX}pokedex:marks:perfect`, 'Pokédex marks'],
  [`${KEY_PREFIX}pokedex:export-marks:shiny`, 'Pokédex marks'],
  [`${KEY_PREFIX}pokedex:export-marks:xxl`, 'Pokédex marks'],
  [`${KEY_PREFIX}pokedex:export-marks:xxs`, 'Pokédex marks'],
  [`${KEY_PREFIX}pokedex:export-marks:perfect`, 'Pokédex marks'],
  [`${KEY_PREFIX}search:favourites`, 'filters'],
  [`${KEY_PREFIX}pgsharp:filters`, 'PGSharp filters'],
]);

/** What the rest goes by: what the reader has hidden, folded, sorted or switched on a page. */
const SETTINGS = 'settings';

/** What the site notes for itself on a first visit, before the reader has saved anything. */
const NOTES: ReadonlySet<string> = new Set([
  `${KEY_PREFIX}events:seen`,
  `${KEY_PREFIX}coin-bag:acknowledged`,
  `${KEY_PREFIX}pgsharp:acknowledged`,
]);

/** What of the reader's is in `backup`, each name once. A list emptied since, as of filters all removed, is no more. */
export function namesIn({ keys, databases }: Backup): string[] {
  const found = new Set(
    [...keys, ...databases]
      .filter(([key, value]) => !NOTES.has(key) && !(NAMES.has(key) && Array.isArray(value) && value.length === 0))
      .map(([key]) => NAMES.get(key) ?? SETTINGS),
  );

  return [...new Set([...NAMES.values(), SETTINGS])].filter((name) => found.has(name));
}
