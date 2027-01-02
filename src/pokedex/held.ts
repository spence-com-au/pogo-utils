/**
 * Pokédex marks from PGSharp's export: a Pokémon the reader holds is one their Pokédex has registered, so a shiny marks
 * its form's shiny, and an XXL, a Lucky one or the like marks that of its species.
 *
 * Reading an export only ever adds marks, since what is registered stays so once the Pokémon is transferred or traded
 * away, and the reader cannot take one off by hand, even where they had marked the slot first. They are one trainer's:
 * `inventory-store.ts` refuses an export of another's until Forget has taken them off.
 */

import { ENTRY_BY_DEX, HUNTS, type Entry } from './entries.js';
import {
  changeMarks,
  EXPORT_MARK_KEYS,
  loadExportMarks,
  MARK_LISTS,
  tileKey,
  type MarkList,
  type TileId,
} from './marks.js';
import { MARKS_TRAINER, marksTrainer } from './marks-trainer.js';
import { FITS } from './owned.js';
import { fold } from '../pokemon/names.js';
import { declaredAsForms, placeOf } from '../pokemon/variants.js';
import { announceSave } from '../saved-elsewhere.js';
import type { Row, Trainer } from '../inventory/snapshot.mts';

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
export function heldIn(rows: readonly Row[]): Readonly<Record<MarkList, readonly string[]>> {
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

  return Object.fromEntries(MARK_LISTS.map((list) => [list, [...held[list]]])) as Record<MarkList, string[]>;
}

/**
 * Makes an export mark of what `rows` holds and has none, keeps that the marks are `trainer`'s and tells an open page.
 * An export that names nobody leaves whose they are as it was. Nothing is written where there is nothing to add, as on
 * most visits. A refusal is told on the console alone, since nobody pressed anything and the next read tries again.
 * Answers whether everything `rows` holds is marked, which the phone panel says only then.
 */
export function markHeld(rows: readonly Row[], trainer: Trainer | null = null): boolean {
  const held = heldIn(rows);
  const marks = loadExportMarks();
  const fresh = MARK_LISTS.filter((list) => held[list].some((key) => !marks[list].has(key)));
  const before = marksTrainer();
  const name = trainer?.name ?? before;

  if (fresh.length === 0 && name === before) {
    return true;
  }

  if (changeMarks(held, name) === null) {
    console.error('the browser would not save the Pokédex marks made from the export');
    return false;
  }

  for (const key of [...fresh.map((list) => EXPORT_MARK_KEYS[list]), ...(name === before ? [] : [MARKS_TRAINER])]) {
    announceSave(key);
  }

  return true;
}

/**
 * Takes off every export mark, one made by hand as well included, with whose they were, and tells an open page. That
 * is more than the Pokémon last read stand for, since one transferred since has left its marks. Answers whether the
 * browser saved that.
 */
export function unmarkExport(): boolean {
  const marks = loadExportMarks();

  if (changeMarks({ shiny: [], xxl: [], xxs: [], perfect: [], tiles: [] }, null, marks) === null) {
    return false;
  }

  for (const list of MARK_LISTS) {
    if (marks[list].size > 0) {
      announceSave(EXPORT_MARK_KEYS[list]);
    }
  }

  announceSave(MARKS_TRAINER);

  return true;
}
