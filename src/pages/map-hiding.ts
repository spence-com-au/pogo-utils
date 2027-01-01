/** Which entries are hidden from the Map page, and whether they are shown all the same. */

import { useEffect, useState } from 'preact/hooks';

import { useEventStore } from '../event-store.js';
import { HIDDEN_KEYS, loadHidden, type Hidden, type Kind } from '../hidden-entries.js';
import { useKept } from '../kept.js';
import type { Route, Waypoint } from '../routes.js';
import { onSavedElsewhere } from '../saved-elsewhere.js';

export interface Hiding {
  /** What the reader has hidden from the map, the list and the PGSharp backup, as storage has it. */
  hidden: Hidden;

  /**
   * Every entry added for a dismissed event is hidden too, here as in the PGSharp backup. Read-only here: dismissing an
   * event is the Events page's job, and a round trip through this page would only lose the context the badge there
   * carries.
   *
   * The store's own set rather than what storage holds, so a dismissal the browser refused to save — full quota or
   * blocked storage — is among them. Once it has loaded it knows a renamed event by the new ID the GPX files already
   * name, so until then an entry of one is still shown.
   */
  dismissed: ReadonlySet<string>;

  /** Whether the hidden entries are shown, faded, for the reader to put back. Not stored, nor is the Search page's. */
  showHidden: boolean;
}

/** What is hidden, and how the page changes what it has of it. */
export function useHiding() {
  const [hidden, setHidden] = useState(loadHidden);
  const [showHidden, setShowHidden] = useKept('showHidden', false);
  const dismissed = useEventStore().dismissedIDs;

  useEffect(() => onSavedElsewhere(Object.values(HIDDEN_KEYS), () => setHidden(loadHidden())), []);

  const hiding: Hiding = { hidden, dismissed, showHidden };

  return { hiding, setHidden, setShowHidden };
}

export const isDismissed = ({ event }: Route | Waypoint, { dismissed }: Hiding) => event !== '' && dismissed.has(event);

export const isHidden = (kind: Kind, entry: Route | Waypoint, hiding: Hiding) =>
  hiding.hidden[kind].has(entry.fullName) || isDismissed(entry, hiding);

/**
 * Whether an entry is on the map. One of the `chosen`, which are those selected, is even while it is hidden, so a link
 * to it has something to land on and whatever is selected can always be seen.
 */
export const isDrawn = (
  kind: Kind,
  entry: (Route | Waypoint) & { id: string },
  chosen: ReadonlySet<string>,
  hiding: Hiding,
) => hiding.showHidden || chosen.has(entry.id) || !isHidden(kind, entry, hiding);
