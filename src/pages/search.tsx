/**
 * The search-string builder page: one editable string at the top, the same query laid out as cards below it, and a
 * sheet of everything that can go on one.
 *
 * Every card has to match and any one pill on a card will do, which is the game's own shape — `&` between clauses, `,`
 * within one — so the cards *are* the clauses and the string above them says what they say. `cards.js` holds every
 * tree to that shape, a link or a typed query with brackets in it arriving multiplied out.
 *
 * **The box and the cards are two views of one state.** Arranging and typing reach the same tree, so a keystroke in
 * the box and a press on a pill are two ways of writing the same thing. The box shows the string the game will read
 * when nobody is editing it, and whatever the reader is typing while their caret is in it: focus is the hinge.
 *
 * **The brackets the game has none of are typed here all the same**, because a search is often easier to say that way
 * and `parse.js` reads them either way. So the box keeps the reader's own text across blurs, and only on the way back
 * into an empty box is the composed string seeded: brackets a reader typed come back with them, and the cards still
 * say the same tree below.
 *
 * The catalogue is a modal sheet rather than a column under the cards, because on a phone that column was most of the
 * page and the cards scrolled away while it was in use. A sheet is opened for one card, so each press in it is one
 * more alternative on that card, and nothing a press does needs a group picked out first.
 *
 * Nothing here knows how a clause is written. The page asks `compose` what the query says and draws what it answers.
 */

import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

import { COPY_ICON, DONE_ICON, EYE_ICON, EYE_OFF_ICON, icon } from '../icons.js';
import { copyHint } from '../platform.js';
import { compose, emptyState, fromFragment, names, presetTree, toFragment, type State } from '../search/query.js';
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
  type Favourite,
} from '../search/favourites.js';
import { current } from '../search/optimise.js';
import { read } from '../search/parse.js';
import { replaceQuery } from '../router.js';
import { ticked } from '../ticked.js';
import { stepped, suggestions, written as speciesTerm, type Offer } from '../search/species.js';
import { GROUPS, IDS_BY_TERM, PRESETS, RANGES, RANGES_BY_ID, type Range, wanted } from '../search/terms.js';
import {
  boxText,
  chipTitle,
  marked,
  pickable,
  rangeTitle,
  readBound,
  type Edge,
  type Typed,
} from '../search/controls.js';
import { added, afterPress, asCards, cardsOf, holds, pillsOf } from '../search/cards.js';
import { clausesOf } from '../search/clauses.js';
import { Results } from './search-results.js';
import {
  isGroup,
  leafLabel,
  leafText,
  spanned,
  update,
  type Group,
  type Leaf,
  type Node,
  type Path,
} from '../search/tree.js';

const SAVE_ICON = 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z';

/**
 * The ids of the panels a first-time reader arrives with folded. The string builder at the top does enough on its own
 * for someone who has a search in mind, and the cards and the presets both take the whole viewport on a phone — so the
 * first visit answers "what is this page" with the input rather than with a two-screen scroll past everything the
 * builder also lets them do. A reader who opens either keeps it that way: the next render reads storage, which the
 * press has written.
 */
const DEFAULT_COLLAPSED: readonly string[] = ['query', 'favourites'];

/**
 * What a chip in the sheet wears in each of its two states — the glyph, and the words a screen reader is given instead
 * of the colour. The state is whether the card the sheet was opened for already holds it.
 */
const CHIP = {
  off: { glyph: '+', said: 'not on this card' },
  in: { glyph: '✓', said: 'on this card' },
} as const;

/** A chip in the sheet: what it is called, what it writes and whether the card the sheet was opened for holds it. */
function Chip({
  label,
  title,
  state,
  onPress,
}: {
  label: string;
  title: string;
  state: keyof typeof CHIP;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      class="chip"
      data-state={state}
      title={title}
      aria-label={`${label} — ${CHIP[state].said}`}
      aria-pressed={state === 'in'}
      onClick={onPress}
    >
      <span class="state" aria-hidden="true">
        {CHIP[state].glyph}
      </span>
      <span class="name">{label}</span>
    </button>
  );
}

/**
 * One of the boxes that put a mark in front of what is typed — the `@` move box and the `#` tag box. Anything given as
 * children, the move box's slot dropdown, sits ahead of the field.
 */
function MarkedBox({
  value,
  placeholder,
  label,
  onValue,
  take,
  children,
}: {
  value: string;
  placeholder: string;
  label: string;
  onValue: (value: string) => void;
  take: (text: string) => boolean;
  children?: ComponentChildren;
}) {
  return (
    <div class="marked">
      {children}

      <input
        class="field"
        type="text"
        value={value}
        placeholder={placeholder}
        autocomplete="off"
        spellcheck={false}
        aria-label={label}
        onInput={(event) => onValue(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && take(value)) {
            event.preventDefault();
            onValue('');
          }
        }}
      />

      <button
        type="button"
        onClick={() => {
          if (take(value)) {
            onValue('');
          }
        }}
      >
        Add
      </button>
    </div>
  );
}

/**
 * How long a reader has to stop typing in the box before what is there is laid out, in milliseconds. Long enough to
 * sit between the keys of a word, short enough that a pause to look at the cards finds them up to date.
 */
const IDLE = 800;

/**
 * The move slots the game numbers, and what each of them is. A bare `@` asks about every slot at once, which is the
 * common case and so where a fresh search starts.
 *
 * Slot 4 is the extra charged move a Mega can hold, and it is the one that takes a move *name* and nothing else: the
 * community phrase list has `@4{criteria}` not working with a type, with `special` or with `weather`, which is a
 * search a reader can write here and the game will not answer. Said in the help rather than by withholding the option,
 * the slot itself working perfectly well for the move names it is mostly wanted for.
 */
const SLOTS: readonly { value: string; label: string }[] = [
  { value: '', label: 'Any slot' },
  { value: '1', label: 'Fast move' },
  { value: '2', label: 'First charged' },
  { value: '3', label: 'Second charged' },
  { value: '4', label: 'Mega extra move' },
];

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
 * The state a link describes, laid out as cards.
 *
 * A tree spreading past what a card layout takes — the one shape a hand-made link can arrive in, the top input's
 * parser refusing to send one — is kept as it stands rather than lost to `cardsOf`'s empty-tree fallback, so the
 * output card's error says why the cards are empty and the fragment stays in the address bar rather than being
 * written back out as an empty query. `importTyped` likewise refuses to swap an over-cap tree for empty cards, though
 * it keeps the cards it had rather than the tree.
 */
function arrived(fragment: string): State {
  const state = fromFragment(fragment);
  const laid = asCards(state.tree);

  return laid === null ? state : { ...state, tree: laid };
}

export default function SearchPage({ query: fragment }: { query: string }) {
  const [state, setState] = useState<State>(() => arrived(fragment));

  /**
   * The card the sheet is open for, by its index among the cards: one past the last for *Add a filter*, which starts a
   * card with its first press. Null while the sheet is shut.
   */
  const [adding, setAdding] = useState<number | null>(null);

  /** What is typed into the sheet's box: a name to add, and what narrows the chips beneath it. */
  const [typing, setTyping] = useState('');

  /** The two operator searches being typed, and the slot the `@` one asks about. A slot sticks; the text does not. */
  const [marking, setMarking] = useState('');
  const [slot, setSlot] = useState('');
  const [tagging, setTagging] = useState('');

  /** The span pill's box being typed in, if any — `boxText` above says why that is worth a piece of state. */
  const [typedBound, setTypedBound] = useState<Typed | null>(null);

  /**
   * The reader's own text in the top input: what they are typing while their caret is in the box, or what they typed
   * last and want kept for next time where that is a different thing from what the game sees. Why a piece of state is
   * worth it: the input shows `query` when nobody is editing, which is the string with any brackets rewritten out, and
   * `raw` when the reader is. Kept across blurs so the brackets a reader typed come back with them — a card edit,
   * `arrange` or a fragment load is the only thing that wipes it, since the typed form no longer describes the tree.
   */
  const [raw, setRaw] = useState('');

  /** Whether the top input currently has the focus. Drives which of `raw` or `query` the box shows. */
  const [rawFocused, setRawFocused] = useState(false);

  /** Why the text in the box cannot be read as a query. Null while it reads cleanly. */
  const [rawError, setRawError] = useState<string | null>(null);

  /**
   * The name being typed for the next favourite, and whether the last write of the list was refused. The list itself is
   * not state: it is read from storage on every render and every write, as `release-store.ts` reads its version, so an
   * import from Settings is what the next save builds on rather than something a copy held here would overwrite. The
   * hidden presets are read the same way. `redraw` is for a removal or a hide, which change nothing else a render
   * reads.
   */
  const [naming, setNaming] = useState('');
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

  /**
   * Counted over the presets rather than the stored ids, as the Events page counts its dismissed events: an id whose
   * preset has since been dropped is nothing the toggle could show again.
   */
  const hiddenCount = PRESETS.filter(({ id }) => hidden.includes(id)).length;

  /** Whether the hidden presets are drawn, dimmed, to be shown again. Not stored, as `rawFocused` is not. */
  const [showHidden, setShowHidden] = useState(false);

  const [offered, setOffered] = useState<readonly Offer[]>([]);
  const [active, setActive] = useState(-1);
  const [copyLabel, setCopyLabel] = useState('Copy');

  const textRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const namingRef = useRef<HTMLDialogElement>(null);
  const sheetRef = useRef<HTMLDialogElement>(null);

  /** The pause `IDLE` is waiting out in the top input, if one is running. */
  const idleRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * The hidden element *Copy*'s clipboard fallback selects from, which is a `<code>` that always holds `query`
   * whatever the input is showing. Focusing the input would have fired `onFocus`, swapped `raw` in under the selection
   * and handed the reader the wrong text to Ctrl+C — the input stays as it was, and the selection goes on a node that
   * is not it.
   */
  const copyRef = useRef<HTMLElement>(null);

  const { query, unshortened, rewrites, lossy, error, exportOnly, mishandled } = current(state);
  const root = cardsOf(state.tree);

  /**
   * The fragment this state would be linked as, which is both what goes in the address bar and when to put it there.
   */
  const mine = toFragment(state);

  /**
   * The arrangement as a favourite carries it, which is the link without the Compact toggle: that is how this reader
   * likes their strings rather than part of what they searched for, so loading a favourite leaves it as it is, the way
   * a preset does.
   */
  const keeping = toFragment({ ...state, optimise: false });

  /**
   * A link pasted into the address bar of a page already open changes the fragment without reloading, and the shell
   * hands the new query down as a prop. Reading it again here is what stops the cards describing the previous visit.
   */
  useEffect(() => {
    setState(arrived(fragment));
    resetBoxes();
  }, [fragment]);

  /**
   * Written whenever it changes, which is what keeps the link and the cards from disagreeing about what has been
   * arranged. Keyed on the fragment rather than running after every render, which matters on the way *in*: a link
   * arriving sets the state from an effect, so the render it arrives on still holds the previous visit's.
   */
  useEffect(() => {
    replaceQuery('search', mine);
  }, [mine]);

  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function closeSuggestions() {
    setOffered([]);
    setActive(-1);
  }

  /** The sheet's box emptied, and the suggestions under it closed. */
  function clearName() {
    setTyping('');
    closeSuggestions();
  }

  /**
   * Every text box on the page emptied, and the pause before the top input is read called off. A new box is emptied
   * here too, or a pasted link and Clear would each leave it holding what it held before.
   */
  function resetBoxes() {
    clearName();
    setMarking('');
    setTagging('');
    setTypedBound(null);
    setRaw('');
    setRawError(null);
    settle();
  }

  /**
   * A whole arrangement put on the cards in place of the one there, which is what a preset, a favourite and a pasted
   * link each are, laid out as cards on the way in. A span box being typed in names a path in the tree being replaced,
   * and `raw` is wiped because the reader's typed form no longer describes this tree. The refusal under the box goes
   * too — it was about text that no longer sits there.
   */
  function arrange(tree: Node) {
    setState((was) => ({ ...was, tree: cardsOf(tree) }));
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
   * Showing the hidden presets ends with the last of them shown again, as the toggle is taken away. Left on, it would
   * draw the next preset hidden dimmed in place, a press that seemed to do nothing.
   */
  function toggleHidden(id: string) {
    const left = toggled(loadHidden(), id);

    if (written(storeHidden(left)) && !PRESETS.some((preset) => left.includes(preset.id))) {
      setShowHidden(false);
    }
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

  function written(stored: boolean) {
    setUnsaved(!stored);
    redraw((count) => count + 1);

    return stored;
  }

  /**
   * The cards with one edit made to them. Every change to the arrangement comes through here, and through `cardsOf` on
   * the way out, so a card a removal has left with one pill or none is tidied whichever edit it was. `raw` is wiped
   * with every card edit, since a card press puts the focus on the card and off the top input — the reader is no
   * longer the one driving it, and the typed form they left behind would be stale on the way back in. The refusal
   * under the box goes too, for the same reason.
   */
  const edit = (change: (tree: Group) => Node) => {
    setState((was) => ({ ...was, tree: cardsOf(change(cardsOf(was.tree))) }));
    setRaw('');
    setRawError(null);
  };

  /** A term from the catalogue, as the pill it will become. */
  const termLeaf = (id: string): Leaf => ({ kind: 'term', id, negated: false });

  /** A numeric range from the catalogue, as the pill it will become: its own two boxes, neither filled in yet. */
  const rangeLeaf = (id: string): Leaf => ({ kind: 'range', id, from: null, to: null, negated: false });

  /**
   * The sheet opened for a card, or for a new one past the last. The box starts empty so the whole catalogue shows, and
   * nothing in the sheet is given the focus: the dialog's own first button takes it, which keeps a phone's keyboard
   * from covering the chips most readers came for.
   */
  function openSheet(at: number) {
    setAdding(at);
    clearName();
    sheetRef.current?.showModal();
  }

  /** One press of a chip in the sheet, which adds it to the card being filled or takes it back off. */
  function pressChip(leaf: Leaf) {
    if (adding !== null) {
      const { tree, at } = afterPress(root, adding, leaf);

      edit(() => tree);
      setAdding(at);
    }
  }

  /** What a chip in the sheet wears, read off the card being filled. */
  const chipState = (leaf: Leaf) => (adding !== null && holds(root, adding, leaf) ? 'in' : 'off');

  /**
   * Back to the blank page, which is every box on it rather than the cards alone: a typed query left behind would sit
   * full above an output box saying nothing was arranged, and the three text boxes are emptied for the same reason.
   *
   * The move slot is not, and nor is the Compact toggle above it. Both are settings for whatever the reader does next
   * rather than leftovers of what they did last, and both say on screen which way they are set — where a box holds
   * text that has already gone into a pill, and so says nothing true once the cards are gone.
   */
  function clear() {
    setState((was) => ({ ...emptyState(), optimise: was.optimise }));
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
    setUnsaved(false);
    namingRef.current?.showModal();
  }

  /** The cards saved as a favourite under the name typed, the dialog staying open on a refusal to say so. */
  function saveFavourite(event: Event) {
    event.preventDefault();

    if (changeFavourites((list) => withFavourite(list, { label: naming.trim(), fragment: keeping }))) {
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
   * A typed query put on the cards in place of whatever was there, once the reader stops typing or leaves the box.
   * Replacing rather than merging, because a reader writing a whole search means that search. `replaceQuery` is
   * `replaceState` (`router.js`), so the link in the address bar follows along and the browser's Back button leaves the
   * page rather than stepping back through every query.
   *
   * **Not on every keystroke**, because nearly every keystroke is a query half written: `(pika` is a refusal, and so is
   * `shiny&` on its way to `shiny&lucky`. Said as each key landed, the refusal was under the box from the first
   * character a reader typed, telling them off for a query they had not finished. So the box waits for a pause or a
   * blur before it reads anything, and a keystroke takes the last refusal away.
   *
   * **A query that does not read leaves the cards as they were**, the refusal said under the box and the cards going on
   * showing the last query that read. An emptied box clears the cards, since that is the only way the box has to say
   * it wants nothing.
   *
   * Not through `arrange`, which would wipe `raw` — the reader is the one driving the tree, so their typed form stays
   * as it is and the next focus shows it again. Card edits still wipe it, through `edit`.
   */
  function importTyped(text: string) {
    if (text.trim() === '') {
      setRawError(null);
      setState((was) => ({ ...was, tree: emptyState().tree }));
      setTypedBound(null);

      return;
    }

    const { tree, error: readError } = read(text);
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

  // A pause outliving the page would lay a query out on cards nobody is looking at.
  useEffect(() => settle, []);

  /**
   * One name finished with, which becomes a pill on the card being filled. A nickname works as well as a species, and
   * several pasted at once are that many alternatives on the one card — `pikachu, eevee` is either of the two, where
   * the two required at once would match nothing.
   *
   * Through `added` rather than `toggled`: the same name twice is one pill's worth of search, and `Enter` is easy to
   * press twice without meaning to take the name off again.
   *
   * A word that names a catalogue chip is the chip the game would have read it as, so `dark` lands as the Dark-type
   * pill rather than a name pill matching species whose name starts with `dark`, and `!dark` as the Dark type ruled
   * out. `IDS_BY_TERM`'s doc comment states the rule: the game tells no chip from the same word typed, and
   * `parse.ts`'s `pill` reads a typed query the same way. Anything else is a plain name pill with the reader's
   * text untouched.
   */
  function takeName(text: string) {
    for (const name of names(text)) {
      if (adding !== null) {
        edit((tree) => added(tree, adding, namePill(name)));
      }
    }

    clearName();
  }

  function namePill(name: string): Leaf {
    const negated = name.startsWith('!');
    const bare = (negated ? name.slice(1) : name).trim();
    const id = IDS_BY_TERM.get(bare.toLowerCase());

    return id === undefined ? { kind: 'name', text: name, negated: false } : { kind: 'term', id, negated };
  }

  /**
   * One operator search finished with, as pills on the card being filled. Answers whether it committed anything, so
   * the caller empties its own box and only then.
   *
   * `marked` above is the whole of what the text becomes; this is the part that needs the cards. Through `added` for
   * the reason `takeName` is.
   */
  function takeMarked(mark: string, text: string) {
    const parts = adding === null ? [] : marked(mark, text);

    for (const part of parts) {
      if (adding !== null) {
        edit((tree) => added(tree, adding, { kind: 'name', text: part, negated: false }));
      }
    }

    return parts.length > 0;
  }

  function onNameKeyDown(event: KeyboardEvent) {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;

    if (step !== 0) {
      event.preventDefault();

      if (offered.length === 0) {
        setOffered(suggestions(typing));
        setActive(-1);
        return;
      }

      // Move the active row by `step`, which `stepped` wraps through what was typed.
      setActive(stepped(active, step, offered.length));
      return;
    }

    if (event.key === 'Enter') {
      const offer = offered[active];
      const name = offer ? speciesTerm(offer) : typing.trim();

      if (name) {
        event.preventDefault();
        takeName(name);
      }

      return;
    }

    if (event.key === 'Escape' && offered.length > 0) {
      event.preventDefault();
      closeSuggestions();
    }
  }

  /**
   * One end of a span pill, which is a dropdown of names where the range has them and a box to type a number into
   * where it does not. The box shows the reader's own text while their caret is in it, and the bound once it has
   * left, which `boxText` above gives the reason for; a dropdown has neither, and says why below.
   *
   * The box's greyed-out limit is its own `min` or `max` rather than a second spelling of one. It is a limit the
   * input enforces and no longer a bound an empty box composes to, so a placeholder transcribed separately would be
   * free to advertise one the input refuses and nothing would fail.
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
   * Called rather than rendered as `<Pill />`, as is the card below it. A component declared inside this one is a new
   * component *type* on every render, so Preact would unmount and remount every card each time, and a span box would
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
   * One card: its pills, any one of which will do, the press that adds another, and the one that takes the card off.
   * A pill's path is the card's own where the card is that one pill, and a level deeper where it is an `any` of them.
   */
  function renderCard(card: Node, at: number) {
    const pills = pillsOf(card);

    return (
      <li key={at} class="card">
        <header class="card-head">
          <span>{pills.length > 1 ? 'Any of' : 'Match'}</span>
          <button
            type="button"
            class="drop"
            aria-label="Remove this card"
            onClick={() => edit((tree) => update(tree, [at], () => null))}
          >
            ✕
          </button>
        </header>

        <div class="parts">
          {pills.map((leaf, index) => renderPill(leaf, isGroup(card) ? [at, index] : [at]))}

          <button type="button" class="or" aria-label="Add an alternative to this card" onClick={() => openSheet(at)}>
            + or
          </button>
        </div>
      </li>
    );
  }

  /** The catalogue as the sheet shows it: the entries matching what its box holds, in the categories with any. */
  const shelves = GROUPS.map((category) => ({
    ...category,
    terms: category.terms.filter((term) => wanted(typing, term)),
  })).filter((category) => category.terms.length > 0);
  const ranges = RANGES.filter((range) => wanted(typing, { label: range.label, term: spanned(range, '') }));

  return (
    <>
      <header class="page">
        <h1 class="sr">Search Strings</h1>
        <p class="sub">
          Build a search string for Pokémon GO's storage screen. Type into the box at the top, or press filters on the
          cards below. Open your PGSharp export with 📱 in the top bar to see which of your Pokémon match.
        </p>
      </header>

      <main class="builder">
        <section class="output" aria-label="The search string">
          <div class="string">
            {/*
             * The input the reader edits and the string Copy writes, in one box. Focus is the hinge: `raw` while the
             * caret is in it, `query` while it is not. The two differ when brackets are typed — `(a&b),c` in the box,
             * `a&b,c` on the clipboard — and `raw` is preserved so a reader going back into the box sees their
             * brackets again.
             */}
            <input
              id="query"
              type="text"
              value={rawFocused ? raw : query}
              placeholder="Nothing yet"
              autocomplete="off"
              spellcheck={false}
              aria-label="Search string"
              aria-invalid={rawError !== null}
              aria-describedby="syntaxHelp"
              onFocus={() => {
                setRawFocused(true);

                // Seeded from the arrangement spelled out only on the way into an empty box, so brackets a reader
                // typed last time come back with them. *Compact*'s rewrites are deliberately left out — seeding from
                // `query` with it on would hand `charmander` → `4` back to the next parse and replace the pill. A card
                // edit or preset load wipes `raw` elsewhere, which is what puts the composed string into the box on
                // the way back in.
                if (raw === '') {
                  setRaw(unshortened);
                }
              }}
              onInput={(event) => {
                const { value } = event.currentTarget;

                setRaw(value);
                setRawError(null);
                settle();
                idleRef.current = setTimeout(() => {
                  idleRef.current = null;
                  importTyped(value);
                }, IDLE);
              }}
              onBlur={() => {
                // Only where a pause is still running: a blur after it has fired has nothing new to read.
                if (idleRef.current !== null) {
                  settle();
                  importTyped(raw);
                }

                setRawFocused(false);
              }}
            />
            {/*
             * The string under a screen reader, read out when it changes. Silent while the reader is typing — a live
             * region on `raw` would read every keystroke back — and silent during a refusal, where the refusal line
             * below carries the news. `<code>` hidden from the viewport under `.sr`, there being nothing visible for
             * sighted readers that the input does not already show.
             */}
            <code class="sr" aria-live="polite">
              {!rawFocused && rawError === null ? query : ''}
            </code>
            {/*
             * The node *Copy*'s clipboard fallback selects from, hidden. Holds `query` whatever the input is showing,
             * so the reader is told to press Ctrl+C over the string the game reads rather than over the raw brackets
             * or the shortened rewrite. `aria-hidden` stops the screen reader naming it a second time — the live
             * region above says it already.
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
                disabled={!query || error !== null || exportOnly.length > 0}
                onClick={copy}
              >
                {copyLabel === 'Copy' ? icon(COPY_ICON) : copyLabel === 'Copied' ? icon(DONE_ICON) : copyLabel}
              </button>

              <button
                type="button"
                class="save"
                aria-label="Save"
                title="Save this search as a favourite"
                disabled={keeping === '' || error !== null}
                onClick={openNaming}
              >
                {icon(SAVE_ICON)}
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
           * One refusal line for both the parse of the typed text and the compose of the cards — either blocks the
           * string. `role="alert"` makes a screen reader say it when it appears, which is what the aria-live region
           * above keeps quiet for: the refusal is more useful than a composed string that no longer composes.
           */}
          <p class="broken" role="alert" hidden={error === null && rawError === null}>
            {ticked(rawError ?? error ?? '')}
          </p>

          {/*
           * An export-only note where a `costume(…)` atom or a `field OP value` compare is on the cards. Not an
           * alarm — the search still runs on the PGSharp export and the composed string still sits in the box so the
           * reader can see their arrangement. The Copy button is off because Pokémon GO's search box has nothing to
           * put the pill in; Save stays on because the search is still worth keeping. `exportOnly` entries arrive
           * display-ready (`costume(…)`, `individualAttack > 12`, `sum(…) > 90`), so this only backtick-wraps them.
           */}
          <p class="help" hidden={exportOnly.length === 0}>
            {ticked(
              `This search uses ${exportOnly.map((marker) => `\`${marker}\``).join(' and ')}, which ` +
                `${exportOnly.length === 1 ? 'only works' : 'only work'} on your PGSharp export, so it can't be ` +
                'copied into Pokémon GO. You can still save it.',
            )}
          </p>

          <p class="help" id="syntaxHelp">
            You can use brackets, which the game can't take. When you stop typing, the search is rewritten as the cards
            below.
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
                {' A dex number matches only the species, where the name would also match nicknames.'}
              </span>
            )}
            {lossy.widened && (
              <span class="lossy">{' A shortened name also matches nicknames that start with it.'}</span>
            )}
          </p>
        </section>

        <section class="panel" aria-labelledby="cardsLabel">
          {/*
           * The heading is the fold control, so the whole row is a click target rather than a small caret beside the
           * label. The button sits inside the `<h2>` as the Events page's group buttons do: the label stays a heading
           * to navigate by, and the button it holds says which way a press goes through `aria-expanded`.
           */}
          <h2 class="label" id="cardsLabel">
            <button
              type="button"
              class="fold"
              aria-controls="cardsBody"
              aria-expanded={!collapsed.includes('query')}
              onClick={() => toggleCollapsed('query')}
            >
              Query
            </button>
          </h2>

          <div id="cardsBody" hidden={collapsed.includes('query')}>
            {root.parts.length > 0 && (
              <ol class="cards" aria-label="Cards, all of which must match">
                {root.parts.map(renderCard)}
              </ol>
            )}

            <button type="button" class="add-card" onClick={() => openSheet(root.parts.length)}>
              + Add a filter
            </button>

            <p class="help">A Pokémon has to match every card, but only one pill on each.</p>
          </div>
        </section>

        <section class="panel" aria-labelledby="presetsLabel">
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
                favourites,
              ).map((entry) => {
                if ('preset' in entry) {
                  const { preset } = entry;

                  // A preset is the site's rather than the reader's, so it is hidden rather than removed: its button is
                  // an eye, open while the preset is shown and struck through while it is hidden, where a favourite's
                  // is a ✕.
                  const action = hidden.includes(preset.id) ? 'Unhide' : 'Hide';

                  return (
                    <span key={`preset:${preset.id}`} class={action === 'Hide' ? 'saved' : 'saved hidden'}>
                      <button type="button" onClick={() => arrange(presetTree(preset))}>
                        <span>{preset.label}</span>
                        <span class="note">{preset.note}</span>
                      </button>
                      <button
                        type="button"
                        class="drop"
                        title={action}
                        aria-label={`${action} ${preset.label}`}
                        onClick={() => toggleHidden(preset.id)}
                      >
                        {icon(action === 'Hide' ? EYE_ICON : EYE_OFF_ICON)}
                      </button>
                    </span>
                  );
                }

                // A saved search notes the string it composes, which is the one thing about it a name cannot say.
                const { label, fragment: saved } = entry.favourite;
                const { tree } = fromFragment(saved);

                return (
                  <span key={`saved:${label}`} class="saved">
                    <button type="button" onClick={() => arrange(tree)}>
                      <span>{label}</span>
                      <code class="note">{compose({ tree, optimise: false }).query}</code>
                    </button>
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

            <p class="help">
              Save a search with the button beside Copy. Favourites are kept in this browser and included in a backup
              from Settings.
            </p>
          </div>
        </section>

        <Results tree={state.tree} folded={collapsed.includes('results')} onFold={() => toggleCollapsed('results')} />
      </main>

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

      {/*
       * The catalogue, opened for one card. A modal <dialog> as the naming one is, for the focus trap and Escape; on a
       * phone it rises from the foot of the screen, where the thumb that opened it already is.
       */}
      <dialog
        ref={sheetRef}
        class="sheet"
        aria-labelledby="sheetLabel"
        onClose={() => {
          setAdding(null);
          clearName();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            sheetRef.current?.close();
          }
        }}
      >
        <header class="sheet-head">
          <h2 id="sheetLabel">
            {adding !== null && adding < root.parts.length ? 'Add an alternative' : 'Add a filter'}
          </h2>
          <button type="button" class="confirm" onClick={() => sheetRef.current?.close()}>
            Done
          </button>
        </header>

        <div class="sheet-body">
          <section class="panel" aria-labelledby="nameLabel">
            <h2 class="label" id="nameLabel">
              Find a filter, or type a name
            </h2>

            <div class="combobox">
              <input
                ref={textRef}
                class="field"
                id="text"
                type="text"
                value={typing}
                placeholder="pikachu"
                autocomplete="off"
                spellcheck={false}
                role="combobox"
                aria-expanded={offered.length > 0}
                aria-controls="suggestions"
                aria-autocomplete="list"
                aria-activedescendant={offered[active] ? `suggestion-${active}` : undefined}
                aria-label="Find a filter, or type a name"
                onInput={(event) => {
                  const parts = event.currentTarget.value.split(',');
                  const left = parts.pop() ?? '';

                  // A comma is what separates names, so typing or pasting one commits the name in front of it —
                  // which is also how a pasted `pikachu, eevee, snorlax` arrives as three pills rather than one.
                  if (parts.length > 0) {
                    takeName(parts.join(','));
                  }

                  setTyping(left);
                  setOffered(suggestions(left));
                  setActive(-1);
                }}
                onKeyDown={onNameKeyDown}
                onBlur={closeSuggestions}
              />

              {/* [html-validate-disable-next prefer-native-element -- a select cannot be a combobox's popup] */}
              <ul
                ref={listRef}
                class="suggestions"
                id="suggestions"
                role="listbox"
                aria-label="Matching species"
                hidden={offered.length === 0}
              >
                {offered.map((offer, index) => (
                  <li
                    key={speciesTerm(offer)}
                    id={`suggestion-${index}`}
                    role="option"
                    aria-selected={index === active}

                    // mousedown rather than click: a click arrives after the blur that closes the list, by which point
                    // there is no row left to have been clicked.
                    onMouseDown={(event) => {
                      event.preventDefault();
                      takeName(speciesTerm(offer));
                    }}
                  >
                    {offer.name}
                    {offer.family && <span class="family"> (family)</span>}
                  </li>
                ))}
              </ul>
            </div>

            <p class="help">
              Typing filters the chips below, and <kbd>Enter</kbd> adds what you typed as a name. Partial names match,
              so <code>char</code> finds Charmander and Charizard. After two letters, matching species appear: pick one
              with <kbd>↓</kbd> and <kbd>Enter</kbd>. <em>Charmander (family)</em> writes <code>+charmander</code>,
              which also matches the rest of its evolution line.
            </p>
          </section>

          <div class="groups">
            {shelves.map((category) => (
              <section key={category.id} class="group" style={{ '--hue': String(category.hue) }}>
                <h2 class="label">{category.label}</h2>
                <div class="chips">
                  {category.terms.map((term) => {
                    const chip = chipState(termLeaf(term.id));

                    return (
                      <Chip
                        key={term.id}
                        label={term.label}
                        title={chipTitle(term.term)}
                        state={chip}
                        onPress={() => pressChip(termLeaf(term.id))}
                      />
                    );
                  })}
                </div>
                {category.help && <p class="help">{ticked(category.help)}</p>}
              </section>
            ))}
          </div>
          <section class="panel" aria-labelledby="rangesLabel" hidden={ranges.length === 0}>
            <h2 class="label" id="rangesLabel">
              Ranges
            </h2>
            <div class="chips">
              {ranges.map((range) => {
                const chip = chipState(rangeLeaf(range.id));

                return (
                  <Chip
                    key={range.id}
                    label={range.label}
                    title={rangeTitle(range)}
                    state={chip}
                    onPress={() => pressChip(rangeLeaf(range.id))}
                  />
                );
              })}
            </div>
            {/* Laid out by hand: Prettier leaves a trailing `{' '}` out of the width it fills to, and so sets a line
                past 120. */}
            {/* prettier-ignore */}
            <p class="help">
              Leave an end empty, or on <em>Any level</em>, to leave that side open. IVs count in the appraisal's
              bars: <code>0</code> is an IV of 0, <code>1</code> is 1–5, <code>2</code> is 6–10, <code>3</code> is 11–14
              and <code>4</code> is 15, so <code>4</code> to <code>4</code> is a perfect IV.
            </p>
          </section>

          {/*
           * The `@` search, which is one box because the game's own priority is what sorts out what goes in it: a type
           * is read before a move of the same name, and `special` and `weather` before either. So a reader types a
           * move, a type or one of those two words, picks the slot, and the game resolves which they meant — where a
           * box per kind would have been four boxes writing one string.
           *
           * The chips cover the slotless forms a catalogue can hold — the eighteen `@{type}` and the two keywords —
           * and this is for the move names it cannot and for every slot of all of them.
           */}
          <section class="panel" aria-labelledby="moveLabel">
            <h2 class="label" id="moveLabel">
              Move or move criteria
            </h2>

            <MarkedBox
              value={marking}
              placeholder="hydro pump"
              label="Move name, type, special or weather"
              onValue={setMarking}
              take={(text) => takeMarked(`@${slot}`, text)}
            >
              <select
                aria-label="Which move slot"
                value={slot}
                onChange={(event) => setSlot(event.currentTarget.value)}
              >
                {SLOTS.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </MarkedBox>

            {/* Laid out by hand, for the reason the Ranges help above gives. */}
            {/* prettier-ignore */}
            <p class="help">
              A move name, a type, <code>special</code> or <code>weather</code>, in the slot you pick:{' '}
              <em>Second charged</em> and <code>crunch</code> write <code>@3crunch</code>. The <code>@</code> and slot
              come from the dropdown, replacing any you paste. Separate several with commas. The game completes move
              names, so <code>@hydro</code> finds Hydro Pump and Hydro Cannon. Three catches: a type wins over a move of
              the same name, so search <code>@psychi</code> for the move Psychic; <em>Mega extra move</em> takes only
              move names; and a move starting with <code>count</code>, <code>dynamax</code> or{' '}
              <code>gigantamax</code> cannot be searched, because the game reads it as that filter.
            </p>
          </section>

          <section class="panel" aria-labelledby="tagLabel">
            <h2 class="label" id="tagLabel">
              Tag
            </h2>

            <MarkedBox
              value={tagging}
              placeholder="keepers"
              label="Tag name"
              onValue={setTagging}
              take={(text) => takeMarked('#', text)}
            />

            <p class="help">
              A tag by its name, which the game completes too. The <code>#</code> is added for you. For any tag at all,
              use the <em>Tagged</em> chip.
            </p>
          </section>

          <p class="help" hidden={shelves.length > 0 || ranges.length > 0}>
            No filter matches. Press <kbd>Enter</kbd> to add it as a name.
          </p>
        </div>
      </dialog>
    </>
  );
}
