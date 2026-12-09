/**
 * The search-string builder page: one box at the top that holds the search, and the favourites and the results below.
 *
 * Every clause has to match and any one pill in a clause will do, which is the game's own shape — `&` between clauses,
 * `,` within one — so the pills in the box *are* the clauses, and the string Copy writes says what they say.
 * `cards.js` holds every tree to that shape, a link or a typed query with brackets in it arriving multiplied out.
 *
 * **The box shows the search two ways, and focus is the hinge.** While the reader is not typing it holds the clauses as
 * pills, which is the form worth pressing: a press on one rules it out or back in, its ✕ takes it off and a span's ends
 * are boxes of their own. Pressed anywhere else, it turns into the text of the search, each word tinted by what it
 * reads as and the word at the caret offered whatever it could become (`complete.js`). Leaving it lays the text back
 * out as pills. A word not yet started is offered the catalogue's kinds, each opening its own rows, which is how a
 * reader finds what there is.
 *
 * **The brackets the game has none of are typed here all the same**, because a search is often easier to say that way
 * and `parse.js` reads them either way. So the box keeps the reader's own text while it shows pills, and only on the
 * way into an empty box is the composed string seeded: brackets a reader typed come back with them.
 *
 * Nothing here knows how a clause is written. The page asks `compose` what the query says and draws what it answers.
 */

import { Fragment } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';

import { COPY_ICON, DONE_ICON, EYE_ICON, EYE_OFF_ICON, icon } from '../icons.js';
import { useInventory } from '../inventory-store.js';
import { copyHint } from '../platform.js';
import { copyable, emptyState, fromFragment, presetTree, presetView, toFragment, type State } from '../search/query.js';
import { forgetStoredSort } from '../search/results.js';
import { settled, withGroup, type View } from '../search/view.js';
import {
  loadCollapsed,
  loadFavourites,
  loadHidden,
  shelved,
  storeCollapsed,
  storeFavourites,
  storeHidden,
  toggled,
  withFavourite,
  withoutFavourite,
  withToggledFavourite,
  type Favourite,
} from '../search/favourites.js';
import { current } from '../search/optimise.js';
import { read } from '../search/parse.js';
import { replaceQuery } from '../router.js';
import { ticked } from '../ticked.js';
import { stepped } from '../search/species.js';
import { PRESETS, RANGES_BY_ID, type Range } from '../search/terms.js';
import { boxText, pickable, readBound, type Edge, type Typed } from '../search/controls.js';
import { asCards, cardsOf, pillsOf } from '../search/cards.js';
import { clausesOf } from '../search/clauses.js';
import {
  awaiting,
  browse,
  finished,
  hint,
  joined,
  offers,
  ownedBy,
  taken,
  tints,
  wordAt,
  type Completion,
  type Word,
} from '../search/complete.js';
import { SearchHelp } from './search-help.js';
import { Results } from './search-results.js';
import { isGroup, leafLabel, leafText, update, type Group, type Leaf, type Node, type Path } from '../search/tree.js';

const SAVE_ICON = 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z';

/** A question mark in a ring, for the help dialog. */
const HELP_ICON = 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01';

/**
 * The ids of the panels a first-time reader arrives with folded. The box at the top does enough on its own for someone
 * who has a search in mind, and the presets take the whole viewport on a phone — so the first visit answers "what is
 * this page" with the box rather than with a scroll past everything else it also lets them do. A reader who opens the
 * panel keeps it that way: the next render reads storage, which the press has written.
 */
const DEFAULT_COLLAPSED: readonly string[] = ['favourites'];

/**
 * How many presets and favourites are hidden. Counted over the presets rather than the stored ids, as the Events page
 * counts its dismissed events: an id whose preset has since been dropped is nothing the toggle could show again.
 */
const countHidden = (hidden: readonly string[], favourites: readonly Favourite[]) =>
  PRESETS.filter(({ id }) => hidden.includes(id)).length + favourites.filter((one) => one.hidden).length;

/**
 * How long a reader has to stop typing in the box before what is there is read, in milliseconds. Long enough to sit
 * between the keys of a word, short enough that a pause to look at the results finds them up to date.
 */
const IDLE = 800;

/** Names run together as the page's English reads them: `a`, `b` and `c`. */
const LIST = new Intl.ListFormat('en-AU', { type: 'conjunction' });

/** A path as a key. */
const pathAttribute = (path: Path) => path.join('.');

/** What each end of a span is called, which is the whole of what its box needs beyond the range's own two limits. */
const EDGES: Record<Edge, string> = { from: 'lowest', to: 'highest' };

/**
 * A span pill with one of its ends written. Anything else is handed back as it is: a box's path names its own pill,
 * which the narrowing says rather than a cast asserting it.
 */
function withBound(node: Node, edge: Edge, bound: number | null): Node {
  if (node.kind !== 'range') {
    return node;
  }

  return edge === 'from' ? { ...node, from: bound } : { ...node, to: bound };
}

/**
 * The state a link describes, laid out as clauses.
 *
 * A tree spreading past what a clause layout takes — the one shape a hand-made link can arrive in, the box's parser
 * refusing to send one — is kept as it stands rather than lost to `cardsOf`'s empty-tree fallback, so the refusal says
 * why the box is empty and the fragment stays in the address bar rather than being written back out as an empty query.
 * `importTyped` likewise refuses to swap an over-cap tree for an empty box, though it keeps the pills it had rather
 * than the tree.
 */
function arrived(fragment: string): State {
  const state = fromFragment(fragment);
  const laid = asCards(state.tree);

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

/** The eye on a preset or a favourite in the Favourites panel: open while it is shown, struck through while hidden. */
function HideToggle({ label, isHidden, onToggle }: { label: string; isHidden: boolean; onToggle: () => void }) {
  const action = isHidden ? 'Unhide' : 'Hide';

  return (
    <button type="button" class="drop" title={action} aria-label={`${action} ${label}`} onClick={onToggle}>
      {icon(isHidden ? EYE_OFF_ICON : EYE_ICON)}
    </button>
  );
}

export default function SearchPage({ query: fragment }: { query: string }) {
  const [state, setState] = useState<State>(() => arrived(fragment));

  /** The span pill's box being typed in, if any — `boxText` says why that is worth a piece of state. */
  const [typedBound, setTypedBound] = useState<Typed | null>(null);

  /**
   * The reader's own text in the box: what they are typing, or what they typed last and want kept for next time where
   * that is a different thing from what the game sees. Why a piece of state is worth it: the composed string has any
   * brackets rewritten out, and this keeps them, so the next time the box is typed in it shows them again. A pill
   * edit, `arrange` or a fragment load is the only thing that wipes it, since the typed form no longer describes the
   * tree.
   */
  const [raw, setRaw] = useState('');

  /** Whether the box is being typed in, which is the text field rather than the pills. */
  const [editing, setEditing] = useState(false);

  /** Why the text in the box cannot be read as a query. Null while it reads cleanly. */
  const [rawError, setRawError] = useState<string | null>(null);

  /** The rows offered for the word at the caret, which word that is, and the row the arrow keys are on. */
  const [offered, setOffered] = useState<readonly Completion[]>([]);
  const [word, setWord] = useState<Word | null>(null);
  const [active, setActive] = useState(-1);

  /** Where the caret goes once the box has drawn the text it belongs in: into a box just opened, or after a row. */
  const [caretAt, setCaretAt] = useState<number | null>(null);

  /**
   * The costumes, forms, nicknames and tags the export holds, which the values of the four atoms that look for a name
   * are offered from. Nothing while no export is open, when there is nothing for those atoms to search either.
   */
  const { rows } = useInventory();
  const owned = useMemo(() => ownedBy(rows ?? []), [rows]);

  /**
   * The name and description being typed for the next favourite, and whether the last write of the list was refused.
   * The list itself is not state: it is read from storage on every render and every write, as `release-store.ts` reads
   * its version, so an import from Settings is what the next save builds on rather than something a copy held here
   * would overwrite. The hidden presets are read the same way. `redraw` is for a removal or a hide, which change
   * nothing else a render reads.
   */
  const [naming, setNaming] = useState('');
  const [describing, setDescribing] = useState('');
  const [unsaved, setUnsaved] = useState(false);
  const [, redraw] = useState(0);
  const favourites = loadFavourites();
  const hidden = loadHidden();

  /**
   * The ids of the panels the reader has folded shut. State, not storage-every-render as `favourites` and `hidden`
   * above: storage that will not answer, as Safari private mode's does, answers every `loadCollapsed` the same, so a
   * panel started folded could never be opened again. The list is seeded off the first `loadCollapsed` read — or off
   * `DEFAULT_COLLAPSED` on a first visit — and each toggle writes through to storage so the next visit arrives on what
   * the reader left. A refused write is silently ignored: the state carries the press for this visit, and the next one
   * arrives on the default where storage is still refusing.
   */
  const [collapsed, setCollapsed] = useState<readonly string[]>(() => loadCollapsed() ?? DEFAULT_COLLAPSED);

  const hiddenCount = countHidden(hidden, favourites);

  /** Whether hidden presets and favourites are drawn, dimmed, to be shown again. Not stored, as `editing` is not. */
  const [showHidden, setShowHidden] = useState(false);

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

  const { query, unshortened, rewrites, lossy, error, localOnly, mishandled } = current(state);
  const root = cardsOf(state.tree);

  /**
   * The fragment this state would be linked as, which is both what goes in the address bar and when to put it there.
   */
  const mine = toFragment(state);

  /**
   * The arrangement as a favourite carries it, which is the link without the Compact toggle: that is how this reader
   * likes their strings rather than part of what they searched for, so loading a favourite leaves it as it is, the way
   * a preset does. The grouping and the order go with it, being how this search's finds were being looked at.
   */
  const keeping = toFragment({ ...state, optimise: false });

  /**
   * Whether there is a search to keep. Save wants one: a grouping or an order on its own is a way of looking at the
   * finds rather than a search, and a favourite of nothing would copy nothing.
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
  }

  /**
   * The rows for the word at the caret. A word not yet started is only offered the kinds when the reader asked —
   * opening the box, or an arrow key — since otherwise every `&` typed would cover the page with them.
   */
  function offer(text: string, caret: number, asked: boolean) {
    const at = wordAt(text, caret);

    setWord(at);
    setOffered(offers(at, owned, asked));
    setActive(-1);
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
   * A whole arrangement put in the box in place of the one there, which is what a preset, a favourite and a pasted link
   * each are, laid out as clauses on the way in. A span box being typed in names a path in the tree being replaced, and
   * `raw` is wiped because the reader's typed form no longer describes this tree. The refusal under the box goes too —
   * it was about text that no longer sits there.
   *
   * `view` is the grouping and order to lay the results out in, which a favourite always carries and a preset only
   * sometimes does (`presetView`); without one, the reader's own stays.
   */
  function arrange(tree: Node, view?: View) {
    setState((was) => settled({ ...was, ...view, tree: cardsOf(tree) }));
    setTypedBound(null);
    setRaw('');
    setRawError(null);
  }

  /**
   * The favourites written back with one change made, and the reader told if this browser would not keep it. Answers
   * whether it did, which is what the naming dialog closes on.
   */
  function changeFavourites(change: (list: readonly Favourite[]) => Favourite[]) {
    return written(storeFavourites(change(loadFavourites())));
  }

  /**
   * A panel folded shut, or opened back up. The state is what the panel reads on the next render, so the press always
   * takes — even where storage refuses writes, as Safari private mode does. The write-through keeps the choice for the
   * next visit where storage will take it, and is otherwise a no-op. Not through `written` — that flag drives the
   * favourites "could not save" alerts, and a refused fold has nothing to do with saving a favourite.
   */
  function toggleCollapsed(id: string) {
    setCollapsed((was) => {
      const next = toggled(was, id);

      storeCollapsed(next);

      return next;
    });
  }

  /**
   * A write of the favourites or the hidden presets told to the reader. Showing the hidden ones ends once none is left
   * hidden, whether the last was shown again, removed or saved over, as the toggle is taken away. Left on, it would
   * draw the next one hidden dimmed in place, a press that seemed to do nothing.
   */
  function written(stored: boolean) {
    setUnsaved(!stored);
    redraw((count) => count + 1);

    if (stored && countHidden(loadHidden(), loadFavourites()) === 0) {
      setShowHidden(false);
    }

    return stored;
  }

  /**
   * The pills with one edit made to them. Every change to the arrangement comes through here, and through `cardsOf` on
   * the way out, so a clause a removal has left with one pill or none is tidied whichever edit it was. `raw` is wiped
   * with every pill edit, the typed form the reader left behind no longer describing the tree, and the refusal under
   * the box goes for the same reason.
   */
  const edit = (change: (tree: Group) => Node) => {
    setState((was) => ({ ...was, tree: cardsOf(change(cardsOf(was.tree))) }));
    setRaw('');
    setRawError(null);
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
    setNaming('');
    setDescribing('');
    setUnsaved(false);
    namingRef.current?.showModal();
  }

  /**
   * The pills saved as a favourite under the name typed, the dialog staying open on a refusal to say so. A blank
   * description is `undefined`, which `JSON.stringify` leaves out of what is stored.
   */
  function saveFavourite(event: Event) {
    event.preventDefault();

    const favourite = { label: naming.trim(), fragment: keeping, description: describing.trim() || undefined };

    if (changeFavourites((list) => withFavourite(list, favourite))) {
      namingRef.current?.close();
    }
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
    const laid = tree === null ? null : asCards(tree);

    // A tree that parsed but will not lay out is one spreading past what a search box takes, which the composer says.
    setRawError(tree === null ? readError : laid === null ? clausesOf(tree).error : null);

    if (laid !== null) {
      setState((was) => ({ ...was, tree: cardsOf(laid) }));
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
   * New text in the box, read once the reader pauses. A pause with the caret between the brackets of an empty call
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
   * that never came is dropped.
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
   * between its brackets, where the list goes straight on to the values it could hold, or says what goes there.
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

    typeText(after.text);
    setCaretAt(after.caret);

    if (wordAt(after.text, after.caret)?.atom === undefined) {
      closeList();
    } else {
      offer(after.text, after.caret, true);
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
  function renderBound(path: Path, range: Range, edge: Edge, bound: number | null, other: number | null) {
    const write = (value: string) =>
      edit((tree) => update(tree, path, (node) => withBound(node, edge, readBound(value, range))));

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
          onChange={(event) => write(event.currentTarget.value)}
        >
          {pickable(range, edge, bound, other).map(({ level, name }) => (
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

    return (
      <span
        key={pathAttribute(path)}
        class={`pill ${leaf.negated ? 'out' : 'in'}`}
        data-kind={leaf.kind}
        title={leafText(leaf) ?? 'nothing yet'}
      >
        <button
          type="button"
          class="face"
          aria-label={`${leafLabel(leaf)} — ${press}`}
          onClick={() =>
            edit((tree) => update(tree, path, (node) => (isGroup(node) ? node : { ...node, negated: !node.negated })))
          }
        >
          <span class="state" aria-hidden="true">
            {leaf.negated ? '!' : '✓'}
          </span>
          <span class="name">{leafLabel(leaf)}</span>
        </button>

        {range && leaf.kind === 'range' && (
          <span class="bounds">
            {renderBound(path, range, 'from', leaf.from, leaf.to)}
            <span class="dash">–</span>
            {renderBound(path, range, 'to', leaf.to, leaf.from)}
          </span>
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
   * One clause: a pill on its own, or the pills of which any one will do, drawn together so the `or` between them reads
   * as holding them apart from the `and` outside. A pill's path is the clause's own where the clause is that one pill,
   * and a level deeper where it is an `any` of them.
   */
  function renderClause(clause: Node, at: number) {
    if (!isGroup(clause)) {
      return renderPill(clause, [at]);
    }

    return (
      <span class="any" role="group" aria-label="Any of these">
        {pillsOf(clause).map((leaf, index) => (
          <Fragment key={index}>
            {index > 0 && <span class="joint">or</span>}
            {renderPill(leaf, [at, index])}
          </Fragment>
        ))}
      </span>
    );
  }

  const activeRow = offered[active];

  /**
   * What is said under the list: the help of the row the keyboard is on, or, between a call's brackets with no row to
   * offer, what goes there.
   */
  const footer = activeRow?.help ?? (offered.length === 0 ? hint(word) : undefined);

  return (
    <>
      <header class="page">
        <h1 class="sr">Search Strings</h1>
        <p class="sub">
          Build a search string for Pokémon GO's storage screen. Type a filter or a Pokémon into the box and pick it
          from the list. Connect your phone or open your PGSharp export with 📱 in the top bar to see which of your
          Pokémon match.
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
                  placeholder="Type a filter or a Pokémon"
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
                    offer(value, selectionStart ?? value.length, false);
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
                    {renderClause(clause, at)}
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
                disabled={!copyable({ query, error, localOnly })}
                onClick={copy}
              >
                {copyLabel === 'Copy' ? icon(COPY_ICON) : copyLabel === 'Copied' ? icon(DONE_ICON) : copyLabel}
              </button>

              <button
                type="button"
                class="save"
                aria-label="Save"
                title="Save this search as a favourite"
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
                `${localOnly.length === 1 ? 'only works' : 'only work'} on your PGSharp export, so it can't be ` +
                'copied into Pokémon GO. You can still save it.',
            )}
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
            {lossy.narrowed && (
              <span class="lossy">
                {' A dex number matches only the species, where the name would also match nicknames and tags.'}
              </span>
            )}
            {lossy.widened && (
              <span class="lossy">{' A shortened name also matches nicknames and tags that start with it.'}</span>
            )}
          </p>
        </section>

        <section class="panel" aria-labelledby="presetsLabel">
          {/*
           * The heading is the fold control, so the whole row is a click target rather than a small caret beside the
           * label. The button sits inside the `<h2>` as the Events page's group buttons do: the label stays a heading
           * to navigate by, and the button it holds says which way a press goes through `aria-expanded`.
           */}
          <h2 class="label" id="presetsLabel">
            <button
              type="button"
              class="fold"
              aria-controls="presetsBody"
              aria-expanded={!collapsed.includes('favourites')}
              onClick={() => toggleCollapsed('favourites')}
            >
              <span class="ico" aria-hidden="true">
                ⭐
              </span>{' '}
              Favourites
            </button>
          </h2>
          <div id="presetsBody" hidden={collapsed.includes('favourites')}>
            <div class="presets">
              {shelved(
                PRESETS.filter(({ id }) => showHidden || !hidden.includes(id)),
                favourites.filter((one) => showHidden || !one.hidden),
              ).map((entry) => {
                const isHidden =
                  'preset' in entry ? hidden.includes(entry.preset.id) : (entry.favourite.hidden ?? false);

                if ('preset' in entry) {
                  const { preset } = entry;

                  // A preset is the site's rather than the reader's, so it can be hidden but not removed: only a
                  // favourite has a ✕ beside its eye.
                  return (
                    <span key={`preset:${preset.id}`} class={isHidden ? 'saved hidden' : 'saved'}>
                      <button type="button" onClick={() => arrange(presetTree(preset), presetView(state, preset))}>
                        <span>{preset.label}</span>
                        <span class="note">{preset.note}</span>
                      </button>
                      <HideToggle
                        label={preset.label}
                        isHidden={isHidden}
                        onToggle={() => written(storeHidden(toggled(loadHidden(), preset.id)))}
                      />
                    </span>
                  );
                }

                // A saved search notes what the reader wrote about it, if anything, where a preset notes what it finds.
                // It is a link, so it carries how its results were laid out as well, and one saved before links carried
                // that opens ungrouped in Recent.
                const { label, fragment: saved, description } = entry.favourite;
                const { tree, group, sort } = fromFragment(saved);

                return (
                  <span key={`saved:${label}`} class={isHidden ? 'saved hidden' : 'saved'}>
                    <button type="button" onClick={() => arrange(tree, { group, sort })}>
                      <span>{label}</span>
                      {description !== undefined && <span class="note">{description}</span>}
                    </button>
                    <HideToggle
                      label={label}
                      isHidden={isHidden}
                      onToggle={() => changeFavourites((list) => withToggledFavourite(list, label))}
                    />
                    <button
                      type="button"
                      class="drop"
                      aria-label={`Remove ${label} from favourites`}
                      onClick={() => changeFavourites((list) => withoutFavourite(list, label))}
                    >
                      ✕
                    </button>
                  </span>
                );
              })}
            </div>

            {hiddenCount > 0 && (
              <label class="toggle">
                <input
                  type="checkbox"
                  checked={showHidden}
                  onChange={(event) => setShowHidden(event.currentTarget.checked)}
                />
                Show {hiddenCount} hidden
              </label>
            )}

            <p class="broken" role="alert" hidden={!unsaved}>
              This browser could not save your favourites. To keep this search, bookmark the page: its link holds the
              search.
            </p>
          </div>
        </section>

        <Results
          tree={state.tree}
          view={{ group: state.group, sort: state.sort }}
          onGroup={(group) => setState((was) => withGroup(was, group))}
          onSort={(sort) => setState((was) => settled({ ...was, sort }))}
          folded={collapsed.includes('results')}
          onFold={() => toggleCollapsed('results')}
        />
      </main>

      <SearchHelp dialogRef={helpRef} />

      {/*
       * The name to save the search under. A modal <dialog> brings the focus trap and Escape, as the Pokédex's does,
       * and a click on the backdrop lands on the dialog itself, which is how it is told from a click inside.
       */}
      <dialog
        ref={namingRef}
        class="modal naming"
        aria-labelledby="namingLabel"
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            namingRef.current?.close();
          }
        }}
      >
        <form onSubmit={saveFavourite}>
          <h2 id="namingLabel">Save this search</h2>
          <input
            class="field"
            aria-label="Name"
            placeholder="Name"
            value={naming}
            autocomplete="off"
            autofocus
            onInput={(event) => setNaming(event.currentTarget.value)}
          />
          <input
            class="field"
            aria-label="Description"
            placeholder="Description (optional)"
            value={describing}
            autocomplete="off"
            onInput={(event) => setDescribing(event.currentTarget.value)}
          />
          <p class="help" hidden={!favourites.some(({ label }) => label === naming.trim())}>
            This replaces the favourite already saved under that name.
          </p>
          <p class="broken" role="alert" hidden={!unsaved}>
            This browser could not save it. To keep this search, bookmark the page: its link holds the search.
          </p>
          <div class="buttons">
            <button type="button" class="use" onClick={() => namingRef.current?.close()}>
              Cancel
            </button>
            <button type="submit" class="confirm" disabled={naming.trim() === ''}>
              Save
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
