/**
 * What the Search page draws under the query: the reader's own Pokémon the search finds, the ones it might, and the
 * pills it could not check, sorted the way the game's storage screen sorts.
 *
 * The verdicts are `judge.ts`'s, and the split follows them: a `yes` is a match, a `no` is left out, and an `unsure` is
 * drawn after the matches as one that might be. The pills named under them are the ones that left some Pokémon unsure,
 * which is the reader's cue that the answer is the export's limit and not the search's.
 */

import type { GameData } from '../core/game-master.mts';
import { ICON_BASE, spriteOf } from '../pokedex/icons.js';
import { KEY_PREFIX } from '../storage-namespace.js';
import { loadChoice, storeChoice } from '../stored-choice.js';
import type { Row } from '../tools/inventory/snapshot.mts';
import type { Verdict } from './judge.js';
import { isGroup, leafText, type Leaf, type Node } from './tree.js';

/**
 * The orders the sort button offers, as the game lists them — minus HP: the card no longer shows HP's bar or any other
 * visual that would tell a reader why their results came back in a particular HP-driven order.
 */
export const SORTS = [
  { id: 'recent', label: 'Recent' },
  { id: 'favourite', label: 'Favourite' },
  { id: 'number', label: 'Number' },
  { id: 'cp', label: 'CP' },
  { id: 'name', label: 'Name' },
] as const;

export type Sort = (typeof SORTS)[number]['id'];

/** The order the reader last picked, a choice of how they look rather than part of what they searched for. */
export const SORT_KEY = `${KEY_PREFIX}search:sort`;

const isSort = (value: unknown): value is Sort => SORTS.some(({ id }) => id === value);

/** The order last picked, or Recent, the game's own default, where storage holds none or will not answer. */
export const loadSort = (): Sort => loadChoice(SORT_KEY, isSort) ?? 'recent';

/** Keeps the order for the next visit. */
export const storeSort = (sort: Sort) => storeChoice(SORT_KEY, sort);

/**
 * A regional variant, as the game names it — `Alola` → `Alolan` — so a species that lives in more than one reads as
 * the game's own `Alolan Raichu` rather than a flat `Raichu`.
 */
const REGIONS: Record<string, string> = {
  Alola: 'Alolan',
  Hisui: 'Hisuian',
  Galar: 'Galarian',
  Paldea: 'Paldean',
};

/**
 * The name with the form worked in: `Alolan Raichu` for a regional variant, `Unown (R)` for a single-letter form, and
 * the species alone where there is no form.
 */
const withForm = (species: string, form: string | null): string => {
  if (form === null) {
    return species;
  }

  if (form in REGIONS) {
    return `${REGIONS[form]} ${species}`;
  }

  return `${species} (${form})`;
};

/**
 * The name the game shows on a Pokémon: its nickname, else its species — with the form worked in for a species that
 * lives in more than one, since the sprite says the form as a look but never as a word.
 */
export const shownName = (row: Row) => row.nickname ?? withForm(row.species ?? 'Unknown', row.form);

/** A missing number sorts after every number, as a species the game data does not know sorts last by dex. */
const last = (value: number | null) => value ?? Infinity;

/** Newest catch first, a Pokémon with no catch time after them in the export's own order. */
function recent(one: Row, two: Row) {
  if (one.caught === two.caught) {
    return one.index - two.index;
  }

  return one.caught === null ? 1 : two.caught === null ? -1 : two.caught - one.caught;
}

const ORDERS: Record<Sort, (one: Row, two: Row) => number> = {
  recent,
  favourite: (one, two) => Number(two.favourite) - Number(one.favourite),
  number: (one, two) => last(one.dex) - last(two.dex),
  cp: (one, two) => (two.cp ?? 0) - (one.cp ?? 0),
  name: (one, two) => shownName(one).localeCompare(shownName(two)),
};

/** `rows` in the order `sort` puts them, ties falling to Recent. */
export const sorted = (rows: readonly Row[], sort: Sort): Row[] =>
  rows.toSorted((one, two) => ORDERS[sort](one, two) || recent(one, two));

/** The matches, the Pokémon that might match, and the pills that could not be checked. */
export interface Results {
  sure: Row[];
  unsure: Row[];
  unchecked: string[];
}

function leavesOf(node: Node): Leaf[] {
  return isGroup(node) ? node.parts.flatMap(leavesOf) : [node];
}

/** `rows` split by what `judge` makes of `tree`. */
export function resultsOf(tree: Node, rows: readonly Row[], judge: (node: Node, row: Row) => Verdict): Results {
  const sure: Row[] = [];
  const unsure: Row[] = [];

  for (const row of rows) {
    const verdict = judge(tree, row);

    if (verdict === 'yes') {
      sure.push(row);
    } else if (verdict === 'unsure') {
      unsure.push(row);
    }
  }

  const unchecked = new Set<string>();

  for (const leaf of leavesOf(tree)) {
    const text = leafText(leaf);

    if (text !== null && !unchecked.has(text) && unsure.some((row) => judge(leaf, row) === 'unsure')) {
      unchecked.add(text);
    }
  }

  return { sure, unsure, unchecked: [...unchecked] };
}

/**
 * Each Pokémon's picture: its own form's, or its costume's, in its shiny colouring where it is shiny and the game has
 * one, and the species' where the game data has no such form. A costume is looked for among the forms first, where the
 * newer ones are, then among the costumes the game data keeps apart from them, such as Cubone's `Fall 2023`. Null for a
 * species the game data does not know.
 */
export function sprites({ forms, costumes }: Pick<GameData, 'forms' | 'costumes'>): (row: Row) => string | null {
  const byName = new Map<string, { icon: string | null; shiny: string | null }>();

  for (const form of forms) {
    const key = `${form.dex} ${form.form ?? ''}`;

    if (!byName.has(key)) {
      byName.set(key, form);
    }
  }

  for (const costume of costumes) {
    const key = `${costume.dex} ${costume.name}`;

    if (!byName.has(key)) {
      byName.set(key, costume);
    }
  }

  return (row) => {
    if (row.dex === null) {
      return null;
    }

    const costume = row.costume?.length === 1 ? row.costume[0] : undefined;
    const art =
      (costume === undefined ? undefined : byName.get(`${row.dex} ${costume}`)) ??
      byName.get(`${row.dex} ${row.form ?? ''}`);

    if (art === undefined) {
      return spriteOf(row.dex, row.shiny, {});
    }

    if (art.icon === null) {
      return spriteOf(row.dex, row.shiny, { [row.dex]: null });
    }

    return ICON_BASE + (row.shiny && art.shiny !== null ? art.shiny : art.icon);
  };
}
