/**
 * Turning the layout into a search string, and back out of a link. Kept apart from the page so what the
 * string means is readable without the DOM around it — this is the part that has to be right, and it is the part a
 * reader will check against what the game does.
 *
 * The state is the tree, one toggle and the view: everything a pill, a group, a name or a bound can say lives in the
 * tree, the arrangement now being the reader's, and how the Pokémon it finds are laid out lives in the view
 * (`view.ts`), what the search says of it apart from what the reader picked. Nothing here holds a node of the document.
 */

import { LOCALE } from '../locale.js';
import { ATOMS } from './atoms.js';
import { clausesOf } from './clauses.js';
import { lookup, type Lookup } from './filters.js';
import { levels, pill as typedPill, read as readTyped } from './parse.js';
import { writeable } from './species.js';
import { emptyTree, group, isGroup, NESTING, type AtomLeaf, type Leaf, type Node } from './tree.js';
import { bounded, RANGES_BY_ID, TERMS_BY_ID, type BuiltInFilter } from './terms.js';
import { emptyView, groupFields, isDefaultSort, isSort, NO_GROUPS, sortKeys, type SortKey, type View } from './view.js';

/** The state above, named. `viewIn` in `filters.ts` is the view its finds are laid out in. */
export interface State {
  tree: Node;
  optimise: boolean;

  /** What the search's view tail says of the view, which is as much a part of the search as the tree is. */
  said: Partial<View>;

  /**
   * The view picked with the Group list and the sort's buttons, for each part the search says nothing of. It stays as
   * one search takes the place of another. A link carries it and a saved filter does not.
   */
  chosen: View;
}

/** What the Search box holds: a search, and what its view tail says. */
export type Boxed = Pick<State, 'tree' | 'said'>;

/** What the string is written from: the arrangement and the Compact toggle, the view having no say in it. */
export type Search = Pick<State, 'tree' | 'optimise'>;

/** An empty state, which every reader of a link starts from. */
export const emptyState = (): State => ({ tree: emptyTree(), optimise: false, said: {}, chosen: emptyView() });

/**
 * The search string, and whatever is worth saying about it.
 *
 * A string mixing `,` and `&` only means what the layout says it means if a comma binds tighter than an ampersand,
 * which the reference `clauses.js` cites states outright for this search box. So the page does not warn when a string
 * mixes the two: there is nothing to warn about.
 *
 * The clauses are spaced apart, `shiny & fire,water`, which puts the gaps where that binding already groups the terms.
 * The game takes the spaces as nothing, `249-250 & shadow,purified & research` having been typed into it as it stands.
 * *Compact* writes them tight, being the toggle that spends no character it can do without.
 *
 * `tight` is the same clauses written tight whatever the toggle, the length *Compact* has to beat for its rewrite to
 * be worth showing (`optimise.js`). `typed` is them spaced with each atom as typed, where `query` writes the game's
 * term for one that has it.
 */
export function compose(state: Search, filters: Lookup = lookup()) {
  const { clauses, typed, error, mishandled, localOnly, unknown } = clausesOf(state.tree, filters);
  const tight = clauses.join('&');

  return {
    query: state.optimise ? tight : clauses.join(' & '),
    typed: typed.join(' & '),
    tight,
    clauses: clauses.length,
    error,
    localOnly,
    unknown,
    mishandled,
  };
}

/**
 * Whether Copy is on for a composed search: there is a string, it composes, nothing in it is a function the game has
 * no search for, and every filter it names is one this browser holds. The one rule for it, so the Copy button and the
 * help dialog's `copiesAs` cannot come to differ.
 */
export const copyable = ({
  query,
  error,
  localOnly,
  unknown,
}: Pick<ReturnType<typeof compose>, 'query' | 'error' | 'localOnly' | 'unknown'>) =>
  query !== '' && error === null && localOnly.length === 0 && unknown.length === 0;

/**
 * The most characters the game's settings allow a search: `"maxQueryLength": 1024` under `GUI_SEARCH_SETTINGS` in the
 * raw game master, beside the `"maxNumberFavoriteSearches": 12` that `MOST_FAVOURITES` is. What the game does with a
 * longer search has not been tried on a phone, so the page says only that it may not work.
 */
const MOST_CHARACTERS = 1024;

/**
 * Whether a search string is longer than the game's settings allow. Counted as `length` counts it, one for a letter
 * with an accent and two or more for an emoji in a tag or a nickname. How the game counts those is not known.
 */
export const tooLong = (query: string) => query.length > MOST_CHARACTERS;

/** What the page says of a search string too long for the game, or nothing of one that fits. */
export const lengthNote = (query: string) =>
  tooLong(query)
    ? `This search is ${query.length.toLocaleString(LOCALE)} characters long. The game's limit is ` +
      `${MOST_CHARACTERS.toLocaleString(LOCALE)}, so it may not work there.`
    : '';

/**
 * What Copy writes for a search typed into the box as it stands, or null where Copy is off. The help dialog shows this
 * beside each function's example, so what it says Copy writes is what Copy writes.
 */
export function copiesAs(typed: string): string | null {
  const { tree } = readTyped(typed);

  if (tree === null) {
    return null;
  }

  const composed = compose({ tree, optimise: false });

  return copyable(composed) ? composed.query : null;
}

/**
 * A link into the Search page asking for one pill.
 *
 * Built by writing a state out rather than by spelling the fragment, so the one place that knows the encoding is the
 * writer below: the Pokédex's link was `t=` while the name box was a box, and a fragment hand-made at the call site is
 * a fragment that goes on saying so after the page it points at has stopped reading it.
 */
const pillFragment = (pill: Leaf) => toFragment({ ...emptyState(), tree: group('all', [pill]) });

/** A link asking for one name, which is what the Pokédex offers for a species' family, as `+charmander`. */
export const nameFragment = (text: string) => pillFragment({ kind: 'name', text, negated: false });

/**
 * A link asking for one dex number, which is what the Pokédex offers for a species. Not its name, which also finds
 * every species and nickname starting with it: `mew` finds Mewtwo too.
 */
export const dexFragment = (dex: number) =>
  pillFragment({ kind: 'range', id: 'dex', from: dex, to: dex, negated: false });

/**
 * The tree a built-in filter describes: its query read as the page's box reads a typed one. An empty query is the
 * empty search, as All Pokémon's is, and any other that reads as nothing throws rather than loading one.
 */
export const builtInTree = (builtIn: BuiltInFilter): Node => {
  if (builtIn.query === '') {
    return emptyTree();
  }

  const { tree, error } = readTyped(builtIn.query);

  if (!tree) {
    throw new Error(`${builtIn.label} reads as no search: ${error ?? 'its query is empty'}`);
  }

  return tree;
};

/**
 * A name as a token carries it. `encodeURIComponent` leaves `_` and `!` alone and the reader below takes both for its
 * own, so those two are escaped by hand on top. `_` separates the tokens, so a nickname holding one would otherwise end
 * the token early and the rest of the name would read as a pill of its own. `!` at a token's head is what rules a pill
 * out, so a name typed as `!pikachu` would otherwise write the token a ruled-out `pikachu` does and come back as one.
 *
 * Which only holds because the whole stream is escaped again on its way into the fragment. `URLSearchParams` decodes
 * the value it hands back, so a `%5F` written straight into the link arrives as the `_` it was standing in for and the
 * name is split anyway: `my_shiny` came back as `my`. Escaping the stream means the reader below is handed the stream
 * as it was written, `%5F` and all.
 */
const encodeName = (text: string) => encodeURIComponent(text).replaceAll('_', '%5F').replaceAll('!', '%21');

/**
 * The tree as tokens. A group writes how it joins and *how many parts it has*, rather than opening and closing a
 * bracket: an arity needs no matching, so the reader below is a descent with a counter where a bracketed form would
 * want a stack and a story about what an unbalanced link means.
 *
 * Every character used here — the letters, the digits, `!`, `.` and the `_` between tokens — is one a fragment carries
 * as itself, so only a name is escaped and a link stays legible. No range id or term id holds a `.`, which is what
 * lets a range write its two bounds without one.
 */
function tokens(node: Node): string[] {
  if (isGroup(node)) {
    return [`${node.junction === 'all' ? 'A' : 'O'}${node.parts.length}`, ...node.parts.flatMap(tokens)];
  }

  const not = node.negated ? '!' : '';

  if (node.kind === 'term') {
    return [`T${not}${node.id}`];
  }

  if (node.kind === 'name') {
    return [`N${not}${encodeName(node.text)}`];
  }

  if (node.kind === 'atom') {
    return [`X${not}${node.name}.${encodeName(node.value)}`];
  }

  return [`R${not}${node.id}.${node.from ?? ''}.${node.to ?? ''}`];
}

/** A tree as a link carries it. Two that are laid out alike have the same text. */
export const treeText = (tree: Node) => tokens(tree).join('_');

/** A sort as `o` carries it. */
const sortText = (sort: readonly SortKey[]) => sort.map(({ by, reversed }) => (reversed ? `-${by}` : by)).join(',');

/**
 * The state as a link fragment, and back.
 *
 * `s=1` is the optimiser being on, so a link arrives showing the string its sender was looking at. It carries only the
 * toggle and never the compression: the arrangement travels as itself, and the short string is composed again at the
 * other end from a tree that still says `charmander`.
 *
 * `g` is the fields the search says to group the cards by and `o` the sort it says they go in,
 * `g=species,form,costume&o=count`. Neither is written where it says nothing, so `g=nothing` is a search that says no
 * groups. The sort is its keys in turn, each one's order by its id and a reversed one with a `-` before it, so
 * `o=number,shiny,-cp` is Pokédex, then Shiny, then CP lowest first. `vg` and `vo` are the same two as the reader
 * picked them with the buttons, left out while they are ungrouped and Recent, so a link opens laid out the way it was
 * sent.
 *
 * Each `f` is one of `searches`, those of the filters the search names, as `f=transfer.A2_Tstar0_T!shiny`: the name, a
 * `.` and the search as `q` has one. One nested past what the reader below takes is left out, since the link would be
 * read as cut short.
 */
export function toFragment(state: State, searches: Lookup = new Map()) {
  const parts = [];
  const written = tokens(state.tree);

  // An empty root group is a query that says nothing, and a link saying nothing is better off saying it with no key.
  if (written.length > 1) {
    parts.push(`q=${encodeURIComponent(written.join('_'))}`);
  }

  if (state.optimise) {
    parts.push('s=1');
  }

  const { said, chosen } = state;

  if (said.group !== undefined) {
    parts.push(`g=${said.group.join(',') || NO_GROUPS}`);
  }

  if (said.sort !== undefined) {
    parts.push(`o=${sortText(said.sort)}`);
  }

  if (chosen.group.length > 0) {
    parts.push(`vg=${chosen.group.join(',')}`);
  }

  if (!isDefaultSort(chosen.sort)) {
    parts.push(`vo=${sortText(chosen.sort)}`);
  }

  for (const [name, search] of searches) {
    if (levels(search) <= NESTING) {
      parts.push(`f=${encodeURIComponent(`${encodeName(name).replaceAll('.', '%2E')}.${treeText(search)}`)}`);
    }
  }

  return parts.join('&');
}

/** A bound from a link, which is whatever a stranger put there: a number inside the range's limits, or nothing. */
function bound(text: string | undefined, id: string) {
  const range = RANGES_BY_ID.get(id);
  const value = Number.parseInt(text ?? '', 10);

  return !range || Number.isNaN(value) ? null : bounded(value, range);
}

/** How many parts a group token declares, where a stranger can have written anything after its kind. */
function arity(token: string) {
  const declared = Number.parseInt(token.slice(1), 10);

  return Number.isNaN(declared) ? 0 : Math.max(0, declared);
}

/** How far a read has got through a fragment's tokens, and whether any it came to was dropped, cut or not there. */
interface Cursor {
  index: number;
  lost: boolean;
}

/**
 * Steps past `count` parts without building them, each group among them taking its own parts along. A loop rather than
 * a recursion, since it runs exactly where the nesting has gone too deep to descend any further.
 */
function skip(all: readonly string[], at: Cursor, count: number) {
  for (let left = count; left > 0 && at.index < all.length; left -= 1) {
    const token = all[at.index] ?? '';

    at.index += 1;

    if (token[0] === 'A' || token[0] === 'O') {
      left += arity(token);
    }
  }
}

/**
 * One node from the tokens, or null where the token describes nothing the tables carry. A dropped pill is the same
 * answer the earlier fragment reader gave an id that named no term: a link that has rotted past a rename restores the
 * pills that still mean something rather than failing whole.
 *
 * A group always consumes the parts it declared, dropped or not, so one bad pill cannot shift everything after it. The
 * count is clamped to the tokens actually left, so a link claiming a billion parts is a short tree rather than a hang.
 */
function read(all: readonly string[], at: Cursor, depth: number): Node | null {
  const token = all[at.index];

  at.index += 1;

  if (token === undefined) {
    return null;
  }

  const kind = token[0];
  const rest = token.slice(1);
  const negated = rest.startsWith('!');
  const body = negated ? rest.slice(1) : rest;

  if (kind === 'A' || kind === 'O') {
    const count = Math.min(arity(token), all.length - at.index);

    // Checked before descending rather than after, the descent itself being what a deep link would exhaust.
    if (depth >= NESTING) {
      skip(all, at, count);

      return null;
    }

    const parts = Array.from({ length: count }, () => read(all, at, depth + 1));

    // A link always says how many parts a group has, so one with no number was cut after its letter.
    at.lost ||= !/^\d/.test(rest) || count < arity(token) || parts.includes(null);

    return group(
      kind === 'A' ? 'all' : 'any',
      parts.filter((part) => part !== null),
    );
  }

  if (kind === 'T') {
    return TERMS_BY_ID.has(body) ? { kind: 'term', id: body, negated } : null;
  }

  if (kind === 'N') {
    const text = decodeName(body);

    // A name holding a game operator is one pill on the page and several terms in the string, so the box never makes
    // one and a link cannot either: `x,4*` would draw as one name and go to the game as `x` OR `4*`.
    if (!text || !writeable(text)) {
      return null;
    }

    // Text the box reads as a range is that range here too. As a name, `candykm5-` would find only a nickname or a tag,
    // and Copy would write `!3attack`, whose `!` the game ignores. A term can stay a name, which the page reads as the
    // term.
    const typed = typedPill(text, negated);

    return typed.kind === 'range' ? typed : { kind: 'name', text, negated };
  }

  if (kind === 'R') {
    const [id, from, to] = body.split('.');

    // An end left open still has its `.` in a link, so one without was cut before it and may have held a number.
    at.lost ||= to === undefined;

    return id !== undefined && RANGES_BY_ID.has(id)
      ? { kind: 'range', id, from: bound(from, id), to: bound(to, id), negated }
      : null;
  }

  if (kind === 'X') {
    /*
     * An atom link carries its name, a `.` and its value. No name holds a `.`, so the first one ends the name and the
     * value can hold more. A name the registry no longer carries or a value its atom refuses drops the pill — the same
     * "restore what still means something" rule the readers above follow for a term id or a range that got renamed,
     * and the one that keeps a hand-written link from holding a pill the box could not have read. The value refuses
     * the operators but not a stray bracket, so the pill is also read back as the box would read it typed: `tag(a)b`
     * is an atom and a name rather than the one pill, and Copy would write `#a)b`.
     */
    const dot = body.indexOf('.');
    const atom = dot === -1 ? undefined : ATOMS.get(body.slice(0, dot));

    if (!atom) {
      return null;
    }

    try {
      const leaf: AtomLeaf = {
        kind: 'atom',
        name: atom.name,
        value: atom.value(decodeName(body.slice(dot + 1))),
        negated,
      };

      return readsBack(leaf) ? leaf : null;
    } catch {
      return null;
    }
  }

  return null;
}

/** Whether the box reads an atom pill's text back as that one pill. */
function readsBack(leaf: AtomLeaf) {
  const { tree } = readTyped(`${leaf.name}(${leaf.value})`);
  const [only, ...rest] = tree !== null && isGroup(tree) ? tree.parts : [];

  return rest.length === 0 && only?.kind === 'atom' && only.name === leaf.name && only.value === leaf.value;
}

/** A name back out of a fragment. A stranger can write a `%` that decodes to nothing, which reads as no pill at all. */
function decodeName(body: string) {
  try {
    return decodeURIComponent(body).trim();
  } catch {
    return '';
  }
}

/** The grouping a link's `g` or `vg` holds, or nothing where it names no field there is and does not say no groups. */
function groupIn(written: string | null) {
  const fields = groupFields(written?.split(',') ?? []);

  return fields.length > 0 || written === NO_GROUPS ? fields : undefined;
}

/** The sort a link's `o` or `vo` holds, or nothing where it names no order there is. */
function sortIn(written: string | null) {
  const keys = (written?.split(',') ?? []).map((text) => ({
    by: text.replace(/^-/, ''),
    reversed: text.startsWith('-'),
  }));

  return keys.some(({ by }) => isSort(by)) ? sortKeys(keys, true) : undefined;
}

/**
 * The state a fragment describes. Every part is checked against the tables rather than trusted, so a link that has
 * rotted past a renamed id or been typed by hand restores what still means something instead of failing whole.
 *
 * The root is a group whatever arrives, the layout having to have something to be the parts of. A fragment this wrote
 * always names one; a hand-made one naming a single pill is wrapped rather than thrown away.
 *
 * A grouping field the list does not carry is dropped and the rest kept, and so is an order, as `sortKeys` says.
 */
export function fromFragment(fragment: string): State {
  const params = new URLSearchParams(fragment);
  const { root } = readTree(params.get('q'));
  const none = emptyView();

  return {
    tree: root === null ? emptyTree() : isGroup(root) ? root : group('all', [root]),
    optimise: params.get('s') === '1',
    said: { group: groupIn(params.get('g')), sort: sortIn(params.get('o')) },
    chosen: { group: groupIn(params.get('vg')) ?? none.group, sort: sortIn(params.get('vo')) ?? none.sort },
  };
}

/** The tree a link's `q` describes, or null where it describes none, and whether part of it could not be read. */
function readTree(written: string | null) {
  if (!written) {
    return { root: null, lost: false };
  }

  const all = written.split('_');
  const at: Cursor = { index: 0, lost: false };
  const root = read(all, at, 0);

  return { root, lost: at.lost || root === null || at.index < all.length };
}

/**
 * The filters' searches a link carries, by the names it has them under, and whether any could not be read. One that
 * could be read only in part is left out, since a filter without some of its pills finds more than it did.
 */
export function carriedIn(fragment: string): { searches: Lookup; lost: boolean } {
  const searches = new Map<string, Node>();
  let lost = false;

  for (const written of new URLSearchParams(fragment).getAll('f')) {
    const [, name = '', search = ''] = /^([^.]+)\.(.+)$/.exec(written) ?? [];
    const { root, lost: cut } = readTree(search);

    if (root === null || cut) {
      lost = true;
    } else {
      searches.set(decodeName(name), root);
    }
  }

  return { searches, lost };
}

/** Whether part of a fragment's search, or of a filter's it carries, could not be read, as in a link cut short. */
export const isPartial = (fragment: string) =>
  readTree(new URLSearchParams(fragment).get('q')).lost || carriedIn(fragment).lost;
