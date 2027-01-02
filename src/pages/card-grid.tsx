/**
 * The grid of cards that holds only those near the window, which the results on Search and a long list on Organise are
 * drawn in.
 */

import { Fragment, options, type VNode } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';

/** Columns the virtualizer assumes before the first measurement comes back; the real count is read off the grid. */
const COLUMNS = 3;

/** How far past each edge of the window rows are drawn, in pixels, so a quick scroll does not outrun them. */
const OVERSCAN = 800;

/**
 * How far two measurements of one height can be apart, in pixels. A browser holds a length to a 64th of a pixel and
 * loses some of that far down a long page, which over thousands of rows would move the cards by more than a row.
 */
const SAME = 1 / 16;

/** The rows drawn before the first card has been measured: enough to fill a tall window. */
const FIRST_ROWS = 8;

/**
 * How tall a row of cards is with the gap under it, and how many columns the grid is laying out at the current width —
 * read off the stylesheet, which drops them from three to two on a phone, and to fewer where the text is large.
 */
interface Shape {
  height: number;
  columns: number;
}

/** Which rows of cards are near the window, by the shape the grid had when they were worked out. */
interface Lines extends Shape {
  first: number;
  last: number;
}

/**
 * The rows of cards `[first, last)` to draw of a grid of `lines` rows, `height` apart, whose top is `top` pixels below
 * the top of a window `tall` pixels high. Never none while the grid has a row: a grid drawing no card has none to
 * measure, so it is held to at least the row nearest the window, even far above or below it.
 */
export function linesInView(top: number, tall: number, height: number, lines: number) {
  const past = Math.ceil(OVERSCAN / height);
  const first = Math.min(Math.max(0, Math.floor(-top / height) - past), Math.max(0, lines - 1));
  const last = Math.min(lines, Math.max(first + 1, Math.ceil((tall - top) / height) + past));

  return { first, last };
}

/** What the reader's place in a grid is kept by as its rows change shape. */
interface Anchor {
  /** The first card of the row at the reader's place, counting from 0. */
  card: number;

  /** How much of that row is above the place, from 0 for none of it to just under 1. */
  share: number;
}

/** The anchor `down` pixels below the top of a grid of this shape, or null above the grid and before it has a shape. */
export function anchorAt(down: number, { height, columns }: Shape): Anchor | null {
  const rows = down / height;

  return height === 0 || down < 0 ? null : { card: Math.floor(rows) * columns, share: rows % 1 };
}

/** How many pixels below the top of a grid of this shape `anchor` is. */
export const downTo = ({ card, share }: Anchor, { height, columns }: Shape) =>
  (Math.floor(card / columns) + share) * height;

/**
 * Whether Tab and Shift+Tab both have a card to go to from one in `row`, of a grid drawing the rows `[first, last)` of
 * `lines`. The ends of the grid are as far as either goes in it, so a card there is not missing one.
 */
export const hasNeighbours = (row: number, first: number, last: number, lines: number) =>
  (first === 0 || row > first) && (last === lines || row < last - 1);

/**
 * What a grid of `count` cards draws next: the rows near the window by its `shape` on the page, in which anything the
 * page could not tell is as it `was`. A row counts as `least` tall or more.
 *
 * The stylesheet means every card to be one height, but the grid can measure only the cards it draws, and which those
 * are hangs on the height it counts. Where two differed, a short one would draw a tall one and that the short one
 * again, each following the last before the browser could do anything else, and the page would never answer again. So
 * measuring what a measurement drew passes the height it counted as `least`, and the height can only grow until it
 * settles.
 */
export function nextLines(was: Lines, shape: Shape, least: number, top: number, tall: number, count: number): Lines {
  const same = shape.height === 0 || Math.abs(shape.height - was.height) < SAME;
  const height = Math.max(same ? was.height : shape.height, least);
  const columns = shape.columns || was.columns;

  if (height === 0) {
    return was;
  }

  const { first, last } = linesInView(top, tall, height, Math.ceil(count / columns));

  return was.first === first && was.last === last && was.height === height && was.columns === columns
    ? was
    : { first, last, height, columns };
}

/**
 * How tall a shown grid's row is, the gap under it included, and how many columns it lays out, read off the page. The
 * height is the tallest drawn card's. Either is 0 when the page cannot tell: the height while no card is drawn.
 *
 * The height keeps its fraction of a pixel, which `offsetHeight` rounds away. The padding stands in for each undrawn
 * row at this height, so a rounded one would change the page's height with the number of rows drawn, and Chrome's
 * scrollbar would slip from under the pointer dragging it.
 */
export function shapeOf(list: HTMLElement): Shape {
  const cards = [...list.querySelectorAll<HTMLElement>('.slot')];
  const style = getComputedStyle(list);

  return {
    height:
      cards.length === 0
        ? 0
        : Math.max(...cards.map((card) => card.getBoundingClientRect().height)) + (parseFloat(style.rowGap) || 0),
    columns: style.gridTemplateColumns.split(/\s+/).filter(Boolean).length,
  };
}

/** Where a card is among all of its grid's, counting from 1. */
const placeOf = (slot: Element) => Number(slot.getAttribute('aria-posinset'));

/**
 * How far down the window the card that holds the search covers the results. Only while it is pinned there: in a very
 * short window it scrolls away with the page, so a scroll takes it along with the results rather than under it.
 */
export const coveredBySearch = () => {
  const output = document.querySelector('.output');

  return output !== null && getComputedStyle(output).position === 'sticky' ? output.getBoundingClientRect().bottom : 0;
};

/**
 * A grid of `items` that draws only the rows of cards near the window. It measures a card rather than knowing its size,
 * since the stylesheet sizes cards to the column, and measures again whenever the window scrolls, the window or the
 * page changes size or the items change, which is when the cards near the window can.
 *
 * A `hidden` grid stops measuring, since a hidden list has no rows to measure and would read a card's height as 0 and
 * its columns off an unresolved `repeat(…)`. It keeps the rows it last drew instead, and measures again when it is
 * shown, so it comes back as tall as it was and the page can be scrolled back to where it stood. One in a part of the
 * page that is folded away does the same.
 *
 * A new width can change how many columns there are and how tall a row is, and the height of the page above the grid,
 * so the card under the pinned search is put back there. Which card that is has to be known from before the change.
 *
 * All of them are drawn while the page is printed, since paper has no window to be near.
 *
 * A card with the keyboard's focus goes like any other once the window is far enough from it, which would drop the
 * focus to the page and have the next Tab leave the grid. So the focus is handed to a card in the window first.
 */
export function Grid<T>({
  items,
  keyOf,
  card,
  label,
  hidden = false,
}: {
  items: readonly T[];
  keyOf: (item: T) => string | number;
  card: (item: T, place: number, of: number) => VNode;
  label?: string;
  hidden?: boolean;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const [view, setView] = useState<Lines>({ first: 0, last: FIRST_ROWS, height: 0, columns: COLUMNS });
  const [printing, setPrinting] = useState(false);
  const whole = printing && !hidden;

  // The view on the page, for the listeners below, which outlast the draw that added them.
  const viewRef = useRef(view);
  viewRef.current = view;

  /** What is under the pinned search and how wide the grid was then, or null while the grid starts below that. */
  const anchorRef = useRef<(Anchor & { width: number }) | null>(null);

  const lines = Math.ceil(items.length / view.columns);
  const start = whole ? 0 : Math.min(view.first, Math.max(0, lines - 1));
  const end = whole ? lines : Math.min(lines, Math.max(start + 1, view.last));
  const shown = items.slice(start * view.columns, end * view.columns);

  /**
   * The card with the focus and its place, read before this draw is put on the page, which can take the card away or
   * give it another place. It has to show its focus, as `keepFocus` has it, so that a card pressed with a mouse or a
   * finger is left alone.
   */
  const focused = listRef.current?.querySelector(':focus-visible')?.closest('.slot');
  const held = focused && { slot: focused, place: placeOf(focused) };

  const measure = (least: number) => {
    const list = listRef.current;
    const { top, width } = list?.getBoundingClientRect() ?? { top: 0, width: 0 };

    if (list === null || hidden || width === 0) {
      // Whatever shows the grid again scrolls it to where it should be.
      anchorRef.current = null;

      return;
    }

    const was = viewRef.current;
    const covered = coveredBySearch();
    const anchor = anchorRef.current;
    let goal = top;
    let next = nextLines(was, shapeOf(list), least, top, innerHeight, items.length);

    // The rows are drawn for where the grid is about to be scrolled to.
    if (anchor !== null && anchor.width !== width) {
      goal = covered - downTo(anchor, next);
      next = nextLines(was, next, least, goal, innerHeight, items.length);
    }

    setView(next);

    // The grid is as tall as a new shape makes it only once that is drawn, which measures it again.
    if (next.height === was.height && next.columns === was.columns) {
      if (goal !== top) {
        scrollBy({ top: top - goal });
      }

      const under = anchorAt(covered - goal, next);

      // None once the last card is above the place, where the reader is at something else further down the page.
      anchorRef.current = under && under.card < items.length ? { ...under, width } : null;
    }
  };

  // The cards a new height or number of columns draws can be taller than those it was measured from. Ahead of the
  // effect below, which goes by where the cards are in the window.
  useLayoutEffect(() => measure(view.height), [view.height, view.columns]);

  // The card in the window nearest the one that had the focus, or nearest the window where the page has gone past the
  // grid. Without scrolling, since the reader is.
  useLayoutEffect(() => {
    if (!held) {
      return;
    }

    const drawn = held.slot.isConnected;
    const from = drawn ? placeOf(held.slot) : held.place;

    if (drawn && hasNeighbours(Math.floor((from - 1) / view.columns), start, end, lines)) {
      return;
    }

    const covered = coveredBySearch();

    const [nearest] = [...(listRef.current?.querySelectorAll('.slot') ?? [])]
      .map((slot) => {
        const { top, bottom } = slot.getBoundingClientRect();

        return {
          slot,
          outside: Math.max(0, covered - top, bottom - innerHeight),
          apart: Math.abs(placeOf(slot) - from),
        };
      })
      .sort((a, b) => a.outside - b.outside || a.apart - b.apart);

    nearest?.slot.querySelector('button')?.focus({ preventScroll: true });
  }, [start, end]);

  useLayoutEffect(() => {
    let frame = 0;

    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => measure(0));
    };

    // What folds or opens above the grid moves it in the window without a scroll.
    const page = new ResizeObserver(later);

    measure(0);
    page.observe(document.body);
    addEventListener('scroll', later, { passive: true });
    addEventListener('resize', later);

    return () => {
      cancelAnimationFrame(frame);
      page.disconnect();
      removeEventListener('scroll', later);
      removeEventListener('resize', later);
    };
  }, [items, hidden]);

  useLayoutEffect(() => {
    // The browser lays the page out for paper as soon as `beforeprint` has been heard, so this one draw cannot wait.
    const all = () => {
      const { debounceRendering } = options;

      options.debounceRendering = (draw) => draw();
      setPrinting(true);
      options.debounceRendering = debounceRendering;
    };

    const near = () => setPrinting(false);

    addEventListener('beforeprint', all);
    addEventListener('afterprint', near);

    return () => {
      removeEventListener('beforeprint', all);
      removeEventListener('afterprint', near);
    };
  }, []);

  /*
   * The space the undrawn rows would take, as padding above and below the drawn ones, so the scrollbar and the page
   * under the grid sit where they would with every card drawn. None until a card has been measured.
   */
  const above = start * view.height;
  const below = (lines - end) * view.height;

  return (
    <ul
      ref={listRef}
      class="mons"
      aria-label={label}
      hidden={hidden}
      style={{ paddingTop: `${above}px`, paddingBottom: `${below}px` }}
    >
      {shown.map((item, index) => (
        <Fragment key={keyOf(item)}>{card(item, start * view.columns + index + 1, items.length)}</Fragment>
      ))}
    </ul>
  );
}
