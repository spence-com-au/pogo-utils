/**
 * How the Search page lays out the Pokémon a search finds: the order the cards go in and the fields they are grouped
 * by. Neither changes which Pokémon match or the string Copy writes, but both travel in the link, so a link or a
 * saved filter opens laid out the way its sender left it. Kept apart from `results.ts`, which draws on the game data,
 * because `query.ts` reads and writes these and the Pokédex reaches the Search page through `query.ts`.
 */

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
