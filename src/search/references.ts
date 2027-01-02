/**
 * What `filter(Name)` in a search refers to, and the filter's search put in its place.
 *
 * Nothing here knows where the reader's own filters are kept, which is `filters.ts`'s business. They are handed in, for
 * `lookup` to put with the built-in ones, and what that answers is handed to all that writes a search.
 */

import { fold, foldKeepingSymbols } from '../pokemon/names.js';
import { atomsIn, MOST_IV, unquoted } from './atoms.js';
import { fromFragment, treeText } from './link.js';
import { read } from './parse.js';
import { BUILT_IN_FILTERS, type BuiltInFilter } from './terms.js';
import {
  type AtomLeaf,
  emptyTree,
  group,
  type Group,
  isGroup,
  type Junction,
  laidOut,
  leafText,
  type Leaf,
  type Lookup,
  type Node,
  type Path,
  update,
} from './tree.js';

/** The name a function atom referring to a filter goes by. */
export const FILTER = 'filter';

/**
 * A filter's name as `filter(…)` reads it: folded, so `Nundo` and `nundo` are one, but with its symbols and emoji kept,
 * so `Nidoran♂` and `Nidoran♀` are two. A name of nothing but punctuation folds to nothing, so it is told apart by its
 * own text, lowercased, rather than every such name being one. `filter(…)` always wants the whole name, so
 * `filter("Nundo")` is `filter(Nundo)`.
 */
export const keyOf = (name: string): string => {
  const bare = unquoted(name);

  return foldKeepingSymbols(bare) || bare.trim().toLowerCase();
};

/** Whether two names are one filter's, as `filter(…)` reads them. */
export const sameName = (one: string, other: string): boolean => keyOf(one) === keyOf(other);

/**
 * The tree a built-in filter describes: its query read as the page's box reads a typed one. An empty query is the
 * empty search, as All Pokémon's is, and any other that reads as nothing throws rather than loading one.
 */
export const builtInTree = (builtIn: BuiltInFilter): Node => {
  if (builtIn.query === '') {
    return emptyTree();
  }

  const { tree, error } = read(builtIn.query);

  if (!tree) {
    throw new Error(`${builtIn.label} reads as no search: ${error ?? 'its query is empty'}`);
  }

  return tree;
};

/** One of the reader's own filters as `lookup` takes it: what they called it, and its search as `toFragment` has it. */
export interface NamedSearch {
  label: string;
  fragment: string;
}

/**
 * What `ofBuiltIn` or `ofOwn` makes of every filter, by its name as `keyOf` reads it, as `filter(…)` finds one:
 * `filter(apex)` is Apex. The reader's own are entered before the built-ins, so one of theirs sharing a built-in's name
 * wins, and the first of theirs wins over a later one folding alike. A hidden filter is here as much as a shown one,
 * hiding only tidying the panel.
 *
 * Then by its name without its symbols, where no filter has that name already: `filter(fire)` is `Fire 🔥`, and
 * `filter(nidoran)` whichever Nidoran was saved first. Never the other way about, so with only Nidoran♀ saved,
 * `filter(Nidoran♂)` is unknown rather than the wrong one.
 */
export function everyFilter<T>(
  own: readonly NamedSearch[],
  ofBuiltIn: (builtIn: BuiltInFilter) => T,
  ofOwn: (filter: NamedSearch) => T,
): Map<string, T> {
  const every = [
    ...own.map((one) => ({ label: one.label, made: ofOwn(one) })),
    ...BUILT_IN_FILTERS.map((builtIn) => ({ label: builtIn.label, made: ofBuiltIn(builtIn) })),
  ];

  const found = new Map<string, T>();

  for (const spelling of [keyOf, fold]) {
    for (const { label, made } of every) {
      const key = spelling(label);

      if (key !== '' && !found.has(key)) {
        found.set(key, made);
      }
    }
  }

  return found;
}

/**
 * Every filter's search, by its name as `everyFilter` finds it: the built-in ones, and `own`, the reader's. What each
 * says of the view is `views`'s, in `filters.ts`.
 */
export const lookup = (own: readonly NamedSearch[]): Lookup =>
  everyFilter(own, builtInTree, ({ fragment }) => fromFragment(fragment).tree);

/** Whether a pill is a reference to a filter. */
export const isReference = (node: Node): node is AtomLeaf =>
  !isGroup(node) && node.kind === 'atom' && node.name === FILTER;

/**
 * Whether `filter(…)` can name a filter of this name. The box reads its value as it reads any function's, which takes
 * no `,`, `&`, `|`, `!`, `;` or `:` and stops at a `)`, so saving refuses a name it cannot.
 */
export function referable(name: string): boolean {
  const { tree } = read(`${FILTER}(${name.trim()})`);
  const parts = tree !== null && isGroup(tree) ? tree.parts : [];
  const [only] = parts;

  return parts.length === 1 && only !== undefined && isReference(only) && sameName(only.value, name);
}

/**
 * The pill a filter that searches for nothing is ruled out as, which finds no Pokémon, every IV total being in the span
 * it rules out. An atom the game has no term for, so Copy is off for a search holding one.
 */
const NOTHING: AtomLeaf = { kind: 'atom', name: 'iv', value: `0-${3 * MOST_IV}`, negated: true };

/** Whether a pill is `NOTHING`, or that turned round, as by a filter ruled out that holds one. */
export const isNothing = ({ name, value }: AtomLeaf): boolean => name === NOTHING.name && value === NOTHING.value;

/**
 * The node with its every part ruled out, which is De Morgan's law: a ruled-out `all` is an `any` of ruled-out parts.
 * `tree.js` keeps negation on the pills alone, so this is how `!filter(Nundo)` rules a whole filter out.
 *
 * A part that asks nothing, such as a range with no bounds or an empty group, is true of everything (`tree.js`). In an
 * `all` it drops out, so it goes before the flip rather than turn the `any` it would land in true as well. A group true
 * of everything for one, as an `any` holding one is, matches nothing ruled out, which is written as one of its pills
 * beside that pill ruled out. One with nothing finished in it has no pill to write that with, so it is `NOTHING`.
 */
export function negated(node: Node): Node {
  if (!isGroup(node)) {
    return { ...node, negated: !node.negated };
  }

  if (asksNothing(node)) {
    const pill = pillIn(node);

    return pill === undefined ? NOTHING : group('all', [pill, negated(pill)]);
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
 * The tree with each `filter(…)` in it that `which` picks, which is every one unless it says otherwise, replaced by
 * that filter's search, and a filter that refers to another expanded in turn. A reference to a name `filters` does not
 * hold stays the pill it is, as does one that would come back round to a filter it is already inside, which a list
 * restored from elsewhere could hold though saving refuses one: `unknown` names both, for the page to say and to turn
 * Copy off over.
 */
export function expanded(
  node: Node,
  filters: Lookup,
  inside: readonly string[] = [],
  which: (reference: AtomLeaf) => boolean = () => true,
): Node {
  if (isGroup(node)) {
    return { ...node, parts: node.parts.map((part) => expanded(part, filters, inside, which)) };
  }

  if (!isReference(node) || !which(node)) {
    return node;
  }

  const key = keyOf(node.value);
  const tree = inside.includes(key) ? undefined : filters.get(key);

  if (tree === undefined) {
    return node;
  }

  const search = expanded(tree, filters, [...inside, key], which);

  return node.negated ? negated(search) : search;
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

/** A tree with every reference in it that names something `filters` holds opened up as `opened` does one. */
export const allOpened = (node: Node, filters: Lookup): Node =>
  isGroup(node)
    ? { ...node, parts: node.parts.map((part) => allOpened(part, filters)) }
    : (opened(node, filters) ?? node);

/** A place in a search where a filter's pills stand as the filter has them, and the `filter(…)` they collapse into. */
export interface Collapsible {
  pill: AtomLeaf;

  /** The group they are in, `count` of its parts from the one at `at`. */
  path: Path;
  at: number;
  count: number;
}

/**
 * Where the filters called `names` can be collapsed in a laid-out tree, which is the way back from `opened`. Told by
 * the pills alone, since laying a tree out joins a filter's to the ones beside them, with no group left to say which
 * are its. So a filter can be collapsed for as long as its pills are side by side and as it has them, and once one is
 * changed it cannot, as collapsing it would lose the change.
 *
 * No pill is in two of them. Where the pills of one filter start with those of another, they are the longer one's.
 */
export function collapsible(tree: Group, names: readonly string[], filters: Lookup): Collapsible[] {
  const searches = names.flatMap((value) =>
    [false, true].flatMap((ruledOut) => {
      const pill: AtomLeaf = { kind: 'atom', name: FILTER, value, negated: ruledOut };
      const search = laidOut(opened(pill, filters) ?? emptyTree());
      const [only, ...others] = search.parts;

      return only === undefined ? [] : [{ pill, search: others.length === 0 ? only : search }];
    }),
  );

  /** Each filter's search as the parts it is of a group joined by `junction`, the most first. */
  const partsIn = (junction: Junction) =>
    searches
      .map(({ pill, search }) => ({
        pill,
        parts: (isGroup(search) && search.junction === junction ? search.parts : [search]).map(treeText),
      }))
      .sort((one, other) => other.parts.length - one.parts.length);

  const held = { all: partsIn('all'), any: partsIn('any') };

  const within = ({ junction, parts }: Group, path: Path): Collapsible[] => {
    const texts = parts.map(treeText);
    let next = 0;

    return parts.flatMap((part, at) => {
      if (at < next) {
        return [];
      }

      const found = held[junction].find((one) => one.parts.every((text, index) => text === texts[at + index]));

      if (found === undefined) {
        return isGroup(part) ? within(part, [...path, at]) : [];
      }

      next = at + found.parts.length;

      return [{ path, at, count: found.parts.length, pill: found.pill }];
    });
  };

  return searches.length === 0 ? [] : within(tree, []);
}

/** The tree with the pills at a place `collapsible` found put back into their filter's. */
export const putBack = (tree: Node, { path, at, count, pill }: Collapsible): Node =>
  update(tree, path, (node) => (isGroup(node) ? { ...node, parts: node.parts.toSpliced(at, count, pill) } : node));

/** The references left in an expanded tree, each named once by its value: the filters that could not be found. */
export const unknown = (node: Node): string[] => [...new Set(references(node).map(({ value }) => unquoted(value)))];

/** The `filter(…)` pills in a tree, in the order it has them. */
export const references = (node: Node): AtomLeaf[] => atomsIn(node).filter(isReference);
