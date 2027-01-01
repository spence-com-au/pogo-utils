/**
 * The query as the Search box lays it out: the tree as it was arranged, pills in groups that each ask for all of their
 * parts or any of them, drawn as nested boxes. The root is an `all`, the game's own string being clauses joined by `&`,
 * so a pill typed on its own beside the rest is one more thing to match.
 *
 * A typed query, a link or a built-in filter with brackets in it keeps them, so Legacy moves, opened up, reads as the
 * pairs of species and move it is made of. The string Copy writes is `clauses.ts`'s business: the game takes no
 * brackets, so that string is the tree multiplied out into clauses, and the box no longer has to look like it.
 */

import { unquoted } from './atoms.js';
import { fits } from './clauses.js';
import { isReference } from './references.js';
import { emptyTree, isGroup, laidOut, leafLabel, leafText, type Group, type Lookup, type Node } from './tree.js';

/**
 * Any tree as the box lays it out, or null where it multiplies out past what a search box takes.
 *
 * Every edit passes through here, so the link stays the shortest spelling of what is on screen. The cap is measured
 * on the tidied tree, the one the box keeps, and tidying can move it either way. A group of one around an alternative
 * can hide a pill every alternative shares from `factored`, so a search can fit only once it is gone. An `any` held in
 * an `any` can let a pill be lifted out of some of the alternatives, so a search can fit only while it is there.
 *
 * A `filter(…)` is measured by the search `filters` holds under its name, as `clausesOf` writes it, so the box refuses
 * a search the filter's search would spread past the cap rather than accepting it and having Copy refuse it.
 */
export function asLayout(tree: Node, filters: Lookup): Group | null {
  const laid = laidOut(tree);

  return fits(laid, filters) ? laid : null;
}

/**
 * A tree as the box draws it. One spreading past what a search box takes has nothing to draw: the Search box refuses
 * such a query as it reads what was typed, but a hand-made link can arrive like that, and so can a search naming a
 * filter that has been saved with a wider search since.
 */
export const layoutOf = (tree: Node, filters: Lookup): Group => asLayout(tree, filters) ?? emptyTree();

/**
 * A search in the words the box draws it in, for the title of the browser tab: `Shiny and (pikachu or !Lucky)`. A
 * filter goes by its name alone and a span as it is typed, `cp1500-`. A pill with nothing written yet is left out.
 */
export function wordsOf(node: Node): string {
  if (isGroup(node)) {
    const parts = node.parts.map((part) => ({ part, words: wordsOf(part) })).filter(({ words }) => words !== '');

    return parts
      .map(({ part, words }) => (isGroup(part) && parts.length > 1 ? `(${words})` : words))
      .join(node.junction === 'all' ? ' and ' : ' or ');
  }

  const written = leafText(node);

  if (written === null || node.kind === 'range') {
    return written ?? '';
  }

  return `${node.negated ? '!' : ''}${isReference(node) ? unquoted(node.value) : leafLabel(node)}`;
}
