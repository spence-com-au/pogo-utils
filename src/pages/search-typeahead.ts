/**
 * The Search page's box as text: what the reader types, what it is offered at the caret, and when it is read.
 *
 * The page holds the pills; this holds the other form of the box. While the reader types it keeps their own text
 * (`raw`), offers the word at the caret what it could become (`complete.js`) and reads the text back into the tree once
 * they pause or leave. Nothing here draws: the page draws the box from what this hands back.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import type { GameData } from '../core/game-master.mts';
import { isComposingKey } from '../dom.js';
import { clausesOf } from '../search/clauses.js';
import {
  awaiting,
  browse,
  finished,
  footerHelp,
  hint,
  inKind,
  joined,
  joinerAt,
  joinerFor,
  joinerPast,
  keptBy,
  numberAfter,
  offers,
  possible,
  readBox,
  restOf,
  speltOut,
  startsClause,
  stepped,
  steppedOver,
  stillWaits,
  tabbed,
  taken,
  waitingAfter,
  whyChanged,
  whyLeftOut,
  wordAt,
  type Completion,
  type Owned,
  type Waiting,
  type Word,
} from '../search/complete.js';
import { expanded, type Lookup, type Views } from '../search/filters.js';
import { asLayout, laidOut, layoutOf } from '../search/layout.js';
import { emptyState } from '../search/query.js';
import type { Judge } from '../search/stand-in.js';
import type { Node } from '../search/tree.js';
import { tailOf, writeTail, type View } from '../search/view.js';
import type { Row } from '../tools/inventory/snapshot.mts';

/**
 * How long a reader has to stop typing in the box before what is there is read, in milliseconds. Long enough to sit
 * between the keys of a word, short enough that a pause to look at the results finds them up to date.
 */
const IDLE = 800;

/** What the space under the box says once a row is taken: how to go on to another term. */
const NEXT = 'Type another term to add it, or `,` to match either.';

/** What it says where no `&` is waiting to go in by itself, as in the middle of a search. */
const NEXT_JOINED = 'Type `&` to add another term, or `,` to match either.';

/** What it says once a field to group by is taken, in a view tail. */
const NEXT_FIELD = 'Type `,` to group by something else as well.';

/** What it says once an order to sort by is taken, in a view tail. */
const NEXT_KEY = 'Type `,` to sort by something else as well.';

/** What the box offers names from, and what it is told about the page it sits in. */
export interface TypeaheadInputs {
  /** Whether the box is being typed in, which is the text field rather than the pills. */
  editing: boolean;
  setEditing: (editing: boolean) => void;

  /**
   * The tree a typed query reads as, put in place of the one there, the view its text says and a sentence on each
   * phrase left out of it (`whyLeftOut`) and each number changed (`whyChanged`).
   */
  setTree: (tree: Node, view: View, changes: readonly string[]) => void;

  /** The view the text of a refused query says, its search leaving the tree as it is. */
  setView: (view: View) => void;

  /** The grouping and the sort, which the box's text ends with while it is typed in (`writeTail`). */
  view: View;

  /** The digits being typed in a span's box, which a read of the text leaves behind. */
  dropTyped: () => void;

  /** What each filter's name holds. */
  known: Lookup;

  /** The grouping and the order each filter's name has, which a search naming it lays its results out in. */
  views: Views;

  /** Each filter's name a search can hold: what the box offers inside the brackets of `filter(…)`. */
  named: readonly string[];

  /** The arrangement spelled out, which the box starts from where the reader has no text of their own. */
  unshortened: string;

  /** The export's Pokémon, the game data and the judge over them, and the names the box offers from them. */
  rows: readonly Row[] | null;
  data: GameData | null;
  judge: Judge | null;
  owned: Owned;
}

/**
 * How long after a press on one of the buttons round the box, a filter or a ✕ another may be meant for the same one, in
 * milliseconds. #2179 saw the second tap of a pair go astray with up to 400 ms between the two, which this clears.
 */
export const AGAIN = 500;

/** Whether `target` is in one of the buttons round the box, which a change to its height moves. */
export const roundBox = (target: EventTarget | null) =>
  target instanceof Element && target.closest('.output :is(button, label, summary)') !== null;

/** Whether `target` is in a result card, which a new search can take off the page. */
const onCard = (target: EventTarget | null) => target instanceof Element && target.closest('.mons') !== null;

/** Whether `target` is the Group button or one of the sort's, which a new search can move. */
const onArrange = (target: EventTarget | null) => target instanceof Element && target.closest('.arrange') !== null;

/**
 * Watches `page` for presses, and hands back whether one is `held`, by the last pointer event, and `afterPress`, which
 * makes a change to the layout once the press behind it, if there is one, has clicked, and no other is likely to follow
 * it.
 *
 * A press moves the focus as it goes down, so the box is left before the button pressed gets its click. Pills taller
 * than the line of text they take the place of would move the button out from under the press, and the click would miss
 * it. The second of two quick taps would miss it too, and land on a pill that came up in its place, so after a press on
 * a target `moves` picks out, the change waits until `AGAIN` has gone by without one. `clicked` is called ahead of it,
 * as soon as the first press has clicked, and `clicking` as that press clicks, ahead of the button it is on, or just
 * before `clicked` where there was no click.
 *
 * A mouse moves the focus in the same task as its `pointerdown`, and clicks once it is let go: at the first pointer
 * event with no button down, since a drag or a menu can take the `pointerup` for itself. A finger moves the focus after
 * it has lifted and clicks in that same task, so there the next task is late enough, as it is for the keyboard.
 */
export function watchPresses(page: EventTarget, signal: AbortSignal, moves: (target: EventTarget | null) => boolean) {
  /** Whether a press went down in this task, and whether one is down now, by the last pointer event. */
  let pressed = false;
  let down = false;

  /** When the last press on a button the change would move is old enough for another not to be following it. */
  let until = 0;

  const follow = (event: Event) => {
    down = event.type === 'pointerdown' || (event as PointerEvent).buttons > 0;

    if (event.type !== 'pointermove' && moves(event.target)) {
      until = Date.now() + AGAIN;
    }
  };

  const lift = () => {
    pressed = false;
  };

  const press = () => {
    pressed = true;
    setTimeout(lift);
  };

  page.addEventListener('pointerdown', press, { capture: true, signal });
  page.addEventListener('pointerup', lift, { capture: true, signal });

  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'pointermove']) {
    page.addEventListener(type, follow, { capture: true, signal });
  }

  /** Calls `then` in the task after the press that is down has been let go, by when it has clicked. */
  const onceLetGo = (then: () => void) => {
    const waiting = new AbortController();

    const letGo = (event: Event) => {
      if ((event as PointerEvent).buttons === 0) {
        waiting.abort();
        setTimeout(then);
      }
    };

    for (const type of ['pointerup', 'pointercancel', 'pointermove']) {
      page.addEventListener(type, letGo, { capture: true, signal: AbortSignal.any([signal, waiting.signal]) });
    }
  };

  const afterPress = (change: () => void, clicked = () => {}, clicking = () => {}) => {
    const begun = new AbortController();

    const begin = () => {
      begun.abort();
      clicking();
    };

    page.addEventListener('click', begin, { capture: true, signal: AbortSignal.any([signal, begun.signal]) });

    const settle = () => {
      const left = until - Date.now();

      if (signal.aborted) {
        return;
      }

      if (left > 0) {
        // A press begun during the wait, wherever it is, is not to have the page move under it either.
        setTimeout(() => (down ? onceLetGo(settle) : settle()), left);
      } else {
        change();
      }
    };

    const click = () => {
      if (!begun.signal.aborted) {
        begin();
      }

      clicked();
      settle();
    };

    if (pressed) {
      onceLetGo(click);
    } else {
      setTimeout(click);
    }
  };

  return { held: () => down, afterPress };
}

export function useTypeahead({
  editing,
  setEditing,
  setTree,
  setView,
  view,
  dropTyped,
  known,
  views,
  named,
  unshortened,
  rows,
  data,
  judge,
  owned,
}: TypeaheadInputs) {
  /**
   * The reader's own text in the box: what they are typing, or what they typed last and want kept for next time where
   * that is a different thing from what the game sees. Why a piece of state is worth it: the composed string has any
   * brackets rewritten out, and this keeps them, so the next time the box is typed in it shows them again. A pill
   * edit, `arrange` or a fragment load is the only thing that replaces it, since the typed form no longer describes the
   * tree: `arrange` with a built-in filter's own text, the others with nothing.
   */
  const [raw, setRaw] = useState('');

  /** Why the text in the box cannot be read as a query. Null while it reads cleanly. */
  const [rawError, setRawError] = useState<string | null>(null);

  /** The rows offered for the word at the caret, which word that is, and the row the arrow keys or Tab are on. */
  const [offered, setOffered] = useState<readonly Completion[]>([]);
  const [word, setWord] = useState<Word | null>(null);
  const [active, setActive] = useState(-1);

  /**
   * The joiner waiting for the next term, and every one that has waited since the box opened, which undoing back to its
   * text brings back. Apart from `word`, which goes with the list: a reader who closes it, or presses in the box again,
   * has still to type the term they opened the box for.
   */
  const waitingRef = useRef<Waiting | null>(null);
  const waitedRef = useRef<(Waiting | null)[]>([]);

  /**
   * What the space under the box says once a row was just taken and nothing typed since: how to add another term or
   * another field. The list has closed, and nothing else on screen tells a reader what comes next.
   */
  const [picked, setPicked] = useState<string>();

  /** Where the caret goes once the box has drawn the text it belongs in: into a box just opened, or after a row. */
  const [caretAt, setCaretAt] = useState<number | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const tintsRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  /** *Type to add*, which a keyboard reader leaving the box with Enter or Escape lands back on. */
  const addRef = useRef<HTMLButtonElement>(null);
  const refocusRef = useRef(false);

  /** Whether the box has been left and its text read, while the press that left it, if one did, has still to click. */
  const [closing, setClosing] = useState(false);

  /** What tells whether a press is down, and holds the box as text until one that leaves it has clicked. */
  const pressesRef = useRef<ReturnType<typeof watchPresses>>({
    held: () => false,
    afterPress: (change) => change(),
  });

  /** What the last press went down on. */
  const pressedRef = useRef<EventTarget | null>(null);

  /** The last time the box was left, or null once it is typed in again, which calls off its turning back to pills. */
  const leftRef = useRef<object | null>(null);

  /** The text last read out of the box. */
  const importedRef = useRef<string | null>(null);

  /** The pause `IDLE` is waiting out in the box, if one is running. */
  const idleRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * The names the last atom was offered from, and what narrowed them: typing a value changes nothing beside the atom,
   * so the export is judged again only once the caret is in another atom or the rest of the query changes.
   */
  const keptRef = useRef<{ judge: Judge; rest: string; owned: Owned } | null>(null);

  /**
   * The rows the word at the caret was last offered. Where the list holds others, or none, a row taken put them there:
   * a kind's rows, the kinds again, or nothing while a range waits for its number.
   */
  const forWordRef = useRef<readonly Completion[]>([]);

  useEffect(() => {
    document.getElementById(`suggestion-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  /**
   * The names offered again once what they come from changes under the caret: the game master landing after the reader
   * has already typed `costume(` or `fall 2022`, or an export opened while they type. Not for a word on its own once
   * the reader has moved on from it, to a row by the keyboard or to what a row taken put in the list, either of which
   * would be lost.
   */
  useEffect(() => {
    const input = inputRef.current;
    const movedOn = active !== -1 || offered !== forWordRef.current;

    if (input !== null && word !== null && (word.atom !== undefined || (word.typed !== '' && !movedOn))) {
      offer(input.value, input.selectionStart ?? input.value.length, false);
    }
  }, [owned]);

  /**
   * A search typed with no export open, read again as one opens: a word of it that is a term's name or a filter's can
   * be a nickname or a tag there (`speltOut`). Not one the box has not read, which is the pills written out for the
   * reader to add to.
   */
  useEffect(() => {
    if (rows !== null && raw !== '' && raw === importedRef.current) {
      importTyped(raw);
      setView(view);
    }
  }, [rows !== null]);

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

      // Setting the caret does not scroll the box to it, so what a row or a paste wrote in a search longer than the box
      // would be out of sight. Scrolled to the end of the word, as an atom's row leaves its closing bracket after the
      // caret and an IV's its name, and told where that is by the characters before it, each as wide as the next.
      const { value, scrollLeft, scrollWidth, clientWidth } = input;
      const end = caretAt + value.slice(caretAt).search(/[\s,&]|$/);
      const at = (scrollWidth * end) / value.length;

      if (at < scrollLeft || at > scrollLeft + clientWidth) {
        input.scrollLeft = at - clientWidth / 2;
      }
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

  useEffect(() => {
    const leaving = new AbortController();

    pressesRef.current = watchPresses(document, leaving.signal, roundBox);

    document.addEventListener(
      'pointerdown',
      ({ target }) => {
        pressedRef.current = target;
      },
      { capture: true, signal: leaving.signal },
    );

    return () => leaving.abort();
  }, []);

  // A pause outliving the page would read a query into a box nobody is looking at.
  useEffect(() => settle, []);

  function closeList() {
    setOffered([]);
    setWord(null);
    setActive(-1);
    setPicked(undefined);
  }

  /**
   * The rows for the word at the caret. A word not yet started is offered the kinds where the reader asked — opening
   * the box, an arrow key, emptying the box, or a joiner waiting or just typed (`startsClause`) — and not elsewhere, or
   * a caret moved back into the spaces of a query would cover the page with them.
   *
   * Where a joiner is waiting at the caret, the rows are those for a clause after it instead, read as though it were
   * already typed there, and the row taken goes in with it in front.
   */
  function offer(text: string, caret: number, asked: boolean) {
    const joiner = joinerAt(waitingRef.current, text, caret);
    const shown = text.slice(0, caret) + joiner + text.slice(caret);
    const at = wordAt(shown, caret + joiner.length);
    const around = { ...ownedAround(shown, at), filter: named };

    forWordRef.current = offers(at, around, asked || joiner !== '' || startsClause(shown, caret));

    setWord(at !== null && joiner !== '' ? { ...at, start: caret, end: caret, joiner } : at);
    setOffered(forWordRef.current);
    setActive(-1);
    setPicked(undefined);
  }

  /** A search typed in the box with the names in it read as the page reads them (`speltOut`). */
  const spelt = (tree: Node) => speltOut(tree, rows ?? [], named);

  /**
   * The names an atom at the caret is offered from: those on the Pokémon the rest of the query finds, where it narrows
   * the atom, and the whole export's where it does not. A Pokémon the judge cannot answer for is kept, as the search
   * may find it. With no export open, those of the game master's that the rest allows.
   */
  function ownedAround(text: string, at: Word | null): Owned {
    const typed = at === null ? null : restOf(text, at);
    const rest = typed === null ? null : spelt(typed);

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
   * A typed query put in the box in place of whatever was there, once the reader stops typing or leaves the box.
   * Replacing rather than merging, because a reader writing a whole search means that search. `replaceQuery` is
   * `replaceState` (`router.js`), so the link in the address bar follows along and the browser's Back button leaves the
   * page rather than stepping back through every query. Only a press that throws the search away adds an entry to go
   * back to (`pushQuery`).
   *
   * **Not on every keystroke**, because nearly every keystroke is a query half written: `(pika` is a refusal. Said as
   * each key landed, the refusal was under the box from the first character a reader typed, telling them off for a
   * query they had not finished. So the box waits for a pause or a blur before it reads anything, a keystroke takes the
   * last refusal away, and a joiner left at the end is read as the start of another clause rather than a mistake.
   *
   * **A query that does not read leaves the pills as they were**, the refusal said under the box and the results going
   * on showing the last query that read. Its tail is read all the same, as nothing else holds a view typed there and
   * the box writes its tail from the view when it opens again. An emptied box clears the pills, since that is the only
   * way the box has to say it wants nothing.
   *
   * The text says the view as well as the search, so one read sets both. A part its view tail leaves unsaid comes from
   * the filters the search names, as `filter(All Pokémon)` groups the results, or else is ungrouped or Recent. The box
   * starts from a tail saying the view there is, so only deleting a part changes it.
   *
   * Not through `arrange`, which would wipe `raw` — the reader is the one driving the tree, so their typed form stays
   * as it is and the next time they type it shows again. The pills have a term or a filter typed by its name as its row
   * writes it instead, and a species' name as the game spells it (`speltOut`).
   */
  function importTyped(text: string) {
    importedRef.current = text;

    const { tree, error: readError, view: wanted, leftOut } = readBox(text, views, spelt);
    const changes = [...leftOut.map(whyLeftOut), ...whyChanged(text)];

    if (tree === null && readError === null) {
      setRawError(null);
      setTree(emptyState().tree, wanted, changes);
      dropTyped();

      return;
    }

    const laid = tree === null ? null : asLayout(tree, known);

    // A tree that parsed but will not lay out is one spreading past what a search box takes, which the composer says.
    // Of the tree as laid out, the one measured: tidying can take out a bracket the tree as typed fits by.
    setRawError(tree === null ? readError : laid === null ? clausesOf(laidOut(tree), known).error : null);

    if (laid === null) {
      setView(wanted);
    } else {
      setTree(layoutOf(laid, known), wanted, changes);
      dropTyped();
    }
  }

  /** Calls off the pause before the box is read, if one is running. */
  function settle() {
    if (idleRef.current !== null) {
      clearTimeout(idleRef.current);
      idleRef.current = null;
    }
  }

  /**
   * New text in the box, read once the reader pauses. A pause with the caret between the brackets of an empty atom
   * waits for the next one, the reader having taken an atom's row and not yet typed its value; leaving the box reads it
   * all the same. A pause with a press down on a result card, the Group button or one of the sort's waits as well, as
   * the new search could move those before the press clicks: a finger leaves the box only once it lifts.
   */
  function typeText(text: string) {
    setRaw(text);
    setRawError(null);
    settle();

    const pause = () => {
      idleRef.current = setTimeout(() => {
        const held = pressesRef.current.held() && (onCard(pressedRef.current) || onArrange(pressedRef.current));

        if (held || awaiting(text, inputRef.current?.selectionStart ?? text.length)) {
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
   * The box turned to text, with the caret at the end of the search and the catalogue offered for a clause after it.
   * The `&` joining that clause on is written only as the clause goes in, taken from the list or typed
   * (`onBeforeInput`), so text copied out of the box without adding to it is the search as it reads. Seeded from the
   * arrangement spelled out only where the reader has no text of their own, so brackets they typed last time come back
   * with them. *Compact*'s rewrites are deliberately left out — seeding from `query` with it on would hand `charmander`
   * → `4` back to the next read and replace the pill.
   *
   * The view tail goes after the caret, written from the view there is rather than kept from last time, as the Group
   * list or the sort's buttons may have changed it since. It says only what the search in front of it does not, so
   * `filter(All Pokémon)` laid out as All Pokémon is comes back without one.
   *
   * Text that was refused is offered no next clause: the reader is coming back to mend it, and an `&` after an open
   * `(pika` would land inside the bracket. Its tail is written afresh all the same, or mending it would undo a grouping
   * picked meanwhile.
   */
  function startTyping() {
    const seed = raw === '' ? unshortened : raw;
    const before = seed.slice(0, tailOf(seed).start);
    const search = rawError !== null ? before.trimEnd() : finished(before);
    const tail = writeTail(view, readBox(before, views, spelt).view);
    const text = tail === '' ? search : `${search} ${tail}`;

    const joiner = rawError !== null ? '' : joined(search).slice(search.length);

    waitingRef.current = rawError !== null ? null : { joiner, front: search, rest: text.slice(search.length) };
    waitedRef.current = [waitingRef.current];

    setRaw(text);
    setEditing(true);
    setCaretAt(search.length);
    offer(text, search.length, true);
  }

  /**
   * The box back to pills: whatever is still waiting to be read is read now, or once a press on a result card has
   * opened it, as the new search can take the card away before the press clicks. It can move the Group button and the
   * sort's too, but they go by what was just typed, so a press on one has it read as it clicks, just ahead of the
   * button. The pills themselves wait for the press that left the box, if one did, so that it clicks what it was aimed
   * at and so does another straight after it, and `closing` has the notes under the box wait with them. The list waits
   * for the first alone, as it floats over the page and closing it moves nothing.
   *
   * The text stays as it was typed, since what is refused is named under the box and kept to be mended. `startTyping`
   * finishes any other as the box opens on it again.
   */
  function stopTyping(event: FocusEvent) {
    const mine = {};
    const listed = offered.length > 0;
    const unread = idleRef.current !== null;

    // Safari does not focus a button that is pressed, so there the event names what the button is in, or nothing.
    const focused = event.relatedTarget as globalThis.Node | null;
    const pressed = pressedRef.current as globalThis.Node | null;
    const target = focused?.contains(pressed) === false ? focused : pressed;
    const openingCard = onCard(target);
    const arranging = onArrange(target);

    const read = () => {
      if (unread) {
        importTyped(raw);
      }
    };

    settle();

    if (!openingCard && !arranging) {
      read();
    }

    setClosing(true);
    leftRef.current = mine;

    pressesRef.current.afterPress(
      () => {
        if (leftRef.current === mine) {
          setClosing(false);
          setEditing(false);
          closeList();
        }
      },
      () => {
        if (openingCard) {
          read();
        }

        if (listed && leftRef.current === mine) {
          closeList();
        }
      },
      () => {
        if (arranging) {
          read();
        }
      },
    );
  }

  /** The reader back in the box while it was waiting to turn to pills, which leaves it as text. */
  function resumeTyping() {
    leftRef.current = null;
    setClosing(false);
  }

  /**
   * A row taken in place of the word it was offered for, or the list a kind's row opens. An atom's row leaves the caret
   * between its brackets, where the list goes straight on to the values it could hold, or says what goes there, and a
   * range's or a move slot's leaves it where the number or the move goes, and says what that looks like.
   *
   * Written as an edit of the browser's own where it can be, which Ctrl+Z takes back, as text set from here is not.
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

    waitingRef.current = null;
    inputRef.current?.setSelectionRange(after.start, word.end);
    document.execCommand('insertText', false, after.written);

    // After the edit, as `onInput` hears it and offers rows for the word just taken. What it wrote is what is set here.
    typeText(after.text);
    setCaretAt(after.caret);

    if (next?.atom !== undefined || (next?.view !== undefined && next.view !== 'keyword' && next.typed === '')) {
      offer(after.text, after.caret, true);
    } else if (hint(after.text, next) !== undefined) {
      // A range or a move slot, which wants its number or its move next: no rows, and what goes there said under them.
      setOffered([]);
      setWord(next);
      setActive(-1);
      setPicked(undefined);
    } else {
      const waiting = waitingAfter(after.text, after.caret, row);
      const going = numberAfter(row) ?? (waiting === null ? NEXT_JOINED : NEXT);

      waitingRef.current = waiting;
      waitedRef.current.push(waiting);
      closeList();
      setPicked(next?.view === 'group' ? NEXT_FIELD : next?.view === 'sort' ? NEXT_KEY : going);
    }
  }

  /**
   * A `)` stepped over (`steppedOver`), or the waiting joiner put in ahead of what is about to be typed or pasted,
   * where that starts another clause, so typing after *Type to add* or a row taken adds one as taking a row does. Only
   * at a bare caret, and for the joiner only where it is waiting or past the view tail (`joinerPast`): text going in
   * over a selection or anywhere else in the box is the reader's own edit.
   *
   * Written before the text goes in rather than from `onInput`, where a phone keyboard is still composing its first
   * letter and would add it again to a box that changed under it. Nor from `onKeyDown`, as such a keyboard often does
   * not say which key was pressed.
   *
   * The two go in as one edit where the browser lets its own be cancelled. WebKit drops the text it was about to add
   * once the box has changed under it, and a change made by script is no step for Ctrl+Z to take back. Composed text
   * cannot be cancelled, so there the joiner goes in by itself, and WebKit shows the first letter only with the next.
   */
  function onBeforeInput(event: InputEvent) {
    const input = inputRef.current;
    const caret = input?.selectionStart ?? null;

    if (input === null || event.data === null || caret === null || input.selectionEnd !== caret) {
      return;
    }

    const { value } = input;
    const typed = value.slice(0, caret) + event.data + value.slice(caret);
    const over = steppedOver(value, typed, caret + event.data.length);

    // Stepped over a `)` as one edit too, so Ctrl+Z still works; `onInput` does it where this cannot.
    if (over.text !== typed && event.cancelable) {
      event.preventDefault();
      input.setSelectionRange(caret + 1, caret + 1);

      if (over.text === value) {
        closeList();
      } else {
        document.execCommand('insertText', false, event.data);
        onInput();
      }

      return;
    }

    const waiting = waitingRef.current;
    const past = joinerPast(waiting, value, caret, event.data);

    if (waiting === null || (past === null && joinerAt(waiting, value, caret) === '')) {
      return;
    }

    const joiner = past ?? joinerFor(value.slice(0, caret), event.data, waiting.taken, named);
    const at = past === null ? caret : waiting.front.length;

    if (joiner === '' && past === null) {
      return;
    }

    if (event.cancelable) {
      event.preventDefault();
      input.setSelectionRange(at, at);

      // Deprecated, but nothing else makes an edit the browser can undo. WebKit fires this handler again for it, where
      // the joiner's own `&` asks for none. Firefox fires no `input` for one made inside a drop, so the box is read
      // here too.
      document.execCommand('insertText', false, joiner + event.data);
      onInput();

      return;
    }

    const following = value.length - at;

    input.setRangeText(joiner, at, at, 'end');

    // Chromium puts composed text after the joiner and the caret where it would be without one, so the caret is put
    // after the text before `onInput` reads where it is. Only where it is wrong, as moving it ends a composition in
    // WebKit.
    input.addEventListener(
      'input',
      () => {
        const end = input.value.length - following;

        if (input.selectionEnd !== end) {
          input.setSelectionRange(end, end);
        }
      },
      { capture: true, once: true },
    );
  }

  /**
   * What was typed, read once the reader pauses, and the rows for the word the caret is now in. An undo has every
   * joiner that has waited to go by, as what it takes back may have spent one. Composed text steps over a `)` here, as
   * `onBeforeInput` cannot cancel it.
   */
  function onInput(event?: InputEvent) {
    const input = inputRef.current;

    if (input === null) {
      return;
    }

    // The end of the selection, as undoing a row selects the word it puts back.
    const { text, caret } = steppedOver(raw, input.value, input.selectionEnd ?? input.value.length);
    const undone = event?.inputType === 'historyUndo';
    const waited = undone ? waitedRef.current : [waitingRef.current];

    waitingRef.current = waited.find((one) => one !== null && stillWaits(one, text, undone)) ?? null;
    typeText(text);

    // Without an event, what is new was written from here, which Chrome and Safari do not scroll the box to.
    if (text !== input.value || event === undefined) {
      setCaretAt(caret);
    }

    // Emptying the box puts it back as it was on opening, kinds and all.
    offer(text, caret, text.trim() === '');
  }

  function onKeyDown(event: KeyboardEvent) {
    if (isComposingKey(event)) {
      return;
    }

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
      if (inKind(offered)) {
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

  const activeRow = offered[active];

  return {
    raw,
    setRaw,
    rawError,
    setRawError,
    closing,
    offered,
    active,
    activeRow,

    /**
     * What is said under the list: the help of the row the keyboard is on, where the list does not draw it itself, or,
     * with no row to offer between an atom's brackets or after a range's phrase, what goes there.
     */
    footer: footerHelp(offered, active) ?? (offered.length === 0 ? (hint(raw, word) ?? picked) : undefined),

    inputRef,
    tintsRef,
    listRef,
    addRef,
    closeList,
    take,
    onBeforeInput,
    onInput,
    onKeyDown,
    startTyping,
    stopTyping,
    resumeTyping,

    /**
     * The box emptied, its list closed and the pause before it is read called off. A pasted link and Clear each want
     * all of it, or the box would go on holding what it held before.
     */
    reset() {
      setRaw('');
      setRawError(null);
      importedRef.current = null;
      waitingRef.current = null;
      closeList();
      settle();
    },

    /**
     * Text the box could not read on an earlier visit put back in it, and read again to say what is wrong with it. The
     * results stay laid out by `link`, the view of the link it was kept with: the Group list or the sort's buttons may
     * have changed the view since the text was typed.
     */
    restore(text: string, link: View) {
      setRaw(text);
      importTyped(text);
      setView(link);
    },
  };
}
