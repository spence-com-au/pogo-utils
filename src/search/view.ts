/**
 * How the Search page lays out the Pokémon a search finds: the order the cards go in and the fields they are grouped
 * by. Neither changes which Pokémon match or the string Copy writes, but both travel in the link, so a link or a
 * saved filter opens laid out the way its sender left it. Kept apart from `results.ts`, which draws on the game data,
 * because `query.ts` reads and writes these and the Pokédex reaches the Search page through `query.ts`.
 */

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
