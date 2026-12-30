/**
 * Moving the cards of a list by their grips, as the Search page does its filters and the keys of its sort. `useMoving`
 * holds a drag and answers the arrow keys, `Grip` is the dots a card is moved by, and `standing` says how each card is
 * drawn during a drag.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { icon } from './icons.js';

/** Six dots, the grip a card is moved by. */
const GRIP_ICON = 'M9 5h0M15 5h0M9 12h0M15 12h0M9 19h0M15 19h0';

/** Where a card being moved would land: just before the card under `key`, or just after it. */
export interface Spot {
  key: string;
  after: boolean;
}

/** A card where it stood as a drag began, in the page's coordinates, which a scroll meanwhile leaves be. */
export interface Place {
  key: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Where each card in `grid` stands now. */
const placesIn = (grid: HTMLElement): Place[] =>
  [...grid.querySelectorAll<HTMLElement>('[data-key]')].map((card) => {
    const { left, right, top, bottom } = card.getBoundingClientRect();

    return {
      key: card.dataset['key'] ?? '',
      left: left + scrollX,
      right: right + scrollX,
      top: top + scrollY,
      bottom: bottom + scrollY,
    };
  });

/** Whether the cards are in one column, as on a phone, each with its row to itself. */
const inColumn = (places: readonly Place[]) =>
  places.every((place) =>
    places.every((other) => other === place || other.bottom <= place.top || other.top >= place.bottom),
  );

/**
 * Where the card under `key` would land with the pointer at a point on the page. In a column, that is the place of
 * the card whose middle is nearest the point, as the rest slide along to make room: the finger on a grip is at the left
 * of every card, so which side of a card's middle it is on would say nothing. Its own card counts as nearest wherever
 * the point is over it, as near its top a shorter card's middle can be nearer than its own. Elsewhere it is beside
 * whichever card the point is over or nearest, on the side of its middle the point is on.
 *
 * The cards are where they stood as the drag began, which none leaves while it lasts, so the spot cannot flicker
 * between two as the cards make room. Over or nearest its own card it would land where it was, which is no spot at all,
 * so a press let go without a drag moves nothing.
 */
export function spotAt(places: readonly Place[], key: string, x: number, y: number): Spot | null {
  const column = inColumn(places);
  const own = places.findIndex((place) => place.key === key);
  let nearest: Place | undefined;
  let distance = Infinity;

  if (column && places[own] !== undefined && places[own].top <= y && y <= places[own].bottom) {
    return null;
  }

  for (const place of places) {
    const away = column
      ? Math.abs(y - (place.top + place.bottom) / 2)
      : Math.hypot(Math.max(place.left - x, 0, x - place.right), Math.max(place.top - y, 0, y - place.bottom));

    if (away < distance) {
      distance = away;
      nearest = place;
    }
  }

  if (nearest === undefined || nearest.key === key) {
    return null;
  }

  const after = column ? places.indexOf(nearest) > own : x > (nearest.left + nearest.right) / 2;

  return { key: nearest.key, after };
}

/**
 * How far the rest of a column slide to make room for the card under `key`: its height and the gap after it. Nothing
 * where the cards are not in one column, since one slid along a row could have to wrap onto another, so a bar marks
 * where the card would land instead.
 */
export function slideFor(places: readonly Place[], key: string): number {
  const lifted = places.find((place) => place.key === key);
  const [first, second] = places;

  if (lifted === undefined || first === undefined || second === undefined || !inColumn(places)) {
    return 0;
  }

  return lifted.bottom - lifted.top + second.top - first.bottom;
}

/** The card dragged by its grip: how far it has come from where it was lifted, and where it would land if new. */
interface Lift {
  key: string;
  x: number;
  y: number;
  to: Spot | null;
}

/**
 * How long in milliseconds a finger or a pen holds a grip before its card lifts, and how many pixels it may stray
 * meanwhile. Until then it is a touch like any other, so a swipe that happens to start on a grip scrolls the page.
 */
const HOLD = 400;
const STRAY = 10;

/**
 * A grip pressed: the card, the pointer and where it went down, the cards' places and how far the others slide to make
 * room for it, and whether the card has lifted.
 */
interface Held {
  key: string;
  pointer: number;
  x: number;
  y: number;
  places: Place[];
  slide: number;
  lifted: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

/**
 * `items` with the one `keyOf` knows as `key` taken out, and put back just before the one it knows as `target`, or just
 * after it. As they are where either is not there.
 */
export function movedTo<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  key: string,
  { key: target, after }: Spot,
): T[] {
  const item = items.find((one) => keyOf(one) === key);
  const rest = items.filter((one) => one !== item);
  const at = rest.findIndex((one) => keyOf(one) === target);

  return item === undefined || at < 0 ? [...items] : rest.toSpliced(after ? at + 1 : at, 0, item);
}

/**
 * Moving the cards of a list by their grips, dragged with a mouse, a finger or a pen, or stepped with the keys. `keys`
 * are those of the cards that can move, in the order drawn, each its card's `data-key`. After them the list can hold
 * others that stay last, as the sort does Recent: a card let go over one of those lands ahead of them all. `count` is
 * how many cards there are with those. A move that would draw the cards as they are does nothing, and any other is
 * handed to `place`, which says whether it was kept.
 *
 * A mouse lifts a card as soon as it presses the grip, and a finger or a pen once it has held the grip for `HOLD`. A
 * drag moves nothing until it is let go. The lifted card follows the pointer, and Escape puts it back. Meanwhile the
 * rest of a column slide apart where it would land, and the rest of a grid stand still with a bar there. The keys move
 * it at once, a step at a time, and the grip it was moved by keeps the focus wherever the card lands. However it was
 * moved, a screen reader is told where that is.
 */
export function useMoving(keys: readonly string[], place: (key: string, spot: Spot) => boolean, count = keys.length) {
  const grid = useRef<HTMLDivElement>(null);
  const held = useRef<Held | null>(null);
  const refocus = useRef<string | null>(null);
  const [lift, setLift] = useState<Lift | null>(null);
  const [said, setSaid] = useState('');

  /** The keys in the order they would be drawn in with `key` at `spot`. */
  const orderWith = (key: string, spot: Spot) => movedTo(keys, (one) => one, key, spot);

  /** Where the card held would land with the pointer at a point on the page, if anywhere new. */
  function landingAt(x: number, y: number): Spot | null {
    const from = held.current;
    const over = from === null ? null : spotAt(from.places, from.key, x, y);

    if (from === null || over === null) {
      return null;
    }

    const spot = keys.includes(over.key) ? over : { key: keys.at(-1) ?? '', after: true };

    return orderWith(from.key, spot).every((one, index) => one === keys[index]) ? null : spot;
  }

  /** Lands the card under `key`, called `label`, at `spot`, answering whether that was kept. */
  function land(key: string, label: string, spot: Spot): boolean {
    const kept = place(key, spot);

    if (kept) {
      setSaid(`${label} moved to ${orderWith(key, spot).indexOf(key) + 1} of ${count}.`);
    }

    return kept;
  }

  function letGo() {
    clearTimeout(held.current?.timer);
    held.current = null;
    setLift(null);
  }

  function liftUp(from: Held) {
    from.lifted = true;
    setLift({ key: from.key, x: 0, y: 0, to: null });
  }

  // Escape puts a lifted card back wherever the focus is, which a press of the grip leaves where it was rather than
  // ringing the grip as if the keyboard had moved it there.
  const lifting = lift !== null;

  useEffect(() => {
    if (!lifting) {
      return;
    }

    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        letGo();
      }
    };

    document.addEventListener('keydown', escape);

    return () => document.removeEventListener('keydown', escape);
  }, [lifting]);

  // Moving a card in the DOM takes the focus off whatever was focused in it, so the grip it was moved by is focused
  // again once it is drawn where it landed.
  useLayoutEffect(() => {
    const key = refocus.current;

    if (key === null) {
      return;
    }

    refocus.current = null;

    const card = [...(grid.current?.children ?? [])].find(
      (one) => one instanceof HTMLElement && one.dataset['key'] === key,
    );
    const grip = card?.querySelector<HTMLElement>('.grip');

    if (grip && grip !== document.activeElement) {
      grip.focus();
    }
  });

  return {
    grid,
    lift,
    said,

    /**
     * A grip pressed: the card is lifted, at once by a mouse or after `HOLD` by anything else, and the grip holds the
     * pointer until it is let go wherever it goes.
     */
    press(key: string, event: PointerEvent & { currentTarget: HTMLElement }) {
      if (!event.isPrimary || event.button !== 0) {
        return;
      }

      if (grid.current === null) {
        return;
      }

      const places = placesIn(grid.current);
      const from: Held = {
        key,
        pointer: event.pointerId,
        x: event.pageX,
        y: event.pageY,
        places,
        slide: slideFor(places, key),
        lifted: false,
      };

      event.currentTarget.setPointerCapture(event.pointerId);
      held.current = from;

      if (event.pointerType === 'mouse') {
        // Not the press's own default, which would start selecting the page's text in place of the drag.
        event.preventDefault();
        liftUp(from);
      } else {
        from.timer = setTimeout(() => liftUp(from), HOLD);
      }
    },

    /** The pointer moved: the lifted card with it, or a press that strays before it lifts given up to the scroll. */
    drag(event: PointerEvent) {
      const from = held.current;

      if (from?.pointer !== event.pointerId) {
        return;
      }

      const x = event.pageX - from.x;
      const y = event.pageY - from.y;

      if (from.lifted) {
        setLift({ key: from.key, x, y, to: landingAt(event.pageX, event.pageY) });
      } else if (Math.hypot(x, y) > STRAY) {
        letGo();
      }
    },

    /**
     * The pointer let go, landing the card, called `label`, where it would land, if anywhere. A card that never lifted
     * lands nowhere, as a finger let go before `HOLD` may have strayed off its own card.
     */
    drop(label: string, event: PointerEvent) {
      const from = held.current;

      if (from?.pointer === event.pointerId) {
        const to = from.lifted ? landingAt(event.pageX, event.pageY) : null;

        letGo();

        if (to !== null) {
          land(from.key, label, to);
        }
      }
    },

    /**
     * Where the card under `key` stands aside for the lifted one: how far it has slid along a column to open the gap
     * the lifted card would land in, and the side the bar is on where it would land beside it in a grid.
     */
    aside(key: string): { slid: number; bar: string | null } {
      const from = held.current;
      const to = lift?.to ?? null;

      if (from === null || to === null) {
        return { slid: 0, bar: null };
      }

      if (from.slide === 0) {
        return { slid: 0, bar: to.key !== key ? null : to.after ? 'after' : 'before' };
      }

      const now = orderWith(from.key, to).indexOf(key);

      return { slid: Math.sign(now - keys.indexOf(key)) * from.slide, bar: null };
    },

    /** The drag given up by the browser, which has taken the pointer for something else, as a scroll. */
    cancel: letGo,

    /**
     * A finger moving a lifted card, kept from scrolling the page as well. The grip leaves a finger free to scroll
     * until it lifts its card, so this is how the page is held still after that.
     */
    still(event: TouchEvent) {
      if (held.current?.lifted === true) {
        event.preventDefault();
      }
    },

    /** A long press on the grip, which would otherwise open the browser's own menu or select text under the drag. */
    menu(event: Event) {
      if (held.current !== null) {
        event.preventDefault();
      }
    },

    /**
     * A key on a grip: an arrow a step earlier or later, and Home and End to the first and the last, as the list reads,
     * left to right and then down.
     */
    step(key: string, label: string, event: KeyboardEvent) {
      if (held.current !== null) {
        return;
      }

      const at = keys.indexOf(key);
      const steps: Record<string, number> = {
        ArrowLeft: at - 1,
        ArrowUp: at - 1,
        ArrowRight: at + 1,
        ArrowDown: at + 1,
        Home: 0,
        End: keys.length - 1,
      };
      const to = steps[event.key];

      if (to === undefined) {
        return;
      }

      event.preventDefault();

      const target = keys[to];

      if (target === undefined || to === at) {
        return;
      }

      // Set before the move redraws the list, and only for a move that will: one left set by a key that moved nothing
      // would pull the focus onto this grip at whatever redraws the list next, typing in the box included.
      refocus.current = key;

      if (!land(key, label, { key: target, after: to > at })) {
        refocus.current = null;
      }
    },
  };
}

/** What `useMoving` hands the list and its grips. */
type Moving = ReturnType<typeof useMoving>;

/** The grip of the card under `key`, called `label`. `describedBy` is the id of what says how it is moved. */
export function Grip({
  moving,
  of: key,
  label,
  describedBy,
}: {
  moving: Moving;
  of: string;
  label: string;
  describedBy: string;
}) {
  return (
    <button
      type="button"
      class="grip"
      title="Move"
      aria-label={`Move ${label}`}
      aria-describedby={describedBy}
      onPointerDown={(event) => moving.press(key, event)}
      onPointerMove={(event) => moving.drag(event)}
      onPointerUp={(event) => moving.drop(label, event)}
      onPointerCancel={moving.cancel}
      onLostPointerCapture={moving.cancel}
      onContextMenu={moving.menu}
      onKeyDown={(event) => moving.step(key, label, event)}
    >
      {icon(GRIP_ICON)}
    </button>
  );
}

/** How the card under `key` is drawn during a drag: lifted under the pointer, slid aside for it or with the bar. */
export function standing({ lift, aside }: Moving, key: string): { classes: string[]; transform?: string } {
  if (lift?.key === key) {
    return { classes: ['lifted'], transform: `translate(${lift.x}px, ${lift.y}px)` };
  }

  const { slid, bar } = aside(key);

  return { classes: bar === null ? [] : [bar], ...(slid !== 0 && { transform: `translateY(${slid}px)` }) };
}
