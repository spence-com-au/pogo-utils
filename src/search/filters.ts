/**
 * The Search page's filters: the built-in ones `terms.js` carries and the reader's own, which of them the reader has
 * hidden, and what `filter(Name)` in a search refers to. Stored under `KEY_PREFIX` like every other choice this app
 * keeps, so `src/backup.ts`'s sweep carries them without being told they exist.
 *
 * **One of the reader's filters is the link fragment, not a tree in a shape of its own.** `toFragment` and
 * `fromFragment` in `query.js` are already the one encoding of an arrangement, and the reader of it already checks
 * every token against the tables: a filter saved before a term was renamed loads as a bookmark from then would, keeping
 * what still means something. A second encoding here would be a second reader to keep in step with the first, and
 * nothing would fail when the two disagreed.
 *
 * **`filter(Name)` is a reference, not a copy.** The pill keeps the name and nothing else, and `expanded` below puts
 * the filter's search in its place each time a search is written out or judged, reading the filters from storage as it
 * does. So saving a filter again changes every search that names it, and a link naming one carries the name: a
 * built-in resolves in any browser, and one of the reader's own only in a browser that holds it.
 */

import { fold } from '../pokemon/names.js';
import { atomsIn, unquoted } from './atoms.js';
import { KEY_PREFIX } from '../storage-namespace.js';
import { loadChoice, storeChoice } from '../stored-choice.js';
import { load, store } from '../stored-list.js';
import { read } from './parse.js';
import { builtInTree, fromFragment } from './query.js';
import { BUILT_IN_FILTERS, type BuiltInFilter } from './terms.js';
import { type AtomLeaf, group, isGroup, leafText, type Leaf, type Node } from './tree.js';

/**
 * Where the reader's own filters are stored. The key keeps the name they had before they were called filters, so a
 * list saved then, and a site backup taken then, still loads as their filters.
 */
export const OWN_FILTERS_KEY = `${KEY_PREFIX}search:favourites`;

/**
 * The built-in filters stored as the *hidden* set, by `id`, rather than as the shown one, as `event-prefs.ts` stores
 * the event types: one added later shows up rather than being left out by a list written before it existed. The key
 * keeps its earlier name for the reason `OWN_FILTERS_KEY` does.
 */
export const HIDDEN_KEY = `${KEY_PREFIX}search:hidden-presets`;

/**
 * The panels the reader has folded shut, by panel id, so the next visit draws them the way they left them. Stored as
 * the *collapsed* set rather than the open one, as `event-prefs.ts` does, so a panel added later arrives open rather
 * than being left out by a list written before it existed.
 */
export const COLLAPSED_KEY = `${KEY_PREFIX}search:collapsed`;

/** The name a function atom referring to a filter goes by. */
export const FILTER = 'filter';

/**
 * One of the reader's own filters: what they called it, the arrangement as `toFragment` writes it, and whether they
 * have hidden it. The flag lives on the filter rather than by label in `HIDDEN_KEY`, so removing or replacing one takes
 * the flag with it and a label cannot be mistaken for a built-in's id.
 */
export interface OwnFilter {
  label: string;
  fragment: string;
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
 */
export const storeOwnFilters = (list: readonly OwnFilter[]): boolean => store(OWN_FILTERS_KEY, list);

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
 * to arrive on `DEFAULT_COLLAPSED` rather than on an empty list that would wrongly say the reader opened everything.
 * On a well-formed array the ids are kept as the strings they must be; anything else in it is dropped.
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
 * A filter's name as `filter(…)` reads it: folded, so `Nundo` and `nundo` are one. A name of nothing but symbols or
 * emoji folds to nothing, so it is told apart by its own text, lowercased, rather than every such name being one.
 * `filter(…)` always wants the whole name, so `filter("Nundo")` is `filter(Nundo)`.
 */
const keyOf = (name: string): string => {
  const bare = unquoted(name);

  return fold(bare) || bare.trim().toLowerCase();
};

/** Whether two names are one filter's, as `filter(…)` reads them. */
export const sameName = (one: string, other: string): boolean => keyOf(one) === keyOf(other);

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

/** The hidden built-ins with `id` hidden if it was shown, or shown again if it was hidden. */
export const toggled = (hidden: readonly string[], id: string): string[] =>
  hidden.includes(id) ? hidden.filter((one) => one !== id) : [...hidden, id];

/** One button in the Filters panel: a built-in filter `terms.js` carries, or one of the reader's own. */
export type Filter = { label: string } & ({ builtIn: BuiltInFilter } | { own: OwnFilter });

/**
 * The built-in filters and the reader's own as one list by name, which is how the Filters panel lays them out: a reader
 * looks for a filter by its name, whoever wrote it. `localeCompare` rather than `<`, which would put every name typed
 * in lower case after the last one starting with a capital. The sort is stable, so one of the reader's saved under a
 * built-in's name sits after that built-in.
 */
export const allFilters = (builtIns: readonly BuiltInFilter[], own: readonly OwnFilter[]): Filter[] =>
  [
    ...builtIns.map((builtIn) => ({ label: builtIn.label, builtIn })),
    ...own.map((one) => ({ label: one.label, own: one })),
  ].toSorted((one, two) => one.label.localeCompare(two.label));

/**
 * Every filter's search by its name folded, as `filter(…)` finds one: `filter(apex)` is Apex. The reader's own are
 * entered after the built-ins, so one of theirs sharing a built-in's name wins, and the first of theirs wins over a
 * later one folding alike. A hidden filter is here as much as a shown one, hiding only dimming it in the panel.
 *
 * Only the search: a built-in's grouping and order come with pressing it in the panel, not with a reference.
 */
export type Lookup = ReadonlyMap<string, Node>;

export function lookup(own: readonly OwnFilter[] = loadOwnFilters()): Lookup {
  const found = new Map<string, Node>(BUILT_IN_FILTERS.map((builtIn) => [keyOf(builtIn.label), builtInTree(builtIn)]));
  const theirs = new Set<string>();

  for (const { label, fragment } of own) {
    const key = keyOf(label);

    if (!theirs.has(key)) {
      theirs.add(key);
      found.set(key, fromFragment(fragment).tree);
    }
  }

  return found;
}

/** Whether a pill is a reference to a filter. */
export const isReference = (node: Node): node is AtomLeaf =>
  !isGroup(node) && node.kind === 'atom' && node.name === FILTER;

/**
 * Whether `filter(…)` can name a filter of this name. The box reads its value as it reads any function's, which takes
 * no `,`, `&`, `|`, `!`, `;` or `:`, wants a letter or a digit and stops at a `)`, so saving refuses a name it cannot.
 */
export function referable(name: string): boolean {
  const { tree } = read(`${FILTER}(${name.trim()})`);
  const parts = tree !== null && isGroup(tree) ? tree.parts : [];
  const [only] = parts;

  return parts.length === 1 && only !== undefined && isReference(only) && sameName(only.value, name);
}

/**
 * The node with its every part ruled out, which is De Morgan's law: a ruled-out `all` is an `any` of ruled-out parts.
 * `tree.js` keeps negation on the pills alone, so this is how `!filter(Nundo)` rules a whole filter out.
 *
 * A part that asks nothing, such as a range with no bounds or an empty group, is true of everything (`tree.js`). In an
 * `all` it drops out, so it goes before the flip rather than turn the `any` it would land in true as well. A group true
 * of everything for one, as an `any` holding one is, matches nothing ruled out, which is written as one of its pills
 * beside that pill ruled out. One with nothing finished in it has no pill to write that with, and asks nothing still.
 */
export function negated(node: Node): Node {
  if (!isGroup(node)) {
    return { ...node, negated: !node.negated };
  }

  if (asksNothing(node)) {
    const pill = pillIn(node);

    return pill === undefined ? { ...node, parts: [] } : group('all', [pill, negated(pill)]);
  }

  const parts = node.parts.filter((part) => !asksNothing(part)).map(negated);

  return { ...node, junction: node.junction === 'all' ? 'any' : 'all', parts };
}

/** The first pill in a node that asks something, if one does. */
const pillIn = (node: Node): Leaf | undefined =>
  isGroup(node)
    ? node.parts.map(pillIn).find((pill) => pill !== undefined)
    : leafText(node) === null
      ? undefined
      : node;

/** Whether a part writes no clauses: a pill with no text yet, an `all` of nothing else, or an `any` holding one. */
const asksNothing = (node: Node): boolean =>
  !isGroup(node)
    ? leafText(node) === null
    : node.junction === 'all'
      ? node.parts.every(asksNothing)
      : node.parts.length === 0 || node.parts.some(asksNothing);

/**
 * The tree with each `filter(…)` in it replaced by that filter's search, and a filter that refers to another expanded
 * in turn. A reference to a name `filters` does not hold stays the pill it is, as does one that would come back round
 * to a filter it is already inside, which a list restored from elsewhere could hold though saving refuses one:
 * `unknown` names both, for the page to say and to turn Copy off over.
 */
export function expanded(node: Node, filters: Lookup = lookup(), inside: readonly string[] = []): Node {
  if (isGroup(node)) {
    return { ...node, parts: node.parts.map((part) => expanded(part, filters, inside)) };
  }

  if (!isReference(node)) {
    return node;
  }

  const key = keyOf(node.value);
  const tree = inside.includes(key) ? undefined : filters.get(key);

  if (tree === undefined) {
    return node;
  }

  const search = expanded(tree, filters, [...inside, key]);

  return node.negated ? negated(search) : search;
}

/**
 * `filter(Name)` for a built-in, which is what pressing it in the Filters panel puts in the box: one pill in place of a
 * search that can run to dozens, as Legacy moves does. Null where the reference would not find the built-in: where one
 * of the reader's own goes by the same name, which `lookup` lets win, or where `filter(…)` cannot spell the name.
 */
export function referenceTo(builtIn: BuiltInFilter, own: readonly OwnFilter[]): Node | null {
  if (!referable(builtIn.label) || own.some(({ label }) => sameName(label, builtIn.label))) {
    return null;
  }

  return group('all', [{ kind: 'atom', name: FILTER, value: builtIn.label, negated: false }]);
}

/**
 * A `filter(…)` pill opened up into the search it names, ruled out where the pill was, for the reader to change. One
 * level only: a filter that names another keeps that reference. Null where the pill is no reference or names nothing
 * `filters` holds.
 */
export function opened(node: Node, filters: Lookup): Node | null {
  if (!isReference(node)) {
    return null;
  }

  const tree = filters.get(keyOf(node.value));

  if (tree === undefined) {
    return null;
  }

  return node.negated ? negated(tree) : tree;
}

/** The references left in an expanded tree, each named once by its value: the filters that could not be found. */
export const unknown = (node: Node): string[] => [...new Set(references(node).map(({ value }) => unquoted(value)))];

const references = (node: Node) => atomsIn(node).filter(isReference);

/**
 * Whether saving `filter` into `own` would make it refer to itself, directly or through other filters, which saving
 * refuses rather than leave a search that would never finish expanding.
 */
export function refersToItself(filter: OwnFilter, own: readonly OwnFilter[]): boolean {
  const filters = lookup(withOwnFilter(own, filter));
  const self = keyOf(filter.label);
  const seen = new Set<string>();

  const reaches = (node: Node): boolean =>
    references(node).some(({ value }) => {
      const key = keyOf(value);

      if (key === self) {
        return true;
      }

      if (seen.has(key)) {
        return false;
      }

      seen.add(key);

      const tree = filters.get(key);

      return tree !== undefined && reaches(tree);
    });

  return reaches(fromFragment(filter.fragment).tree);
}
