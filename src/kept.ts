/**
 * State a page keeps with its history entry for as long as the document is open, so that Back and Forward return to it
 * as the reader left it. A reload or a link starts from the default again, which is what sets it apart from the state a
 * page writes to its address or to `history.state`.
 *
 * The entry goes by its key in the Navigation API, which stays the same as `replaceQuery` writes over the address. A
 * browser without the API keeps nothing.
 */

import { useLayoutEffect, useState } from 'preact/hooks';

const kept = new Map<string, unknown>();

/** What `name` is kept under for the current history entry. */
function slot(name: string) {
  const entry = 'navigation' in window ? navigation.currentEntry : null;

  return entry && `${entry.key} ${name}`;
}

/** `useState` for a value kept with the history entry, under a `name` no other on the page has. */
export function useKept<T>(name: string, initial: T) {
  const at = slot(name);
  const state = useState<T>(() => (at !== null && kept.has(at) ? (kept.get(at) as T) : initial));
  const [value] = state;

  // A layout effect, so that it is kept before the reader can go anywhere else. For a new entry as well as a new value,
  // since a link from a page to itself can add one and leave what the page shows as it is.
  useLayoutEffect(() => {
    if (at !== null) {
      kept.set(at, value);
    }
  }, [at, value]);

  return state;
}

/**
 * Where something that moves on its own was left at this history entry, such as how far down a box is scrolled, or
 * undefined where it has not been, and what keeps where it is now. No state, since a move draws nothing.
 */
export function useKeptPlace<T>(name: string) {
  const [left] = useState(() => {
    const at = slot(name);

    return at === null ? undefined : (kept.get(at) as T | undefined);
  });

  const keep = (place: T) => {
    const at = slot(name);

    if (at !== null) {
      kept.set(at, place);
    }
  };

  return [left, keep] as const;
}
