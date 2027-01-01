/**
 * How the reader has the sidebar's list: the groups open in it, how far down it they are and the element of each row.
 * The page's rather than the sidebar's own, since selecting an entry opens the groups above it, whoever selects it.
 */

import type { RefObject } from 'preact';
import { useRef } from 'preact/hooks';

import { useKept, useKeptScroll } from '../kept.js';
import { groupKeys, type Loaded } from './map-entries.js';

export type List = ReturnType<typeof useList>;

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
  const [left, keepPlace] = useKeptScroll('list');

  /** Whether they have come back and the list is yet to be drawn as they left it. */
  const returning = useRef(left !== undefined);

  /** Each row's element, for scrolling the first of a selection into view. Keyed by entry id. */
  const elements = useRef(new Map<string, HTMLElement>());

  /** The continent and country group keys an entry's row sits under, so selecting it can open both. */
  function keysAbove(id: string): readonly string[] {
    const held = loadedRef.current;
    const country = [...(held?.routes ?? []), ...(held?.waypoints ?? [])].find((entry) => entry.id === id)?.country;

    return country === undefined ? [] : groupKeys(country);
  }

  /** Open the groups above some entries' rows, unless the reader has come back, who has the list as they left it. */
  function openAbove(ids: readonly string[]) {
    if (!returning.current) {
      setOpened((was) => ({ ...was, keys: new Set([...was.keys, ...ids.flatMap(keysAbove)]) }));
    }
  }

  const focusRow = (id: string) => elements.current.get(id)?.querySelector<HTMLElement>('.name')?.focus();

  return { opened, setOpened, left, keepPlace, returning, elements, openAbove, focusRow };
}
