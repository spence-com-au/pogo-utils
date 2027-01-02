/**
 * Pokédex marks from PGSharp's export: a Pokémon the reader holds is one their Pokédex has registered, so a shiny marks
 * its form's shiny, and an XXL, a Lucky one or the like marks that of its species.
 *
 * Reading an export only ever adds marks, since what is registered stays so once the Pokémon is transferred or traded
 * away, and the reader cannot take one off by hand while the export holds it, even where they had marked the slot
 * first. An export that was not the reader's own marks what they never registered, so Forget can take its marks off,
 * and a press takes off one that it left behind.
 */

import { ENTRY_BY_DEX, HUNTS, type Entry } from './entries.js';
import {
  changeMarks,
  EXPORT_MARK_KEYS,
  loadExportMarks,
  loadMarks,
  MARK_LISTS,
  NO_MARKS,
  tileKey,
  type MarkChanges,
  type MarkList,
  type TileId,
} from './marks.js';
import { FITS } from './owned.js';
import { fold } from '../pokemon/names.js';
import { declaredAsForms, placeOf } from '../pokemon/variants.js';
import { announceSave } from '../saved-elsewhere.js';
import type { Row } from '../inventory/snapshot.mts';

/**
 * The key of the Pokédex slot a Pokémon's form is, or null where the export does not settle it: marked on a guess, a
 * form the reader lacks is one the filters stop watching for.
 *
 * `rowsOf` fills in the form of every row, so the guesses among them are told apart here. It files a form the game
 * master lacks under the plainest, with a note. Where a species is its forms, it also takes the plainest for one the
 * export leaves unset, as `A` for an Unown, and works out the one under a costume the game master has as a form. That
 * is no guess where the costume is named for its form, as Sinistea's `P Halloween 2026 01` is for `Phony`, or where one
 * form alone has its shiny in the game, as Gimmighoul's Roaming Form has.
 *
 * Where the forms are the male and the female, the gender says which.
 */
export function formOf(entry: Entry, { form, gender, costume, notes, raw }: Row): string | null {
  const costumed = raw.costume === 0 && costume?.length !== 0;
  const named = costumed
    ? costume?.[0]?.startsWith(`${form?.charAt(0)} `)
    : fold(raw.formName).endsWith(fold(form ?? ''));

  if (notes.length > 0) {
    return null;
  }

  if (declaredAsForms(entry.species) && !named) {
    const [only, ...others] = entry.slots.shiny;

    return others.length === 0 ? (only?.key ?? null) : null;
  }

  return placeOf(entry, form) ?? (gender === null ? null : placeOf(entry, gender));
}

/** The entry tiles that are no hunt's which a Pokémon registers. A purified one was a Shadow first. */
function tilesFrom({ lucky, megaEvolved, max, shadow, purified }: Row) {
  const tiles: TileId[] = megaEvolved.map((evolution): TileId => `mega-${evolution}`);

  if (lucky) {
    tiles.push('lucky');
  }

  if (max === 'gigantamax') {
    tiles.push('gigantamax');
  }

  if (shadow || purified) {
    tiles.push('shadow');
  }

  if (purified) {
    tiles.push('purified');
  }

  return tiles;
}

/** What `rows` registers, whether or not it is marked already. */
export function heldIn(rows: readonly Row[]): MarkChanges {
  const held = Object.fromEntries(MARK_LISTS.map((list) => [list, new Set<string>()])) as Record<MarkList, Set<string>>;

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

    for (const tile of tilesFrom(row)) {
      held.tiles.add(tileKey(entry.dex, tile));
    }
  }

  return Object.fromEntries(MARK_LISTS.map((list) => [list, [...held[list]]])) as unknown as MarkChanges;
}

/**
 * Makes an export mark of what `rows` holds and has none, and tells an open page. Nothing is written where there is
 * nothing to add, as on most visits. A refusal is told on the console alone, since nobody pressed anything and the next
 * read tries again. Answers whether everything `rows` holds is marked, which the phone panel says only then.
 */
export function markHeld(rows: readonly Row[]): boolean {
  const held = heldIn(rows);
  const marks = loadExportMarks();
  const fresh = MARK_LISTS.filter((list) => held[list].some((key) => !marks[list].has(key)));

  if (fresh.length === 0) {
    return true;
  }

  if (changeMarks(held) === null) {
    console.error('the browser would not save the Pokédex marks made from the export');
    return false;
  }

  for (const list of fresh) {
    announceSave(EXPORT_MARK_KEYS[list]);
  }

  return true;
}

/**
 * Takes off every mark `rows` stands for, one made by hand included, and tells an open page. Answers whether the
 * browser saved that.
 */
export function unmarkHeld(rows: readonly Row[]): boolean {
  const before = loadMarks();
  const after = changeMarks(NO_MARKS, heldIn(rows));

  if (after === null) {
    return false;
  }

  for (const list of MARK_LISTS) {
    if (after[list].size < before[list].size) {
      announceSave(EXPORT_MARK_KEYS[list]);
    }
  }

  return true;
}
