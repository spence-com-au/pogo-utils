/**
 * The search-string builder page: one box at the top that holds the search, and the filters and the results below.
 *
 * The box draws the search as it was arranged: pills in groups, each asking for all of its parts or any of them, a
 * group inside another drawn inside it. A typed query, a link or a built-in filter with brackets in it keeps them
 * (`layout.js`), and the string Copy writes is that tree multiplied out into the clauses the game takes, it taking no
 * brackets.
 *
 * **The box shows the search two ways, and focus is the hinge.** While the reader is not typing it holds the search as
 * pills, which is the form worth pressing: a press on one rules it out or back in, its ✕ takes it off and a span's ends
 * are boxes of their own. Pressed anywhere else, it turns into the text of the search, each word tinted by what it
 * reads as and the word at the caret offered whatever it could become (`complete.js`). Leaving it lays the text back
 * out as pills. A word not yet started is offered the catalogue's kinds, each opening its own rows, or being its one
 * row where it has only one, which is how a reader finds what there is.
 *
 * **The brackets the game has none of are typed here all the same**, because a search is often easier to say that way
 * and `parse.js` reads them either way. So the box keeps the reader's own text while it shows pills, and on the way
 * into an empty box the tree is written back with its brackets (`arranged`), so a group edited as pills comes back as
 * one.
 *
 * Nothing here knows how a clause is written. The page asks `compose` what the query says and draws what it answers.
 */

import { Fragment } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';

import { gameData } from '../core/browser/fetch.js';
import type { GameData } from '../core/game-master.mts';
import { said } from '../errors.js';
import { COPY_ICON, DONE_ICON, icon } from '../icons.js';
import { useInventory } from '../inventory-store.js';
import { copyHint } from '../platform.js';
import { unquoted } from '../search/atoms.js';
import { copyable, emptyState, fromFragment, toFragment, type State } from '../search/query.js';
import { forgetStoredSort } from '../search/results.js';
import { settled, withGroup, type View } from '../search/view.js';
import {
  allFilters,
  expanded,
  isReference,
  loadCollapsed,
  lookup,
  opened,
  referable,
  storeCollapsed,
  toggled,
} from '../search/filters.js';
import { judging } from '../search/judge.js';
import { current } from '../search/optimise.js';
import { read } from '../search/parse.js';
import { replaceQuery } from '../router.js';
import { ticked } from '../ticked.js';
import { stepped, tabbed } from '../search/species.js';
import type { Judge } from '../search/stand-in.js';
import { BUILT_IN_FILTERS, RANGES_BY_ID, type Range } from '../search/terms.js';
import {
  boxText,
  entered,
  isShut,
  outlives,
  pick,
  pickable,
  readBound,
  written,
  type Edge,
  type Held,
  type Typed,
} from '../search/controls.js';
import { asLayout, layoutOf } from '../search/layout.js';
import { clausesOf, readsAsSpecies } from '../search/clauses.js';
import {
  awaiting,
  browse,
  finished,
  hint,
  joined,
  keptBy,
  offers,
  ownedBy,
  possible,
  restOf,
  startsClause,
  taken,
  tints,
  wordAt,
  type Completion,
  type Owned,
  type Word,
} from '../search/complete.js';
import { FiltersPanel, SavingDialog, useFilters } from './search-filters.js';
import { SearchHelp } from './search-help.js';
import { Results } from './search-results.js';
import { isGroup, leafLabel, leafText, update, type Group, type Leaf, type Node, type Path } from '../search/tree.js';

const SAVE_ICON = 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z';

/** A question mark in a ring, for the help dialog. */
const HELP_ICON = 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01';

/**
 * The ids of the panels a first-time reader arrives with folded. The box at the top does enough on its own for someone
 * who has a search in mind, and the filters take the whole viewport on a phone — so the first visit answers "what is
 * this page" with the box rather than with a scroll past everything else it also lets them do. A reader who opens the
 * panel keeps it that way: the next render reads storage, which the press has written.
 */
const DEFAULT_COLLAPSED: readonly string[] = ['filters'];

/**
 * How long a reader has to stop typing in the box before what is there is read, in milliseconds. Long enough to sit
 * between the keys of a word, short enough that a pause to look at the results finds them up to date.
 */
const IDLE = 800;

/** What the space under the box says once a row is taken: how to go on to another term. */
const NEXT = 'Type `&` to add another term, or `,` to match either.';

/** Names run together as the page's English reads them: `a`, `b` and `c`. */
const LIST = new Intl.ListFormat('en-AU', { type: 'conjunction' });

/** A path as a key. */
const pathAttribute = (path: Path) => path.join('.');

/** What each end of a span is called, which is the whole of what its box needs beyond the range's own two limits. */
const EDGES: Record<Edge, string> = { from: 'lowest', to: 'highest' };

/**
 * A span pill with one of its ends written, or both where it is shut. Anything else is handed back as it is: a box's
 * path names its own pill, which the narrowing says rather than a cast asserting it.
 */
function withBound(node: Node, edge: Edge, bound: number | null, shut: boolean): Node {
  if (node.kind !== 'range') {
    return node;
  }

  const [from, to] = written(edge, bound, node.from, node.to, shut);

  return { ...node, from, to };
}

/**
 * The state a link describes, laid out as the box draws it.
 *
 * A tree spreading past what a search box takes — the one shape a hand-made link can arrive in, the box's parser
 * refusing to send one — is kept as it stands rather than lost to `layoutOf`'s empty-tree fallback, so the refusal says
 * why the box is empty and the fragment stays in the address bar rather than being written back out as an empty query.
 * `importTyped` likewise refuses to swap an over-cap tree for an empty box, though it keeps the pills it had rather
 * than the tree.
 */
function arrived(fragment: string): State {
  const state = fromFragment(fragment);
  const laid = asLayout(state.tree);

  return laid === null ? state : { ...state, tree: laid };
}

/** The text of the box with each word wrapped in a tint, the spaces and punctuation between them left as they are. */
function tinted(text: string) {
  const parts = [];
  let at = 0;

  for (const { start, end, kind, hue } of tints(text)) {
    parts.push(text.slice(at, start));
    parts.push(
      <mark key={start} data-kind={kind} style={hue === undefined ? undefined : { '--hue': String(hue) }}>
        {text.slice(start, end)}
      </mark>,
    );
    at = end;
  }

  parts.push(text.slice(at));

  return parts;
}

export default function SearchPage({ query: fragment }: { query: string }) {
  const [state, setState] = useState<State>(() => arrived(fragment));

  /** The span pill's box being typed in, if any — `boxText` says why that is worth a piece of state. */
  const [typedBound, setTypedBound] = useState<Typed | null>(null);

  /** The span pill the focus is in, and whether it shows both ends — `Held` says why that is held rather than read. */
  const [heldSpan, setHeld] = useState<Held | null>(null);

  /** Whether the dash is moving the focus to a shut span's second end, which asks for it as Tab from the first does. */
  const askedRef = useRef(false);

  /**
   * The reader's own text in the box: what they are typing, or what they typed last and want kept for next time where
   * that is a different thing from what the game sees. Why a piece of state is worth it: the composed string has any
   * brackets rewritten out, and this keeps them, so the next time the box is typed in it shows them again. A pill
   * edit, `arrange` or a fragment load is the only thing that replaces it, since the typed form no longer describes the
   * tree: `arrange` with a built-in filter's own text, the others with nothing.
   */
  const [raw, setRaw] = useState('');

  /** Whether the box is being typed in, which is the text field rather than the pills. */
  const [editing, setEditing] = useState(false);

  /** Why the text in the box cannot be read as a query. Null while it reads cleanly. */
  const [rawError, setRawError] = useState<string | null>(null);

  /** The rows offered for the word at the caret, which word that is, and the row the arrow keys or Tab are on. */
  const [offered, setOffered] = useState<readonly Completion[]>([]);
  const [word, setWord] = useState<Word | null>(null);
  const [active, setActive] = useState(-1);

  /**
   * Whether a row was just taken and nothing typed since, when the space under the box says how to add another term:
   * the list has closed, and a reader who has not met `&` has nothing on screen to tell them what comes next.
   */
  const [picked, setPicked] = useState(false);

  /** Where the caret goes once the box has drawn the text it belongs in: into a box just opened, or after a row. */
  const [caretAt, setCaretAt] = useState<number | null>(null);

  const { rows } = useInventory();

  /**
   * The game data the export was read against, fetched once by the read and so answered from memory here, and the
   * judge over the export's Pokémon: the results are what it finds, and inside an atom's brackets the box offers the
   * names on the Pokémon the rest of the query finds. With no export open it is fetched once the box is opened instead,
   * for the costumes and forms the box offers in place of the export's.
   */
  const [data, setData] = useState<GameData | null>(null);
  const held = rows !== null;

  useEffect(() => {
    if (held || editing) {
      gameData().then(setData, (cause: unknown) =>
        console.error(`game data: ${said(cause)} — ${held ? 'no results to show' : 'no costumes or forms to offer'}`),
      );
    }
  }, [held, editing]);

  /**
   * The costumes, forms, nicknames, tags, events and balls the export holds, which the values of the six atoms that
   * look for a name are offered from. While no export is open, every costume, form and ball the game has.
   */
  const owned = useMemo(() => (rows === null ? possible(data) : ownedBy(rows)), [rows, data]);

  const judge = useMemo(() => (rows && data ? judging({ rows, data, now: Date.now() }) : null), [rows, data]);

  /**
   * The names the last atom was offered from, and what narrowed them: typing a value changes nothing beside the atom,
   * so the export is judged again only once the caret is in another atom or the rest of the query changes.
   */
  const keptRef = useRef<{ judge: Judge; rest: string; owned: Owned } | null>(null);

  /** What the Filters panel and the saving dialog share: the saved lists and whether a write of them was refused. */
  const filters = useFilters();

  /** What each filter's name holds, read once a render, for every part of the page that writes out a `filter(…)`. */
  const known = lookup(filters.own);

  /** Each filter's name a search can hold, hidden ones too: what the box offers inside the brackets of `filter(…)`. */
  const named = allFilters(BUILT_IN_FILTERS, filters.own)
    .map(({ label }) => label)
    .filter(referable);

  /**
   * The ids of the panels the reader has folded shut. State, not storage-every-render as the filters and the hidden
   * ones are: storage that will not answer, as Safari private mode's does, answers every `loadCollapsed`
   * the same, so a panel started folded could never be opened again. The list is seeded off the first `loadCollapsed`
   * read — or off `DEFAULT_COLLAPSED` on a first visit — and each toggle writes through to storage so the next visit
   * arrives on what the reader left. A refused write is silently ignored: the state carries the press for this visit,
   * and the next one arrives on the default where storage is still refusing.
   */
  const [collapsed, setCollapsed] = useState<readonly string[]>(() => loadCollapsed() ?? DEFAULT_COLLAPSED);

  const [copyLabel, setCopyLabel] = useState('Copy');

  const inputRef = useRef<HTMLInputElement>(null);
  const tintsRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const namingRef = useRef<HTMLDialogElement>(null);
  const helpRef = useRef<HTMLDialogElement>(null);

  /** *Type to add*, which a keyboard reader leaving the box with Enter or Escape lands back on. */
  const addRef = useRef<HTMLButtonElement>(null);
  const refocusRef = useRef(false);

  /** The pause `IDLE` is waiting out in the box, if one is running. */
  const idleRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * The hidden element *Copy*'s clipboard fallback selects from, which is a `<code>` that always holds `query`
   * whatever the box is showing: the reader is told to press Ctrl+C over the string the game reads rather than over
   * their own brackets.
   */
  const copyRef = useRef<HTMLElement>(null);

  const { query, unshortened, rewrites, lossy, error, localOnly, unknown, mishandled } = current(state, known);
  const root = layoutOf(state.tree);

  /** Whether the search fits only with its names read as species, which the line under the box says. */
  const asSpecies = readsAsSpecies(state.tree, known);

  /**
   * The fragment this state would be linked as, which is both what goes in the address bar and when to put it there.
   */
  const mine = toFragment(state);

  /**
   * The arrangement as a saved filter carries it, which is the link without the Compact toggle: that is how this
   * reader likes their strings rather than part of what they searched for, so loading a filter leaves it as it is.
   * The grouping and the order go with it, being how this search's finds were being looked at.
   */
  const keeping = toFragment({ ...state, optimise: false });

  /**
   * Whether there is a search to keep. Save wants one: a grouping or an order on its own is a way of looking at the
   * finds rather than a search, and a filter of nothing would copy nothing.
   */
  const searching = toFragment({ ...emptyState(), tree: state.tree }) !== '';

  /**
   * A link pasted into the address bar of a page already open changes the fragment without reloading, and the shell
   * hands the new query down as a prop. Reading it again here is what stops the pills describing the previous visit.
   */
  useEffect(() => {
    setState(arrived(fragment));
    resetBoxes();
  }, [fragment]);

  /**
   * Written whenever it changes, which is what keeps the link and the pills from disagreeing about what has been
   * arranged. Keyed on the fragment rather than running after every render, which matters on the way *in*: a link
   * arriving sets the state from an effect, so the render it arrives on still holds the previous visit's.
   */
  useEffect(() => {
    replaceQuery('search', mine);
  }, [mine]);

  // The order an earlier visit kept in storage, which the link carries now.
  useEffect(forgetStoredSort, []);

  useEffect(() => {
    document.getElementById(`suggestion-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  /**
   * An atom's values offered again once what they come from changes under the caret: the game master landing after the
   * reader has already typed `costume(`, or an export opened while they type.
   */
  useEffect(() => {
    const input = inputRef.current;

    if (input !== null && word?.atom !== undefined) {
      offer(input.value, input.selectionStart ?? input.value.length, false);
    }
  }, [owned]);

  /**
   * The caret put where it was asked for, once the text it belongs in is in the box. A layout effect, so the reader
   * never sees a frame with the caret at the end of a word it was meant to sit in front of.
   */
  useLayoutEffect(() => {
    const input = inputRef.current;

    if (caretAt !== null && input !== null) {
      input.focus();
      input.setSelectionRange(caretAt, caretAt);
      setCaretAt(null);
    }
  }, [caretAt]);

  /** The tints held under the words they tint, however far the box has scrolled along a string longer than itself. */
  useLayoutEffect(() => {
    if (tintsRef.current !== null && inputRef.current !== null) {
      tintsRef.current.scrollLeft = inputRef.current.scrollLeft;
    }
  });

  /** A keyboard reader who left the box with Enter or Escape put back on *Type to add*, rather than on the page. */
  useEffect(() => {
    if (!editing && refocusRef.current) {
      refocusRef.current = false;
      addRef.current?.focus();
    }
  }, [editing]);

  function closeList() {
    setOffered([]);
    setWord(null);
    setActive(-1);
    setPicked(false);
  }

  /**
   * The rows for the word at the caret. A word not yet started is offered the kinds where the reader asked — opening
   * the box, an arrow key, emptying the box, or a joiner just typed (`startsClause`) — and not elsewhere, or a caret
   * moved back into the spaces of a query would cover the page with them.
   */
  function offer(text: string, caret: number, asked: boolean) {
    const at = wordAt(text, caret);

    setWord(at);
    setOffered(offers(at, { ...ownedAround(text, at), filter: named }, asked || startsClause(text, caret)));
    setActive(-1);
    setPicked(false);
  }

  /**
   * The names an atom at the caret is offered from: those on the Pokémon the rest of the query finds, where it narrows
   * the atom, and the whole export's where it does not. A Pokémon the judge cannot answer for is kept, as the search
   * may find it. With no export open, those of the game master's that the rest allows.
   */
  function ownedAround(text: string, at: Word | null): Owned {
    const rest = at === null ? null : restOf(text, at);

    if (rest !== null && rows === null) {
      return possible(data, expanded(rest, known));
    }

    if (rest === null || rows === null || judge === null) {
      return owned;
    }

    const asked = expanded(rest, known);
    const key = JSON.stringify(asked);
    const was = keptRef.current;

    if (was?.judge === judge && was.rest === key) {
      return was.owned;
    }

    const kept = keptBy(rows.filter((row) => judge(asked, row) !== 'no'));

    keptRef.current = { judge, rest: key, owned: kept };

    return kept;
  }

  /**
   * A kind's rows in place of the list of kinds, or the kinds back in place of a kind's rows, the word at the caret
   * left as it is. Opened from the keyboard, the arrow keys go on from where they were: on a kind's first row going in,
   * and on the kind just left coming back out. A pointer has nothing for the keyboard to go on from.
   */
  function show(kind: string, keyed: boolean) {
    const left = offered[1]?.kind;
    const next = browse(kind);

    setOffered(next);
    setActive(!keyed ? -1 : kind === '' ? next.findIndex((row) => row.opens === left) : 1);

    if (listRef.current !== null) {
      listRef.current.scrollTop = 0;
    }
  }

  /**
   * The box emptied, its list closed and the pause before it is read called off. A pasted link and Clear each want all
   * of it, or the box would go on holding what it held before.
   */
  function resetBoxes() {
    setTypedBound(null);
    setRaw('');
    setRawError(null);
    closeList();
    settle();
  }

  /**
   * A whole arrangement put in the box in place of the one there, which is what a filter and a pasted link each are,
   * laid out as the box draws it on the way in. A span box being typed in names a path in the tree being replaced, and
   * `raw` becomes `text`, the arrangement as written where it came as text, since the reader's typed form no longer
   * describes this tree. The refusal under the box goes too — it was about text that no longer sits there.
   *
   * `view` is the grouping and order to lay the results out in, which one of the reader's filters always carries and a
   * built-in only sometimes does (`builtInView`); without one, the reader's own stays.
   */
  function arrange(tree: Node, view?: View, text = '') {
    setState((was) => settled({ ...was, ...view, tree: layoutOf(tree) }));
    setTypedBound(null);
    setHeld(null);
    setRaw(text);
    setRawError(null);
  }

  /**
   * A panel folded shut, or opened back up. The state is what the panel reads on the next render, so the press always
   * takes — even where storage refuses writes, as Safari private mode does. The write-through keeps the choice for the
   * next visit where storage will take it, and is otherwise a no-op. Not through `written` — that flag drives the
   * filters' "could not save" alerts, and a refused fold has nothing to do with saving a filter.
   */
  function toggleCollapsed(id: string) {
    setCollapsed((was) => {
      const next = toggled(was, id);

      storeCollapsed(next);

      return next;
    });
  }

  /**
   * The pills with one edit made to them. Every change to the arrangement comes through here, and through `asLayout` on
   * the way out, so a group a removal has left with one pill or none is tidied whichever edit it was. `raw` is wiped
   * with every pill edit, the typed form the reader left behind no longer describing the tree.
   *
   * An edit that spreads the search past what a search box takes leaves it as it was, and the refusal under the box
   * says why, as it does for a typed query: filling in a span's empty end turns a pill that wrote nothing into a
   * clause, which inside a group can multiply the rest. The refusal is worked out from this render's tree rather than
   * inside the update, which has to stay a function of the tree it is handed.
   */
  const edit = (change: (tree: Group) => Node) => {
    setState((was) => ({ ...was, tree: asLayout(change(layoutOf(was.tree))) ?? was.tree }));
    setRaw('');

    const tried = change(layoutOf(state.tree));

    setRawError(asLayout(tried) === null ? clausesOf(tried, known).error : null);
  };

  /**
   * Back to the blank page, which is the box's text as well as the pills: a typed query left behind would come back
   * full over a search that says nothing.
   *
   * The Compact toggle is not cleared, and nor are the grouping and the order. Each is a setting for whatever the
   * reader does next rather than a leftover of what they did last, and each says on screen which way it is set.
   */
  function clear() {
    setState((was) => ({ ...emptyState(), optimise: was.optimise, group: was.group, sort: was.sort }));
    resetBoxes();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(query);
      setCopyLabel('Copied');
    } catch {
      const node = copyRef.current;

      if (node !== null) {
        const range = document.createRange();
        range.selectNodeContents(node);

        const selection = getSelection();

        selection?.removeAllRanges();
        selection?.addRange(range);
      }

      setCopyLabel(copyHint(navigator));
    }
  }

  function openNaming() {
    filters.setUnsaved(false);
    namingRef.current?.showModal();
  }

  useEffect(() => {
    if (copyLabel === 'Copy') {
      return;
    }

    const restore = setTimeout(() => setCopyLabel('Copy'), 1400);

    return () => clearTimeout(restore);
  }, [copyLabel]);

  /**
   * A typed query put in the box in place of whatever was there, once the reader stops typing or leaves the box.
   * Replacing rather than merging, because a reader writing a whole search means that search. `replaceQuery` is
   * `replaceState` (`router.js`), so the link in the address bar follows along and the browser's Back button leaves the
   * page rather than stepping back through every query.
   *
   * **Not on every keystroke**, because nearly every keystroke is a query half written: `(pika` is a refusal. Said as
   * each key landed, the refusal was under the box from the first character a reader typed, telling them off for a
   * query they had not finished. So the box waits for a pause or a blur before it reads anything, a keystroke takes the
   * last refusal away, and a joiner left at the end is read as the start of another clause rather than a mistake.
   *
   * **A query that does not read leaves the pills as they were**, the refusal said under the box and the results going
   * on showing the last query that read. An emptied box clears the pills, since that is the only way the box has to say
   * it wants nothing.
   *
   * Not through `arrange`, which would wipe `raw` — the reader is the one driving the tree, so their typed form stays
   * as it is and the next time they type it shows again.
   */
  function importTyped(text: string) {
    const done = finished(text);

    if (done.trim() === '') {
      setRawError(null);
      setState((was) => ({ ...was, tree: emptyState().tree }));
      setTypedBound(null);

      return;
    }

    const { tree, error: readError } = read(done);
    const laid = tree === null ? null : asLayout(tree);

    // A tree that parsed but will not lay out is one spreading past what a search box takes, which the composer says.
    setRawError(tree === null ? readError : laid === null ? clausesOf(tree, known).error : null);

    if (laid !== null) {
      setState((was) => ({ ...was, tree: layoutOf(laid) }));
      setTypedBound(null);
    }
  }

  /** Calls off the pause before the box is read, if one is running. */
  function settle() {
    if (idleRef.current !== null) {
      clearTimeout(idleRef.current);
      idleRef.current = null;
    }
  }

  // A pause outliving the page would read a query into a box nobody is looking at.
  useEffect(() => settle, []);

  /**
   * New text in the box, read once the reader pauses. A pause with the caret between the brackets of an empty atom
   * waits for the next one, the reader having taken an atom's row and not yet typed its value; leaving the box reads it
   * all the same.
   */
  function typeText(text: string) {
    setRaw(text);
    setRawError(null);
    settle();

    const pause = () => {
      idleRef.current = setTimeout(() => {
        if (awaiting(text, inputRef.current?.selectionStart ?? text.length)) {
          pause();
        } else {
          idleRef.current = null;
          importTyped(text);
        }
      }, IDLE);
    };

    pause();
  }

  /**
   * The box turned to text, with the caret at the end of an `&` waiting for the next clause and the catalogue offered
   * for it. Seeded from the arrangement spelled out only where the reader has no text of their own, so brackets they
   * typed last time come back with them. *Compact*'s rewrites are deliberately left out — seeding from `query` with it
   * on would hand `charmander` → `4` back to the next read and replace the pill.
   *
   * Text that was refused gets no `&`: the reader is coming back to mend it, and one after an open `(pika` would land
   * inside the bracket.
   */
  function startTyping() {
    const seed = raw === '' ? unshortened : raw;
    const text = rawError === null ? joined(seed) : seed;

    setRaw(text);
    setEditing(true);
    setCaretAt(text.length);
    offer(text, text.length, true);
  }

  /**
   * The box back to pills: whatever is still waiting to be read is read now, and the `&` that was waiting for a clause
   * that never came is dropped, as is a `cp` or an `@1` left without its number or its move.
   */
  function stopTyping() {
    if (idleRef.current !== null) {
      settle();
      importTyped(raw);
    }

    setRaw(finished(raw));
    setEditing(false);
    closeList();
  }

  /**
   * A row taken in place of the word it was offered for, or the list a kind's row opens. An atom's row leaves the caret
   * between its brackets, where the list goes straight on to the values it could hold, or says what goes there, and a
   * range's or a move slot's leaves it where the number or the move goes, and says what that looks like.
   */
  function take(row: Completion, keyed = false) {
    if (row.opens !== undefined) {
      show(row.opens, keyed);

      return;
    }

    if (word === null) {
      closeList();

      return;
    }

    const after = taken(raw, word, row);
    const next = wordAt(after.text, after.caret);

    typeText(after.text);
    setCaretAt(after.caret);

    if (next?.atom !== undefined) {
      offer(after.text, after.caret, true);
    } else if (hint(after.text, next) !== undefined) {
      // A range or a move slot, which wants its number or its move next: no rows, and what goes there said under them.
      setOffered([]);
      setWord(next);
      setActive(-1);
      setPicked(false);
    } else {
      closeList();
      setPicked(true);
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;

    if (step !== 0) {
      event.preventDefault();

      if (offered.length === 0) {
        offer(raw, inputRef.current?.selectionStart ?? raw.length, true);
      } else {
        setActive(stepped(active, step, offered.length));
      }

      return;
    }

    // Into the rows and down them, or back up with Shift; past either end the focus leaves the box as Tab would.
    if (event.key === 'Tab') {
      const next = tabbed(active, event.shiftKey, offered.length);

      if (next !== undefined) {
        event.preventDefault();
        setActive(next);
      } else if (idleRef.current !== null) {
        /*
         * Leaving the box: whatever is still waiting to be read is read now rather than on the blur, since the browser
         * picks the next button as the key lands, and *Copy* and *Save* are off until there is a search to copy or
         * save. Preact draws the change in a microtask, which runs before the browser moves the focus.
         */
        settle();
        importTyped(raw);
      }

      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();

      const row = offered[active];

      if (row) {
        take(row, true);
      } else {
        refocusRef.current = true;
        inputRef.current?.blur();
      }

      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();

      // Out of a kind's rows and back to the kinds, before the list closes and the box is left.
      if (offered[0]?.opens === '') {
        show('', true);
      } else if (offered.length > 0) {
        closeList();
      } else {
        refocusRef.current = true;
        inputRef.current?.blur();
      }

      return;
    }

    // A caret moved off the word the list was offered for would have a row replace the wrong text.
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      closeList();
    }
  }

  /**
   * One end of a span pill, which is a dropdown of names where the range has them and a box to type a number into
   * where it does not. The box shows the reader's own text while their caret is in it, and the bound once it has
   * left, which `boxText` gives the reason for; a dropdown has neither, and says why below.
   *
   * The box's greyed-out limit is its own `min` or `max` rather than a second spelling of one. It is a limit the
   * input enforces, so a placeholder transcribed separately would be free to advertise one the input refuses and
   * nothing would fail.
   */
  function renderBound(
    path: Path,
    range: Range,
    edge: Edge,
    bound: number | null,
    other: number | null,
    shut: boolean,
  ) {
    const write = (value: string) =>
      edit((tree) => update(tree, path, (node) => withBound(node, edge, readBound(value, range), shut)));

    /*
     * A range whose values the game names picks from them rather than taking digits: `buddy2` is a Good Buddy and a
     * reader cannot be expected to know that, where a CP of 1500 says what it is. A pill the reader has just added
     * has both ends on the blank option and so goes on asking nothing at all, which both ends picked by default would
     * have ended.
     *
     * That option names the absence rather than the end it sits on, as the Pokédex's own selects do with *All
     * generations*: a `select` has no placeholder, so `lowest` there read as a value that had been chosen and said the
     * opposite of what the pill was doing. `EDGES` still names the end, in the label a screen reader reaches it by.
     *
     * No `typedBound` here, that being for digits arriving one at a time: a pick is a whole value or none.
     */
    if (range.levels) {
      return (
        <select
          value={bound === null ? '' : String(bound)}
          aria-label={`${range.label}, ${EDGES[edge]}`}
          onChange={(event) => {
            const level = readBound(event.currentTarget.value, range);

            // A level past the other end carries that end along, which `pick` says more of.
            edit((tree) =>
              update(tree, path, (node) => {
                if (node.kind !== 'range') {
                  return node;
                }

                const [from, to] = pick(edge, level, node.from, node.to, shut);

                return { ...node, from, to };
              }),
            );
          }}
        >
          {pickable(range, edge, bound, other, shut).map(({ level, name }) => (
            <option key={level ?? 'any'} value={level === null ? '' : String(level)}>
              {level === null ? name : `${level} ${name}`}
            </option>
          ))}
        </select>
      );
    }

    const floor = String(range.min ?? 0);
    const ceiling = String(range.max);

    return (
      <input
        type="number"
        min={floor}
        max={ceiling}
        placeholder={edge === 'from' ? floor : ceiling}
        value={boxText(typedBound, path, edge, bound)}
        aria-label={`${range.label}, ${EDGES[edge]}`}
        onInput={(event) => {
          const { value } = event.currentTarget;

          setTypedBound({ path, edge, text: value });
          write(value);
        }}
        onBlur={() => setTypedBound(null)}
      />
    );
  }

  /**
   * A span pill's two ends, or the one box that moves both where the span is shut, which `Held` says the reason for.
   * The second end of a shut span is hidden rather than left out, so Tab still reaches it and opens the pill as it
   * takes the focus; the dash is the way there by pointer, and pressing it moves the focus across.
   */
  function renderBounds(path: Path, range: Range, from: number | null, to: number | null) {
    const key = pathAttribute(path);
    const shut = isShut(heldSpan, key, from, to);

    return (
      <span
        class={shut ? 'bounds shut' : 'bounds'}
        onFocusIn={(event) => {
          const bounds = event.currentTarget;
          const edge = (event.target as Element).closest('.bounds > :last-child') === null ? 'from' : 'to';
          const asked = askedRef.current || event.relatedTarget === bounds.firstElementChild;
          const landed = entered(heldSpan, key, edge, from, to, asked);

          askedRef.current = false;
          setHeld(landed.held);

          if (landed.redirect) {
            (bounds.firstElementChild as HTMLElement | null)?.focus();
          }
        }}
        onFocusOut={(event) => {
          const inside = event.currentTarget.contains(event.relatedTarget as globalThis.Node | null);

          if (!outlives(inside, document.hasFocus())) {
            setHeld(null);
          }
        }}
      >
        {renderBound(path, range, 'from', from, to, shut)}
        <span
          class="dash"
          title={shut ? 'Add a second end' : undefined}
          onMouseDown={(event) => {
            if (shut) {
              // Before the first box blurs, so the focus moves within the pill rather than out and back in.
              event.preventDefault();
              askedRef.current = true;
              (event.currentTarget.nextElementSibling as HTMLElement | null)?.focus();
            }
          }}
        >
          –
        </span>
        {renderBound(path, range, 'to', to, from, false)}
      </span>
    );
  }

  /**
   * One pill. A term and a name say themselves; a range carries its two boxes, because a span is the only pill whose
   * content the reader goes on editing after placing it.
   *
   * Called rather than rendered as `<Pill />`, as is the clause below it. A component declared inside this one is a new
   * component *type* on every render, so Preact would unmount and remount every pill each time, and a span box would
   * lose the caret on every digit typed into it.
   */
  function renderPill(leaf: Leaf, path: Path) {
    const range = leaf.kind === 'range' ? RANGES_BY_ID.get(leaf.id) : undefined;
    const press = leaf.negated ? 'ruled out, press to require it' : 'required, press to rule it out';

    // A `filter(…)` naming no filter this browser holds says so on the pill itself, as well as under the box, by the
    // name without the quotes `filter("Gone")` may wrap it in, as `unknown` names it.
    const reference = isReference(leaf) ? unquoted(leaf.value) : null;
    const missing = reference !== null && unknown.includes(reference);

    return (
      <span
        key={pathAttribute(path)}
        class={`pill ${leaf.negated ? 'out' : 'in'}${missing ? ' unknown' : ''}`}
        data-kind={leaf.kind}
        title={missing ? `No filter is named ${reference}` : (leafText(leaf) ?? 'nothing yet')}
      >
        <button
          type="button"
          class="face"
          aria-label={`${leafLabel(leaf)}${missing ? ', an unknown filter' : ''} — ${press}`}
          onClick={() =>
            edit((tree) => update(tree, path, (node) => (isGroup(node) ? node : { ...node, negated: !node.negated })))
          }
        >
          <span class="state" aria-hidden="true">
            {leaf.negated ? '!' : '✓'}
          </span>
          <span class="name">{leafLabel(leaf)}</span>
        </button>

        {range && leaf.kind === 'range' && renderBounds(path, range, leaf.from, leaf.to)}

        {/* A `filter(…)` it can find opens up into what the filter holds, for the reader to change it. */}
        {reference !== null && !missing && (
          <button
            type="button"
            class="open"
            aria-label={`Show what ${reference} holds`}
            title="Show what this filter holds"
            onClick={() => edit((tree) => update(tree, path, (node) => opened(node, known) ?? node))}
          >
            …
          </button>
        )}

        <button
          type="button"
          class="drop"
          aria-label={`Remove ${leafLabel(leaf)}`}
          onClick={() => edit((tree) => update(tree, path, () => null))}
        >
          ✕
        </button>
      </span>
    );
  }

  /**
   * One part of the search: a pill, or a group drawn together so the word between its parts reads as holding them apart
   * from the one outside. A group inside a group is drawn inside it, however deep, and a path is a place in the tree.
   */
  function renderNode(node: Node, path: Path) {
    if (!isGroup(node)) {
      return renderPill(node, path);
    }

    const any = node.junction === 'any';

    return (
      <span class={any ? 'any' : 'all'} role="group" aria-label={any ? 'Any of these' : 'All of these'}>
        {node.parts.map((part, index) => (
          <Fragment key={index}>
            {index > 0 && <span class="joint">{any ? 'or' : 'and'}</span>}
            {renderNode(part, [...path, index])}
          </Fragment>
        ))}
      </span>
    );
  }

  const activeRow = offered[active];

  /**
   * What is said under the list: the help of the row the keyboard is on, or, with no row to offer between an atom's
   * brackets or after a range's phrase, what goes there.
   */
  const footer =
    activeRow?.help ?? (offered.length === 0 ? (hint(raw, word) ?? (picked ? NEXT : undefined)) : undefined);

  return (
    <>
      <header class="page">
        <h1 class="sr">Search Strings</h1>
        <p class="sub">
          Build a search string for Pokémon GO's storage screen. Type a term or a Pokémon into the box and pick it from
          the list.
        </p>
      </header>

      <main class="builder">
        <section class="output" aria-label="The search">
          <div class="string">
            {/*
             * The box as text while the reader types in it, and as pills while they do not. Around the pills, a press
             * anywhere in the box is a press to type, for a pointer; *Type to add* is the same press for a keyboard,
             * and the one a screen reader is told about.
             */}
            {editing ? (
              <div class="typed">
                {/*
                 * The words tinted, under an input whose own text is drawn over them. The input cannot colour part of
                 * its value, so this holds the same text in the same face, transparent, and paints a background behind
                 * each word; `useLayoutEffect` above keeps the two scrolled alike.
                 */}
                <div ref={tintsRef} class="tints" aria-hidden="true">
                  {tinted(raw)}
                </div>
                <input
                  ref={inputRef}
                  id="query"
                  type="text"
                  value={raw}
                  placeholder="Type a term or a Pokémon"
                  autocomplete="off"
                  spellcheck={false}
                  role="combobox"
                  aria-label="Search string"
                  aria-expanded={offered.length > 0}
                  aria-controls="suggestions"
                  aria-autocomplete="list"
                  aria-activedescendant={activeRow ? `suggestion-${active}` : undefined}
                  aria-invalid={rawError !== null}
                  onInput={(event) => {
                    const { value, selectionStart } = event.currentTarget;

                    typeText(value);

                    // Emptying the box puts it back as it was on opening, kinds and all.
                    offer(value, selectionStart ?? value.length, value.trim() === '');
                  }}
                  onKeyDown={onKeyDown}
                  onClick={closeList}
                  onScroll={(event) => {
                    if (tintsRef.current !== null) {
                      tintsRef.current.scrollLeft = event.currentTarget.scrollLeft;
                    }
                  }}
                  onBlur={stopTyping}
                />

                {/*
                 * The list floats over the page rather than pushing it down, and a press anywhere on it keeps the
                 * focus in the box: mousedown rather than click on a row, since a click arrives after the blur that
                 * closes the list, by which point there is no row left to have been clicked.
                 *
                 * A row is keyed by its kind and label rather than by what it writes, two ranges both writing `hp`;
                 * `complete.test.ts` holds the pair unique. A kind's rows are headed by the kind, under the row back
                 * to the kinds; every other list says each row's kind beside it, if anything.
                 */}
                <div
                  class="popup"
                  hidden={offered.length === 0 && footer === undefined}
                  onMouseDown={(event) => event.preventDefault()}
                >
                  {/* [html-validate-disable-next prefer-native-element -- a select cannot be a combobox's popup] */}
                  <ul
                    ref={listRef}
                    class="suggestions"
                    id="suggestions"
                    role="listbox"
                    aria-label="Completions"
                    hidden={offered.length === 0}
                  >
                    {offered.map((row, index) => (
                      <Fragment key={`${row.kind}:${row.label}`}>
                        {index === 1 && offered[0]?.opens === '' && (
                          <li class="kind" role="presentation">
                            {row.kind}
                          </li>
                        )}
                        <li
                          id={`suggestion-${index}`}
                          role="option"
                          class={row.opens === '' ? 'back' : row.opens === undefined ? undefined : 'opens'}
                          aria-selected={index === active}
                          onMouseDown={() => take(row)}
                        >
                          <span class="called">{row.label}</span>
                          {row.note !== undefined && <span class="note">{row.note}</span>}
                        </li>
                      </Fragment>
                    ))}
                  </ul>
                  <p class="help" hidden={footer === undefined}>
                    {ticked(footer ?? '')}
                  </p>
                </div>
              </div>
            ) : (
              <div
                class="pills"
                onClick={(event) => {
                  if (event.target === event.currentTarget) {
                    startTyping();
                  }
                }}
              >
                {root.parts.map((clause, at) => (
                  <Fragment key={at}>
                    {at > 0 && <span class="joint">and</span>}
                    {renderNode(clause, [at])}
                  </Fragment>
                ))}

                <button ref={addRef} type="button" class="add" onClick={startTyping}>
                  Type to add…
                </button>
              </div>
            )}
            {/*
             * The string under a screen reader, read out when it changes. Silent while the reader is typing — a live
             * region on `raw` would read every keystroke back — and silent during a refusal, where the refusal line
             * below carries the news.
             */}
            <code class="sr" aria-live="polite">
              {!editing && rawError === null ? query : ''}
            </code>
            {/*
             * The node *Copy*'s clipboard fallback selects from, hidden. Holds `query` whatever the box is showing.
             * `aria-hidden` stops the screen reader naming it a second time — the live region above says it already.
             */}
            <code ref={copyRef} class="sr" aria-hidden="true">
              {query}
            </code>
            <span class="buttons">
              {/*
               * Icons rather than words, the label going to `aria-label` and `title` instead. The clipboard fallback
               * keeps its words, being an instruction no icon gives.
               */}
              <button
                type="button"
                class={copyLabel === 'Copy' ? 'copy' : 'copy done'}
                aria-label={copyLabel}
                title={copyLabel}
                disabled={!copyable({ query, error, localOnly, unknown })}
                onClick={copy}
              >
                {copyLabel === 'Copy' ? icon(COPY_ICON) : copyLabel === 'Copied' ? icon(DONE_ICON) : copyLabel}
              </button>

              <button
                type="button"
                class="save"
                aria-label="Save"
                title="Save this search as a filter"
                disabled={!searching || error !== null}
                onClick={openNaming}
              >
                {icon(SAVE_ICON)}
              </button>

              <button
                type="button"
                class="guide"
                aria-label="How to write a search"
                title="How to write a search"
                onClick={() => helpRef.current?.showModal()}
              >
                {icon(HELP_ICON)}
              </button>
            </span>
          </div>

          <div class="meta">
            <label class="toggle" title="Write the same search in fewer characters">
              <input
                type="checkbox"
                checked={state.optimise}
                onChange={(event) => setState((was) => ({ ...was, optimise: event.currentTarget.checked }))}
              />
              Compact
            </label>
            <button type="button" class="ghost" onClick={clear}>
              Clear
            </button>
          </div>

          {/*
           * One refusal line for both the read of the typed text and the compose of the pills — either blocks the
           * string. `role="alert"` makes a screen reader say it when it appears, which is what the aria-live region
           * above keeps quiet for: the refusal is more useful than a composed string that no longer composes.
           */}
          <p class="broken" role="alert" hidden={error === null && rawError === null}>
            {ticked(rawError ?? error ?? '')}
          </p>

          {/*
           * A local-only note where an atom the game has no term for, like `costume(…)`, is in the box. Not an alarm —
           * the search still runs on the PGSharp export. The Copy button is off because Pokémon GO's search box has
           * nothing to put the atom in; Save stays on because the search is still worth keeping. Each atom is named
           * with its value, since `attack(15)` copies where `attack(14)` does not.
           */}
          <p class="help" hidden={localOnly.length === 0}>
            {ticked(
              `This search uses ${LIST.format(localOnly.map((atom) => `\`${atom}\``))}, which ` +
                `${localOnly.length === 1 ? 'only works' : 'only work'} locally, on your PGSharp export, so it can't be ` +
                'copied into Pokémon GO. You can still save it.',
            )}
          </p>

          {/*
           * A `filter(…)` naming no filter this browser holds: one removed since, or one of a sender's own in a link.
           * Copy is off, as the game would be sent the search without it.
           */}
          <p class="broken" hidden={unknown.length === 0}>
            {ticked(
              `This browser has no ${unknown.length === 1 ? 'filter' : 'filters'} named ` +
                `${LIST.format(unknown.map((name) => `\`${name}\``))}, so it can't be copied. Save ` +
                `${unknown.length === 1 ? 'one' : 'them'} under that name, or take ${unknown.length === 1 ? 'it' : 'them'} out.`,
            )}
          </p>

          <p class="help" hidden={!asSpecies}>
            Each name here only matches that species, so a Pokémon nicknamed or tagged with another of these names may
            be missed.
          </p>

          <p class="caveat" hidden={mishandled.length === 0}>
            {mishandled.map(({ term, note }) => (
              <span key={term} class="mishandled">
                <code>{term}</code> — {ticked(note)}.
              </span>
            ))}
          </p>

          <p class="help rewritten" hidden={rewrites.length === 0}>
            {rewrites.map(([from, to], index) => (
              <span key={`${from} ${to}`} class="rewrite">
                <code>{from}</code> → <code>{to}</code>
                {index < rewrites.length - 1 ? ', ' : ''}
              </span>
            ))}
            {lossy.numbered && (
              <span class="lossy">
                {' A dex number matches only the species, where the name would also match nicknames and tags.'}
              </span>
            )}
            {lossy.fragment && (
              <span class="lossy">
                {' A shortened name also matches nicknames that start with it, but not a tag with the full name.'}
              </span>
            )}
          </p>
        </section>

        <FiltersPanel
          filters={filters}
          state={state}
          folded={collapsed.includes('filters')}
          onFold={() => toggleCollapsed('filters')}
          onArrange={arrange}
        />

        <Results
          tree={state.tree}
          filters={known}
          view={{ group: state.group, sort: state.sort }}
          onGroup={(group) => setState((was) => withGroup(was, group))}
          onSort={(sort) => setState((was) => settled({ ...was, sort }))}
          folded={collapsed.includes('results')}
          onFold={() => toggleCollapsed('results')}
          local={localOnly.length > 0 && unknown.length === 0 && error === null}
          data={data}
          judge={judge}
        />
      </main>

      <SearchHelp dialogRef={helpRef} />
      <SavingDialog dialogRef={namingRef} filters={filters} fragment={keeping} />
    </>
  );
}
