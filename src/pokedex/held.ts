/**
 * Pokédex marks from PGSharp's export: a Pokémon the reader holds is one their Pokédex has registered, so a shiny marks
 * its form's shiny and an XXL, an XXS or a 100% marks its species'.
 *
 * Marks are only ever added, since what is registered stays so once the Pokémon is transferred or traded away.
 */

import { declaredAsForms, ENTRY_BY_DEX, HUNTS, type Entry, type HuntId } from './entries.js';
import { changeMarks, loadMarks, MARK_KEYS, type MarkChanges } from './marks.js';
import { placeOf } from './owned.js';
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

/** The Pokédex slots `rows` registers, whether or not they are marked already. */
export function heldIn(rows: readonly Row[]): MarkChanges {
  const held = Object.fromEntries(HUNTS.map(({ id }) => [id, new Set<string>()])) as Record<HuntId, Set<string>>;

  for (const row of rows) {
    const entry = row.dex === null ? undefined : ENTRY_BY_DEX.get(row.dex);

    if (!entry) {
      continue;
    }

    const { attack, defense, stamina } = row.iv;
    const whole = String(entry.dex);

    const keys: Record<HuntId, string | null> = {
      shiny: row.shiny ? formOf(entry, row) : null,
      xxl: row.size === 'XXL' ? whole : null,
      xxs: row.size === 'XXS' ? whole : null,
      perfect: attack + defense + stamina === 45 ? whole : null,
    };

    for (const { id } of HUNTS) {
      for (const { key } of entry.slots[id]) {
        if (key === keys[id]) {
          held[id].add(key);
        }
      }
    }
  }

  return Object.fromEntries(HUNTS.map(({ id }) => [id, [...held[id]]])) as unknown as MarkChanges;
}

/**
 * Marks what `rows` holds and is not marked, and tells an open page. Nothing is written where there is nothing to add,
 * as on most visits. A refusal is told on the console alone, since nobody pressed anything and the next read tries
 * again.
 */
export function markHeld(rows: readonly Row[]): void {
  const held = heldIn(rows);
  const marks = loadMarks();
  const fresh = HUNTS.filter(({ id }) => held[id].some((key) => !marks[id].has(key)));

  if (fresh.length === 0) {
    return;
  }

  if (changeMarks(held) === null) {
    console.error('the browser would not save the Pokédex marks made from the export');
    return;
  }

  for (const { id } of fresh) {
    announceSave(MARK_KEYS[id]);
  }
}
