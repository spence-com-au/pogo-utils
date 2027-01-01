/** What is selected on the Map page, by its rows, by the map or by a link, and where the map goes for it. */

import type * as L from 'leaflet';

import type { RefObject } from 'preact';
import { useRef, useState } from 'preact/hooks';

import type { Kind } from '../hidden-entries.js';
import { lastQuery } from '../router.js';
import { matchesFilter } from '../routes.js';
import { filterIn, record, unname, write, type Named } from './map-address.js';
import { eventShown, termOf, type Loaded, type RouteEntry, type WaypointEntry } from './map-entries.js';
import { afterZoom, fitAll, visit, visitPressed } from './map-move.js';

interface SelectionOptions {
  loadedRef: RefObject<Loaded | null>;
  setFilter: (filter: string) => void;

  /** The map, once it is made and until the page is left. */
  mapRef: RefObject<L.Map | null>;

  /** Opens the groups above the rows of some entries. */
  openAbove: (ids: readonly string[]) => void;
}

export type Selection = ReturnType<typeof useSelection>;

export function useSelection({ mapRef, loadedRef, openAbove, setFilter }: SelectionOptions) {
  /**
   * What is selected, as a list rather than one of each: a link from the Events page names an event rather than an
   * entry, and an event can have been given several routes and waypoints, all selected together.
   */
  const [selected, setSelected] = useState<readonly string[]>([]);

  /** The same list as of the last press, so that one waiting for the map to stop can tell it has been overtaken. */
  const latest = useRef<readonly string[]>([]);

  /**
   * What the fragment named that has not been selected yet, because the files its entries are in had not arrived, or
   * the events that know the ID an `?event=` had before a rename. Spent once, so a hashchange lands it and nothing else
   * re-applies it.
   */
  const pending = useRef<Named | null>(null);

  /**
   * Select a set of entries, opening the groups above their rows and scrolling the first into view. Only one place can
   * be scrolled to, so the first stands for the rest — which the groups being open is what makes reachable. A reader
   * who has come back to the page has the list as they left it instead.
   */
  function select(ids: readonly string[], { pan = true }: { pan?: boolean } = {}) {
    // A link still waiting for the events gives way to what has been selected meanwhile.
    pending.current = null;

    setSelected(ids);
    openAbove(ids);
    latest.current = ids;

    if (pan && ids.length === 1) {
      moveTo(ids, (map) => visit(map, loadedRef.current, ids[0]));
    }
  }

  /** Leave nothing selected, here or in the address, and the map where it is. */
  function deselect() {
    select([]);
    write(unname);
  }

  /** Let go of whatever is selected among the entries about to leave the map, since what is selected stays on it. */
  function letGo(leaving: readonly string[]) {
    const kept = selected.filter((id) => !leaving.includes(id));

    if (kept.length === selected.length) {
      return;
    }

    if (kept.length === 0) {
      deselect();
    } else {
      select(kept, { pan: false });
    }
  }

  /** Move the map to a selection once it can move, unless something else is selected or the page is left by then. */
  function moveTo(ids: readonly string[], move: (map: L.Map) => void) {
    const map = mapRef.current;

    if (map !== null) {
      afterZoom(map, () => {
        if (mapRef.current === map && latest.current === ids) {
          move(map);
        }
      });
    }
  }

  /** Move the map to have every entry on it in view, under what is selected now. */
  const moveToAll = () => moveTo(latest.current, (map) => fitAll(map, loadedRef.current));

  /** Put the map back to how it opens, with every entry on it in view and none selected. */
  function showAll() {
    deselect();
    mapRef.current?.closePopup();
    moveToAll();
  }

  /**
   * Select an entry pressed on the map itself, whose popup Leaflet has opened where it was pressed. The map takes no
   * notice of what is typed, so one the filter leaves out empties it, to have its row in the list.
   */
  function press(entry: RouteEntry | WaypointEntry, kind: Kind, layer: L.Polyline | L.CircleMarker, at: L.LatLng) {
    const ids = [entry.id];

    // The page's query rather than the filter in its state, which is still as it was when the layers were drawn.
    if (!matchesFilter(entry, termOf(filterIn(lastQuery('map'))), eventShown(entry))) {
      setFilter('');
      write((params) => params.delete('q'));
    }

    select(ids, { pan: false });
    record(kind, entry.fullName);
    moveTo(ids, (map) => visitPressed(map, layer, at));
  }

  return { selected, latest, pending, select, deselect, letGo, moveTo, moveToAll, showAll, press };
}
