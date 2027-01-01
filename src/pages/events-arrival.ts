/**
 * Arriving on the Events page by a link to one event, `#/events?event=<eventID>`, as the Map page and the notifications
 * have them.
 */

import { useEffect, useRef, useState } from 'preact/hooks';

import type { ParsedEvent } from '../event-schedule.js';
import { eventNamed, type EventStore } from '../event-store.js';

/**
 * The event a link has narrowed the page to, and how the link gets there. `onLand` is called with that event as the
 * link lands on it, for the page to show it whatever it was showing before.
 */
export function useArrival(store: EventStore, onLand: (match: ParsedEvent) => void) {
  const { events } = store;

  /**
   * An `?event=` the fragment named and the feed had not yet arrived to apply. Held rather than re-read so the arrival
   * is spent once: a ten-minute re-fetch must not re-apply it over whatever the reader has since typed.
   */
  const pending = useRef<string | null>(null);

  /** Whether that link named an event neither file lists, which the count line says until the reader moves on. */
  const [unlisted, setUnlisted] = useState(false);

  /**
   * The ID of the event that link landed on while the reader has left the search box as the link filled it, which
   * narrows the page to it: the names of other events can hold its own, as "Super Mega Raid Day" holds "Raid Day".
   */
  const [linked, setLinked] = useState<string | null>(null);

  /** That event as the last load has it, which a rename since the link landed has given another ID and name. */
  const linkedEvent = linked === null ? undefined : eventNamed(events, linked);

  /** Whether an event is the one a link landed on, or any while none is. */
  const isLinked = (ev: ParsedEvent) => linked === null || ev === linkedEvent;

  /** Land on the event the link names, once it is there to find. */
  function apply(against: readonly ParsedEvent[]) {
    const id = pending.current;
    const match = id === null ? undefined : eventNamed(against, id);

    if (match === undefined) {
      return;
    }

    pending.current = null;
    setLinked(match.eventID);
    onLand(match);
  }

  /**
   * Follow a link to the event `id`, or leave the last one behind for `null`, whether its event is showing, unlisted or
   * one a load may yet bring. Answers whether the link waits for a load, its event not being among the ones here.
   */
  function follow(id: string | null) {
    pending.current = id;
    setUnlisted(false);

    if (id === null) {
      setLinked(null);
    }

    apply(events);

    return pending.current !== null;
  }

  /** Called as each load ends, to land on the event it may have brought. */
  function loaded() {
    apply(store.events);

    // A link that lands on nothing is spent too, unless the load missed a file, which may be the one its event is in.
    if (pending.current !== null && store.complete) {
      pending.current = null;
      setUnlisted(true);
    }
  }

  // A load still going applies the arrival once it ends, which would acknowledge an event the reader has left unseen.
  useEffect(
    () => () => {
      pending.current = null;
    },
    [],
  );

  return { linkedEvent, isLinked, unlisted, follow, loaded };
}
