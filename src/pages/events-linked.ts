/**
 * What the Events page's search box holds, which the address carries too, and the one event an `?event=` link lands on,
 * which fills the box with its name.
 */

import { useEffect, useRef, useState } from 'preact/hooks';

import type { ParsedEvent } from '../event-schedule.js';
import { eventNamed, isNew, type EventStore } from '../event-store.js';
import { replaceHeld, replaceQuery } from '../router.js';
import type { Filters } from './events-filters.js';

/** The search a fragment carries, which is typed into the box as the page opens. */
const searchIn = (fragment: string) => new URLSearchParams(fragment).get('q') ?? '';

/** Whether the reader has picked a view at this history entry, which then has the say over the link's own. */
const hasPicked = () => (history.state as { picked?: unknown } | null)?.picked === true;

/**
 * The search box and the link, read off the `fragment` the page was opened at or has since been sent to. `load` is the
 * page's own, which has to call `landed` as each load ends for the link to land on an event the load brings.
 */
export function useLinked(
  fragment: string,
  store: EventStore,
  load: (eventsLoad: Promise<void>) => Promise<void>,
  { unfold, showLinked }: Pick<Filters, 'unfold' | 'showLinked'>,
) {
  const { events } = store;

  /**
   * Whether an `?event=` link has shown the cards over the saved view. Only the cards can be made to draw any event, so
   * that is where a link lands. Held for the visit rather than saved, so the next one opens on the reader's choice, as
   * does a reload of the link or Back to it once they have picked a view there, which `hasPicked` says.
   */
  const [arrived, setArrived] = useState(false);

  /** What was last typed in the search box, which the address carries too, or a link's event's name as it landed. */
  const [entered, setEntered] = useState(() => searchIn(fragment));

  /**
   * The ID of the event that link landed on while the reader has left the search box as the link filled it, which
   * narrows the page to it: the names of other events can hold its own, as "Super Mega Raid Day" holds "Raid Day".
   */
  const [linked, setLinked] = useState<string | null>(null);

  /** That event as the last load has it, which a rename since the link landed has given another ID and name. */
  const linkedEvent = linked === null ? undefined : eventNamed(events, linked);

  /**
   * An `?event=` the fragment named and the feed had not yet arrived to apply. Held rather than re-read so the arrival
   * is spent once: a ten-minute re-fetch must not re-apply it over whatever the reader has since typed.
   */
  const pending = useRef<string | null>(null);

  /** The ID in a link that landed on nothing, as neither file listed its event, until the reader moves on. */
  const [unfound, setUnfound] = useState<string | null>(null);

  /** Change the search, which opens every status bucket again, so that none hides what it finds. */
  function searchFor(text: string) {
    setEntered(text);
    unfold();
  }

  /**
   * A link from the Map page arrives as `#/events?event=<eventID>` and lands by searching for that event's name.
   * Reusing the search box rather than scrolling to the card leaves the term visible, and emptying it is how a reader
   * already knows to get the other cards back. Until they edit it, only that event is shown. The event is always there
   * to find, the linter rejecting a `<pgr:event>` naming an ID neither `data/events.json` nor the feed carries, though
   * it may be gone by the time a link kept elsewhere, such as a bookmark, is followed.
   */
  function applyPending(against: readonly ParsedEvent[]) {
    const id = pending.current;
    const match = id === null ? undefined : eventNamed(against, id);

    if (match === undefined) {
      return;
    }

    pending.current = null;

    searchFor(match.name);
    setLinked(match.eventID);
    setArrived(!hasPicked());
    showLinked(match);

    // Arriving on the event is reading it, as opening its card is. A notification's link relies on this to take itself
    // off the list, and a shared link would otherwise leave the card marking an event the reader is looking at as new.
    if (isNew(store.prefs, match)) {
      store.acknowledge([match]);
    }
  }

  // The fragment's `?event=` is read before the first fetch, so the arrival is applied as soon as there is a feed to
  // find the event in. A link followed from this page changes only the fragment, so this lands that too, and what the
  // last one filled in goes first, as the event this one names may not be listed.
  useEffect(() => {
    pending.current = new URLSearchParams(fragment).get('event');
    setUnfound(null);
    searchFor(searchIn(fragment));
    setLinked(null);
    applyPending(events);

    // The events here may be from before the link's was added, so a fresh load is what says whether it is listed.
    void load(pending.current === null ? store.ensureLoaded() : store.load());

    // A load still going applies the arrival once it ends, which would acknowledge an event the reader has left unseen.
    return () => {
      pending.current = null;
    };
  }, [fragment]);

  return {
    arrived,

    /**
     * Whether neither file lists that link's event, which the count line says. A later load can bring the event, which
     * ends this and leaves the page as the reader has it, the link being spent.
     */
    unlisted: unfound !== null && eventNamed(events, unfound) === undefined,

    /** What the search box holds, which for an event a link landed on is the name it goes by now. */
    search: linkedEvent?.name ?? entered,

    /** Whether an event is the one a link landed on, or any while none is. */
    isLinked: (ev: ParsedEvent) => linked === null || ev === linkedEvent,

    /** Land the link on an event the load that has just ended brought. */
    landed: () => {
      applyPending(store.events);

      // A link that lands on nothing is spent too, unless the load missed a file, which may be the one its event is in.
      if (pending.current !== null && store.complete) {
        setUnfound(pending.current);
        pending.current = null;
      }
    },

    /** Put what the reader typed in the box. */
    type: (typed: string) => {
      // A search leaves the link behind, whether its event is showing, unlisted or one a load may yet bring.
      pending.current = null;
      setUnfound(null);
      searchFor(typed);
      setLinked(null);

      // Written here rather than from an effect, which would put the name a link searches for over the link.
      replaceQuery('events', typed.trim() && `${new URLSearchParams({ q: typed.trim() })}`);
    },

    /** Go to the view the reader is picking, here and as they come back to this address. */
    leave: () => {
      setArrived(false);
      replaceHeld({ picked: true });
    },
  };
}
