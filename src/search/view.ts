/**
 * How the Search page lays out the Pokémon a search finds: the order the cards go in and the fields they are grouped
 * by. Neither changes which Pokémon match or the string Copy writes, but both travel in the link, so a link or a
 * saved filter opens laid out the way its sender left it. Kept apart from `results.ts`, which draws on the game data,
 * because `query.ts` reads and writes these and the Pokédex reaches the Search page through `query.ts`.
 *
 * The Search box can say them too, at the end of its text: the view tail, `| group by species, form | sort by cp`.
 */

import { fold } from '../pokemon/names.js';

/**
 * The game's six orders, as its sort button lists them save that its Number reads Pokédex here, and Count, which is the
 * page's own: the biggest results group first. Count orders results groups only, so the page offers it while the
 * results are grouped and nowhere else. Pokédex keeps the id `number`, which links already carry.
 */
export const SORTS = [
  { id: 'recent', label: 'Recent' },
  { id: 'favourite', label: 'Favourite' },
  { id: 'number', label: 'Pokédex' },
  { id: 'hp', label: 'HP' },
  { id: 'cp', label: 'CP' },
  { id: 'name', label: 'Name' },
  { id: 'count', label: 'Count' },
] as const;

export type Sort = (typeof SORTS)[number]['id'];

/** The order a link without one opens in: Recent, the game's own default. */
export const DEFAULT_SORT: Sort = 'recent';

export const isSort = (value: unknown): value is Sort => SORTS.some(({ id }) => id === value);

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

/** The order and the grouping as one. */
export interface View {
  group: readonly GroupField[];
  sort: Sort;
}

/** An ungrouped Recent, which a link carrying neither opens in. */
export const emptyView = (): View => ({ group: [], sort: DEFAULT_SORT });

/**
 * The view with nothing left in it that sorts nothing: Count orders groups, so a view with Count and no grouping, as a
 * hand-made link can carry or taking the grouping away leaves, is ordered Recent instead.
 */
export const settled = <T extends View>(view: T): T =>
  view.sort === 'count' && view.group.length === 0 ? { ...view, sort: DEFAULT_SORT } : view;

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

export const sortOf = (typed: string): Sort | undefined => named(SORTS, typed)?.id;

/** The punctuation that is the search's own, and so is refused in a view part's value. */
const SEARCH_ONLY = /[&|!();:]/u;

/**
 * Whether a value after a part's keyword holds none of the search's own punctuation: a part holding any of it is
 * search, so `(shiny | group by species)` keeps its bracket and `shiny | sort by cp & lucky` stays three terms. A
 * comma is the group part's own, between its fields, and so is refused in a sort part alone. The box's completions ask
 * this of a part being typed, so they offer fields and orders only where `tailOf` would read them.
 */
export const plainValue = (keyword: string, value: string): boolean =>
  !SEARCH_ONLY.test(value) && (keyword.toLowerCase() === 'group' || !value.includes(','));

/** A view part's keyword, `group by` or `sort by`, and the space after it, which is where its value starts. */
export const VIEW_PART = /^\s*(group|sort)\s+by\s+/iu;

/**
 * What one part of a view tail says, the text after its `|`, or null where the text is not one: the keyword, then for
 * `group` one field or more between commas and for `sort` one order, each named as the Group and Sort lists name it.
 * An empty field between two commas is passed over, as a reader half way to adding another leaves one.
 */
function part(text: string): Partial<View> | null {
  const keyword = VIEW_PART.exec(text);
  const value = keyword === null ? '' : text.slice(keyword[0].length);

  if (keyword?.[1] === undefined || !plainValue(keyword[1], value)) {
    return null;
  }

  if (keyword[1].toLowerCase() === 'sort') {
    const sort = sortOf(value);

    return sort === undefined ? null : { sort };
  }

  const typed = value
    .split(',')
    .map((one) => one.trim())
    .filter((one) => one !== '');
  const group = typed.map(groupFieldOf).filter((one) => one !== undefined);

  return typed.length > 0 && group.length === typed.length ? { group } : null;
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
  let sort: Sort | undefined;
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

/** The view tail that says a view, `| group by species, form | sort by cp`, and nothing for an ungrouped Recent. */
export function writeTail(view: View): string {
  const fields = GROUP_FIELDS.filter(({ id }) => view.group.includes(id));
  const sort = SORTS.find(({ id }) => id === view.sort);
  const parts = [];

  if (fields.length > 0) {
    parts.push(`| group by ${fields.map(viewWord).join(', ')}`);
  }

  if (sort !== undefined && sort.id !== DEFAULT_SORT) {
    parts.push(`| sort by ${viewWord(sort)}`);
  }

  return parts.join(' ');
}
