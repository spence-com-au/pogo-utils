/**
 * The searches a link carries for the reader's own filters it names, so that it finds the same Pokémon in a browser
 * without them.
 *
 * **The reader's own filter wins over the link's.** `filter(Name)` is a reference (`filters.ts`), and nothing in a link
 * tells somebody else's filter from the reader's own as it was before they saved it again. So the page uses theirs,
 * says that the link's is different and offers it. Only where they have none of that name is the link's search put in
 * its place, as opening up the pill would do.
 */

import { atomsIn, unquoted } from './atoms.js';
import { allOpened, isReference, keyOf, loadOwnFilters, ownSearches, type Lookup, type OwnFilter } from './filters.js';
import { laidOut } from './layout.js';
import { levels } from './parse.js';
import { carriedIn, fromFragment, toFragment, treeText, type State } from './query.js';
import { NESTING, type Node } from './tree.js';

/** The page's state, with what came in its link. */
export interface LinkedState extends State {
  /**
   * The carried searches that are not the reader's own of that name, and the tree they came with. With any other tree
   * the search is the reader's own, and its link carries their filters.
   */
  carried?: { tree: Node; searches: Lookup };
}

/** Those of `searches` that are not what `theirs`, the reader's own, has under the same name. */
const unlike = (searches: Lookup, theirs: Lookup): [string, Node][] =>
  [...searches].filter(([name, search]) => {
    const own = theirs.get(name);

    return own === undefined || treeText(own) !== treeText(search);
  });

/** The searches carried with a state's tree, none of them once the reader has changed it. */
const carriedWith = ({ tree, carried }: LinkedState): Lookup =>
  carried?.tree === tree ? carried.searches : new Map<string, Node>();

/**
 * The state a link describes, laid out as the box draws it.
 *
 * A tree spreading past what a search box takes — the one shape a hand-made link can arrive in, the box's parser
 * refusing to send one — is laid out all the same rather than lost to `layoutOf`'s empty-tree fallback, so the refusal
 * says why the box is empty and the fragment stays in the address bar rather than being written back out as an empty
 * query. Laid out rather than as it stands, since the box measures the cap on the tree as laid out, and one can fit
 * only before tidying takes a bracket out. `importTyped` likewise refuses to swap an over-cap tree for an empty box,
 * though it keeps the pills it had rather than the tree.
 *
 * A carried search goes unused where the search would nest too deep for a link with it put in. None goes into another,
 * whoever wrote the link having put in what each names: a hand-made one could have the search double with every one. So
 * each can be tried alone, those that fit being no deeper together.
 */
export function arrived(fragment: string, own: readonly OwnFilter[] = loadOwnFilters()): LinkedState {
  const state = fromFragment(fragment);
  const tree = laidOut(state.tree);
  const theirs = ownSearches(tree, own);
  const inLink = new Map([...carriedIn(fragment).searches].map(([name, search]) => [name, laidOut(search)]));
  const holding = (some: [string, Node][]) => laidOut(allOpened(tree, new Map(some)));
  const others = unlike(inLink, theirs).filter((one) => levels(holding([one])) <= NESTING);
  const opened = holding(others.filter(([name]) => !theirs.has(name)));
  const searches = new Map(others.filter(([name]) => theirs.has(name)));

  return { ...state, tree: opened, carried: { tree: opened, searches } };
}

/**
 * The fragment a state is linked as, with the search of each of the reader's own filters it names. Where the link it
 * came in had another, that one stays until the search changes, for the page to offer again after a reload.
 */
export const linkOf = (state: LinkedState, own: readonly OwnFilter[]): string =>
  toFragment(state, new Map([...ownSearches(state.tree, own), ...carriedWith(state)]));

/**
 * The searches in the link that are not the reader's own of that name, and the names as the search first has them.
 * Worked out afresh as they save a filter, which can make the two alike.
 */
export function differing(state: LinkedState, own: readonly OwnFilter[]): { names: string[]; searches: Lookup } {
  const theirs = ownSearches(state.tree, own);
  const searches = new Map(unlike(carriedWith(state), theirs).filter(([name]) => theirs.has(name)));
  const names = new Map<string, string>();

  for (const atom of atomsIn(state.tree).filter(isReference)) {
    const key = keyOf(atom.value);

    if (searches.has(key) && !names.has(key)) {
      names.set(key, unquoted(atom.value));
    }
  }

  return { names: [...names.values()], searches };
}
