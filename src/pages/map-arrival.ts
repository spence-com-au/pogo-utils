/** Arriving at the Map page by a link, which can name the entries to select and what to type in the filter. */

import * as L from 'leaflet';

import type { RefObject } from 'preact';
import { useEffect } from 'preact/hooks';

import { eventStore } from '../event-store.js';
import { filterIn, namedIn } from './map-address.js';
import { eventFor, type Loaded } from './map-entries.js';
import { fitAll } from './map-moves.js';
import type { Selection } from './map-selection.js';
import type { Toasts } from './map-toast.js';

/**
 * Selects what the page's `fragment` names, and answers what has it do so once the files are read. `returned` is
 * whether the reader has come back to the map, which then stays as they left it, and `moved` whether they have moved it
 * by then.
 */
export function useArrival(
  fragment: string,
  loadedRef: RefObject<Loaded | null>,
  { latest, pending, select, moveTo, showAll }: Pick<Selection, 'latest' | 'pending' | 'select' | 'moveTo' | 'showAll'>,
  setFilter: (typed: string) => void,
  returned: boolean,
  moved: RefObject<boolean>,
  { say, warn }: Pick<Toasts, 'say' | 'warn'>,
) {
  /**
   * A link from the Events page arrives as `#/map?event=<eventID>` and lands on every route and waypoint added for that
   * event, not one of them: all highlighted, their rows marked, the groups opened and the map fitted to the set.
   *
   * The rest stay listed. Filtering the sidebar down would read as the search box having been used, leaving the reader
   * to work out how to get the other rows back, where selecting answers "which ones are they" and is undone by a press
   * on the map or on Show all.
   *
   * One the reader selected here themselves is named by `?route=` or `?waypoint=` instead, and lands on that alone.
   *
   * Returns whether it has the view of the map, which is what lets the initial fit happen only when nothing claimed it.
   * With `stay` the map is left where it is.
   */
  function focusNamed(against: Loaded, stay = false): boolean {
    const asked = pending.current;

    if (asked === null) {
      return false;
    }

    if ('kind' in asked) {
      const held = asked.kind === 'routes' ? against.routes : against.waypoints;
      const entry = held.find(({ fullName }) => fullName === asked.fullName);

      pending.current = null;

      if (entry === undefined) {
        warn(`No route or waypoint called “${asked.fullName}”`);

        return false;
      }

      select([entry.id], { stay });

      return true;
    }

    const id = eventFor(asked.event)?.eventID ?? asked.event;
    const routes = against.routes.filter((route) => route.event === id);
    const places = against.waypoints.filter((waypoint) => waypoint.event === id);
    const none = routes.length === 0 && places.length === 0;

    // An ID from before a rename finds nothing until the events have loaded.
    if (none && eventStore.loading) {
      void eventStore.ensureLoaded().then(() => focusNamed(against, stay));

      return false;
    }

    pending.current = null;

    // Said out loud rather than silently ignored: the link came from somewhere, so landing nowhere needs explaining.
    if (none) {
      const name = eventFor(id)?.name;

      warn(`No routes or waypoints for ${name === undefined ? 'that event' : `“${name}”`}`);

      return false;
    }

    const ids = [...routes.map((route) => route.id), ...places.map((waypoint) => waypoint.id)];

    // A lone entry is selected exactly as clicking its row would, tight fit and popup included. Only a set needs what
    // follows, where no one of them can own the view or be the one the popup names.
    if (ids.length === 1) {
      select(ids, { stay });

      return true;
    }

    select(ids, { pan: false });

    const layers = [...routes.map((route) => route.line), ...places.map((waypoint) => waypoint.marker)];

    if (!stay) {
      moveTo(ids, (map) => map.fitBounds(L.featureGroup(layers).getBounds(), { padding: [24, 24], maxZoom: 16 }));
    }

    // No popup: one would name a single entry and so contradict the point of selecting all of them. The count says it,
    // once the event's name is known, unless something else has been selected by then.
    void eventStore.ensureLoaded().then(() => {
      if (latest.current === ids) {
        say(`Selected all ${layers.length} entries for “${eventFor(id)?.name ?? id}”`);
      }
    });

    return true;
  }

  /**
   * Goes to what the fragment names as the files have been read, or to every entry on the map, unless the reader has
   * moved it while they waited. A reader who has come back has what it names selected and the map as they left it.
   */
  function land(read: Loaded) {
    // One fit or the other: with both, the map would zoom to every entry and only then to those named. Neither is made
    // at once, the entries being put on the map as this is drawn.
    if (!focusNamed(read, returned) && !returned) {
      moveTo(latest.current, (map) => {
        if (!moved.current) {
          fitAll(map, read);
        }
      });
    }
  }

  // What the fragment names, read on arrival and whenever a link changes it. The files may not have arrived yet, in
  // which case `land` spends it once they have. Keyed on the fragment alone: keyed on `loaded` too, the render the
  // load's own `setLoaded` causes would read it back into `pending` and apply it a second time.
  useEffect(() => {
    pending.current = namedIn(fragment);
    setFilter(filterIn(fragment));

    const held = loadedRef.current;

    if (held === null) {
      return;
    }

    if (pending.current === null) {
      showAll();
    } else {
      focusNamed(held);
    }
  }, [fragment]);

  return land;
}
