/**
 * How the Search page lays out the Pokémon a search finds: the order the cards go in and the fields they are grouped
 * by. Neither changes which Pokémon match or the string Copy writes, but both travel in the link, so a link or a
 * saved filter opens laid out the way its sender left it. Kept apart from `results.ts`, which draws on the game data,
 * because `query.ts` reads and writes these and the Pokédex reaches the Search page through `query.ts`.
 *
 * The Search box can say them too, at the end of its text: the view tail,
 * `| group by species, form | sort by shiny, cp lowest first`.
 */

import { fold } from '../pokemon/names.js';
import { PUNCTUATION } from './parse.js';

/**
 * The game's six orders, as its sort button lists them save that its Number reads Pokédex here, and two that are the
 * page's own: Shiny, and Count, the biggest results group first. Count orders results groups only, so the page offers
 * it while the results are grouped and nowhere else. Pokédex keeps the id `number`, which links already carry.
 *
 * Each runs the first of its `ways`, the game's own for the game's six, or reversed, the second. `rising` is whether
 * the first runs from low to high, as Pokédex and Name do, which its pill draws as an arrow up.
 */
export const SORTS = [
  { id: 'recent', label: 'Recent', ways: ['Newest first', 'Oldest first'], rising: false },
  { id: 'favourite', label: 'Favourite', ways: ['Favourites first', 'Favourites last'], rising: false },
  { id: 'number', label: 'Pokédex', ways: ['Lowest first', 'Highest first'], rising: true },
  { id: 'hp', label: 'HP', ways: ['Highest first', 'Lowest first'], rising: false },
  { id: 'cp', label: 'CP', ways: ['Highest first', 'Lowest first'], rising: false },
  { id: 'name', label: 'Name', ways: ['A to Z', 'Z to A'], rising: true },
  { id: 'shiny', label: 'Shiny', ways: ['Shiny first', 'Shiny last'], rising: false },
  { id: 'count', label: 'Count', ways: ['Biggest first', 'Smallest first'], rising: false },
] as const;

export type Sort = (typeof SORTS)[number]['id'];

const isSort = (value: unknown): value is Sort => SORTS.some(({ id }) => id === value);

/** One order of the sort, and whether it runs the other way from the game's. */
export interface SortKey {
  by: Sort;
  reversed: boolean;
}

/** The sort a link without one opens in: Recent, the game's own default. */
export const DEFAULT_SORT: readonly SortKey[] = [{ by: 'recent', reversed: false }];

/**
 * The keys that order something, whatever came in: each order once, as a second could only order what the first left
 * level, which is nothing; nothing after Recent, which leaves no two Pokémon level; and Count only where `grouped`, as
 * it orders groups. A link is whatever a stranger put there, so an order the list does not carry is dropped rather than
 * refused, and a sort left with nothing is Recent.
 */
export function sortKeys(keys: Iterable<{ by: unknown; reversed: boolean }>, grouped: boolean): SortKey[] {
  const kept: SortKey[] = [];

  for (const { by, reversed } of keys) {
    if (isSort(by) && (grouped || by !== 'count') && !kept.some((key) => key.by === by)) {
      kept.push({ by, reversed });
    }

    if (kept.at(-1)?.by === 'recent') {
      break;
    }
  }

  return kept.length > 0 ? kept : [...DEFAULT_SORT];
}

/** The order `by` names, with its label and ways. */
export const sortOf = (by: Sort) => SORTS.find(({ id }) => id === by) ?? SORTS[0];

/** Whether `sort` is the one a link without one opens in, which stands in for a sort nobody picked. */
export const isDefaultSort = ([only, ...rest]: readonly SortKey[]) =>
  rest.length === 0 && only?.by === 'recent' && !only.reversed;

/**
 * The sort with `by` added, run the game's way: in place of the default, which nobody picked, and otherwise last, but
 * before a Recent that ends the sort, since nothing after Recent orders anything.
 */
export function withKey(sort: readonly SortKey[], by: Sort): SortKey[] {
  const key = { by, reversed: false };

  if (isDefaultSort(sort)) {
    return [key];
  }

  return sort.toSpliced(sort.at(-1)?.by === 'recent' ? -1 : sort.length, 0, key);
}

/**
 * The fields the cards can be grouped by, in the order the Group list shows them and a group's label reads them. Each
 * is one a Pokémon has exactly one value of, so no Pokémon is ever in two groups: tags and types are left out for that
 * reason. A family is the game master's family id, which every species in an evolutionary line shares, so an Eevee and
 * each Eeveelution are one family, as `family(…)` reads it.
 */
export const GROUP_FIELDS = [
  { id: 'family', label: 'Family' },
  { id: 'species', label: 'Species' },
  { id: 'form', label: 'Form' },
  { id: 'costume', label: 'Costume' },
  { id: 'shiny', label: 'Shiny' },
  { id: 'gender', label: 'Gender' },
  { id: 'size', label: 'Size' },
  { id: 'alignment', label: 'Shadow or purified' },
  { id: 'max', label: 'Dynamax or Gigantamax' },
  { id: 'lucky', label: 'Lucky' },
  { id: 'background', label: 'Background' },
] as const;

export type GroupField = (typeof GROUP_FIELDS)[number]['id'];

const isGroupField = (value: unknown): value is GroupField => GROUP_FIELDS.some(({ id }) => id === value);

/**
 * The fields in the list's order, each once, whatever came in: a link is whatever a stranger put there, so a field it
 * names that the list does not carry is dropped rather than refused.
 */
export const groupFields = (fields: Iterable<unknown>): GroupField[] => {
  const picked = new Set([...fields].filter(isGroupField));

  return GROUP_FIELDS.map(({ id }) => id).filter((id) => picked.has(id));
};

/** The sort and the grouping as one. */
export interface View {
  group: readonly GroupField[];
  sort: readonly SortKey[];
}

/** An ungrouped Recent, which a link carrying neither opens in. */
export const emptyView = (): View => ({ group: [], sort: DEFAULT_SORT });

/**
 * The view with nothing left in its sort that sorts nothing, as `sortKeys` says: a hand-made link can carry Count with
 * no grouping, and taking the grouping away leaves it.
 */
export const settled = <T extends View>(view: T): T => ({ ...view, sort: sortKeys(view.sort, view.group.length > 0) });

/** The view with the grouping set to `group`, in the list's order. */
export const withGroup = <T extends View>(view: T, group: Iterable<unknown>): T =>
  settled({ ...view, group: groupFields(group) });

/** A field or an order, as the lists above hold one. */
interface Entry {
  id: string;
  label: string;
}

/**
 * The word a view tail writes for a field or an order: its label where that is one word, as Pokédex is for `number`,
 * and its id where the label is several, as `alignment` is for Shadow or purified.
 */
export const viewWord = ({ id, label }: Entry): string => (/\s/u.test(label) ? id : fold(label));

/** The entry a typed word names, by its id, its word or its whole label, folded as the game folds a name. */
const named = <T extends Entry>(entries: readonly T[], typed: string): T | undefined => {
  const sought = fold(typed);

  return sought === ''
    ? undefined
    : entries.find((entry) => [entry.id, viewWord(entry), entry.label].some((one) => fold(one) === sought));
};

export const groupFieldOf = (typed: string): GroupField | undefined => named(GROUP_FIELDS, typed)?.id;

/**
 * What a view tail writes for an order run one of its ways: the order's word and the way, as `cp lowest first`, or
 * the way alone where it names the order already, as `shiny last` does.
 */
export function keyWords(by: Sort, reversed: boolean): string {
  const order = sortOf(by);
  const way = (reversed ? order.ways[1] : order.ways[0]).toLowerCase();

  return fold(way).startsWith(fold(order.label)) ? way : `${viewWord(order)} ${way}`;
}

/**
 * The sort key a typed key names: an order as `named` finds one, run the game's way, or an order and one of its ways,
 * as `cp lowest first`, or a way alone where it names the order, as `shiny last`.
 */
export function sortKeyOf(typed: string): SortKey | undefined {
  const sought = fold(typed);

  for (const order of SORTS) {
    const names = [order.id, viewWord(order), order.label].map(fold);
    const way = order.ways
      .map(fold)
      .findIndex((one) => names.some((name) => sought === name + one || (sought === one && one.startsWith(name))));

    if (names.includes(sought) || way !== -1) {
      return { by: order.id, reversed: way === 1 };
    }
  }

  return undefined;
}

/**
 * Whether a value after a part's keyword holds none of the search's own punctuation but the comma, which is the
 * part's own, between its fields or its keys. A part holding any of it is search, so `(shiny | group by species)`
 * keeps its bracket and `shiny | sort by cp & lucky` stays three terms. The box's completions ask this of a part being
 * typed, so they offer fields and orders only where `tailOf` would read them.
 */
export const plainValue = (value: string): boolean =>
  ![...value].some((character) => character !== ',' && Object.hasOwn(PUNCTUATION, character));

/** A view part's keyword, `group by` or `sort by`, and the space after it, which is where its value starts. */
export const VIEW_PART = /^\s*(group|sort)\s+by\s+/iu;

/**
 * What one part of a view tail says, the text after its `|`, or null where the text is not one: the keyword, then one
 * field or more between commas for `group` and one sort key or more for `sort`, each named as the Group list and the
 * sort name it. An empty one between two commas is passed over, as a reader half way to adding another leaves one.
 */
function part(text: string): Partial<View> | null {
  const keyword = VIEW_PART.exec(text);
  const value = keyword === null ? '' : text.slice(keyword[0].length);

  if (keyword?.[1] === undefined || !plainValue(value)) {
    return null;
  }

  const typed = value
    .split(',')
    .map((one) => one.trim())
    .filter((one) => one !== '');

  /** Each of the typed ones as `of` reads it, or null where any is not one, or there are none. */
  const all = <T>(of: (one: string) => T | undefined): T[] | null => {
    const said = typed.map(of).filter((one) => one !== undefined);

    return typed.length > 0 && said.length === typed.length ? said : null;
  };

  if (keyword[1].toLowerCase() === 'sort') {
    const sort = all(sortKeyOf);

    return sort === null ? null : { sort };
  }

  const group = all(groupFieldOf);

  return group === null ? null : { group };
}

/** The view a text ends with, where that starts and where each part's text runs, after its `|`. */
export interface Tail {
  view: View;
  start: number;
  parts: readonly { start: number; end: number }[];
}

/**
 * The view tail a Search box's text ends with, read from the end back to the first `|` whose text is not a view part:
 * `shiny | group by species | sort by cp` is the search `shiny` grouped by species in CP order. Anything that is not
 * one is the AND it is in the game, so `shiny | group by` asks for a name. Only the box reads a tail: `read`, which
 * also reads the searches the game holds, takes `| sort by cp` as the name search it is there.
 *
 * Where a part is written twice, the later one counts. A text with no tail is laid out ungrouped in Recent, as a link
 * with no `g` or `o` is.
 */
export function tailOf(text: string): Tail {
  let start = text.length;
  let group: readonly GroupField[] | undefined;
  let sort: readonly SortKey[] | undefined;
  const parts: { start: number; end: number }[] = [];

  while (start > 0) {
    const bar = text.lastIndexOf('|', start - 1);
    const value = text.slice(bar + 1, start);
    const said = bar === -1 ? null : part(value);

    if (said === null) {
      break;
    }

    group ??= said.group;
    sort ??= said.sort;
    parts.unshift({ start: start - value.trimStart().length, end: bar + 1 + value.trimEnd().length });
    start = bar;
  }

  return { view: settled({ group: groupFields(group ?? []), sort: sort ?? DEFAULT_SORT }), start, parts };
}

/**
 * The view tail that says a view, `| group by species, form | sort by shiny, cp lowest first`, and nothing for an
 * ungrouped Recent. A key run the game's way is written as its order alone.
 */
export function writeTail(view: View): string {
  const fields = GROUP_FIELDS.filter(({ id }) => view.group.includes(id));
  const parts = [];

  if (fields.length > 0) {
    parts.push(`| group by ${fields.map(viewWord).join(', ')}`);
  }

  if (!isDefaultSort(view.sort)) {
    const keys = view.sort.map(({ by, reversed }) => (reversed ? keyWords(by, true) : viewWord(sortOf(by))));

    parts.push(`| sort by ${keys.join(', ')}`);
  }

  return parts.join(' ');
}
