/**
 * What the Search page draws under the query: the reader's own Pokémon the search finds, sorted the way the game's
 * storage screen sorts, or the pills it could not check.
 *
 * The verdicts are `judge.ts`'s. A `yes` is a match and a `no` is left out, but a single `unsure` leaves no results at
 * all: a list missing some of what the game would find, or holding some of what it would not, would be read as the
 * game's own answer. So the page names the pills that left some Pokémon unsure instead, which is the reader's cue that
 * the export cannot answer this search and the game can.
 */

import type { GameData } from '../core/game-master.mts';
import { ICON_BASE, spriteOf } from '../pokedex/icons.js';
import { KEY_PREFIX } from '../storage-namespace.js';
import { loadChoice, storeChoice } from '../stored-choice.js';
import type { Row } from '../tools/inventory/snapshot.mts';
import { ALOLA, GALAR, HISUI, PALDEA } from '../pokemon/pokedex.js';
import { regionOf, type Verdict } from './judge.js';
import { isGroup, leafText, type Leaf, type Node } from './tree.js';

/** The game's six orders, as its sort button lists them. */
export const SORTS = [
  { id: 'recent', label: 'Recent' },
  { id: 'favourite', label: 'Favourite' },
  { id: 'number', label: 'Number' },
  { id: 'hp', label: 'HP' },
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

/** The adjective each region `regionOf` names puts before a species, as the Pokédex spells it. */
const ADJECTIVES: Record<string, string> = { alola: ALOLA, galar: GALAR, hisui: HISUI, paldea: PALDEA };

/**
 * The name with the form worked in: a regional variant takes its region's adjective (`Alolan Raichu`, `Galarian
 * Darmanitan`), keeping whatever sub-form word follows the region in parens (`Paldean Tauros (Aqua)`, `Galarian
 * Darmanitan (Zen)`) but for `Standard`, the game master's name for the everyday Galarian Darmanitan. Any other form
 * goes in parens, so a single-letter Unown reads `Unown (R)` and a Deoxys form `Deoxys (Attack)`.
 */
const withForm = (species: string, form: string | null): string => {
  if (form === null) {
    return species;
  }

  const region = regionOf(form);

  if (region === null) {
    return `${species} (${form})`;
  }

  const sub = form.split(' ').slice(1).join(' ');

  return sub === '' || sub === 'Standard'
    ? `${ADJECTIVES[region]} ${species}`
    : `${ADJECTIVES[region]} ${species} (${sub})`;
};

/**
 * The name the card shows: the nickname, else the species with its form worked in. The game shows the species alone —
 * an Alolan Rattata is `Rattata` there, as `species.ts` says — and leaves the form to the sprite, which here would
 * leave a reader telling two forms apart by their colours.
 */
export const shownName = (row: Row) => row.nickname ?? withForm(row.species ?? 'Unknown', row.form);

/**
 * The name the sort reads, which keeps a form-folded Pokémon under its species's own letter — `Alolan Marowak` sorts
 * under `M`, not `A` — so sorting by name reads the way the game's own list does.
 */
const sortName = (row: Row) => row.nickname ?? row.species ?? 'Unknown';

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
  hp: (one, two) => two.hp - one.hp,
  cp: (one, two) => two.cp - one.cp,
  name: (one, two) => sortName(one).localeCompare(sortName(two)),
};

/** `rows` in the order `sort` puts them, ties falling to Recent. */
export const sorted = (rows: readonly Row[], sort: Sort): Row[] =>
  rows.toSorted((one, two) => ORDERS[sort](one, two) || recent(one, two));

/**
 * The matches, or, where some Pokémon could not be judged, the pills that could not be checked and no matches at all.
 * `unchecked` is never empty, as a Pokémon is unsure only through a pill that is.
 */
export type Results = { matches: Row[] } | { unchecked: string[] };

function leavesOf(node: Node): Leaf[] {
  return isGroup(node) ? node.parts.flatMap(leavesOf) : [node];
}

/** The `rows` `judge` finds `tree` true of, or the pills it could not judge of some of them. */
export function resultsOf(tree: Node, rows: readonly Row[], judge: (node: Node, row: Row) => Verdict): Results {
  const matches: Row[] = [];
  const unsure: Row[] = [];

  for (const row of rows) {
    const verdict = judge(tree, row);

    if (verdict === 'yes') {
      matches.push(row);
    } else if (verdict === 'unsure') {
      unsure.push(row);
    }
  }

  if (unsure.length === 0) {
    return { matches };
  }

  const unchecked = new Set<string>();

  for (const leaf of leavesOf(tree)) {
    const text = leafText(leaf);

    if (text !== null && !unchecked.has(text) && unsure.some((row) => judge(leaf, row) === 'unsure')) {
      unchecked.add(text);
    }
  }

  return { unchecked: [...unchecked] };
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
