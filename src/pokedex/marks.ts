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

/** Where each hunt's Pokédex marks are stored, as a list of `Slot.key`. */
export const MARK_KEYS: Readonly<Record<HuntId, string>> = {
  shiny: `${KEY_PREFIX}pokedex:marks:shiny`,
  xxl: `${KEY_PREFIX}pokedex:marks:xxl`,
  xxs: `${KEY_PREFIX}pokedex:marks:xxs`,
  perfect: `${KEY_PREFIX}pokedex:marks:perfect`,
};

/**
 * Each hunt's marked slots, by `Slot.key`. A key no slot has, as one is left by a form `pokedex.ts` has since renamed,
 * marks nothing and is kept all the same, so undoing the rename brings the mark back.
 */
export type Marks = Readonly<Record<HuntId, ReadonlySet<string>>>;

const isKey = (value: unknown): value is string => typeof value === 'string';

export const loadMarks = (): Marks =>
  Object.fromEntries(HUNTS.map(({ id }) => [id, new Set(load(MARK_KEYS[id], isKey))])) as unknown as Marks;

/**
 * What is marked once `key` is marked if it was not, or unmarked if it was — or null when storage refused the write.
 * Not applied regardless, since the filters read the Pokédex marks from storage when they are built: one held only by
 * the page would have PGSharp alert on what the page shows as registered.
 */
export function toggleMark(hunt: HuntId, key: string): Marks | null {
  const written = toggle(MARK_KEYS[hunt], isKey, key);

  return written && { ...loadMarks(), [hunt]: written };
}

/** Slots to mark, or to take the marks off, by hunt and `Slot.key`. */
export type MarkChanges = Readonly<Record<HuntId, readonly string[]>>;

/**
 * What is marked once `adds` are marked and `removes` are not, built on what storage holds now, or null when storage
 * refused the write. All of it or none, as for a site backup: a store near its quota may take one hunt's list and
 * refuse the next.
 */
export function changeMarks(adds: MarkChanges, removes?: MarkChanges): Marks | null {
  const held = loadMarks();
  const next = Object.fromEntries(
    HUNTS.map(({ id }) => {
      const dropped = new Set(removes?.[id]);

      return [id, new Set([...held[id], ...adds[id]].filter((key) => !dropped.has(key)))];
    }),
  ) as unknown as Marks;

  try {
    applyBackup(HUNTS.map(({ id }) => [MARK_KEYS[id], [...next[id]]]));

    return next;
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
