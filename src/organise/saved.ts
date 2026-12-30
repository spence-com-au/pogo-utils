/**
 * What the Organise page keeps in the browser for the next visit: the reader's settings, whether they are folded away,
 * and which groups of the open export's plan are ticked off.
 */

import { loadChoice, storeChoice } from '../stored-choice.js';
import type { Row } from '../tools/inventory/snapshot.mts';
import type { Group } from './groups.js';
import { DEFAULTS, type Settings } from './settings.js';

export const SETTINGS_KEY = 'organise:settings';
export const DONE_KEY = 'organise:done';
const FOLDED_KEY = 'organise:folded';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Whether `value` is a number of Pokémon to keep. */
export const isQuantity = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0;

/** `defaults` with each value that `stored` has one of the right kind for in place of its own. */
function over<T extends Settings[keyof Settings]>(
  defaults: T,
  stored: unknown,
  isRight: (value: unknown) => boolean = (value) => typeof value === typeof Object.values(defaults)[0],
): T {
  return Object.fromEntries(
    Object.entries(defaults).map(([key, value]) => {
      const kept = isRecord(stored) ? stored[key] : undefined;

      return [key, isRight(kept) ? kept : value];
    }),
  ) as T;
}

/** The reader's settings, with the default for each one not kept, as one added since they last changed any. */
export function loadSettings(): Settings {
  const stored = loadChoice(SETTINGS_KEY, isRecord);

  return {
    tags: over(DEFAULTS.tags, stored?.['tags']),
    favourites: over(DEFAULTS.favourites, stored?.['favourites']),
    quantities: over(DEFAULTS.quantities, stored?.['quantities'], isQuantity),
  };
}

export const storeSettings = (settings: Settings) => storeChoice(SETTINGS_KEY, settings);

/** Whether the settings are folded away: as the reader left them, or else only from the second visit on. */
export function loadFolded(): boolean {
  const folded = loadChoice(FOLDED_KEY, (value): value is boolean => typeof value === 'boolean');

  if (folded === null) {
    storeFolded(true);
  }

  return folded ?? false;
}

export const storeFolded = (folded: boolean) => storeChoice(FOLDED_KEY, folded);

/** What is ticked off of the plan for the export with that print: the print of each group ticked, by its key. */
export interface Done {
  export: number;
  prints: Readonly<Record<string, number>>;
}

export const loadDone = () =>
  loadChoice(
    DONE_KEY,
    (value): value is Done => isRecord(value) && typeof value['export'] === 'number' && isRecord(value['prints']),
  );

export const storeDone = (done: Done) => storeChoice(DONE_KEY, done);

/** A number made of `text`, which is short to keep and tells it from any other but by a rare chance. */
const printed = (text: string) => {
  let print = 0;

  for (let at = 0; at < text.length; at += 1) {
    print = (print * 31 + text.charCodeAt(at)) % 0x7fffffff;
  }

  return print;
};

/** What a group is told by beside its key, so that one a change of settings gives other Pokémon is no longer ticked. */
export const printOf = ({ rows }: Pick<Group, 'rows'>) => printed(rows.map(({ index }) => index).join());

/**
 * What an export is told by, so that one read again, as by plugging the phone back in, keeps what is ticked off, and
 * one written since any Pokémon was caught, let go, powered up, tagged, starred or named does not.
 */
export const exportPrint = (rows: readonly Row[]) =>
  printed(
    rows.map(({ id, cp, favourite, nickname, tags }) => [id, cp, favourite, nickname, ...tags].join()).join('\n'),
  );
