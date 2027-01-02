/**
 * What the reader has marked as registered on the Pokédex page, and what that leaves for the filters to watch: the feed
 * filters in the PGSharp backup and the Live PokeMap display filter are both what is missing here.
 *
 * A Pokédex mark says something is registered rather than wanted, so a browser that has marked nothing is missing
 * everything, and a species new to the game is missing until it is marked. The filters watch for the hunts alone, so a
 * mark on any other entry tile, such as Lucky, changes only what its entry says. Stored in `localStorage` like every
 * other choice this app keeps, so `src/backup.ts`'s sweep carries them without being told they exist.
 */

import { ENTRIES, HUNTS, isLeftOut, type Entry, type HuntId, type Slot } from './entries.js';
import { applyBackup } from '../backup.js';
import { load, toggle } from '../stored-list.js';

/** The lists of marks: each hunt's, of `Slot.key`, and `tiles`, of `tileKey` for the entry tiles that are no hunt's. */
export const MARK_LISTS = [...HUNTS.map(({ id }) => id), 'tiles'] as const;

export type MarkList = (typeof MARK_LISTS)[number];

/** Where each list's marks made by hand are stored. */
export const MARK_KEYS: Readonly<Record<MarkList, string>> = {
  shiny: 'pokedex:marks:shiny',
  xxl: 'pokedex:marks:xxl',
  xxs: 'pokedex:marks:xxs',
  perfect: 'pokedex:marks:perfect',
  tiles: 'pokedex:marks:tiles',
};

/** Where each list's export marks are stored. What is marked both ways is in both. */
export const EXPORT_MARK_KEYS: Readonly<Record<MarkList, string>> = {
  shiny: 'pokedex:export-marks:shiny',
  xxl: 'pokedex:export-marks:xxl',
  xxs: 'pokedex:export-marks:xxs',
  perfect: 'pokedex:export-marks:perfect',
  tiles: 'pokedex:export-marks:tiles',
};

/** An entry tile that takes a mark and is no hunt's, a Mega's by its `Form.tempEvolution`. */
export type TileId = 'lucky' | `mega-${number}` | 'gigantamax' | 'shadow' | 'purified';

/** What such a tile's mark is stored under, as `6/mega-2`. */
export const tileKey = (dex: number, tile: TileId) => `${dex}/${tile}`;

/** Every key `loadMarks` reads, for a page to hear of a change to any. */
export const ALL_MARK_KEYS: readonly string[] = [MARK_KEYS, EXPORT_MARK_KEYS].flatMap((keys) => Object.values(keys));

/**
 * What is marked in each list. A key nothing has, as one is left by a form `pokedex.ts` has since renamed, marks
 * nothing and is kept all the same, so undoing the rename brings the mark back.
 */
export type Marks = Readonly<Record<MarkList, ReadonlySet<string>>>;

const isKey = (value: unknown): value is string => typeof value === 'string';

/** The marks kept under all of `lists` together. */
const loadFrom = (...lists: readonly (typeof MARK_KEYS)[]): Marks =>
  Object.fromEntries(
    MARK_LISTS.map((list) => [list, new Set(lists.flatMap((keys) => load(keys[list], isKey)))]),
  ) as unknown as Marks;

export const loadMarks = () => loadFrom(MARK_KEYS, EXPORT_MARK_KEYS);

/** The marks made from PGSharp's export, the one open now or any read before it. */
export const loadExportMarks = () => loadFrom(EXPORT_MARK_KEYS);

/** What to mark, or to take the marks off, in each list. */
export type MarkChanges = Readonly<Record<MarkList, readonly string[]>>;

export const NO_MARKS: MarkChanges = { shiny: [], xxl: [], xxs: [], perfect: [], tiles: [] };

/**
 * What is marked once `key` is marked if it was not, or unmarked if it was — or why nothing changed: it is marked and
 * the export open now holds it, `inExport` being what `heldIn` finds there, or storage refused the write. Not applied
 * regardless, since the filters read the Pokédex marks from storage when they are built: one held only by the page
 * would have PGSharp alert on what the page shows as registered.
 *
 * What that export holds stays, as its next read would mark it again. Any other export mark comes off, since the export
 * that made it can have been another trainer's, and the one made by hand with it, so that one press is enough.
 */
export function toggleMark(
  list: MarkList,
  key: string,
  inExport: MarkChanges = NO_MARKS,
): Marks | 'in-export' | 'unsaved' {
  if (inExport[list].includes(key) && loadMarks()[list].has(key)) {
    return 'in-export';
  }

  if (loadExportMarks()[list].has(key)) {
    return changeMarks(NO_MARKS, { ...NO_MARKS, [list]: [key] }) ?? 'unsaved';
  }

  return toggle(MARK_KEYS[list], isKey, key) === null ? 'unsaved' : loadMarks();
}

/**
 * What is marked once the export has marked `adds`, and `removes` are not marked by it or by hand, built on what
 * storage holds now, or null when storage refused the write. All of it or none, as for a site backup: a store near its
 * quota may take one list and refuse the next.
 */
export function changeMarks(adds: MarkChanges, removes?: MarkChanges): Marks | null {
  const byHand = loadFrom(MARK_KEYS);
  const fromExport = loadExportMarks();

  try {
    applyBackup(
      MARK_LISTS.flatMap((list) => {
        const dropped = new Set(removes?.[list]);
        const left = (keys: Iterable<string>) => [...new Set(keys)].filter((key) => !dropped.has(key));

        return [
          [MARK_KEYS[list], left(byHand[list])],
          [EXPORT_MARK_KEYS[list], left([...fromExport[list], ...adds[list]])],
        ];
      }),
    );

    return loadMarks();
  } catch {
    return null;
  }
}

/**
 * What a hunt has yet to register of a species. Where the game leaves the species out until then, that is only what
 * spawns, so Meltan's 100% is missing and Mew's is not.
 */
export const missingOf = (entry: Entry, hunt: HuntId, marks: Marks): readonly Slot[] =>
  entry.slots[hunt].filter(({ key, spawns }) => !marks[hunt].has(key) && (spawns || !isLeftOut(entry, hunt)));

/**
 * The dex numbers of the species a hunt is missing something of that the wild turns up, out of `among`. Numbers because
 * they are all PGSharp and Live PokeMap store, which is also why a species stays here until every form of it that
 * spawns is marked: neither can be asked for one form and not another.
 */
export const watchedFor = (hunt: HuntId, marks: Marks, among: readonly Entry[] = ENTRIES): number[] =>
  among.filter((entry) => missingOf(entry, hunt, marks).some(({ spawns }) => spawns)).map(({ dex }) => dex);
