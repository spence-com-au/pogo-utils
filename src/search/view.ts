/**
 * How the Search page lays out the Pokémon a search finds: the order the cards go in and the fields they are grouped
 * by. Neither changes which Pokémon match or the string Copy writes, but both travel in the link, so a link opens laid
 * out the way its sender left it. Kept apart from `results.ts`, which draws on the game data, because `link.ts` reads
 * and writes these and the Pokédex reaches the Search page through `link.ts`.
 *
 * The Search box can say them too, at the end of its text: the view tail,
 * `| group by species, form | sort by pokedex, !cp`. What it says is part of the search, so a filter saved from it
 * keeps that. What the Group list and the sort's buttons pick is the reader's own, for a search that says nothing.
 */

import { fold } from '../pokemon/names.js';
import { PUNCTUATION } from './parse.js';

/**
 * The game's six orders, as its sort button lists them save that its Number reads Pokédex here, and four that are the
 * page's own: IVs (the three added up), Level, Shiny and Count (the biggest results group first). Count orders results
 * groups only, so the page offers it while it shows them and nowhere else. Pokédex keeps the id `number`, which links
 * already carry.
 *
 * Each runs the first of its `ways`, the game's own for the game's six, or reversed, the second. `rising` is whether
 * the first runs from low to high, as Pokédex and Name do, and Recent, which counts the time since a Pokémon was
 * caught. `short` is each way in a word, for a button to say where an arrow would not: Recent's points up with the
 * newest first, while CP's points down with the highest first.
 */
export const SORTS = [
  {
    id: 'recent',
    label: 'Recent',
    ways: ['Newest first', 'Oldest first'],
    short: ['newest', 'oldest'],
    rising: true,
  },
  { id: 'favourite', label: 'Favourite', ways: ['Favourites first', 'Favourites last'], rising: false },
  { id: 'number', label: 'Pokédex', ways: ['Lowest first', 'Highest first'], rising: true },
  { id: 'hp', label: 'HP', ways: ['Highest first', 'Lowest first'], rising: false },
  { id: 'cp', label: 'CP', ways: ['Highest first', 'Lowest first'], rising: false },
  { id: 'name', label: 'Name', ways: ['A to Z', 'Z to A'], rising: true },
  { id: 'iv', label: 'IVs', ways: ['Highest first', 'Lowest first'], rising: false },
  { id: 'level', label: 'Level', ways: ['Highest first', 'Lowest first'], rising: false },
  { id: 'shiny', label: 'Shiny', ways: ['Shiny first', 'Shiny last'], rising: false },
  { id: 'count', label: 'Count', ways: ['Biggest first', 'Smallest first'], rising: false },
] as const;

export type Sort = (typeof SORTS)[number]['id'];

/** Whether `value` is the id of an order. */
export const isSort = (value: unknown): value is Sort => SORTS.some(({ id }) => id === value);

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

/**
 * Whether a sort key runs from high to low, which the view tail writes as a `!` and its button draws as an arrow down
 * unless it has a `short` to say it with.
 */
export const falling = ({ by, reversed }: SortKey): boolean => sortOf(by).rising === reversed;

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

/** The sort with the key `by` turned the other way, or as it is where it does not hold that key. */
export const turned = (sort: readonly SortKey[], by: Sort): SortKey[] =>
  sort.map((key) => (key.by === by ? { ...key, reversed: !key.reversed } : key));

/** The sort over the Pokémon of an open results group: its keys that `orders` says order them, or Recent for none. */
export const sortInGroup = (sort: readonly SortKey[], orders: (by: Sort) => boolean): SortKey[] =>
  sortKeys(
    sort.filter(({ by }) => orders(by)),
    false,
  );

/**
 * The sort with `change` made to the keys that order the Pokémon of an open results group, as `sortInGroup` picks them.
 * The others keep their places among them, for the groups the reader goes back to. The default Recent stands in for no
 * key there, so it is not written beside them.
 */
export function changedInGroup(
  sort: readonly SortKey[],
  orders: (by: Sort) => boolean,
  change: (sort: readonly SortKey[]) => SortKey[],
): SortKey[] {
  const keys = change(sortInGroup(sort, orders));
  const others = sort.filter(({ by }) => !orders(by));

  return others.reduce(
    (merged, key) => {
      const before = sort.slice(0, sort.indexOf(key)).filter(({ by }) => merged.some((one) => one.by === by));

      return merged.toSpliced(before.length, 0, key);
    },
    others.length > 0 && isDefaultSort(keys) ? [] : keys,
  );
}

/**
 * The fields the cards can be grouped by, under the headings the Group list puts them under. Each is one a Pokémon has
 * exactly one value of, so no Pokémon is ever in two groups: tags and types are left out for that reason. A family is
 * the game master's family id, which every species in an evolutionary line shares, so an Eevee and each Eeveelution are
 * one family, as the game's `+` reads it.
 */
export const GROUP_HEADINGS = [
  {
    id: 'pokemon',
    label: 'Pokémon',
    fields: [
      { id: 'family', label: 'Family' },
      { id: 'species', label: 'Species' },
      { id: 'form', label: 'Form' },
      { id: 'region', label: 'Region' },
      { id: 'costume', label: 'Costume' },
    ],
  },
  {
    id: 'traits',
    label: 'Traits',
    fields: [
      { id: 'shiny', label: 'Shiny' },
      { id: 'gender', label: 'Gender' },
      { id: 'size', label: 'Size' },
      { id: 'alignment', label: 'Shadow or purified' },
      { id: 'max', label: 'Dynamax or Gigantamax' },
      { id: 'lucky', label: 'Lucky' },
      { id: 'stars', label: 'Stars' },
    ],
  },
  {
    id: 'caught',
    label: 'Caught',
    fields: [
      { id: 'year', label: 'Year caught' },
      { id: 'background', label: 'Background' },
      { id: 'country', label: 'Country' },
    ],
  },
] as const;

/** The fields alone, in the order the Group list shows them, which is the order a group's label reads them in. */
export const GROUP_FIELDS = GROUP_HEADINGS.flatMap(({ fields }) => [...fields]);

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

/** Each part of the view from the first of `views` to say it: a view tail, then each filter a search names, in turn. */
export const firstSaid = (...views: readonly Partial<View>[]): Partial<View> => ({
  group: views.find(({ group }) => group !== undefined)?.group,
  sort: views.find(({ sort }) => sort !== undefined)?.sort,
});

/**
 * The view with nothing left in its sort that sorts nothing, as `sortKeys` says: a search can ask for Count with no
 * grouping, and taking the grouping away leaves it.
 */
export const settled = (view: View): View => ({ ...view, sort: sortKeys(view.sort, view.group.length > 0) });

/**
 * The view grouped by `group`, in the list's order. `kept` is the sort as the Group list opened, so that one field
 * ticked in place of another keeps Count whichever is pressed first: with none ticked in between, the view has lost it.
 */
export const withGroup = (group: Iterable<unknown>, kept: View['sort']): View =>
  settled({ group: groupFields(group), sort: kept });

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
 * The word a group part names no fields with, `| group by nothing`, which a search naming a filter that groups its
 * results needs to say it wants them ungrouped.
 */
export const NO_GROUPS = 'nothing';

/** Whether a typed field is `NO_GROUPS`. */
export const namesNoGroups = (typed: string): boolean => fold(typed) === NO_GROUPS;

/** The `!` in front of a sort key that runs it from high to low, spaces allowed after it. */
const DESCENDING = /^\s*!\s*/u;

/** A sign in a sort key, which could say a way to run it and which `named` would drop, reading `-cp` as `cp`. */
const SIGN = /[^\p{Letter}\p{Mark}\p{Number}\s]/u;

/**
 * The sort key a typed key names: an order as `named` finds one, run from low to high, or from high to low where a `!`
 * is in front of it. So `cp` is CP lowest first, `!cp` CP highest first and `recent` the newest first. A key with any
 * other sign is none, as `-cp` is.
 */
export function sortKeyOf(typed: string): SortKey | undefined {
  const descending = DESCENDING.exec(typed);
  const key = descending === null ? typed : typed.slice(descending[0].length);
  const order = SIGN.test(key) ? undefined : named(SORTS, key);

  return order === undefined ? undefined : { by: order.id, reversed: (descending !== null) === order.rising };
}

/**
 * Whether a value after a part's keyword holds none of the search's own punctuation, but for the part's own: the
 * comma between its fields or its keys, and in a sort part the `!` in front of a key. A part holding any other is
 * search, so `(shiny | group by species)` keeps its bracket and `shiny | sort by cp & lucky` stays three terms. The
 * box's completions ask this of a part being typed, so they offer fields and orders only where `tailOf` would read
 * them.
 */
export function plainValue(keyword: string, value: string): boolean {
  const sorting = keyword.toLowerCase() === 'sort';

  return value
    .split(',')
    .every(
      (one) =>
        ![...(sorting ? one.replace(DESCENDING, '') : one)].some((character) => Object.hasOwn(PUNCTUATION, character)),
    );
}

/** A view part's keyword, `group by` or `sort by`, and the space after it, which is where its value starts. */
export const VIEW_PART = /^\s*(group|sort)\s+by\s+/iu;

/**
 * What one part of a view tail says, the text after its `|`, or null where the text is not one: the keyword, then one
 * field or more between commas for `group`, or `NO_GROUPS` alone, and one sort key or more for `sort`, each named as
 * the Group list and the sort name it. An empty one between two commas is passed over, as a reader half way to adding
 * another leaves one. Count is kept with no grouping beside it, since a filter or the reader can bring one.
 */
function part(text: string): Partial<View> | null {
  const keyword = VIEW_PART.exec(text);
  const value = keyword === null ? '' : text.slice(keyword[0].length);

  if (keyword?.[1] === undefined || !plainValue(keyword[1], value)) {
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

    return sort === null ? null : { sort: sortKeys(sort, true) };
  }

  const [only, ...rest] = typed;

  if (only !== undefined && rest.length === 0 && namesNoGroups(only)) {
    return { group: [] };
  }

  const group = all(groupFieldOf);

  return group === null ? null : { group: groupFields(group) };
}

/**
 * What a text's view tail says, the grouping or the order where it says either, and where the tail starts and each
 * part's text runs, after its `|`.
 */
export interface Tail {
  said: Partial<View>;
  start: number;
  parts: readonly { start: number; end: number }[];
}

/**
 * The view tail a Search box's text ends with, read from the end back to the first `|` whose text is not a view part:
 * `shiny | group by species | sort by cp` is the search `shiny` grouped by species in CP order. Anything that is not
 * one is the AND it is in the game, so `shiny | group by` asks for a name. Only the box reads a tail: `read`, which
 * also reads the searches the game holds, takes `| sort by cp` as the name search it is there.
 *
 * Where a part is written twice, the later one counts. A part the tail leaves unsaid comes from the filters the search
 * names, or else is the reader's own, as `viewIn` in `filters.ts` says.
 */
export function tailOf(text: string): Tail {
  let start = text.length;
  const said: Partial<View> = {};
  const parts: { start: number; end: number }[] = [];

  while (start > 0) {
    const bar = text.lastIndexOf('|', start - 1);
    const value = text.slice(bar + 1, start);
    const one = bar === -1 ? null : part(value);

    if (one === null) {
      break;
    }

    said.group ??= one.group;
    said.sort ??= one.sort;
    parts.unshift({ start: start - value.trimStart().length, end: bar + 1 + value.trimEnd().length });
    start = bar;
  }

  return { said, start, parts };
}

/**
 * Why `tailOf` leaves the sort part that a text ends in as search, where that is for a sign in one of its keys, as in
 * `shiny | sort by -cp`, or null. Read as search, it would ask for a Pokémon named `sort by -cp`.
 */
export function signRefused(text: string): string | null {
  const value = /\|\s*sort\s+by\s+([^|]*)$/iu.exec(text)?.[1] ?? '';

  // A `!` is one of those signs where it is not the one in front of a key, as in `cp!` and `!!cp`.
  const keys = plainValue('sort', value.replaceAll('!', '')) ? value.split(',').map((one) => one.trim()) : [];

  for (const key of keys) {
    const order = sortKeyOf(key) === undefined ? named(SORTS, key) : undefined;

    if (order !== undefined) {
      const word = viewWord(order);
      const [rising, falls] = order.rising ? order.ways : [order.ways[1], order.ways[0]];

      return `\`${key}\` is not a way to sort. Type \`${word}\` (${rising}) or \`!${word}\` (${falls})`;
    }
  }

  return null;
}

/** Whether two groupings are the same fields, in whatever order. */
export const sameGroup = (one: readonly GroupField[], other: readonly GroupField[]) =>
  one.length === other.length && one.every((field) => other.includes(field));

/** Whether two sorts are the same keys, each run the same way. */
export const sameSort = (one: readonly SortKey[], other: readonly SortKey[]) =>
  one.length === other.length &&
  one.every((key, at) => key.by === other[at]?.by && key.reversed === other[at].reversed);

/**
 * The parts of the view tail that says `said`, `group by species, form` and `sort by pokedex, !cp`, each with the part
 * of the view it is.
 */
export function tailParts({ group, sort }: Partial<View>): { part: keyof View; text: string }[] {
  const fields = GROUP_FIELDS.filter(({ id }) => group?.includes(id)).map(viewWord);
  const keys = sort?.map((key) => `${falling(key) ? '!' : ''}${viewWord(sortOf(key.by))}`);

  return [
    ...(group === undefined ? [] : [{ part: 'group' as const, text: `group by ${fields.join(', ') || NO_GROUPS}` }]),
    ...(keys === undefined ? [] : [{ part: 'sort' as const, text: `sort by ${keys.join(', ')}` }]),
  ];
}

/** The view tail that says `said`: `| group by species, form | sort by pokedex, !cp`, or nothing where it says none. */
export const writeTail = (said: Partial<View>): string =>
  tailParts(said)
    .map(({ text }) => `| ${text}`)
    .join(' ');
