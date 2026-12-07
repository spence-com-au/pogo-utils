/**
 * The query as the Search box lays it out: cards that all have to match, each holding pills of which any one will do.
 * That is the game's own shape — clauses joined by `&`, alternatives within one joined by `,` — so a card is a clause,
 * and the string Copy writes is the cards as they stand rather than a rearrangement of them.
 *
 * In the tree, a card is one part of the root `all`: a pill on its own, or an `any` of pills. Nothing deeper, which is
 * what `asCards` holds every tree to on its way in — a link or a typed query with brackets in it arrives multiplied out
 * into the clauses `clauses.js` would have written it as anyway.
 */

import { spreadOut } from './clauses.js';
import { emptyTree, group, isGroup, type Group, type Leaf, type Node } from './tree.js';

/** The pills one card holds. */
export const pillsOf = (card: Node): readonly Leaf[] =>
  isGroup(card) ? card.parts.filter((part): part is Leaf => !isGroup(part)) : [card];

/** A card holding these pills, or nothing where there are none. A lone pill is a card itself, not an `any` of one. */
const cardOf = (pills: readonly Leaf[]): Node | null => {
  const [only] = pills;

  return only === undefined ? null : pills.length === 1 ? only : group('any', pills);
};

/** Whether a tree is already cards: an `all` at the root, and nothing under it deeper than an `any` of pills. */
const drawable = (tree: Node): tree is Group =>
  isGroup(tree) &&
  tree.junction === 'all' &&
  tree.parts.every((part) => !isGroup(part) || (part.junction === 'any' && part.parts.every((one) => !isGroup(one))));

/**
 * Any tree as cards, or null where it multiplies out past what a search box takes.
 *
 * A tree already in the shape is tidied rather than rewritten: an empty card goes and an `any` of one pill becomes that
 * pill, so every edit can pass through here and the link stays the shortest spelling of the cards on screen. Only a
 * deeper tree is spread out, and a pill asking nothing yet — a span with neither end set — is lost from one, there
 * being no clause for it to be written in.
 */
export function asCards(tree: Node): Group | null {
  const cards = drawable(tree) ? tree.parts.map(pillsOf) : spreadOut(tree);

  return cards === null
    ? null
    : group(
        'all',
        cards.map(cardOf).filter((card) => card !== null),
      );
}

/**
 * A tree as the cards the page draws. One spreading past what a search box takes has none: only a hand-made link can
 * arrive like that, the top input refusing such a query before it reaches here.
 */
export const cardsOf = (tree: Node): Group => asCards(tree) ?? emptyTree();
