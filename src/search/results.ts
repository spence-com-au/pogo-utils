/**
 * What the Search page draws under the query: the reader's own Pokémon the search finds, sorted the way the game's
 * storage screen sorts, or the pills it could not check.
 *
 * The verdicts are `judge.ts`'s. A `yes` is a match and a `no` is left out, but a single `unsure` leaves no results at
 * all: a list missing some of what the game would find, or holding some of what it would not, would be read as the
 * game's own answer. So the page names the pills that left some Pokémon unsure instead, and says why the export cannot
 * answer them (`whyUnchecked`), which is the reader's cue that the game can.
 *
 * Except for a Pokémon that is unsure because of what it is rather than what the search asks. It is set aside and
 * counted with the reason, which keeps the list from being read as the whole answer, and the Pokémon that were judged
 * are shown. There are two:
 *
 * - An unknown Pokémon, one of a species, in a form, in a costume or with a move the bundled game data does not know
 *   yet. One new species in an export would otherwise hide the whole list behind every pill of every search, and one
 *   new costume behind every search for a costume.
 * - One with Hidden Power, whose type the export does not say, where that type is all that is in doubt. One Unown,
 *   which has no other fast move, would otherwise hide the list behind nearly every search for a move's type.
 */

import type { Row } from '../inventory/snapshot.mts';
import { formTitle } from '../pokemon/forms.js';
import { regionOf, VARIANT_REGIONS } from '../pokemon/regions.js';
import { unnamed, withoutHiddenPower, type Verdict } from './judge.js';
import { ivTotal, MOST_IV, unquoted } from './atoms.js';
import { expanded, isReference } from './references.js';
import { RANGES_BY_ID, TERMS_BY_ID } from './terms.js';
import { isGroup, leafLabel, leafText, type AtomLeaf, type Leaf, type Lookup, type Node } from './tree.js';
import { sortInGroup, sortKeys, sortOf, type Sort, type SortKey, type View } from './view.js';

/**
 * Where the sort was kept before the link carried it. Nothing reads it now: a link without a sort opens in Recent
 * wherever it is opened, which a stored sort standing in for the missing one would undo.
 */
export const STORED_SORT_KEY = 'search:sort';

/** Drops the sort an earlier visit kept, so a site backup stops carrying a choice nothing reads. */
export function forgetStoredSort() {
  try {
    localStorage.removeItem(STORED_SORT_KEY);
  } catch {
    // Storage that will not answer holds nothing worth clearing, or clears it on a later visit.
  }
}

/**
 * The name with the form worked in: a regional variant takes its region's adjective (`Alolan Raichu`, `Galarian
 * Darmanitan`), keeping whatever sub-form word follows the region in parens (`Paldean Tauros (Aqua)`, `Galarian
 * Darmanitan (Zen)`) but for `Standard`, the game master's name for the everyday Galarian Darmanitan. Any other form
 * goes in parens by its form title, so a single-letter Unown reads `Unown (R)` and a Deoxys form `Deoxys (Attack)`, or
 * by what `naming` calls it, as `formWords` does for a screen reader.
 */
export const withForm = (species: string, form: string | null, naming = formTitle): string => {
  if (form === null) {
    return species;
  }

  const region = regionOf(form);

  if (region === null) {
    return `${species} (${naming(species, form)})`;
  }

  const sub = form.split(' ').slice(1).join(' ');

  return sub === '' || sub === 'Standard'
    ? `${VARIANT_REGIONS[region]} ${species}`
    : `${VARIANT_REGIONS[region]} ${species} (${sub})`;
};

/**
 * The name the card shows: the nickname, else the species with its form worked in. The game shows the species alone —
 * an Alolan Rattata is `Rattata` there, as `species.ts` says — and leaves the form to the sprite, which here would
 * leave a reader telling two forms apart by their colours. `naming` is what the form goes by, as in `withForm`.
 */
export const shownName = (row: Row, naming = formTitle) =>
  row.nickname ?? withForm(row.species ?? 'Unknown', row.form, naming);

/**
 * The name the sort reads, which keeps a form-folded Pokémon under its species's own letter — `Alolan Marowak` sorts
 * under `M`, not `A` — so sorting by name reads the way the game's own list does.
 */
const sortName = (row: Row) => row.nickname ?? row.species ?? 'Unknown';

/** A missing number counts as past every number, as a species the game data does not know most likely is. */
const last = (value: number | null) => value ?? Infinity;

/** Newest catch first, two caught at the same moment in the export's own order. */
const recent = (one: Row, two: Row) => two.caught - one.caught || one.index - two.index;

const ORDERS: Record<Sort, (one: Row, two: Row) => number> = {
  recent,
  favourite: (one, two) => Number(two.favourite) - Number(one.favourite),
  number: (one, two) => last(one.dex) - last(two.dex),
  hp: (one, two) => two.hp - one.hp,
  cp: (one, two) => two.cp - one.cp,
  name: (one, two) => sortName(one).localeCompare(sortName(two)),
  iv: (one, two) => ivTotal(two) - ivTotal(one),
  level: (one, two) => two.level - one.level,
  shiny: (one, two) => Number(two.shiny) - Number(one.shiny),

  // Every Pokémon is one of its own, so Count leaves them to the keys after it.
  count: () => 0,
};

/** A level as the game counts them, in halves: `40`, `40.5`. */
export const levelText = (level: number) => String(Math.round(level * 2) / 2);

/** The sort figure of each order that goes by a number. IVs is the three added up, out of the most they can make. */
const FIGURES: Partial<Record<Sort, (row: Row) => string>> = {
  hp: ({ hp }) => String(hp),
  cp: ({ cp }) => String(cp),
  iv: (row) => `${ivTotal(row)}/${3 * MOST_IV}`,
  level: ({ level }) => levelText(level),
};

/** A sort figure: the number, and the word for it, as in `CP 764`. */
export interface Figure {
  label: string;
  text: string;
}

/** The sort figure of `row`: that of the first key of `sort` to go by a number, or null where none does. */
export function sortedBy(row: Row, sort: readonly SortKey[]): Figure | null {
  for (const { by } of sort) {
    const text = FIGURES[by]?.(row);

    if (text !== undefined) {
      return { label: sortOf(by).label, text };
    }
  }

  return null;
}

/** The comparison `key` makes of two Pokémon, the other way round where it is reversed. */
export const compare = ({ by, reversed }: SortKey) =>
  reversed ? (one: Row, two: Row) => ORDERS[by](two, one) : ORDERS[by];

/**
 * Whether `by` tells any of `rows` apart, as Pokédex does not where all are one species, or none has a number: the
 * difference between two of those is NaN, which `sorted` takes for level as well.
 */
export const tellsApart = (rows: readonly [Row, ...Row[]], by: Sort): boolean =>
  rows.some((row) => ORDERS[by](row, rows[0]));

/**
 * The sort of `view` as the page shows it, and which orders do something there: Count only over results groups. Over
 * the Pokémon of an open group, `opened`, it goes without a key they are all alike by, as those of one species are by
 * Pokédex: a press on it would move none of them, and turn round the groups the reader goes back to.
 */
export function sortShown({ group, sort }: View, opened: readonly [Row, ...Row[]] | null) {
  const grouped = group.length > 0;
  const orders = (by: Sort) => (opened === null ? grouped || by !== 'count' : tellsApart(opened, by));

  return { sort: opened === null ? sortKeys(sort, grouped) : sortInGroup(sort, orders), orders };
}

/**
 * `rows` in the order `sort` puts them: each key orders only what the keys before it leave level, and Recent orders
 * what they all do.
 */
export function sorted(rows: readonly Row[], sort: readonly SortKey[]): Row[] {
  const orders = [...sort.map(compare), recent];

  return rows.toSorted((one, two) => orders.reduce((order, by) => order || by(one, two), 0));
}

type Judge = (node: Node, row: Row) => Verdict;

/**
 * The matches, with the Pokémon the search was unsure of and set aside, the unknown ones apart from those in doubt only
 * for the type of their Hidden Power, or, where some other Pokémon could not be judged, the pills that could not be
 * checked and no matches at all. `unchecked` is never empty, as a Pokémon is unsure only through a pill that is.
 */
export type Results = { matches: Row[]; unknown: Row[]; hiddenPower: Row[] } | { unchecked: Leaf[] };

/**
 * Whether the game data does not know a Pokémon: it does not know its species, its form, its costume or one of its
 * moves. A costume it does not know is null, or each of several the species has had: see `enumCostumes`.
 */
export const isUnknown = (row: Row) =>
  row.dex === null || row.unknownForm || row.costume === null || row.costume.length > 1 || unnamed(row.slots);

function leavesOf(node: Node): Leaf[] {
  return isGroup(node) ? node.parts.flatMap(leavesOf) : [node];
}

/**
 * Whether the type of its Hidden Power is all that is in doubt of a Pokémon: every pill unsure of it settles once the
 * move is taken out. Asked pill by pill, since a whole search can settle for the want of the move instead: without it
 * `@hidden power & evolve` is a `no`, though `evolve` is what was in doubt.
 */
function onlyHiddenPower(leaves: readonly Leaf[], row: Row, judge: Judge): boolean {
  const without = withoutHiddenPower(row);

  return without !== null && leaves.every((leaf) => judge(leaf, row) !== 'unsure' || judge(leaf, without) !== 'unsure');
}

/**
 * The `rows` `judge` finds `tree` true of and the ones it is unsure of and sets aside, or the pills it could not judge
 * of some of the others.
 */
export function resultsOf(tree: Node, rows: readonly Row[], judge: Judge): Results {
  const leaves = leavesOf(tree);
  const matches: Row[] = [];
  const unknown: Row[] = [];
  const hiddenPower: Row[] = [];
  const unsure: Row[] = [];

  for (const row of rows) {
    const verdict = judge(tree, row);

    if (verdict === 'yes') {
      matches.push(row);
    } else if (verdict === 'unsure') {
      if (isUnknown(row)) {
        unknown.push(row);
      } else if (onlyHiddenPower(leaves, row, judge)) {
        hiddenPower.push(row);
      } else {
        unsure.push(row);
      }
    }
  }

  if (unsure.length === 0) {
    return { matches, unknown, hiddenPower };
  }

  const unchecked = new Map<string, Leaf>();

  for (const leaf of leaves) {
    const text = leafText(leaf);

    if (text !== null && !unchecked.has(text) && unsure.some((row) => judge(leaf, row) === 'unsure')) {
      unchecked.set(text, leaf);
    }
  }

  return { unchecked: [...unchecked.values()] };
}

/** The pill as it is written where nothing rules it out. */
const plainly = (leaf: Leaf) => leafText({ ...leaf, negated: false });

/**
 * Why the export cannot answer each of the `unchecked` pills, by the `leftToGame` of its term or range. One that is
 * nowhere in the `tree` the reader arranged comes with the filter that asks for it, which is all they see of it there,
 * and one of several with its own name.
 */
export function whyUnchecked(unchecked: readonly Leaf[], tree: Node, filters: Lookup): string[] {
  const placed = leavesOf(tree);
  const inside = (filter: AtomLeaf) => leavesOf(expanded({ ...filter, negated: false }, filters));

  const reasons = unchecked.flatMap((leaf) => {
    const label = leafLabel(leaf);
    const same = (one: Leaf) => plainly(one) === plainly(leaf);
    const filter = placed.some(same) ? undefined : placed.filter(isReference).find((one) => inside(one).some(same));
    const reason =
      leaf.kind === 'term'
        ? TERMS_BY_ID.get(leaf.id)?.leftToGame
        : leaf.kind === 'range'
          ? RANGES_BY_ID.get(leaf.id)?.leftToGame
          : undefined;

    if (filter !== undefined) {
      const asks = inside(filter).find(same)?.negated ? 'leaves out' : 'asks for';

      return `${unquoted(filter.value)} ${asks} ${label}.${reason === undefined ? '' : ` ${reason}`}`;
    }

    return reason === undefined ? [] : unchecked.length > 1 ? `${label}: ${reason}` : reason;
  });

  return [...new Set(reasons)];
}
