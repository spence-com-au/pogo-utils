/**
 * The boxes at the ends of a span pill, which the Search page draws inside the pill.
 *
 * Two things about them are held by the page rather than read from the tree: the digits the reader is in the middle of
 * typing, and which span the focus is in. Both are state here, and the page is handed what it needs to let go of them
 * when it replaces the arrangement under the reader.
 */

import { useEffect, useRef, useState } from 'preact/hooks';

import {
  boxText,
  digitsIn,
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
import { bounded, type Range } from '../search/terms.js';
import { update, type Group, type Node, type Path } from '../search/tree.js';
import { roundBox, watchPresses } from './search-typeahead.js';

/** A path as a key. */
export const pathAttribute = (path: Path) => path.join('.');

/** What each end of a span is called, which is the whole of what its box needs beyond the range's own two limits. */
const EDGES: Record<Edge, string> = { from: 'lowest', to: 'highest' };

/** One edit to the pills, as the page makes it. */
type Edit = (change: (tree: Group) => Node) => void;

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
 * The state behind the span pills' boxes, and how to draw a span's two ends.
 *
 * `renderBounds` is called rather than rendered as a component, for the reason `renderPill` is: a component declared
 * inside the page would be a new type on every render, and a box would lose the caret on every digit typed into it.
 * It is handed `edit` on each call, which comes from state this hook is itself an input to.
 */
export function useSpanBounds() {
  /** The span pill's box being typed in, if any — `boxText` says why that is worth a piece of state. */
  const [typedBound, setTypedBound] = useState<Typed | null>(null);

  /** The span pill the focus is in, and whether it shows both ends — `Held` says why that is held rather than read. */
  const [heldSpan, setHeld] = useState<Held | null>(null);

  /**
   * The span the focus has just left, drawn as it was until the press that took the focus has clicked: shutting it
   * moves the pills after it and, on a phone, *Copy* and the rest under the box.
   */
  const [leftSpan, setLeft] = useState<Held | null>(null);

  const afterPressRef = useRef((change: () => void) => change());

  useEffect(() => {
    const leaving = new AbortController();

    afterPressRef.current = watchPresses(document, leaving.signal, roundBox).afterPress;

    return () => leaving.abort();
  }, []);

  /** Whether the dash is moving the focus to a shut span's second end, which asks for it as Tab from the first does. */
  const askedRef = useRef(false);

  /**
   * One end of a span pill, which is a dropdown of names where the range has them and a box to type a number into
   * where it does not. The box shows the reader's own text while their caret is in it, and the bound once it has
   * left, which `boxText` gives the reason for; a dropdown has neither, and says why below.
   *
   * The box is a text box and not a number one, which would go on showing a limit the search does not have: in Firefox
   * it shows `1,500` and hands the page an empty value, and in every browser `1.500` is one and a half.
   */
  function renderBound(
    edit: Edit,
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

    const take = (text: string) => {
      setTypedBound({ path, edge, text });
      write(text);
    };

    return (
      <input
        type="text"
        inputMode="numeric"
        autocomplete="off"
        placeholder={String(edge === 'from' ? (range.min ?? 0) : range.max)}
        value={boxText(typedBound, path, edge, bound)}
        aria-label={`${range.label}, ${EDGES[edge]}`}
        onInput={(event) => {
          const box = event.currentTarget;
          const digits = digitsIn(box.value);

          if (box.value !== digits) {
            const caret = digitsIn(box.value.slice(0, box.selectionStart ?? undefined)).length;

            // Here rather than left to the next drawing, which would move the caret to the end.
            box.value = digits;
            box.setSelectionRange(caret, caret);
          }

          take(digits);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            take(String(bounded((bound ?? 0) + (event.key === 'ArrowUp' ? 1 : -1), range)));
          }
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
  function renderBounds(edit: Edit, path: Path, range: Range, from: number | null, to: number | null) {
    const key = pathAttribute(path);
    const held = heldSpan?.key === key ? heldSpan : leftSpan;
    const shut = isShut(held, key, from, to);

    return (
      <span
        class={shut ? 'bounds shut' : 'bounds'}
        onFocusIn={(event) => {
          const bounds = event.currentTarget;
          const edge = (event.target as Element).closest('.bounds > :last-child') === null ? 'from' : 'to';
          const asked = askedRef.current || event.relatedTarget === bounds.firstElementChild;
          const landed = entered(held, key, edge, from, to, asked);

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
            setLeft(held);
            afterPressRef.current(() => setLeft((now) => (now === held ? null : now)));
          }
        }}
      >
        {renderBound(edit, path, range, 'from', from, to, shut)}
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
        {renderBound(edit, path, range, 'to', to, from, false)}
      </span>
    );
  }

  return {
    renderBounds,

    /** Whether the focus is in a span, or has just left one for a press that has yet to click. */
    held: heldSpan !== null || leftSpan !== null,

    /** The digits being typed let go, for an arrangement that has replaced the tree they named a path in. */
    dropTyped: () => setTypedBound(null),

    /** The span the focus is in or has just left let go, for a change that can put another pill in its place. */
    dropHeld: () => {
      setHeld(null);
      setLeft(null);
    },
  };
}
