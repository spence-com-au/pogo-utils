/**
 * The query as the Search box lays it out: cards that all have to match, each a pill, or pills of which any one will
 * do. That is the game's own shape — clauses joined by `&`, alternatives within one joined by `,` — so most cards are a
 * clause, and the string Copy writes is the cards as they stand rather than a rearrangement of them.
 *
 * **One card may go a level further**, as a list of OR'd boxes each holding pills that all have to match: Legacy moves
 * is eleven species each with its move, `(pikachu & @grass knot), (grimer,muk,koffing,weezing & @1acid), …`. Spread out
 * into the game's clauses that is one clause of all seventeen species and seventeen of the shape `!grimer,@1acid`,
 * none of which reads as what the list says. So a card of boxes is drawn as written, and only the string is spread out:
 * Copy writes the same clauses whichever way the box draws them.
 *
 * In the tree, a card is one part of the root `all`: a pill on its own, or an `any` of pills and boxes, a box being an
 * `all` of pills and of `any`s of pills. Nothing deeper, which is what `asCards` holds every tree to on its way in — a
 * link or a typed query nested past that arrives multiplied out into the clauses `clauses.js` would have written it
 * as anyway.
 */

import { spreadOut } from './clauses.js';
import { emptyTree, group, isGroup, leafText, type Group, type Leaf, type Node } from './tree.js';

/** The pills one card or box holds directly. */
export const pillsOf = (card: Node): readonly Leaf[] =>
  isGroup(card) ? card.parts.filter((part): part is Leaf => !isGroup(part)) : [card];

/** Whether a node is a pill, or an `any` of pills: a clause, which a box holds as a card holds one. */
const clause = (node: Node) => !isGroup(node) || (node.junction === 'any' && node.parts.every((one) => !isGroup(one)));

/** Whether a node is a pill, or an `all` of clauses: a box, which a card holds as one of its alternatives. */
export const isBox = (node: Node): node is Group =>
  isGroup(node) && node.junction === 'all' && node.parts.every(clause);

/** Whether a node is a card: a pill, or an `any` of pills and boxes. */
const isCard = (node: Node) =>
  !isGroup(node) || (node.junction === 'any' && node.parts.every((part) => !isGroup(part) || isBox(part)));

/**
 * A node with nothing in it that draws nothing: an empty group goes, a group of one part is that part, and a group
 * inside one of its own junction gives its parts up to it. None of that changes what the node asks, so every edit can
 * pass through here. A pill is kept whatever it writes, a span with neither end set being one the reader is filling in.
 */
function tidied(node: Node): Node | null {
  if (!isGroup(node)) {
    return node;
  }

  const parts = node.parts
    .map(tidied)
    .filter((part) => part !== null)
    .flatMap((part) => (isGroup(part) && part.junction === node.junction ? part.parts : [part]));

  const [only] = parts;

  return only === undefined ? null : parts.length === 1 ? only : group(node.junction, parts);
}

/** Whether any card holds a box, which the game's clauses cannot say as drawn. */
export const holdsBoxes = (cards: Group) => cards.parts.some((one) => isGroup(one) && one.parts.some(isBox));

/** A card holding these pills, or nothing where there are none. A lone pill is a card itself, not an `any` of one. */
const cardOf = (pills: readonly Leaf[]): Node | null => {
  const [only] = pills;

  return only === undefined ? null : pills.length === 1 ? only : group('any', pills);
};

/**
 * Any tree as cards, or null where it multiplies out past what a search box takes.
 *
 * A tree in the shape is tidied rather than rewritten (`tidied`), so the link stays the shortest spelling of the cards
 * on screen. That holds for boxes that spread past the cap too: they draw as they are and the composer says why there
 * is no string, where cards emptied by a press would lose the search the reader was halfway through changing.
 *
 * Only a deeper tree is spread out, and a pill asking nothing yet — a span with neither end set — is lost from one,
 * there being no clause for it to be written in.
 */
export function asCards(tree: Node): Group | null {
  const root = rooted(tree);

  if (root.parts.every(isCard)) {
    return root;
  }

  return spreadCards(tree);
}

/** A tree tidied, under an `all` where it is not one already. */
function rooted(tree: Node): Group {
  const tidy = tidied(tree);

  return tidy === null ? emptyTree() : isGroup(tidy) && tidy.junction === 'all' ? tidy : group('all', [tidy]);
}

/** A tree as the clauses it is written as, each a card, or null past the cap. */
function spreadCards(tree: Node): Group | null {
  const cards = spreadOut(tree);

  return cards === null
    ? null
    : group(
        'all',
        cards.map(cardOf).filter((one) => one !== null),
      );
}

/**
 * A tree as the game's clauses where it is drawn as boxes, and otherwise as it stands. *Compact* rewrites what it is
 * handed, so it is handed this: boxes are copied as the clauses they spread out to, and shortening those keeps the
 * string it writes the one it wrote when the box drew the clauses.
 */
export function asClauses(tree: Node): Node {
  const root = rooted(tree);

  return root.parts.every(isCard) && holdsBoxes(root) ? (spreadCards(tree) ?? tree) : tree;
}

/**
 * A tree as the cards the page draws. One spreading past what a search box takes has none: only a hand-made link can
 * arrive like that, the top input refusing such a query before it reaches here.
 */
export const cardsOf = (tree: Node): Group => asCards(tree) ?? emptyTree();

/**
 * Cards as text the box reads back as the same cards: a box in brackets, a comma between alternatives and an `&`
 * between everything else. A comma binds tighter than an `&`, so a clause in a box needs no brackets of its own.
 */
export function spelled(cards: Group): string {
  const say = (node: Node, inside: boolean): string => {
    if (!isGroup(node)) {
      return leafText(node) ?? '';
    }

    const parts = node.parts.map((part) => say(part, true)).filter((part) => part !== '');

    if (node.junction === 'any') {
      return parts.join(',');
    }

    return inside ? `(${parts.join(' & ')})` : parts.join(' & ');
  };

  return say(cards, false);
}
