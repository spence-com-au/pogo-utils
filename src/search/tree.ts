/**
 * A query as a tree: pills in nested groups, each group asking for all of its parts or any of them.
 *
 * This is the page's whole state. The box draws it as it was arranged, at any depth (`layout.js`), and every reader of
 * a tree here takes any depth too.
 *
 * **Negation is on the pill and nowhere else, and that is enough.** A group is `all` or `any` with no third state,
 * because De Morgan says a negated group is the other junction with its parts negated: `!(a&b)` is `!a,!b` and
 * `!(a,b)` is `!a&!b`. So a reader building `Any[!a, !b]` has written the first of those directly, every boolean
 * function is still reachable, and nothing here has to push a negation inwards — the tree is in negation normal form
 * the moment it is built. `clauses.js` is the whole of what happens to it afterwards.
 *
 * **A pill that asks nothing yet asks nothing.** A range pill with neither bound filled is one the reader has added
 * and not finished, and `leafText` answers null for it. `clauses.js` turns that into no clauses at all, which is the
 * same thing it does with a clause true of everything — so an unfinished pill drops out of an `all` and takes its
 * whole `any` with it, each of which is what the arithmetic says and what a reader would expect to see.
 *
 * Paths rather than ids are how the page names a node: `[2, 0]` is the first part of the third part of the root. They
 * are what a render already knows, so nothing has to mint an identity or keep one in step with the tree it describes.
 * The cost is that an edit has to rebuild the spine down to the node it changes, which is `update` below, and that a
 * path goes stale the moment something before it is taken out.
 */

import { PILLS_BY_ID, pillForName, RANGES_BY_ID, TERMS_BY_ID, type Range } from './terms.js';

/**
 * How deep a tree may be, which is one number because two readers build one: a fragment a stranger wrote and a typed
 * query. Each recurses as it descends, and the descent is what a pathological input exhausts — a link claiming ten
 * thousand groups would blow the stack before anything could refuse it — so this is checked on the way down rather
 * than measured afterwards.
 *
 * Both count groups, the root among them, rather than brackets, which can hold two groups apiece or none. Two copies of
 * the figure, or two measures of it, would let the fragment reader drop what the typed-query reader took, which loses
 * the inner part of a query without a word.
 */
export const NESTING = 64;

/** Which way a group joins its parts. `all` is the game's `&` and `any` its comma. */
export type Junction = 'all' | 'any';

/**
 * One pill. A term is a word the catalogue owns, a name is whatever the reader typed, a range is a span written from
 * its own prefix, and an atom is what the parser read as `name(value)` — a pill that asks something the
 * export can answer and in-game search mostly cannot. `clauses.js` writes one as the game's term where there is
 * one meaning the same, and otherwise lists it in `localOnly` so the page disables Copy on it; `judge.ts` reads one off
 * the row through `atoms.ts`'s judges.
 */
export type Leaf =
  | { kind: 'term'; id: string; negated: boolean }
  | { kind: 'name'; text: string; negated: boolean }
  | { kind: 'range'; id: string; from: number | null; to: number | null; negated: boolean }
  | { kind: 'atom'; name: string; value: string; negated: boolean };

/** An atom pill. */
export type AtomLeaf = Extract<Leaf, { kind: 'atom' }>;

/** Several nodes, joined. */
export interface Group {
  kind: 'group';
  junction: Junction;
  parts: readonly Node[];
}

export type Node = Leaf | Group;

/** Filters' searches, each by its filter's name as `keyOf` in `references.ts` reads it. */
export type Lookup = ReadonlyMap<string, Node>;

/** Where a node is: the index to take at each level, from the root down. The root itself is the empty path. */
export type Path = readonly number[];

/** Whether a node holds others, which is the one question the layout and the path edits below both keep asking. */
export const isGroup = (node: Node): node is Group => node.kind === 'group';

/**
 * An empty query, which is what the Clear button returns to and what a link that says nothing restores. The root is
 * `all` because the game's own string is a conjunction of clauses: a reader adding two pills to it means both.
 */
export const emptyTree = (): Group => ({ kind: 'group', junction: 'all', parts: [] });

/** A group holding these parts, for the built-in filters and for a reader creating one. */
export const group = (junction: Junction, parts: readonly Node[] = []): Group => ({
  kind: 'group',
  junction,
  parts,
});

/**
 * A span wrapped in its range's own phrase, which sits in front of the numbers for every range but the three IVs: `cp`
 * writes `cp3000-` where `attack` writes `3-attack`. One function, so each of the four shapes below says which span it
 * is and not one of them says where the phrase goes.
 *
 * Exported because the catalogue's own range rows want the same answer about a shape rather than a value —
 * `spanned(range, '{N}')` is `cp{N}` and `{N}attack`. Spelling that at the row instead left every range with an empty
 * `prefix` sharing the dex's tooltip, so all three IVs advertised themselves as a dex span.
 */
export const spanned = (range: Range, span: string) => `${range.prefix}${span}${range.suffix ?? ''}`;

/**
 * What one pill writes into a clause, or null where it has nothing to write yet.
 *
 * Null is not a failure. A range with neither bound is a pill the reader has added and not filled, and a name that is
 * blank is the same; both ask nothing, and `clauses.js` reads that as the search for everything it is. A term whose id
 * names nothing in the table is the one case that is a fault, and it answers null too — a link that rotted past a
 * rename drops the pill it can no longer spell rather than writing a term the game will not match.
 *
 * A bound left empty is written as an open end rather than filled from the range's own floor or ceiling. The community
 * phrase list states both forms outright — "`{phrase}{N}-` matches values ≥ `{N}`", "`{phrase}-{N}` matches values ≤
 * `{N}`". Where a spelling could be read two ways, the one that cannot is preferred. That preference does not reach
 * the open ends, which are stated outright; it reaches the nought the same list makes an irregularity of: "If `{M}` is
 * 0, the search is treated as `{phrase}{N}-` instead".
 *
 * Those are two cases and only the first is settled. A `{N}-0` *is* the span's own opposite, which is why `parse.js`
 * reads one as an open top rather than as a bound to swap round — `cp3000-0` is CP at or above 3000 and came back as
 * `cp0-3000`. A bare `-0` has no `{N}` for the rule to leave behind, so the rule and `{phrase}-{N}` both claim it and
 * the list settles neither; `text` below writes the one spelling a single rule claims and guesses at nothing.
 */
export function leafText(leaf: Leaf): string | null {
  const written = text(leaf);

  return written === null ? null : leaf.negated ? `!${written}` : written;
}

/**
 * The tree as a reader would type it, with the brackets the game has none of: `(pikachu & shiny), lucky`. A comma binds
 * tighter than `&` here as it does in the game, so only an `all` inside an `any` wants them, and `parse.ts` reads the
 * text back as the tree it came from. A pill with nothing written yet is left out and the rest of its group kept, in an
 * `any` too, although the clauses and the judge read that `any` as asking nothing: this is the text a reader goes on
 * typing from, and what it leaves out is lost from the pills with their first key.
 *
 * An `any` of pills is written tight, `fire,water`, the way a clause is, and one holding a group is spaced so each
 * bracketed part reads on its own.
 *
 * **A group whose every pill is ruled out is written as one `!( … )`**, turned round by De Morgan's law as `parse.ts`
 * turns it back on the way in: `!shiny & !lucky` is `!(shiny, lucky)`, and `!shadow,!3*` is `!(shadow & 3*)`. One `!`
 * in front of the lot reads more easily than one on every pill. Spaced inside, since what it holds is no clause. The
 * game takes no brackets and is never sent this: Copy writes the clauses.
 */
export function arranged(node: Node, within?: Junction): string {
  if (!isGroup(node)) {
    return leafText(node) ?? '';
  }

  const written = node.parts.map((part) => arranged(part, node.junction));
  const parts = written.filter((part) => part !== '');
  const kept = node.parts.filter((_, at) => written[at] !== '');

  if (kept.length > 1 && kept.every(ruledOut)) {
    const junction = node.junction === 'all' ? 'any' : 'all';
    const inside = kept.map((part) => arranged(turned(part), junction));

    return `!(${inside.join(junction === 'all' ? ' & ' : ', ')})`;
  }

  const joint = node.junction === 'all' ? ' & ' : node.parts.some(isGroup) ? ', ' : ',';
  const joined = parts.join(joint);

  return within === 'any' && node.junction === 'all' && parts.length > 1 ? `(${joined})` : joined;
}

/** Whether every pill under a node is ruled out and writes something, so `arranged` can write it as one `!( … )`. */
const ruledOut = (node: Node): boolean =>
  isGroup(node) ? node.parts.length > 0 && node.parts.every(ruledOut) : node.negated && leafText(node) !== null;

/** A node turned round by De Morgan's law: each pill's `!` flipped, and `all` and `any` swapped. */
const turned = (node: Node): Node =>
  isGroup(node)
    ? { ...node, junction: node.junction === 'all' ? 'any' : 'all', parts: node.parts.map(turned) }
    : { ...node, negated: !node.negated };

function text(leaf: Leaf): string | null {
  if (leaf.kind === 'term') {
    return TERMS_BY_ID.get(leaf.id)?.term ?? null;
  }

  if (leaf.kind === 'name') {
    return leaf.text.trim() || null;
  }

  if (leaf.kind === 'atom') {
    /*
     * The atom as it is written. Non-null, since `judge()` reads a null as "this pill asks nothing" and answers `yes`
     * for every row — a `costume(gofest)` seen that way would filter nothing. `spread()` drops null-text pills too,
     * so `layout.js` laying out a typed query with an atom in it would lose the pill.
     *
     * The Search box writes this text for the reader to go on typing from. It is never sent to the phone: `clausesOf`
     * writes the game's own term in its place where one means the same, and otherwise lists the atom in `localOnly`,
     * which the page uses to disable Copy — the atom's text stays on screen but never reaches Pokémon GO's search box.
     */
    return `${leaf.name}(${leaf.value})`;
  }

  const range = RANGES_BY_ID.get(leaf.id);

  if (!range || (leaf.from == null && leaf.to == null)) {
    return null;
  }

  const { from, to } = leaf;

  if (from == null) {
    /*
     * Two spans open at the bottom need no dash, and they are two tests rather than one because the ranges whose floor
     * is not nought separate them — a range with no `min` makes these the same test.
     *
     * A span open below the range's *own floor* is the single value sitting on it, `min` being the whole of what a
     * bound can be and `bounded` enforcing that on every builder — so `-1` is the dex number 1, and `year-2016` is
     * every catch there has ever been.
     *
     * And a nought is never written to the right of a dash whatever the floor is, because `-0` is the one spelling
     * *two* of the list's rules both claim: `{phrase}-{N}` makes it values at or below nought, where a `{M}` of nought
     * makes it `{phrase}{N}-` — which has no `{N}` here to leave behind — and the list does not say which rule wins.
     * `0` is claimed by `{phrase}{N}` alone, so it is the spelling with one reading, which is the whole of why it is
     * preferred. What the game actually answers for `-0` is not written down and is not guessed at here.
     */
    return to === 0 || to === (range.min ?? 0) ? spanned(range, `${to}`) : spanned(range, `-${to}`);
  }

  if (to == null) {
    return spanned(range, `${from}-`);
  }

  // A reader can type the higher number into the lower box, and two numbers describe a span whichever way round.
  const low = Math.min(from, to);
  const high = Math.max(from, to);

  // A span whose ends meet is the one number it holds, which is how the game reads a bare `{phrase}{N}` and two
  // characters shorter than saying it twice. The optimiser's dex collapse reaches this often — `charmander` inside
  // Gen 1 is one species, and `4-4` is a clumsy way to write `4`.
  //
  // Not on a range whose bare `{N}` is a ceiling, where `distance100` is everything within 100 km and the one value is
  // `distance100-100` — save on the floor, where a ceiling is the one value and `distance0-0` would be `distance0-`.
  const single = low === high && (!range.bareIsCeiling || low === (range.min ?? 0));

  return single ? spanned(range, `${low}`) : spanned(range, `${low}-${high}`);
}

/** Every pill in a tree, in the order they are written. */
export function leavesOf(node: Node): Leaf[] {
  return isGroup(node) ? node.parts.flatMap(leavesOf) : [node];
}

/**
 * Whether a span pill takes in every value its range holds, and so cannot change what a query matches — `cp0-`,
 * `hp-500` and `buddy0-5` alike. Read off the range's own bounds rather than any one spelling, so it reaches a span
 * however it was arrived at: typed into the boxes, pasted, shared or picked. An open end reaches past its bound, and
 * two ends filled the wrong way round are the span `text` swaps them into.
 *
 * A `sparse` range is never whole, a span over all of it being the search for the species that hold one. Neither is a
 * span with no bounds, which writes nothing.
 *
 * The negation is not read: `!cp0-` is whole as much as `cp0-` is, and what each costs is for the caller to say.
 */
export function whole(leaf: Leaf): boolean {
  const range = leaf.kind === 'range' ? RANGES_BY_ID.get(leaf.id) : undefined;

  if (leaf.kind !== 'range' || !range || range.sparse || (leaf.from == null && leaf.to == null)) {
    return false;
  }

  const { from, to } = leaf;
  const low = from == null ? -Infinity : Math.min(from, to ?? from);
  const high = to == null ? Infinity : Math.max(to, from ?? to);

  return low <= (range.min ?? 0) && high >= range.max;
}

/**
 * What a pill calls itself on screen: a term's label, after its category's name where the label alone says little
 * (`PILLS_BY_ID`), the text itself for an atom, and for a name the text after what its mark asks for, if it opens with
 * one (`pillForName`).
 */
export function leafLabel(leaf: Leaf): string {
  if (leaf.kind === 'term') {
    return PILLS_BY_ID.get(leaf.id) ?? leaf.id;
  }

  if (leaf.kind === 'name') {
    return pillForName(leaf.text);
  }

  if (leaf.kind === 'atom') {
    return `${leaf.name}(${leaf.value})`;
  }

  return RANGES_BY_ID.get(leaf.id)?.label ?? leaf.id;
}

/**
 * The tree with one node changed, or taken out where `change` answers null. The spine down to it is rebuilt and
 * everything else is the node it already was, which is what lets a render decide what to redraw by identity.
 *
 * Changing the root is `update(root, [], …)`, and taking the root out is refused: the layout has to have something to
 * be the parts of, and an empty root group is how a query says nothing.
 */
export function update(root: Node, path: Path, change: (node: Node) => Node | null): Node {
  if (path.length === 0) {
    return change(root) ?? root;
  }

  const [index, ...rest] = path;

  if (index === undefined || !isGroup(root) || root.parts[index] === undefined) {
    return root;
  }

  const changed = rest.length === 0 ? change(root.parts[index]) : update(root.parts[index], rest, change);
  const parts = changed === null ? root.parts.toSpliced(index, 1) : root.parts.with(index, changed);

  return { ...root, parts };
}

/**
 * A node with the groups that say nothing taken out, or null where nothing is left. An empty group goes, a group of one
 * part is that part, and a group joined the way the one holding it is joins its parts into that one, `a & (b & c)`
 * being `a & b & c`. Each is a shape an edit leaves behind — a removal can empty a group or leave it one pill — and a
 * link a stranger wrote can carry any of them.
 */
function tidy(node: Node): Node | null {
  if (!isGroup(node)) {
    return node;
  }

  const parts = node.parts.flatMap((part) => {
    const kept = tidy(part);

    if (kept === null) {
      return [];
    }

    return isGroup(kept) && kept.junction === node.junction ? kept.parts : [kept];
  });

  const [only] = parts;

  return only === undefined ? null : parts.length === 1 ? only : { ...node, parts };
}

/** Any tree as the box lays it out, whether or not it fits a search box. */
export function laidOut(tree: Node): Group {
  const kept = tidy(tree);

  return kept === null ? emptyTree() : isGroup(kept) && kept.junction === 'all' ? kept : group('all', [kept]);
}
