/**
 * Pokédex marks from PGSharp's export: a Pokémon the reader holds is one their Pokédex has registered, so a shiny marks
 * its form's shiny and an XXL, an XXS or a 100% marks its species'.
 *
 * Reading an export only ever adds marks, since what is registered stays so once the Pokémon is transferred or traded
 * away. An export that was not the reader's own marks what they never registered, so Forget can take its marks off.
 */

import { declaredAsForms, ENTRY_BY_DEX, HUNTS, type Entry, type HuntId } from './entries.js';
import { changeMarks, loadMarks, MARK_KEYS, type MarkChanges } from './marks.js';
import { FITS, placeOf } from './owned.js';
import type { Unmark } from '../inventory-store.js';
import { announceSave } from '../saved-elsewhere.js';
import { squash, type Row } from '../tools/inventory/snapshot.mts';

/**
 * The key of the Pokédex slot a Pokémon's form is, or null where the export does not settle it: marked on a guess, a
 * form the reader lacks is one the filters stop watching for.
 *
 * `rowsOf` fills in the form of every row, so the guesses among them are told apart here. It files a form the game
 * master lacks under the plainest, with a note. Where a species is its forms, it also takes the plainest for one the
 * export leaves unset, as `A` for an Unown, and works out the one under a costume the game master has as a form.
 *
 * Where the forms are the male and the female, the gender says which.
 */
function formOf(entry: Entry, { form, gender, costume, notes, raw }: Row): string | null {
  const costumed = raw.costume === 0 && costume?.length !== 0;
  const named = !costumed && squash(raw.formName).endsWith(squash(form ?? ''));

  if (notes.length > 0 || (declaredAsForms(entry.species) && !named)) {
    return null;
  }

  return placeOf(entry, form) ?? (gender === null ? null : placeOf(entry, gender));
}

const NONE: MarkChanges = { shiny: [], xxl: [], xxs: [], perfect: [] };

/** The Pokédex slots `rows` registers, whether or not they are marked already. */
export function heldIn(rows: readonly Row[]): MarkChanges {
  const held = Object.fromEntries(HUNTS.map(({ id }) => [id, new Set<string>()])) as Record<HuntId, Set<string>>;

  for (const row of rows) {
    const entry = row.dex === null ? undefined : ENTRY_BY_DEX.get(row.dex);

    if (!entry) {
      continue;
    }

    for (const { id } of HUNTS) {
      if (!FITS[id](row)) {
        continue;
      }

      const slot = id === 'shiny' ? formOf(entry, row) : String(entry.dex);

      for (const { key } of entry.slots[id]) {
        if (key === slot) {
          held[id].add(key);
        }
      }
    }
  }

  return Object.fromEntries(HUNTS.map(({ id }) => [id, [...held[id]]])) as unknown as MarkChanges;
}

/** Marks `held` or takes its marks off, and tells an open page of each hunt changed. Answers whether that was saved. */
function setMarked(held: MarkChanges, on: boolean): boolean {
  const before = loadMarks();
  const after = on ? changeMarks(held) : changeMarks(NONE, held);

  if (after === null) {
    return false;
  }

  // Marks either only came or only went, so a hunt that changed has more of them or fewer.
  for (const { id } of HUNTS) {
    if (before[id].size !== after[id].size) {
      announceSave(MARK_KEYS[id]);
    }
  }

  return true;
}

/**
 * Marks what `rows` holds and is not marked. Nothing is written where there is nothing to add, as on most visits. A
 * refusal is told on the console alone, since nobody pressed anything and the next read tries again.
 *
 * Answers what takes every mark `rows` stands for off again, whoever made it, since a mark does not say, or null where
 * none of them is marked.
 */
export function markHeld(rows: readonly Row[]): Unmark | null {
  const held = heldIn(rows);

  const areMarked = () => {
    const marks = loadMarks();

    return HUNTS.flatMap(({ id }) => held[id].map((key) => marks[id].has(key)));
  };

  if (areMarked().includes(false) && !setMarked(held, true)) {
    console.error('the browser would not save the Pokédex marks made from the export');
  }

  return areMarked().includes(true) ? () => setMarked(held, false) : null;
}
