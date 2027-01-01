/** What is left off the Map page's map and list: the entries the reader has hidden and those of a dismissed event. */

import { useEffect, useState } from 'preact/hooks';

import { useEventStore } from '../event-store.js';
import { keepFocus } from '../focus.js';
import { HIDDEN_KEYS, loadHidden, toggleHidden, type Kind } from '../hidden-entries.js';
import { useKept } from '../kept.js';
import type { Route, Waypoint } from '../routes.js';
import { onSavedElsewhere } from '../saved-elsewhere.js';
import type { Loaded, Row, RouteEntry, WaypointEntry } from './map-entries.js';
import type { Selection } from './map-selection.js';
import type { Toasts } from './map-toast.js';

/** Which of the entries `loaded` are hidden, and hiding one, which is let go of first where it is selected. */
export function useHiding(
  loaded: Loaded | null,
  { chosen, letGo }: Pick<Selection, 'chosen' | 'letGo'>,
  { say, warn }: Pick<Toasts, 'say' | 'warn'>,
) {
  /** What the reader has hidden from the map, the list and the PGSharp backup, as storage has it. */
  const [hidden, setHidden] = useState(loadHidden);

  /** Whether the hidden entries are shown, faded, for the reader to put back. Not stored, nor is the Search page's. */
  const [showHidden, setShowHidden] = useKept('showHidden', false);

  /**
   * Every entry added for a dismissed event is hidden too, here as in the PGSharp backup. Read-only here: dismissing an
   * event is the Events page's job, and a round trip through this page would only lose the context the badge there
   * carries.
   *
   * The store's own set rather than what storage holds, so a dismissal the browser refused to save — full quota or
   * blocked storage — is among them. Once it has loaded it knows a renamed event by the new ID the GPX files already
   * name, so until then an entry of one is still shown.
   */
  const dismissedEvents = useEventStore().dismissedIDs;

  useEffect(() => onSavedElsewhere(Object.values(HIDDEN_KEYS), () => setHidden(loadHidden())), []);

  const isDismissed = ({ event }: Route | Waypoint) => event !== '' && dismissedEvents.has(event);
  const isHidden = (kind: Kind, entry: Route | Waypoint) => hidden[kind].has(entry.fullName) || isDismissed(entry);

  /**
   * Whether an entry is on the map. One selected is even while it is hidden, so a link to it has something to land on
   * and whatever is selected can always be seen.
   */
  const isDrawn = (kind: Kind, entry: RouteEntry | WaypointEntry) =>
    showHidden || chosen.has(entry.id) || !isHidden(kind, entry);

  const hiddenCount = [
    ...(loaded?.routes ?? []).filter((route) => isHidden('routes', route)),
    ...(loaded?.waypoints ?? []).filter((waypoint) => isHidden('waypoints', waypoint)),
  ].length;

  /**
   * Showing the hidden ones ends once none is left hidden, as the toggle is taken away. Left on, it would draw the next
   * one hidden faded in place, a press that seemed to do nothing. Not while the entries load, with none counted yet.
   */
  useEffect(() => {
    if (loaded !== null && hiddenCount === 0) {
      setShowHidden(false);
    }
  }, [loaded, hiddenCount]);

  /** Hide an entry from the map, the list and the PGSharp backup, or put it back. */
  function hide(row: Row) {
    const next = toggleHidden(row.kind, row.fullName);

    if (next === null) {
      warn('This browser could not save that');

      return;
    }

    const out = next[row.kind].has(row.fullName);

    if (out && !showHidden) {
      keepFocus('#sidebar input[type="search"], .route', '.eye');
      letGo([row.id]);
    }

    setHidden(next);
    say(`“${row.title}” is ${out ? 'hidden' : 'shown again'}`, true, out ? row : null);
  }

  return {
    hidden,
    hiddenCount,
    showHidden,
    setShowHidden,
    dismissedEvents,
    isDismissed,
    isHidden,
    isDrawn,
    hide,
  };
}

export type Hiding = ReturnType<typeof useHiding>;
