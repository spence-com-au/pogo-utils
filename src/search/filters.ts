/**
 * The Search page's filters: the built-in ones `terms.js` carries and the reader's own, which of them the reader has
 * hidden, the order they have put them in, which they last sent to the phone, and what they say of the view. Stored in
 * `localStorage` like every other choice this app keeps, so `src/backup.ts`'s sweep carries them without being told
 * they exist.
 *
 * **One of the reader's filters is the link fragment, not a tree in a shape of its own.** `toFragment` and
 * `fromFragment` in `link.ts` are already the one encoding of an arrangement, and the reader of it already checks every
 * token against the tables: a filter saved before a term was renamed loads as a bookmark from then would, keeping what
 * still means something. A second encoding here would be a second reader to keep in step with the first, and nothing
 * would fail when the two disagreed.
 *
 * **`filter(Name)` is a reference, not a copy.** The pill keeps the name and nothing else, and `expanded` in
 * `references.ts` puts the filter's search in its place each time a search is written out or judged, from the filters
 * as the page has just read them here. So saving a filter again changes every search that names it. A built-in resolves
 * in any browser, and one of the reader's own only in a browser that holds it, so a link has the search of each of
 * those beside the names (`carried.ts`).
 */

import { fold } from '../pokemon/names.js';
import { unquoted } from './atoms.js';
import { loadChoice, storeChoice } from '../stored-choice.js';
import { load, store } from '../stored-list.js';
import { fromFragment, toFragment, type Boxed, type State } from './link.js';
import {
  allOpened,
  everyFilter,
  expanded,
  FILTER,
  keyOf,
  lookup,
  referable,
  references,
  sameName,
  type NamedSearch,
} from './references.js';
import type { BuiltInFilter } from './terms.js';
import { type AtomLeaf, group, isGroup, laidOut, type Lookup, type Node } from './tree.js';
import { firstSaid, sameGroup, sameSort, settled, type View } from './view.js';

/**
 * Where the reader's own filters are stored. The key keeps the name they had before they were called filters, so a
 * list saved then, and a site backup taken then, still loads as their filters.
 */
export const OWN_FILTERS_KEY = 'search:favourites';

/**
 * The built-in filters stored as the *hidden* set, by `id`, rather than as the shown one, as `event-prefs.ts` stores
 * the event types: one added later shows up rather than being left out by a list written before it existed. The key
 * keeps its earlier name for the reason `OWN_FILTERS_KEY` does.
 */
export const HIDDEN_KEY = 'search:hidden-presets';

/**
 * The panels the reader has folded shut, by panel id, so the next visit draws them the way they left them. Stored as
 * the *collapsed* set rather than the open one, as `event-prefs.ts` does, so a panel added later arrives open rather
 * than being left out by a list written before it existed.
 */
export const COLLAPSED_KEY = 'search:collapsed';

/**
 * The order the reader has put the filters in, first to last, by `filterKey`, hidden ones too. Empty until they move
 * one, which is how the panel knows to lay them out by name, and empty again once they sort them by name.
 */
export const ORDER_KEY = 'search:order';

/**
 * The filters the reader last picked to send to the phone, by `filterKey`, so the next send starts from the same pick.
 * Empty until they first send, which picks none.
 */
export const PICKED_KEY = 'search:send';

/**
 * One of the reader's own filters: what they called it, the arrangement as `toFragment` writes it, and whether they
 * have hidden it. The flag lives on the filter rather than by label in `HIDDEN_KEY`, so removing or replacing one takes
 * the flag with it and a label cannot be mistaken for a built-in's id.
 */
export interface OwnFilter extends NamedSearch {
  hidden?: boolean;

  /** What the reader wrote about it, if anything: left out rather than empty, as one saved before it was. */
  description?: string;
}

const isOwnFilter = (value: unknown): value is OwnFilter => {
  const { label, fragment, hidden, description } = (value ?? {}) as Record<string, unknown>;

  return (
    typeof label === 'string' &&
    typeof fragment === 'string' &&
    (hidden === undefined || typeof hidden === 'boolean') &&
    (description === undefined || typeof description === 'string')
  );
};

/** The reader's own filters, oldest first. */
export const loadOwnFilters = (): OwnFilter[] => load(OWN_FILTERS_KEY, isOwnFilter);

/**
 * Whether the list was written. A filter that fails to save is gone at the next load, which the reader has to be told
 * while they can still copy the link instead.
 *
 * The order and the pick go back first under the keys `loadKeys` reads them as, which it tells by the filters there
 * are: a Nidoran♀ kept as `own:nidoran` would lose its place to a Nidoran saved beside it.
 */
export function storeOwnFilters(list: readonly OwnFilter[]): boolean {
  for (const key of [ORDER_KEY, PICKED_KEY]) {
    const kept = loadKeys(key);

    if (kept.length > 0) {
      store(key, kept);
    }
  }

  return store(OWN_FILTERS_KEY, list);
}

/**
 * Built-in ids since renamed, each to the id it became. Read through as the hidden set loads rather than rewritten in
 * storage, so the choice holds for a reader whose storage answers reads but refuses writes, and for a site backup taken
 * before the rename and restored after it. The next hide or unhide writes the new id.
 */
const RENAMED_BUILT_INS: ReadonlyMap<string, string> = new Map([['legacymovesets', 'legacymoves']]);

export const loadHidden = (): string[] =>
  load(HIDDEN_KEY, (value) => typeof value === 'string').map((id) => RENAMED_BUILT_INS.get(id) ?? id);

/** Whether the ids were written: the panel reads them from storage as it draws, so a refused hide does nothing. */
export const storeHidden = (ids: readonly string[]): boolean => store(HIDDEN_KEY, ids);

/**
 * Panel ids since renamed, each to the id it became, read through as `RENAMED_BUILT_INS` is: the Filters panel was the
 * Favourites panel, and a reader who folded it then still finds it folded.
 */
const RENAMED_PANELS: ReadonlyMap<string, string> = new Map([['favourites', 'filters']]);

/**
 * The folded panels, or `null` when storage holds no choice the Search page can read: an absent key, malformed JSON, a
 * value that is not an array, or storage that will not answer. `null` is what the page reads as "no choice to go on",
 * to leave the folds as they stand rather than take an empty list as the reader having opened everything. On a
 * well-formed array the ids are kept as the strings they must be; anything else in it is dropped.
 */
export const loadCollapsed = (): string[] | null => {
  const stored = loadChoice(COLLAPSED_KEY, (value): value is unknown[] => Array.isArray(value));

  return stored === null
    ? null
    : stored.filter((id): id is string => typeof id === 'string').map((id) => RENAMED_PANELS.get(id) ?? id);
};

/**
 * Whether the ids were written. The Search page holds the collapsed list in its own state and only writes through so
 * the next visit arrives on it: a refused write therefore costs only the saved choice, not the press itself, and is
 * silently ignored.
 */
export const storeCollapsed = (ids: readonly string[]): boolean => storeChoice(COLLAPSED_KEY, ids);

/**
 * The list with `filter` in it: in place of the one already under its name, so saving under a name again updates that
 * filter rather than leaving two buttons that read the same, and otherwise on the end. The name is matched folded, as
 * `lookup` matches it, so saving `Nundo` over `nundo` replaces it rather than adding one `filter(Nundo)` never reaches.
 * Any other that folds alike, which a list saved before this matched folded could hold, goes with it.
 */
export function withOwnFilter(list: readonly OwnFilter[], filter: OwnFilter): OwnFilter[] {
  const at = list.findIndex(({ label }) => sameName(label, filter.label));

  return at < 0
    ? [...list, filter]
    : list.flatMap((one, index) => (index === at ? [filter] : sameName(one.label, filter.label) ? [] : [one]));
}

export const withoutOwnFilter = (list: readonly OwnFilter[], label: string): OwnFilter[] =>
  list.filter((one) => one.label !== label);

/**
 * The list with the filter under `label` hidden if it was shown, or shown again if it was hidden. A shown one is stored
 * without the flag, as one saved before filters could be hidden is.
 */
export const withToggledOwnFilter = (list: readonly OwnFilter[], label: string): OwnFilter[] =>
  list.map((one) => {
    if (one.label !== label) {
      return one;
    }

    const { hidden, ...shown } = one;

    return hidden ? shown : { ...shown, hidden: true };
  });

/** The list with the filter under `label` described as `description`, or not at all for `undefined`. */
export const withDescription = (
  list: readonly OwnFilter[],
  label: string,
  description: string | undefined,
): OwnFilter[] => list.map((one) => (one.label === label ? { ...one, description } : one));

/** The hidden built-ins with `id` hidden if it was shown, or shown again if it was hidden. */
export const toggled = (hidden: readonly string[], id: string): string[] =>
  hidden.includes(id) ? hidden.filter((one) => one !== id) : [...hidden, id];

/** One button in the Filters panel: a built-in filter `terms.js` carries, or one of the reader's own. */
export type Filter = { label: string } & ({ builtIn: BuiltInFilter } | { own: OwnFilter });

const BUILT_IN = 'builtin:';

/**
 * Where a filter stands in the reader's order: a built-in by its id, and one of theirs by its name folded, so saving
 * `nundo` over `Nundo` keeps the place `withOwnFilter` keeps it in the list. The prefix tells one of theirs from a
 * built-in it shares a name with.
 */
export const filterKey = (filter: Filter): string =>
  'builtIn' in filter ? `${BUILT_IN}${filter.builtIn.id}` : ownKey(filter.label);

/** Where one of the reader's filters stands in their order, by its name alone. */
export const ownKey = (label: string): string => `own:${keyOf(label)}`;

/**
 * Where one of the reader's filters stood in their order before `keyOf` kept the symbols in its name: by its letters
 * and digits alone, or by its own text where it has none, as `❤️` has not.
 */
const keyBefore = (label: string): string => {
  const bare = unquoted(label);

  return `own:${fold(bare) || bare.trim().toLowerCase()}`;
};

/**
 * Filter keys stored under `key`, a built-in stored under an id since renamed read as the one it became, and one of the
 * reader's filters stored under `keyBefore` as the one it is under now.
 */
const loadKeys = (key: string): string[] => {
  const labels = loadOwnFilters().map(({ label }) => label);

  const renamed = new Map([
    ...[...RENAMED_BUILT_INS].map(([was, now]) => [`${BUILT_IN}${was}`, `${BUILT_IN}${now}`] as const),
    ...labels.toReversed().map((label) => [keyBefore(label), ownKey(label)] as const),

    // A key that is a filter's own stays that filter's, whatever another's was.
    ...labels.map((label) => [ownKey(label), ownKey(label)] as const),
  ]);

  return load(key, (value) => typeof value === 'string').map((one) => renamed.get(one) ?? one);
};

/** The reader's order, read through renamed keys as `loadKeys` reads them. */
export const loadOrder = (): string[] => loadKeys(ORDER_KEY);

/** Whether the order was written: the panel reads it from storage as it draws, so a refused move does nothing. */
export const storeOrder = (keys: readonly string[]): boolean => store(ORDER_KEY, keys);

/** The filters last picked to send, read through renamed keys as the order is. */
export const loadPicked = (): string[] => loadKeys(PICKED_KEY);

/**
 * Whether the pick was written. A refusal costs only the next send's starting pick, not the send itself, so Send to
 * phone goes ahead without a word.
 */
export const storePicked = (keys: readonly string[]): boolean => store(PICKED_KEY, keys);

/**
 * The built-in filters and the reader's own as one list, which is how the Filters panel lays them out: in `order`, the
 * one the reader has put them in, and by name before they have, since a reader looks for a filter by its name whoever
 * wrote it. One `order` does not hold, as one saved since, goes after those it does, by name again. `localeCompare`
 * rather than `<`, which would put every name typed in lower case after the last one starting with a capital, and with
 * a number in a name counted as one, so `CP 500` is before `CP 1500`. Both sorts are stable, so one of the reader's
 * saved under a built-in's name sits after that built-in.
 */
export function allFilters(
  builtIns: readonly BuiltInFilter[],
  own: readonly OwnFilter[],
  order: readonly string[] = [],
): Filter[] {
  const byName = [
    ...builtIns.map((builtIn) => ({ label: builtIn.label, builtIn })),
    ...own.map((one) => ({ label: one.label, own: one })),
  ].toSorted((one, two) => one.label.localeCompare(two.label, undefined, { numeric: true }));

  const rank = new Map<string, number>();

  for (const [index, key] of order.entries()) {
    if (!rank.has(key)) {
      rank.set(key, index);
    }
  }

  const rankOf = (filter: Filter) => rank.get(filterKey(filter)) ?? order.length;

  return byName.toSorted((one, two) => rankOf(one) - rankOf(two));
}

/**
 * Whether `order` lays the filters out as their names alone would, which says nothing an empty order would not. Such an
 * order is stored as none, so a filter saved after it goes in by name as well rather than on the end.
 */
export function inNameOrder(
  builtIns: readonly BuiltInFilter[],
  own: readonly OwnFilter[],
  order: readonly string[],
): boolean {
  const drawn = allFilters(builtIns, own, order).map(filterKey);

  return allFilters(builtIns, own).every((filter, index) => filterKey(filter) === drawn[index]);
}

/**
 * The search of each of the reader's own filters that `node` names, for its link to carry: by its name, as `lookup` has
 * them, with that of any other of theirs it names put in its place. A built-in's name stays, in the search as in the
 * link, since every browser holds it.
 */
export function ownSearches(node: Node, own: readonly OwnFilter[]): Lookup {
  const every = everyFilter(
    own,
    () => null,
    ({ fragment }) => fromFragment(fragment).tree,
  );

  const theirs: Lookup = new Map([...every].flatMap(([key, tree]) => (tree === null ? [] : [[key, tree]])));

  return new Map(
    references(node).flatMap((pill) => {
      const key = keyOf(pill.value);

      return theirs.has(key) ? [[key, laidOut(expanded({ ...pill, negated: false }, theirs))]] : [];
    }),
  );
}

/** What every filter says of the view, by its name as `everyFilter` finds it. Apex says nothing. */
export type Views = ReadonlyMap<string, Partial<View>>;

/**
 * What each filter says of the view: a built-in's own grouping and order, and what one of the reader's has in its view
 * tail, or else what the filters it names say in turn. `searches` is what they each hold, for a page that has it.
 */
export function views(own: readonly OwnFilter[], searches: Lookup = lookup(own)): Views {
  const tails = everyFilter<Partial<View>>(
    own,
    (filter) => ({ group: filter.group, sort: filter.sort }),
    ({ fragment }) => fromFragment(fragment).said,
  );

  /** What the filter under `key` says, but nothing where it comes back round to one it is already `inside`. */
  const saying = (key: string, inside: readonly string[]): Partial<View> => {
    const tree = inside.includes(key) ? undefined : searches.get(key);

    return tree === undefined
      ? {}
      : firstSaid(tails.get(key) ?? {}, ...referred(tree).map((name) => saying(name, [...inside, key])));
  };

  return new Map([...tails.keys()].map((key) => [key, saying(key, [])]));
}

/**
 * The keys of the filters a search names whose view it takes, in the order it names them. Not of a ruled-out
 * `!filter(…)`, its results being every Pokémon the filter does not find.
 */
const referred = (tree: Node): string[] =>
  references(tree)
    .filter((pill) => !pill.negated)
    .map(({ value }) => keyOf(value));

/** What the filters a search names say of the view, each part from the first that says it. */
const broughtBy = (tree: Node, filters: Views): Partial<View> =>
  firstSaid(...referred(tree).map((key) => filters.get(key) ?? {}));

/** What a search says of the view: each part as its tail has it, or else as the filters it names do. */
export const sayingOf = ({ tree, said }: Boxed, filters: Views): Partial<View> =>
  firstSaid(said, broughtBy(tree, filters));

/**
 * The view a search's finds are laid out in: what the search says, and the reader's own where it says nothing. So
 * `filter(All Pokémon) | sort by cp` is grouped as All Pokémon is, in CP order, and `pikachu` as the reader last
 * picked.
 */
export function viewIn(state: State, filters: Views): View {
  const says = sayingOf(state, filters);

  return settled({ group: says.group ?? state.chosen.group, sort: says.sort ?? state.chosen.sort });
}

/**
 * The state with its finds laid out as `view`, as the Group list or the sort's buttons ask. A part that changes goes in
 * the search's tail where the search says that part, since nothing else would override what it says, and is otherwise
 * the reader's own.
 */
export function relaid<T extends State>(state: T, view: View, filters: Views): T {
  const was = viewIn(state, filters);
  const says = sayingOf(state, filters);
  const regrouped = !sameGroup(view.group, was.group) && { group: view.group };
  const resorted = !sameSort(view.sort, was.sort) && { sort: view.sort };

  return {
    ...state,
    said: { ...state.said, ...(says.group !== undefined && regrouped), ...(says.sort !== undefined && resorted) },
    chosen: { ...state.chosen, ...(says.group === undefined && regrouped), ...(says.sort === undefined && resorted) },
  };
}

/**
 * What a search's tail has to say once filters it names are opened up into what they hold, which leaves `tree`: what it
 * said, and what they said that the filters named there now do not, so that its finds stay laid out as they were. A
 * filter ruled out inside a ruled-out one is asked for once that is opened up, so it can say a part of the view that
 * nothing said before. That part stays as the reader picked it.
 */
export const saidOpened = (state: State, tree: Node, filters: Views): Partial<View> =>
  firstSaid(state.said, saidInLink({ ...state, tree, said: sayingOf(state, filters) }, filters));

/**
 * What the tail has to say once a filter opened up is collapsed, which leaves `tree`: what it said, but for what
 * `saidOpened` put there. A part that the tail said `before` the filter was opened up is the reader's own, and stays
 * even where it reads the same as one put there.
 */
export function saidCollapsed(
  { tree: open, said, chosen }: State,
  tree: Node,
  filters: Views,
  before: Partial<View>,
): Partial<View> {
  const left = without(said, orChosen(broughtBy(tree, filters), broughtBy(open, filters), chosen));

  return { group: before.group ? said.group : left.group, sort: before.sort ? said.sort : left.sort };
}

/** What a tail after `tree` says but for each part that only repeats what the filters named there say. */
export const unrepeated = ({ tree, said }: Boxed, filters: Views): Partial<View> =>
  without(said, broughtBy(tree, filters));

/** What `said` says but for each part that `other` says the same. */
const without = (said: Partial<View>, other: Partial<View>): Partial<View> => ({
  group: said.group && other.group && sameGroup(said.group, other.group) ? undefined : said.group,
  sort: said.sort && other.sort && sameSort(said.sort, other.sort) ? undefined : said.sort,
});

/** What `said` says, and each part that only `brought` says as the reader has `chosen` it. */
const orChosen = (said: Partial<View>, brought: Partial<View>, chosen: View): Partial<View> => ({
  group: said.group ?? (brought.group && chosen.group),
  sort: said.sort ?? (brought.sort && chosen.sort),
});

/**
 * What the tail of a search that came in a link says, for its finds to be laid out as the link has them whatever the
 * filters it names say here. The link has each part as the search said it, itself or by a filter, or as the reader who
 * sent it had picked it. So a part that a filter here says differently goes in the tail.
 */
export const saidInLink = ({ tree, said, chosen }: State, filters: Views): Partial<View> =>
  unrepeated({ tree, said: orChosen(said, broughtBy(tree, filters), chosen) }, filters);

/**
 * `filter(Name)` for a built-in, which is what pressing it in the Filters panel puts in the box: one pill in place of a
 * search that can run to dozens, as Legacy moves does. All Pokémon gets one too, though it asks nothing: it names the
 * grouping and the order the box would otherwise spell out after an empty search. Null where the reference would
 * not find the built-in: where one of the reader's own goes by the same name, which `lookup` lets win, or where
 * `filter(…)` cannot spell the name.
 */
export function referenceTo(builtIn: BuiltInFilter, own: readonly OwnFilter[]): Node | null {
  if (!referable(builtIn.label) || own.some(({ label }) => sameName(label, builtIn.label))) {
    return null;
  }

  return reference(builtIn.label);
}

/**
 * What pressing one of the reader's own filters puts in the box: its search and what that says of the view, for the
 * reader to change, or `filter(Name)` for one that only lays the finds out, which its name does as well.
 */
export const ownPressed = (label: string, { tree, said }: Boxed): Boxed =>
  isGroup(tree) && tree.parts.length === 0 && referable(label) ? { tree: reference(label), said: {} } : { tree, said };

const reference = (label: string): Node => group('all', [pillOf(label)]);

const pillOf = (label: string): AtomLeaf => ({ kind: 'atom', name: FILTER, value: label, negated: false });

/**
 * What a filter being renamed makes of each name that finds it, which is the pill that finds it under its new one. Two
 * names can, `filter(fire)` finding Fire 🔥 as well.
 */
export type Renames = ReadonlyMap<string, AtomLeaf>;

/** The `Renames` of the reader's filter under `label`, called `to`. */
export function renames(own: readonly OwnFilter[], label: string, to: string): Renames {
  const found = everyFilter(
    own,
    () => null,
    (one) => one.label,
  );

  return new Map([...found].flatMap(([key, name]) => (name === label ? [[key, pillOf(to)]] : [])));
}

/** A tree with each reference to a renamed filter under its new name, or the very tree where it holds none. */
export const renamedIn = (node: Node, names: Renames): Node =>
  references(node).some(({ value }) => names.has(keyOf(value))) ? allOpened(node, names) : node;

/**
 * The list with the filter under `label` called `to`, in the place it had and with all else it had, and each of the
 * rest that names it naming it so. As in `withOwnFilter`, any other under the new name goes, and where the filter named
 * that one, it has the search that one held in place of the name (`withoutItself`).
 */
export function withRenamedOwnFilter(own: readonly OwnFilter[], label: string, to: string): OwnFilter[] {
  const names = renames(own, label, to);

  return own.flatMap((one) => {
    if (one.label === label) {
      return [withoutItself({ ...one, label: to }, own)];
    }

    if (sameName(one.label, to)) {
      return [];
    }

    const state = fromFragment(one.fragment);
    const tree = renamedIn(state.tree, names);

    return [tree === state.tree ? one : { ...one, fragment: toFragment({ ...state, tree }) }];
  });
}

/** Whether a search refers to `filter` once that is saved into `own`, directly or through other filters. */
function referringTo(filter: OwnFilter, own: readonly OwnFilter[]) {
  const filters = lookup(withOwnFilter(own, filter));
  const self = filters.get(keyOf(filter.label));

  const reaches = (node: Node, seen: Set<string>): boolean =>
    references(node).some(({ value }) => {
      const key = keyOf(value);
      const tree = filters.get(key);

      // By the search found rather than the key, which `filter(nidoran)` finds Nidoran♀ without.
      if (tree !== undefined && tree === self) {
        return true;
      }

      if (seen.has(key)) {
        return false;
      }

      seen.add(key);

      return tree !== undefined && reaches(tree, seen);
    });

  return (node: Node) => reaches(node, new Set());
}

/**
 * Whether saving `filter` into `own` would make it refer to itself, directly or through other filters, which saving
 * refuses rather than leave a search that would never finish expanding.
 */
export const refersToItself = (filter: OwnFilter, own: readonly OwnFilter[]): boolean =>
  referringTo(filter, own)(fromFragment(filter.fragment).tree);

/**
 * `filter` as it goes into `own`, each reference that would have it refer to itself opened up into the search it names
 * until then: `filter(Tradeable) & !legendary` saved as Tradeable is what Tradeable was, without the Legendary ones.
 * One that names no filter yet, or that a list restored from elsewhere already holds in a loop, has nothing to open up
 * into and stays, for `refersToItself` to tell.
 */
export function withoutItself(filter: OwnFilter, own: readonly OwnFilter[]): OwnFilter {
  const refers = referringTo(filter, own);
  const state = fromFragment(filter.fragment);

  if (!refers(state.tree)) {
    return filter;
  }

  const tree = laidOut(expanded(state.tree, lookup(own), [], refers));

  return { ...filter, fragment: toFragment({ ...state, tree, said: saidOpened(state, tree, views(own)) }) };
}
