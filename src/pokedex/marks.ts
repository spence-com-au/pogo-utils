/**
 * What the reader has marked as registered on the Pokédex page, and what that leaves for the filters to watch: the feed
 * filters in the PGSharp backup and the Live PokeMap display filter are both what is missing here.
 *
 * A Pokédex mark says a Pokédex slot is registered rather than wanted, so a browser that has marked nothing is missing
 * everything, and a species new to the game is missing until it is marked. Stored under `KEY_PREFIX` like every other
 * choice this app keeps, so `src/backup.ts`'s sweep carries them without being told they exist.
 */

import { ENTRIES, HUNTS, type Entry, type HuntId, type Slot } from './entries.js';
import { applyBackup } from '../backup.js';
import { KEY_PREFIX } from '../storage-namespace.js';
import { load, toggle } from '../stored-list.js';

/** Where each hunt's Pokédex marks made by hand are stored, as a list of `Slot.key`. */
export const MARK_KEYS: Readonly<Record<HuntId, string>> = {
  shiny: `${KEY_PREFIX}pokedex:marks:shiny`,
  xxl: `${KEY_PREFIX}pokedex:marks:xxl`,
  xxs: `${KEY_PREFIX}pokedex:marks:xxs`,
  perfect: `${KEY_PREFIX}pokedex:marks:perfect`,
};

/** Where each hunt's export marks are stored, likewise. A slot marked both ways is in both lists. */
export const EXPORT_MARK_KEYS: Readonly<Record<HuntId, string>> = {
  shiny: `${KEY_PREFIX}pokedex:export-marks:shiny`,
  xxl: `${KEY_PREFIX}pokedex:export-marks:xxl`,
  xxs: `${KEY_PREFIX}pokedex:export-marks:xxs`,
  perfect: `${KEY_PREFIX}pokedex:export-marks:perfect`,
};

/** Every key `loadMarks` reads, for a page to hear of a change to any. */
export const ALL_MARK_KEYS: readonly string[] = [MARK_KEYS, EXPORT_MARK_KEYS].flatMap((keys) => Object.values(keys));

/**
 * Each hunt's marked slots, by `Slot.key`. A key no slot has, as one is left by a form `pokedex.ts` has since renamed,
 * marks nothing and is kept all the same, so undoing the rename brings the mark back.
 */
export type Marks = Readonly<Record<HuntId, ReadonlySet<string>>>;

const isKey = (value: unknown): value is string => typeof value === 'string';

/** The marks kept under all of `lists` together. */
const loadFrom = (...lists: readonly (typeof MARK_KEYS)[]): Marks =>
  Object.fromEntries(
    HUNTS.map(({ id }) => [id, new Set(lists.flatMap((keys) => load(keys[id], isKey)))]),
  ) as unknown as Marks;

export const loadMarks = () => loadFrom(MARK_KEYS, EXPORT_MARK_KEYS);

/** The marks made from PGSharp's export, which the reader cannot take off by hand. */
export const loadExportMarks = () => loadFrom(EXPORT_MARK_KEYS);

/**
 * What is marked once `key` is marked if it was not, or unmarked if it was — or why nothing changed: it is an export
 * mark, or storage refused the write. Not applied regardless, since the filters read the Pokédex marks from storage
 * when they are built: one held only by the page would have PGSharp alert on what the page shows as registered.
 */
export function toggleMark(hunt: HuntId, key: string): Marks | 'from-export' | 'unsaved' {
  if (loadExportMarks()[hunt].has(key)) {
    return 'from-export';
  }

  return toggle(MARK_KEYS[hunt], isKey, key) === null ? 'unsaved' : loadMarks();
}

/** Slots to mark, or to take the marks off, by hunt and `Slot.key`. */
export type MarkChanges = Readonly<Record<HuntId, readonly string[]>>;

/**
 * What is marked once the export has marked `adds`, and `removes` are not marked by it or by hand, built on what
 * storage holds now, or null when storage refused the write. All of it or none, as for a site backup: a store near its
 * quota may take one hunt's list and refuse the next.
 */
export function changeMarks(adds: MarkChanges, removes?: MarkChanges): Marks | null {
  const byHand = loadFrom(MARK_KEYS);
  const fromExport = loadExportMarks();

  try {
    applyBackup(
      HUNTS.flatMap(({ id }) => {
        const dropped = new Set(removes?.[id]);
        const left = (keys: Iterable<string>) => [...new Set(keys)].filter((key) => !dropped.has(key));

        return [
          [MARK_KEYS[id], left(byHand[id])],
          [EXPORT_MARK_KEYS[id], left([...fromExport[id], ...adds[id]])],
        ];
      }),
    );

    return loadMarks();
  } catch {
    return null;
  }
}

/** What a hunt has yet to register of a species. */
export const missingOf = (entry: Entry, hunt: HuntId, marks: Marks): readonly Slot[] =>
  entry.slots[hunt].filter(({ key }) => !marks[hunt].has(key));

/**
 * The dex numbers of the species a hunt is missing something of that the wild turns up, out of `among`. Numbers because
 * they are all PGSharp and Live PokeMap store, which is also why a species stays here until every form of it that
 * spawns is marked: neither can be asked for one form and not another.
 */
export const watchedFor = (hunt: HuntId, marks: Marks, among: readonly Entry[] = ENTRIES): number[] =>
  among.filter((entry) => missingOf(entry, hunt, marks).some(({ spawns }) => spawns)).map(({ dex }) => dex);
