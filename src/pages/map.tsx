/**
 * The GPX route map: every route and waypoint in the repository, drawn on Leaflet and listed in a sidebar grouped by
 * continent and country.
 *
 * The split between state and imperative code follows who owns the object. The sidebar is this page's and is rendered
 * from state; the layers are Leaflet's, which owns their styling, popups and viewport, so they are created once and
 * then told about selection from an effect rather than rebuilt by a render.
 *
 * Each concern has a module of its own beside this one, `map-*.ts`, and this hands each what it needs of the others.
 */

import type * as L from 'leaflet';

import { useLayoutEffect, useRef, useState } from 'preact/hooks';

import { keepFocus } from '../focus.js';
import { writeTitle } from '../router.js';
import { filterIn } from './map-address.js';
import { useArrival } from './map-arrival.js';
import { Banner } from './map-banner.js';
import { eventFor, grouped, rowsOf, termOf, type Loaded } from './map-entries.js';
import { useFiles } from './map-files.js';
import { useHiding } from './map-hiding.js';
import { useLayers } from './map-layers.js';
import { useLeafletMap } from './map-leaflet.js';
import { useList, useListUpdates } from './map-list.js';
import { useSelection } from './map-selection.js';
import { Sidebar } from './map-sidebar.js';
import { Toast, useToasts } from './map-toast.js';

export default function MapPage({ query: fragment }: { query: string }) {
  /** What is typed in the filter box, which the address carries too. */
  const [filter, setFilter] = useState(() => filterIn(fragment));

  const mapRef = useRef<L.Map | null>(null);

  /**
   * The same entries as `loaded`, reachable from a closure made before they arrived: a Leaflet layer's `click` handler
   * is attached as the layer is created, inside the load effect of `useFiles`, whose closure captured the render where
   * `loaded` was still null. Reading the ref is what lets one `select` serve those callers and the sidebar's rows
   * alike.
   */
  const loadedRef = useRef<Loaded | null>(null);

  const toasts = useToasts();
  const list = useList(loadedRef);
  const selection = useSelection(mapRef, loadedRef, list.openAbove, setFilter);

  // Ahead of `useFiles`, whose effect wants the map that this one's makes.
  const { mapNode, footRef, returned, moved, tilesFailed, setTilesFailed } = useLeafletMap(
    mapRef,
    selection,
    list.rows,
  );

  const land = useArrival(fragment, loadedRef, selection, setFilter, returned, moved, toasts);
  const files = useFiles(mapRef, loadedRef, { press: selection.press, sayCopied: toasts.sayCopied }, land);
  const { loaded } = files;
  const hiding = useHiding(loaded, selection, toasts);

  useLayers(mapRef, loaded, selection, hiding);

  const term = termOf(filter);
  const all = rowsOf(loaded, term, hiding);
  const groups = grouped(all);

  // Several are selected only by a link to the event they were all added for, which has no name until the events load.
  const [picked, ...others] = all.filter(({ id }) => selection.chosen.has(id));
  const named = others.length > 0 ? eventFor(picked?.event ?? '')?.name : picked?.title;

  useLayoutEffect(() => writeTitle('map', named ?? filter));

  useListUpdates(list, loaded, selection, term, all, groups);

  function closeBanner() {
    keepFocus('#sidebar input');
    files.clearFailures();
    setTilesFailed(false);
  }

  return (
    <main class="app">
      <Sidebar
        files={files}
        filter={filter}
        setFilter={setFilter}
        all={all}
        groups={groups}
        list={list}
        selection={selection}
        hiding={hiding}
        toasts={toasts}
      />

      <div class="map-wrap">
        <Banner files={files} tilesFailed={tilesFailed} onClose={closeBanner} />

        <div class="foot" ref={footRef}>
          <Toast toast={toasts.toast} hide={hiding.hide} />

          {all.length > 0 && (
            <button type="button" class="show-all" onClick={selection.showAll}>
              Show all
            </button>
          )}
        </div>

        {/* Leaflet has Tab stop here, for the keys that move and zoom the map, and gives the stop no role or name. */}
        <div id="map" role="region" aria-label="Map" ref={mapNode} />
      </div>
    </main>
  );
}
