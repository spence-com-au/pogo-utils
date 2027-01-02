/**
 * Whose the export marks on the Pokédex are, for another trainer's export to be refused while they are there, and for
 * an import of another's site backup to take them out. Apart from `marks.ts`, which brings the whole dex with it, as
 * the phone button and Settings ask this on every page.
 */

import type { Backup } from '../backup.js';
import { EXPORT_STORE, INVENTORY, LATEST } from '../storage-names.js';
import { loadChoice } from '../stored-choice.js';

/** What the key of each list of export marks starts with, and that of whose they are. */
const EXPORT_MARKS = 'pokedex:export-marks:';

/** Where the trainer's name is stored, null where no export has named one. */
export const MARKS_TRAINER = `${EXPORT_MARKS}trainer`;

const isName = (value: unknown): value is string => typeof value === 'string';

/** The name of the trainer whose export made the marks, or null where there are none or it named nobody. */
export const marksTrainer = (): string | null => loadChoice(MARKS_TRAINER, isName);

/**
 * What of the export marks an import of `backup` empties, out of the keys `stored` here: each the file has none of its
 * own for, where it is another trainer's. An import writes only the keys its file has, and a file can hold an export
 * with no marks of it, as one from before they had lists of their own does. The marks here would then stay, and the
 * restored export add its own to them.
 *
 * Nothing where the file is of the same trainer, whose marks may be of Pokémon transferred since, or where either
 * names nobody.
 */
export function marksToEmpty({ keys, databases }: Backup, stored: readonly string[]): [string, null][] {
  const brought = new Map(keys);
  const kept = databases.get(INVENTORY)?.[EXPORT_STORE]?.[LATEST] as { trainer?: { name?: unknown } | null } | null;
  const theirs = [brought.get(MARKS_TRAINER), kept?.trainer?.name].find(isName);
  const ours = marksTrainer();

  if (theirs === undefined || ours === null || theirs === ours) {
    return [];
  }

  return stored.filter((key) => key.startsWith(EXPORT_MARKS) && !brought.has(key)).map((key) => [key, null]);
}
