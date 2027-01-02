/**
 * What the Map page's list keeps from one drawing to the next: which of its groups are open, how far down it was left
 * and each row's element.
 *
 * Two hooks, since a selection opens the groups above its rows and the list goes by what is selected in turn. The page
 * calls both, rather than have `Sidebar` run the effects of the second: a page drawn again runs the effects it has
 * still to run before it reads its state, where those of a component inside it come after. A filter typed and taken out
 * again within a frame would then leave the groups open that it was typed for.
 */

import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';

import { continentOf } from '../countries.js';
import { eventStore } from '../event-store.js';
import { useKept, useKeptPlace } from '../kept.js';
import type { Groups, Loaded, Row } from './map-entries.js';
import type { Selection } from './map-selection.js';

/** The list's own state, and what opens and closes its groups. */
export function useList(loadedRef: RefObject<Loaded | null>) {
  /**
   * Which groups are open, and the filter's term and the rows it found that they were opened for. Everything starts
   * closed, and the filter reopens whatever still has rows in it.
   */
  const [opened, setOpened] = useKept<{ term: string; found: string; keys: ReadonlySet<string> }>('opened', {
    term: '',
    found: '',
    keys: new Set(),
  });

  /** How far down the list was when the reader left it, where they have come back to it. */
  const [left, keepPlace] = useKeptPlace<number>('list');

  /** Whether they have come back and the list is yet to be drawn as they left it. */
  const returning = useRef(left !== undefined);

  /** Each row's element, for scrolling the first of a selection into view. Keyed by entry id. */
  const rows = useRef(new Map<string, HTMLElement>());

  /** The continent and country group keys an entry's row sits under, so selecting it can open both. */
  function groupKeys(id: string): readonly string[] {
    const held = loadedRef.current;
    const country = [...(held?.routes ?? []), ...(held?.waypoints ?? [])].find((entry) => entry.id === id)?.country;

    if (country === undefined) {
      return [];
    }

    const continent = continentOf(country);

    return [continent, `${continent}/${country}`];
  }

  /** Opens the groups above the rows of some entries, unless the reader has come back to the list as they left it. */
  function openAbove(ids: readonly string[]) {
    if (!returning.current) {
      setOpened((was) => ({ ...was, keys: new Set([...was.keys, ...ids.flatMap(groupKeys)]) }));
    }
  }

  const toggle = (key: string) =>
    setOpened((was) => {
      const next = new Set(was.keys);

      if (!next.delete(key)) {
        next.add(key);
      }

      return { ...was, keys: next };
    });

  return { opened, setOpened, left, keepPlace, returning, rows, groupKeys, openAbove, toggle };
}

export type List = ReturnType<typeof useList>;

/** How far down the window an element is, or null for none. */
const topOf = (element: Element | undefined) => element?.getBoundingClientRect().top ?? null;

/** The boxes that can scroll the list: the whole sidebar on a phone, and the list alone elsewhere. */
const boxes = () => [...document.querySelectorAll('#sidebar, #list')];

/** Where the list is scrolled to. */
interface Place {
  box: Element;

  /** The first row or heading in sight, and how far down the box it starts, which is above it for one half in sight. */
  first: Element;
  down: number;

  /** Whether the row that is selected is in sight. */
  picked: boolean;
}

/** Where the list is scrolled to in the box that scrolls it, or null where nothing is in sight. */
function placeOf(row: Element | undefined): Place | null {
  const box = boxes().find((one) => getComputedStyle(one).overflowY === 'auto');

  if (box === undefined) {
    return null;
  }

  const { top, bottom } = box.getBoundingClientRect();

  const inSight = (one: Element) => {
    const at = one.getBoundingClientRect();

    return at.height > 0 && at.bottom > top && at.top < bottom;
  };

  const first = [...box.querySelectorAll('.continent, .country, .route')].find(inSight);

  return first === undefined
    ? null
    : { box, first, down: first.getBoundingClientRect().top - top, picked: row !== undefined && inSight(row) };
}

/** Has the list follow what is `loaded`, what is `selected` and the `term` in the filter. */
export function useListUpdates(
  { opened, setOpened, left, keepPlace, returning, rows, groupKeys }: Omit<List, 'openAbove' | 'toggle'>,
  loaded: Loaded | null,
  { selected }: Pick<Selection, 'selected'>,
  term: string,
  all: readonly Row[],
  groups: Groups,
) {
  /** Put the list back where the reader left it. */
  useLayoutEffect(() => {
    if (loaded !== null) {
      keepPlace(left ?? 0);

      for (const box of boxes()) {
        box.scrollTop = left ?? 0;
      }
    }
  }, [loaded]);

  const first = selected[0] ?? '';

  /** Where in the window the row last scrolled to was put, which it has left once the reader scrolls. */
  const putAt = useRef<number | null>(null);

  // Read before the rows are drawn again, since what is drawn can move them too.
  const stayed = putAt.current !== null && topOf(rows.current.get(first)) === putAt.current;

  function scrollToFirst() {
    const row = rows.current.get(first);

    row?.scrollIntoView({ block: 'nearest' });
    putAt.current = topOf(row);
  }

  /**
   * The first of a selection, scrolled to once the groups above it are open, which is the render this runs after. A
   * frame later still, since a press that empties the filter then has every other group closed, moving the row. Not for
   * one the address had as the reader came back, who may have scrolled on from it.
   */
  useEffect(() => {
    if (first !== '' && !returning.current) {
      requestAnimationFrame(scrollToFirst);
    }

    if (loaded !== null) {
      returning.current = false;
    }
  }, [selected, loaded]);

  const place = useRef<Place | null>(null);

  /** Notes where the list is, which it is no longer by the time the window is heard to be another size. */
  const note = () => {
    place.current = placeOf(rows.current.get(first));
  };

  // What is drawn moves the rows, and a row can be selected with no scroll.
  useEffect(note);

  /**
   * Turning a phone has the other of the two boxes scroll, which starts at its top, so the list is put back at the row
   * it was at. The one selected stays in sight as well, where a box less tall would end above it.
   */
  useEffect(() => {
    const scrolled = ({ target }: Event) => {
      if (boxes().includes(target as Element)) {
        note();

        // Of the box that scrolls now, since the other goes back to its top as it stops.
        if (place.current !== null) {
          keepPlace(place.current.box.scrollTop);
        }
      }
    };

    const resized = () => {
      const was = place.current;
      const now = placeOf(undefined);

      if (was !== null && now !== null && now.box !== was.box) {
        now.box.scrollTop += was.first.getBoundingClientRect().top - now.box.getBoundingClientRect().top - was.down;

        if (was.picked) {
          rows.current.get(first)?.scrollIntoView({ block: 'nearest' });
        }
      }

      note();
    };

    // A scroll is heard by the window only on its way down to the box.
    addEventListener('scroll', scrolled, { capture: true, passive: true });
    addEventListener('resize', resized);

    return () => {
      removeEventListener('scroll', scrolled, { capture: true });
      removeEventListener('resize', resized);
    };
  }, [first]);

  /**
   * Scrolled to again as the events load, unless the reader has scrolled since. The rows then say their events' names
   * rather than their IDs, and one that wraps onto another line pushes those below it down.
   */
  useLayoutEffect(() => {
    if (stayed) {
      scrollToFirst();
    }
  }, [eventStore.events]);

  /** The rows the filter leaves, by their ids, or nothing while it is empty and leaves them all. */
  const found = term === '' ? '' : all.flatMap(({ id, hit }) => (hit ? [id] : [])).join(' ');

  /**
   * Every group reopened for the rows the filter leaves, the hidden ones among them for when they are shown, and
   * everything but what is selected closed again when the box is emptied, so a reader's own collapsing lasts until the
   * next keystroke. Keyed on the term and on the rows it finds, for one typed before the entries arrive or before the
   * events that name some of them do, so it is those changing that resets them rather than any of the other reasons
   * this component renders. Nor does coming back to the page, whose groups were opened for the term it still has.
   */
  useEffect(() => {
    if (loaded === null || (term === opened.term && found === opened.found)) {
      return;
    }

    if (term === '') {
      setOpened({ term, found, keys: new Set(selected.flatMap(groupKeys)) });

      return;
    }

    const next = new Set<string>();

    for (const [continent, countries] of groups) {
      for (const [country, held] of countries) {
        if (held.some((row) => row.hit)) {
          next.add(continent);
          next.add(`${continent}/${country}`);
        }
      }
    }

    setOpened({ term, found, keys: next });
  }, [term, found, loaded]);
}
