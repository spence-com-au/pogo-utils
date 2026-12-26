/**
 * What a Pokédex walk changes of the Pokédex marks: `pokedex.jsonl`, which `pnpm inventory dex` writes with a line for
 * each species the game has shown, read against what is marked.
 *
 * The game keeps a shiny apiece for a species' forms and one XXL, XXS and 100% for the lot, as the Pokédex slots do.
 * So a shiny goes to the form it was read off, where that is plain, and the other three to the species, whichever of
 * its forms the game drew them under.
 */

import { ENTRY_BY_DEX, HUNTS, type HuntId } from './entries.js';
import type { MarkChanges, Marks } from './marks.js';
import { placeOf } from './owned.js';
import { otherFile } from '../site-files.js';
import type { Entry as Line } from '../tools/inventory/pokedex-walk.mts';

/** One species of the walk's record, as much of it as the marks are read from. */
export interface WalkedSpecies extends Pick<Line, 'dex'> {
  forms: readonly WalkedForm[];
}

type WalkedForm = Pick<Line['forms'][number], 'form' | HuntId>;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const isForm = (value: unknown) =>
  isObject(value) &&
  (value.form === null ||
    typeof value.form === 'string' ||
    (isObject(value.form) && typeof value.form.unidentified === 'number')) &&
  HUNTS.every(({ id }) => value[id] === undefined || typeof value[id] === 'boolean');

const isSpecies = (value: unknown): value is WalkedSpecies =>
  isObject(value) &&
  ENTRY_BY_DEX.has(value.dex as number) &&
  Array.isArray(value.forms) &&
  value.forms.length > 0 &&
  value.forms.every(isForm);

/** A line's JSON, or undefined where it is none. */
function parsed(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

/** What the reader is told, beside why, where a file with nothing of a walk's record in it is refused. */
const TAKES = 'Import takes the pokedex.jsonl this site’s command-line tool makes.';

/**
 * The species in a walk's record. Throws at the first line that is not one, naming it, so a file that is something else
 * or was cut short marks nothing. The last line for a species is the one kept, so two walks' files joined together read
 * as the later of them.
 */
export function readWalk(text: string): readonly WalkedSpecies[] {
  const read = text.split('\n').flatMap((line, i): WalkedSpecies[] => {
    if (line.trim() === '') {
      return [];
    }

    const species = parsed(line);

    if (!isSpecies(species)) {
      const other = otherFile(text, 'walk');

      throw new Error(
        other === null
          ? `Line ${i + 1} does not read as a species.${i === 0 ? ` ${TAKES}` : ''}`
          : `Could not import that file: ${other} ${TAKES}`,
      );
    }

    return [species];
  });

  if (read.length === 0) {
    throw new Error(`That file has no species in it. ${TAKES}`);
  }

  return [...new Map(read.map((species) => [species.dex, species])).values()];
}

/**
 * What the marks lack of the walk and hold against it, with the species of each form that could not be placed, one for
 * every such form.
 *
 * A slot no line speaks for is left alone: a species the walk has no line for is one it never showed, and a form it has
 * none for, or could not name, is one it says nothing about. Within a line a category that is not `true` is one the
 * species has not registered, whether the game drew its tile empty or drew none.
 */
export function changesFrom(
  walk: readonly WalkedSpecies[],
  marks: Marks,
): { adds: MarkChanges; removes: MarkChanges; unplaced: readonly string[] } {
  const adds: Record<HuntId, string[]> = { shiny: [], xxl: [], xxs: [], perfect: [] };
  const removes: Record<HuntId, string[]> = { shiny: [], xxl: [], xxs: [], perfect: [] };
  const unplaced: string[] = [];

  for (const { dex, forms } of walk) {
    const entry = ENTRY_BY_DEX.get(dex);

    if (!entry) {
      continue;
    }

    // A form the walk could not name has no place.
    const placed = forms.map((line) => ({ ...line, place: isObject(line.form) ? null : placeOf(entry, line.form) }));

    // A species with no shiny to register has nothing a form could be placed on.
    if (entry.slots.shiny.length > 0) {
      unplaced.push(...placed.filter(({ place }) => place === null).map(() => entry.name));
    }

    for (const { id } of HUNTS) {
      for (const { key } of entry.slots[id]) {
        const said = id === 'shiny' ? placed.filter(({ place }) => place === key) : placed;
        const registered = said.some((form) => form[id] === true);

        if (said.length > 0 && registered !== marks[id].has(key)) {
          (registered ? adds : removes)[id].push(key);
        }
      }
    }
  }

  return { adds, removes, unplaced };
}
