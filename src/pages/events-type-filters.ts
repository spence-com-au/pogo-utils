/** Which event types the Events page shows, as the type chips switch them on and off. */

import { useState } from 'preact/hooks';

import { byCodeUnit } from '../code-unit.js';
import { hiddenFor, hiddenToEdit, type Prefs, type View } from '../event-prefs.js';
import type { ParsedEvent } from '../event-schedule.js';
import type { EventStore } from '../event-store.js';

/**
 * The type chips, from the categories the event feed currently carries. Each is keyed by the `eventType` slug,
 * which is what the type filters store and the colours are keyed by, and labelled with the human `heading` — so the
 * pairing is read off the events rather than kept as a second list that could drift. An event the event feed gives no
 * heading still gets a chip, labelled with its slug as the badge on its card is, until one of its type carries a
 * heading to put there instead.
 *
 * The entries are sorted by label rather than the keys, so the chips read alphabetically as a reader sees them, and
 * the comparator is spelled out because a bare `.sort()` over pairs would stringify each one whole.
 */
export function typesIn(events: readonly ParsedEvent[]) {
  const labels = new Map<string, string>();

  for (const ev of events) {
    const label = labels.get(ev.eventType);

    if (label === undefined || (label === ev.eventType && ev.heading)) {
      labels.set(ev.eventType, ev.heading || ev.eventType);
    }
  }

  return [...labels].sort(([, a], [, b]) => byCodeUnit(a, b));
}

/** The types hidden in `view`, and what the filter panel does to them. */
export function useTypeFilters(store: EventStore, prefs: Prefs, view: View) {
  /**
   * The types unhidden for this visit, by an `?event=` link to land on its event or by **Show them** over a search, let
   * through on every view while storage goes on hiding them. Held here rather than taken out of the stored set, which
   * every chip writes back whole, so no click can save them.
   */
  const [unhidden, setUnhidden] = useState<ReadonlySet<string>>(new Set());

  /** The types the chips draw as off and the tracks drop a row for: the stored set, less the ones unhidden for now. */
  const hidden = new Set([...hiddenFor(prefs, view)].filter((eventType) => !unhidden.has(eventType)));

  /**
   * Switch which hidden-type set the chips edit and the views read. Persisted because the sets it chooses between are:
   * a scope falling back to global on reload would leave per-view filtering saved and silently out of force, which is
   * worse than not having offered it.
   */
  function setScope(next: Prefs['filterScope']) {
    prefs.filterScope = next;
    store.commit('filterScope');
  }

  function toggleType(eventType: string) {
    const stored = hiddenFor(prefs, view);

    // An unhidden type's chip shows as on whatever storage says, so a click on it turns it off. Where storage hides the
    // type already, dropping the un-hide is all that takes.
    if (unhidden.has(eventType)) {
      setUnhidden(new Set([...unhidden].filter((type) => type !== eventType)));

      if (stored.has(eventType)) {
        return;
      }
    }

    const edited = hiddenToEdit(prefs, view);

    if (!edited.delete(eventType)) {
      edited.add(eventType);
    }

    // Named from the scope rather than the set, so the two cannot disagree about where a click just went — the one way
    // a chip could take effect and then not survive a reload.
    store.commit(prefs.filterScope === 'view' ? 'hiddenByView' : 'hiddenTypes');
  }

  return { unhidden, setUnhidden, hidden, setScope, toggleType };
}
