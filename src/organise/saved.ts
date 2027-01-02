/**
 * What the Organise page keeps in the browser for the next visit: the reader's settings, whether they are folded away,
 * the species the page is narrowed to, and what is ticked off of the open export's plan.
 */

import { loadChoice, storeChoice } from '../stored-choice.js';
import { load, store } from '../stored-list.js';
import type { Row } from '../inventory/snapshot.mts';
import { DEFAULTS, type Settings } from './settings.js';

export const SETTINGS_KEY = 'organise:settings';
export const SPECIES_KEY = 'organise:species';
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

/** Whether the settings are folded away, as they are until the reader opens them. */
export const loadFolded = () => loadChoice(FOLDED_KEY, (value): value is boolean => typeof value === 'boolean') ?? true;

export const storeFolded = (folded: boolean) => storeChoice(FOLDED_KEY, folded);

/** The names of the species the page is narrowed to, or none where it shows them all. */
export const loadSpecies = () => load(SPECIES_KEY, (value): value is string => typeof value === 'string');

export const storeSpecies = (species: readonly string[]) => store(SPECIES_KEY, species);

/** What one box ticks off: Pokémon, each by its place in the export, or the tags to create, each by its name. */
export interface Tickable {
  key: string;
  items: readonly (number | string)[];
}

/**
 * What is ticked off of the plan for the export with that print: the items ticked under each key. By item rather than
 * by box, as a box holds other Pokémon once the reader picks other species or changes a setting.
 */
export interface Done {
  export: number;
  ticked: Readonly<Record<string, Tickable['items']>>;
}

export const loadDone = () =>
  loadChoice(
    DONE_KEY,
    (value): value is Done =>
      isRecord(value) &&
      typeof value['export'] === 'number' &&
      isRecord(value['ticked']) &&
      Object.values(value['ticked']).every(Array.isArray),
  );

export const storeDone = (done: Done) => storeChoice(DONE_KEY, done);

/**
 * What is ticked off of the demo phone's plan. Apart from the reader's own, which it would take the place of, and only
 * for as long as the site is open, as the demo's Pokémon are.
 */
let demoDone: Done | null = null;

export const loadDemoDone = () => demoDone;

export const storeDemoDone = (done: Done) => {
  demoDone = done;
};

/** How many of a box's items are ticked off. */
export function countTicked(ticked: Done['ticked'], { key, items }: Tickable): number {
  const off = new Set(ticked[key]);

  return items.filter((item) => off.has(item)).length;
}

/** `ticked` with a box's items ticked off, or no longer, and the others under its key as they were. */
export function withTick(ticked: Done['ticked'], { key, items }: Tickable, on: boolean): Done['ticked'] {
  const these = new Set(items);
  const others = (ticked[key] ?? []).filter((item) => !these.has(item));

  return { ...ticked, [key]: on ? [...others, ...items] : others };
}

/**
 * What an export is told by, so that one read again, as by plugging the phone back in, keeps what is ticked off, and
 * one written since any Pokémon was caught, let go, powered up, tagged, starred or named does not. A number, which is
 * short to keep and tells one export from another but by a rare chance.
 */
export function exportPrint(rows: readonly Row[]): number {
  const text = rows
    .map(({ id, cp, favourite, nickname, tags }) => [id, cp, favourite, nickname, ...tags].join())
    .join('\n');

  let print = 0;

  for (let at = 0; at < text.length; at += 1) {
    print = (print * 31 + text.charCodeAt(at)) % 0x7fffffff;
  }

  return print;
}
