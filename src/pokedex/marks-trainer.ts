/**
 * Whose the export marks on the Pokédex are, for another trainer's export to be refused while they are there. Apart
 * from `marks.ts`, which brings the whole dex with it, as the phone button asks this on every page.
 */

import { load } from '../stored-list.js';

/** Where the trainer's name is stored: a list of one, or of none where no export has named one. */
export const MARKS_TRAINER = 'pokedex:export-marks:trainer';

const isName = (value: unknown): value is string => typeof value === 'string';

/** The name of the trainer whose export made the marks, or null where there are none or it named nobody. */
export const marksTrainer = (): string | null => load(MARKS_TRAINER, isName)[0] ?? null;
