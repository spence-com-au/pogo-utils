/**
 * The Search page's filters: the panel that lists the built-in filters and the reader's own, and the dialogs that save
 * a new one and rename one.
 *
 * They read and write the same two lists, so `useFilters` holds what they share and the page hands it to each.
 */

import type { ComponentChildren, RefObject, TargetedMouseEvent } from 'preact';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { keepFocus, pressOnce } from '../focus.js';
import { EYE_ICON, EYE_OFF_ICON, icon } from '../icons.js';
import { closeOnBackdrop } from '../popover.js';
import { onSavedElsewhere } from '../saved-elsewhere.js';
import {
  allFilters,
  filterKey,
  HIDDEN_KEY,
  inNameOrder,
  loadHidden,
  loadOrder,
  loadOwnFilters,
  loadPicked,
  moved,
  ORDER_KEY,
  OWN_FILTERS_KEY,
  ownKey,
  ownPressed,
  referenceTo,
  referable,
  refersToItself,
  renames,
  sameName,
  storeHidden,
  storeOrder,
  storeOwnFilters,
  storePicked,
  toggled,
  withoutOwnFilter,
  withOwnFilter,
  withRenamedOwnFilter,
  withToggledOwnFilter,
  withoutItself,
  type Filter,
  type OwnFilter,
  type Renames,
} from '../search/filters.js';
import { laidOut } from '../search/layout.js';
import { builtInTree, builtInView, emptyState, fromFragment, toFragment, type State } from '../search/query.js';
import { BUILT_IN_FILTERS } from '../search/terms.js';
import type { Node } from '../search/tree.js';
import { SendToPhone } from './search-send.js';
import { AGAIN } from './search-typeahead.js';
import type { View } from '../search/view.js';

/**
 * How many filters are hidden. Counted over the built-ins rather than the stored ids, as the Events page counts its
 * dismissed events: an id whose built-in has since been dropped is nothing the toggle could show again.
 */
const countHidden = (hidden: readonly string[], own: readonly OwnFilter[]) =>
  BUILT_IN_FILTERS.filter(({ id }) => hidden.includes(id)).length + own.filter((one) => one.hidden).length;

/** The reader's filter last removed, with the lists as they were before it went, and whether it was picked to send. */
interface Removed {
  label: string;
  own: OwnFilter[];
  order: string[];
  picked: boolean;
}

/** How far apart two quick presses meant for one place can land, in pixels, a finger being less exact than a mouse. */
const REACH = 40;

/**
 * Passes over a press that comes within `AGAIN` of this one and in the same place, on whatever is there by then, and
 * has `instead` take it. For a press that moves the page under the pointer: a filter's, which changes the height of the
 * box over the list, its ✕, its eye where hiding takes it off the list or one that closes a dialog over it. For one on
 * the eye of a hidden filter too, which a second would hide again. Not told by `isRepeated`, since a phone can count a
 * second tap as a first one while a reader still means the two as one. A press by the keyboard, or by the page itself
 * as `pressAgain` makes, has no place, so none is taken for a second of it, nor is it taken for one.
 */
export function passOverSecond({ clientX, clientY, detail }: MouseEvent, instead = () => {}) {
  if (detail === 0) {
    return;
  }

  const second = (event: MouseEvent) => {
    if (event.detail > 0 && Math.hypot(event.clientX - clientX, event.clientY - clientY) < REACH) {
      event.preventDefault();
      event.stopPropagation();

      // A third can follow it.
      stop();
      passOverSecond(event, instead);

      if (event.type === 'click') {
        instead();
      }
    }
  };

  const stop = () => {
    removeEventListener('mousedown', second, { capture: true });
    removeEventListener('click', second, { capture: true });
  };

  // A box takes the focus and a list opens as the mouse goes down, ahead of the click.
  addEventListener('mousedown', second, { capture: true });
  addEventListener('click', second, { capture: true });
  setTimeout(stop, AGAIN);
}

/**
 * For a press on a ✕ that takes something out of a list, `crosses` being the selector of every ✕ in it: a second press
 * in the same place takes out what has moved up into the gap, rather than do what the button now there does, and does
 * nothing after the last.
 */
export function pressAgain(event: TargetedMouseEvent<HTMLElement>, crosses: string) {
  const listed = () => [...document.querySelectorAll<HTMLElement>(crosses)];
  const place = listed().indexOf(event.currentTarget);

  passOverSecond(event, () => listed()[place]?.click());
}

/**
 * What the panel and the saving dialog share. The lists themselves are not state: they are read from storage on every
 * render and every write, as `release-store.ts` reads its version, so an import from Settings is what the next save
 * builds on rather than something a copy held here would overwrite. `redraw` is for a removal or a hide, which change
 * nothing else a render reads, and for a list written elsewhere.
 *
 * `unsaved` is whether the last write of either list was refused, `showHidden` whether hidden filters are drawn,
 * dimmed, to be shown again, and `removed` the reader's filter last removed, with the lists as they were before it
 * went. None is stored, as the Search box's `editing` is not.
 */
export function useFilters() {
  const [unsaved, setUnsaved] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [removed, setRemoved] = useState<Removed | null>(null);
  const [, redraw] = useState(0);
  const own = loadOwnFilters();
  const hidden = loadHidden();
  const order = loadOrder();
  const hiddenCount = countHidden(hidden, own);

  useEffect(
    () =>
      onSavedElsewhere([OWN_FILTERS_KEY, HIDDEN_KEY, ORDER_KEY], () => {
        setRemoved(null);
        redraw((count) => count + 1);
      }),
    [],
  );

  /**
   * Showing the hidden ones ends once none is left hidden, whether the last was shown again, removed or saved over,
   * here or elsewhere, as the toggle is taken away. Left on, it would draw the next one hidden dimmed in place, a press
   * that seemed to do nothing.
   */
  useEffect(() => {
    if (hiddenCount === 0) {
      setShowHidden(false);
    }
  }, [hiddenCount]);

  /** An order written back, or none where it would lay the filters out by name anyway: see `inNameOrder`. */
  const storeOrderOf = (keys: readonly string[]) =>
    storeOrder(inNameOrder(BUILT_IN_FILTERS, loadOwnFilters(), keys) ? [] : keys);

  /**
   * A write of the reader's filters or the hidden built-ins told to the reader. One that was kept ends the offer to
   * undo a removal, which puts the lists back as they were before it and so would undo this as well.
   */
  function written(stored: boolean) {
    setUnsaved(!stored);
    redraw((count) => count + 1);

    if (stored) {
      setRemoved(null);
    }

    return stored;
  }

  return {
    own,
    hidden,
    order,
    hiddenCount,
    showHidden,
    setShowHidden,
    unsaved,
    setUnsaved,

    /**
     * The reader's filters written back with one change made, and the reader told if this browser would not keep it.
     * Answers whether it did, which is what the saving dialog closes on.
     */
    changeOwnFilters: (change: (list: readonly OwnFilter[]) => OwnFilter[]) =>
      written(storeOwnFilters(change(loadOwnFilters()))),

    /** A built-in filter hidden, or shown again. */
    toggleHidden: (id: string) => written(storeHidden(toggled(loadHidden(), id))),

    /**
     * One of the reader's filters removed, and its place in the order with it, so one saved later under its name goes
     * at the end as any new one does rather than back where this one stood. Out of the pick to send as well, where the
     * key it leaves would read as a filter with a symbol beside the same name.
     */
    removeOwnFilter: (label: string) => {
      const key = ownKey(label);
      const picked = loadPicked();
      const before = { label, own: loadOwnFilters(), order: loadOrder(), picked: picked.includes(key) };

      if (written(storeOwnFilters(withoutOwnFilter(before.own, label)))) {
        storeOrderOf(before.order.filter((one) => one !== key));

        if (before.picked) {
          storePicked(picked.filter((one) => one !== key));
        }

        setRemoved(before);
      }
    },

    /**
     * One of the reader's filters given the name `to`, in the place it had in their order and still in the pick to send
     * where it was. The key of any other filter of that name goes, as the filter does.
     */
    renameOwnFilter: (label: string, to: string) => {
      const was = ownKey(label);
      const now = ownKey(to);
      const rekeyed = (keys: readonly string[]) =>
        keys.flatMap((one) => (one === was ? [now] : one === now ? [] : [one]));
      const keptOrder = rekeyed(loadOrder());
      const keptPick = rekeyed(loadPicked());
      const kept = written(storeOwnFilters(withRenamedOwnFilter(loadOwnFilters(), label, to)));

      if (kept) {
        storeOrderOf(keptOrder);
        storePicked(keptPick);
      }

      return kept;
    },

    removed,

    /** The filter last removed put back as it was and where it was. A hidden one is drawn, as it was to be removed. */
    undoRemoval: () => {
      if (removed !== null && written(storeOwnFilters(removed.own))) {
        storeOrder(removed.order);

        if (removed.picked) {
          storePicked([...loadPicked(), ownKey(removed.label)]);
        }

        if (removed.own.some(({ label, hidden: wasHidden }) => label === removed.label && wasHidden)) {
          setShowHidden(true);
        }
      }
    },

    /** The filters put in a new order, every filter's key first to last, or back in order by name for none. */
    rearrange: (keys: readonly string[]) => written(storeOrderOf(keys)),
  };
}

/** What `useFilters` hands the panel and the dialog. */
export type Filters = ReturnType<typeof useFilters>;

/**
 * The eye on a filter in the Filters panel: open while it is shown, struck through while hidden. `stays` is whether a
 * filter keeps its place as it is hidden, as it does while the hidden ones are shown, so that a second press is on the
 * same eye. There a second press on **Hide** shows the filter again at once, and one on **Unhide** does nothing.
 */
function HideToggle({
  label,
  isHidden,
  stays,
  onToggle,
}: {
  label: string;
  isHidden: boolean;
  stays: boolean;
  onToggle: () => void;
}) {
  const action = isHidden ? 'Unhide' : 'Hide';

  function toggle(event: MouseEvent) {
    if (isHidden || !stays) {
      passOverSecond(event);
    }

    keepFocus('#filtersLabel button, .filters .saved', '.drop');
    onToggle();
  }

  return (
    <button
      type="button"
      class="drop"
      title={action}
      aria-label={`${action} ${label}`}
      onClick={toggle}
      onKeyDown={pressOnce}
    >
      {icon(isHidden ? EYE_OFF_ICON : EYE_ICON)}
    </button>
  );
}

/** The search pressing a filter puts in the box: a built-in's as `filter(Name)`, unless that would not find it. */
const searchOf = (filter: Filter, own: readonly OwnFilter[]): Node =>
  'builtIn' in filter
    ? (referenceTo(filter.builtIn, own) ?? builtInTree(filter.builtIn))
    : ownPressed(filter.label, fromFragment(filter.own.fragment).tree);

/**
 * The keys of the filters whose search the box holds, `tree`, however it got there: the one last `pressed` where it is
 * among them, and otherwise all of them, as two can hold one search and lay its finds out differently. None for an
 * empty box, which asks for no filter.
 */
export function inUse(
  tree: Node,
  filters: readonly Filter[],
  own: readonly OwnFilter[],
  pressed: string | null,
): string[] {
  const linked = (search: Node) => toFragment({ ...emptyState(), tree: laidOut(search) });
  const held = linked(tree);
  const holding = filters.filter((filter) => held !== '' && linked(searchOf(filter, own)) === held).map(filterKey);

  return pressed !== null && holding.includes(pressed) ? [pressed] : holding;
}

/** Six dots, the grip a filter is moved by. Only the Filters panel draws it, so it stays here, not in `icons.tsx`. */
const GRIP_ICON = 'M9 5h0M15 5h0M9 12h0M15 12h0M9 19h0M15 19h0';

/** A pencil, for renaming one of the reader's filters. */
const RENAME_ICON = 'M4 20l1-4.5L16.5 4l3.5 3.5L8.5 19zM14 6.5l3.5 3.5';

/** Where a filter being moved would land: just before the filter under `key`, or just after it. */
export interface Spot {
  key: string;
  after: boolean;
}

/** A filter's card where it stood as a drag began, in the page's coordinates, which a scroll meanwhile leaves be. */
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
 * Where the filter under `key` would land with the pointer at a point on the page. In a column, that is the place of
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

/** The filter dragged by its grip: how far it has come from where it was lifted, and where it would land if new. */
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
 * Moving filters by their grips, dragged with a mouse, a finger or a pen, or stepped with the keys. `every` is every
 * filter in the order drawn, hidden ones too, and `shown` the ones drawn, which are what a move is measured among: a
 * move that would draw them as they are does nothing, and the hidden ones keep their places among the rest. `place`
 * keeps a new order of every filter's key.
 *
 * A mouse lifts a card as soon as it presses the grip, and a finger or a pen once it has held the grip for `HOLD`. A
 * drag moves nothing until it is let go. The lifted card follows the pointer, and Escape puts it back. Meanwhile the
 * rest of a column slide apart where it would land, and the rest of a grid stand still with a bar there. The keys move
 * it at once, a step at a time, and the grip it was moved by keeps the focus wherever the card lands, with a screen
 * reader told where that is.
 */
function useMoving(every: readonly Filter[], shown: readonly Filter[], place: (keys: string[]) => boolean) {
  const grid = useRef<HTMLDivElement>(null);
  const held = useRef<Held | null>(null);
  const refocus = useRef<string | null>(null);
  const [lift, setLift] = useState<Lift | null>(null);
  const [said, setSaid] = useState('');
  const keys = shown.map(filterKey);

  /** The order with `key` moved to `spot`, or null where it would draw the shown filters as they are now. */
  function landing(key: string, spot: Spot | null): string[] | null {
    if (spot === null) {
      return null;
    }

    const drawn = moved(shown, key, spot.key, spot.after);

    return drawn.every((one, index) => one === keys[index]) ? null : moved(every, key, spot.key, spot.after);
  }

  /** Where the filter held would land with the pointer at a point on the page, if anywhere new. */
  function landingAt(x: number, y: number): { spot: Spot; order: string[] } | null {
    const from = held.current;
    const spot = from === null ? null : spotAt(from.places, from.key, x, y);
    const order = from === null ? null : landing(from.key, spot);

    return spot === null || order === null ? null : { spot, order };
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
        setLift({ key: from.key, x, y, to: landingAt(event.pageX, event.pageY)?.spot ?? null });
      } else if (Math.hypot(x, y) > STRAY) {
        letGo();
      }
    },

    /**
     * The pointer let go, landing the card where it would land, if anywhere. A card that never lifted lands nowhere, as
     * a finger let go before `HOLD` may have strayed off its own card.
     */
    drop(event: PointerEvent) {
      const from = held.current;

      if (from?.pointer === event.pointerId) {
        const to = from.lifted ? landingAt(event.pageX, event.pageY) : null;

        letGo();

        if (to !== null) {
          place(to.order);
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

      const now = moved(shown, from.key, to.key, to.after).indexOf(key);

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
     * A key on a grip: an arrow a step earlier or later, and Home and End to the first and the last, as the panel
     * reads, left to right and then down.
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
      const order = target === undefined ? null : landing(key, { key: target, after: to > at });

      if (order === null) {
        return;
      }

      // Set before the move redraws the panel, and only for a move that will: one left set by a key that moved
      // nothing would pull the focus onto this grip at whatever redraws the panel next, typing in the box included.
      refocus.current = key;

      if (place(order)) {
        setSaid(`${label} moved to ${to + 1} of ${keys.length}.`);
      } else {
        refocus.current = null;
      }
    },
  };
}

/**
 * The built-in filters and the reader's own, each a button that lays its search out in the box through `onArrange`
 * and a grip to move it by. `state` is what a built-in's view is worked out against, being the grouping and order the
 * reader has now, and holds the search that says which filter is in use.
 */
export function FiltersPanel({
  filters,
  state,
  folded,
  onFold,
  onArrange,
  onRenamed,
}: {
  filters: Filters;
  state: State;
  folded: boolean;
  onFold: () => void;
  onArrange: (tree: Node, view?: View, text?: string) => void;

  /** Called once a filter is renamed, for the search in the box to go on naming it. */
  onRenamed: (names: Renames) => void;
}) {
  const {
    own,
    hidden,
    order,
    hiddenCount,
    showHidden,
    setShowHidden,
    unsaved,
    setUnsaved,
    changeOwnFilters,
    toggleHidden,
    removeOwnFilter,
    removed,
    undoRemoval,
    rearrange,
  } = filters;

  const isHidden = (entry: Filter) =>
    'builtIn' in entry ? hidden.includes(entry.builtIn.id) : (entry.own.hidden ?? false);

  const every = allFilters(BUILT_IN_FILTERS, own, order);
  const shown = every.filter((entry) => showHidden || !isHidden(entry));
  const arranged = !inNameOrder(BUILT_IN_FILTERS, own, order);
  const moving = useMoving(every, shown, rearrange);
  const { lift } = moving;

  /** The key of the filter last pressed, which tells it from another with the same search. */
  const [pressed, setPressed] = useState<string | null>(null);
  const used = inUse(state.tree, shown, own, pressed);

  /** The name of the reader's filter being renamed, and what a screen reader is told once one has been. */
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renamed, setRenamed] = useState('');
  const gone = renaming !== null && !own.some(({ label }) => label === renaming);

  // Renamed by now, or removed in another tab. Left as it is, the dialog would open by itself on a new filter so named.
  useEffect(() => {
    if (gone) {
      setRenaming(null);
    }
  }, [gone]);

  /** The card a filter is drawn on, with the grip it is moved by ahead of whatever else it holds. */
  function card(entry: Filter, buttons: ComponentChildren) {
    const key = filterKey(entry);
    const lifted = lift?.key === key;
    const { slid, bar } = moving.aside(key);
    const classes = ['saved', isHidden(entry) && 'hidden', lifted && 'lifted', bar];
    const transform = lifted ? `translate(${lift.x}px, ${lift.y}px)` : slid !== 0 && `translateY(${slid}px)`;

    return (
      <span
        key={key}
        data-key={key}
        class={classes.filter(Boolean).join(' ')}
        style={transform === false ? undefined : { transform }}
      >
        <button
          type="button"
          class="grip"
          title="Move"
          aria-label={`Move ${entry.label}`}
          aria-describedby="filtersMoving"
          onPointerDown={(event) => moving.press(key, event)}
          onPointerMove={(event) => moving.drag(event)}
          onPointerUp={(event) => moving.drop(event)}
          onPointerCancel={moving.cancel}
          onLostPointerCapture={moving.cancel}
          onContextMenu={moving.menu}
          onKeyDown={(event) => moving.step(key, entry.label, event)}
        >
          {icon(GRIP_ICON)}
        </button>
        {buttons}
      </span>
    );
  }

  return (
    <section class="panel" aria-labelledby="filtersLabel">
      {/*
       * The heading is the fold control, so the whole row is a click target rather than a small caret beside the
       * label. The button sits inside the `<h2>` as the Events page's group buttons do: the label stays a heading
       * to navigate by, and the button it holds says which way a press goes through `aria-expanded`.
       */}
      <h2 class="label" id="filtersLabel">
        <button type="button" class="fold" aria-controls="filtersBody" aria-expanded={!folded} onClick={onFold}>
          <span class="ico" aria-hidden="true">
            ⭐
          </span>{' '}
          Filters
        </button>
      </h2>
      <div id="filtersBody" hidden={folded}>
        <SendToPhone folded={folded} own={own} hidden={hidden} order={order} />
        <div ref={moving.grid} class={lift === null ? 'filters' : 'filters moving'} onTouchMove={moving.still}>
          {shown.map((entry) => {
            const key = filterKey(entry);
            const search = searchOf(entry, own);

            function press(event: MouseEvent, view: View, text?: string) {
              passOverSecond(event);
              setPressed(key);
              onArrange(search, view, text);
            }

            if ('builtIn' in entry) {
              const { builtIn } = entry;
              const shut = hidden.includes(builtIn.id);

              // A built-in is the site's rather than the reader's, so it can be hidden but not removed: only one of the
              // reader's has a ✕ beside its eye. Where it lands as its search rather than as `filter(Name)`, it does as
              // its query's text, brackets and all, for the box to show when it is typed in.
              const text = referenceTo(builtIn, own) === null ? builtIn.query : '';

              return card(
                entry,
                <>
                  <button
                    type="button"
                    aria-current={used.includes(key) || undefined}
                    onClick={(event) => press(event, builtInView(state, builtIn), text)}
                  >
                    <span>{builtIn.label}</span>
                    <span class="note">{builtIn.note}</span>
                  </button>
                  <HideToggle
                    label={builtIn.label}
                    isHidden={shut}
                    stays={showHidden}
                    onToggle={() => toggleHidden(builtIn.id)}
                  />
                </>,
              );
            }

            // One of the reader's notes what they wrote about it, if anything, where a built-in notes what it finds.
            // It is a link, so it carries how its results were laid out as well, and one saved before links carried
            // that opens ungrouped in Recent.
            const { label, fragment: saved, description } = entry.own;
            const { group, sort } = fromFragment(saved);

            return card(
              entry,
              <>
                <button
                  type="button"
                  aria-current={used.includes(key) || undefined}
                  onClick={(event) => press(event, { group, sort })}
                >
                  <span>{label}</span>
                  {description !== undefined && <span class="note">{description}</span>}
                </button>
                <button
                  type="button"
                  class="rename"
                  title="Rename"
                  aria-label={`Rename ${label}`}
                  onClick={() => {
                    setUnsaved(false);
                    setRenaming(label);
                  }}
                  onKeyDown={pressOnce}
                >
                  {icon(RENAME_ICON)}
                </button>
                <HideToggle
                  label={label}
                  isHidden={entry.own.hidden ?? false}
                  stays={showHidden}
                  onToggle={() => changeOwnFilters((list) => withToggledOwnFilter(list, label))}
                />
                <button
                  type="button"
                  class="drop"
                  aria-label={`Remove the ${label} filter`}
                  onClick={(event) => {
                    passOverSecond(event);
                    keepFocus('.removed button');
                    removeOwnFilter(label);
                  }}
                >
                  ✕
                </button>
              </>,
            );
          })}
        </div>

        <p id="filtersMoving" class="sr">
          Drag it, or use the arrow keys.
        </p>
        <p class="sr" aria-live="polite">
          {moving.said}
        </p>
        <p class="sr" role="status">
          {renamed}
        </p>

        {/* Drawn empty where there is nothing to undo, since a screen reader follows only a region already there. */}
        <p class="tools removed" role="status">
          {removed !== null && (
            <>
              Removed {removed.label}.
              <button
                type="button"
                class="ghost"
                onClick={() => {
                  keepFocus(`.filters [data-key="${CSS.escape(ownKey(removed.label))}"]`, 'button:last-child');
                  undoRemoval();
                }}
              >
                Undo
              </button>
            </>
          )}
        </p>

        {(hiddenCount > 0 || arranged) && (
          <div class="tools">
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
            {arranged && (
              <button
                type="button"
                class="ghost"
                onClick={() => {
                  // A grip, since pressing it again does nothing, where an eye hides its filter.
                  keepFocus('.filters .grip');

                  rearrange([]);
                }}
              >
                Sort by name
              </button>
            )}
          </div>
        )}

        <p class="broken" role="alert" hidden={!unsaved}>
          This browser could not save your filters. To keep this search, bookmark the page: its link holds the search.
        </p>
        {renaming !== null && !gone && (
          <RenamingDialog
            label={renaming}
            filters={filters}
            onRenamed={(to, names) => {
              setPressed((was) => (was === ownKey(renaming) ? ownKey(to) : was));
              setRenamed(`Renamed ${renaming} to ${to}.`);
              onRenamed(names);
            }}
            onClose={() => setRenaming(null)}
          />
        )}
      </div>
    </section>
  );
}

/**
 * The dialog a filter is named in, as it is saved or renamed. A modal `<dialog>` brings the focus trap and Escape, as
 * the Pokédex's does. `children` goes under the name, and `refusals` under what is said of it.
 *
 * `taken` is the filter that keeping this one under the name typed would replace. Names that differ only in case,
 * spaces or punctuation are one filter's to `filter(…)`, though a reader can mean two by them, as by `IV 4*` and
 * `IV 4`. So a filter whose name is written another way is named and asked about before it goes, as is any with `asks`.
 *
 * A built-in's name is only told of, since both filters stay: `filter(…)` finds the reader's own from then on, in the
 * searches saved before it as well.
 */
function NamingDialog({
  dialogRef,
  title,
  name,
  taken,
  asks = false,
  onName,
  onKeep,
  onClose,
  children,
  refusals,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  title: string;
  name: string;
  taken: OwnFilter | undefined;
  asks?: boolean;
  onName: (name: string) => void;
  onKeep: () => void;
  onClose: () => void;
  children?: ComponentChildren;
  refusals: ComponentChildren;
}) {
  const titled = useId();
  const [asking, setAsking] = useState(false);
  const unreadable = name.trim() !== '' && !referable(name);

  /** The name of the filter to be replaced where it is written another way, or null. */
  const other = taken === undefined || taken.label === name.trim() ? null : taken.label;
  const toAsk = other !== null || (asks && taken !== undefined);
  const asked = asking && toAsk;
  const builtIn = taken === undefined ? BUILT_IN_FILTERS.find(({ label }) => sameName(label, name)) : undefined;

  return (
    <dialog
      ref={dialogRef}
      class="modal naming"
      aria-labelledby={titled}
      {...closeOnBackdrop}
      onClose={() => {
        setAsking(false);
        onClose();
      }}
    >
      {/* Enter held down would save a name as the dialog opens on it, or answer what Save asks. */}
      <form
        onKeyDown={pressOnce}
        onSubmit={(event) => {
          event.preventDefault();

          if (toAsk && !asking) {
            setAsking(true);
          } else {
            onKeep();
          }
        }}
      >
        <h2 id={titled}>{title}</h2>
        <input
          class="field"
          aria-label="Name"
          placeholder="Name"
          value={name}
          autocomplete="off"
          autofocus
          onInput={(event) => {
            onName(event.currentTarget.value);
            setAsking(false);
          }}
        />
        {children}
        {/* Drawn empty until there is something to say, since a screen reader follows only a region already there. */}
        <p class="help" role="status">
          {asked
            ? other === null
              ? `You already have a filter called ${name.trim()}. Replace it?`
              : `Your filter ${other} counts as the same name. Replace it?`
            : other !== null
              ? `This replaces your filter ${other}, which counts as the same name.`
              : taken !== undefined
                ? 'This replaces your filter with that name.'
                : builtIn !== undefined &&
                  `The site has a filter called ${builtIn.label}. Searches that use that name will use yours instead.`}
        </p>
        <p class="broken" role="alert" hidden={!unreadable}>
          A search can't name this filter. Leave out , &amp; | ! ; : and brackets.
        </p>
        {refusals}
        {/* The second press of a double click would press a filter behind the dialog, or answer what Save asks. */}
        <div class="buttons" onClick={passOverSecond}>
          <button type="button" class="use" onClick={() => dialogRef.current?.close()}>
            Cancel
          </button>
          <button type="submit" class="confirm" disabled={name.trim() === '' || unreadable}>
            {asked ? 'Replace' : 'Save'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/**
 * A new name for the reader's filter under `label`, opened as it is drawn. A name another of their filters has is
 * asked about however it is written, since a reader putting a name right does not mean to lose a filter by it, where
 * one saving a search again under a name does mean the one it has.
 *
 * `onRenamed` is called with the name it has once that is stored, and what becomes of the old one in a search.
 */
function RenamingDialog({
  label,
  filters: { own, unsaved, renameOwnFilter },
  onRenamed,
  onClose,
}: {
  label: string;
  filters: Filters;
  onRenamed: (to: string, names: Renames) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [naming, setNaming] = useState(label);
  const [looping, setLooping] = useState(false);
  const to = naming.trim();

  useEffect(() => {
    ref.current?.showModal();
    ref.current?.querySelector('input')?.select();
  }, []);

  /** The filter renamed, the dialog staying open on a refusal to say so, as the saving one does. */
  function rename() {
    if (to === label) {
      ref.current?.close();

      return;
    }

    const list = loadOwnFilters();
    const after = withRenamedOwnFilter(list, label, to);
    const loops = after.some((one) => one.label === to && refersToItself(one, after));

    setLooping(loops);

    if (!loops && renameOwnFilter(label, to)) {
      ref.current?.close();

      // The focus is back on the pencil, which goes as the card is drawn anew under the new name.
      keepFocus(`.filters [data-key="${CSS.escape(ownKey(to))}"]`, '.rename');
      onRenamed(to, renames(list, label, to));
    }
  }

  return (
    <NamingDialog
      dialogRef={ref}
      title="Rename filter"
      name={naming}
      taken={own.find((one) => one.label !== label && sameName(one.label, to))}
      asks
      onName={(name) => {
        setNaming(name);
        setLooping(false);
      }}
      onKeep={rename}
      onClose={onClose}
      refusals={
        <>
          <p class="broken" role="alert" hidden={!looping}>
            This filter's search uses a filter with that name, so it would use itself. Pick another name.
          </p>
          <p class="broken" role="alert" hidden={!unsaved}>
            This browser could not save the new name.
          </p>
        </>
      }
    />
  );
}

/**
 * The name to save the search under as a filter. The page opens it through `dialogRef`; whatever was typed is dropped
 * when it closes, so the next time starts blank.
 *
 * `fragment` is the arrangement to keep. Saving over a filter replaces its description too, so `describing` is `null`
 * until the reader types in that box, which until then shows the description of the filter being replaced. A blank one
 * is `undefined`, which `JSON.stringify` leaves out of what is stored.
 *
 * `onSaved` is called with a filter once it is saved, for the page to say so: the Filters panel it goes in can be
 * folded. Its fragment is `fragment`, but for a reference to the filter it was saved over (`withoutItself`).
 */
export function SavingDialog({
  dialogRef,
  filters,
  fragment,
  onSaved,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  filters: Filters;
  fragment: string;
  onSaved: (filter: OwnFilter) => void;
}) {
  const [naming, setNaming] = useState('');
  const [describing, setDescribing] = useState<string | null>(null);
  const [looping, setLooping] = useState(false);
  const { own, unsaved, changeOwnFilters } = filters;
  const replaced = own.find(({ label }) => sameName(label, naming.trim()));
  const description = describing ?? replaced?.description ?? '';

  /**
   * The pills saved as a filter under the name typed, the dialog staying open on a refusal to say so. A filter that
   * would still refer to itself, directly or through others, is refused before anything is written.
   */
  function saveFilter() {
    const typed = { label: naming.trim(), fragment, description: description.trim() || undefined };
    const filter = withoutItself(typed, loadOwnFilters());
    const loops = refersToItself(filter, loadOwnFilters());

    setLooping(loops);

    if (!loops && changeOwnFilters((list) => withOwnFilter(list, filter))) {
      dialogRef.current?.close();
      onSaved(filter);
    }
  }

  return (
    <NamingDialog
      dialogRef={dialogRef}
      title="Save as a filter"
      name={naming}
      taken={replaced}
      onName={(name) => {
        setNaming(name);
        setLooping(false);
      }}
      onKeep={saveFilter}
      onClose={() => {
        setNaming('');
        setDescribing(null);
        setLooping(false);
      }}
      refusals={
        <>
          <p class="broken" role="alert" hidden={!looping}>
            This search uses the filter you are saving, so it would use itself. Take that filter out, or save under
            another name.
          </p>
          <p class="broken" role="alert" hidden={!unsaved}>
            This browser could not save it. To keep this search, bookmark the page: its link holds the search.
          </p>
        </>
      }
    >
      <input
        class="field"
        aria-label="Description"
        placeholder="Description (optional)"
        value={description}
        autocomplete="off"
        onInput={(event) => setDescribing(event.currentTarget.value)}
      />
    </NamingDialog>
  );
}
