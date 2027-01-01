/**
 * The GPX route map: every route and waypoint in the repository, drawn on Leaflet and listed in a sidebar grouped by
 * continent and country.
 *
 * Leaflet's stylesheet is not imported here, though this is the only page that needs it: a sheet imported from a
 * dynamically imported page lands in that page's own CSS file, which esbuild emits and ships no runtime to fetch — see
 * `src/main.tsx`, which imports them all.
 *
 * The split between state and imperative code follows who owns the object. The sidebar is Preact's and is rendered from
 * state, in `map-sidebar.tsx`; the layers are Leaflet's, which owns their styling, popups and viewport, so
 * `map-layers.ts` creates them once and then tells them about selection from an effect rather than have a render
 * rebuild them. The page itself is the wiring between its parts, each handed what it reads of the others.
 */

import type * as L from 'leaflet';

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { keepFocus } from '../focus.js';
import { toggleHidden } from '../hidden-entries.js';
import { writeTitle } from '../router.js';
import { filterIn } from './map-address.js';
import { Banner } from './map-banner.js';
import { eventFor, rowsOf, termOf, type Loaded, type Row } from './map-entries.js';
import { Foot, useToast } from './map-foot.js';
import { useHiding } from './map-hiding.js';
import { useLayers } from './map-layers.js';
import { useLeaflet } from './map-leaflet.js';
import { useLinked } from './map-linked.js';
import { useList } from './map-list.js';
import { useLoad } from './map-load.js';
import { useSelection } from './map-selection.js';
import { Sidebar } from './map-sidebar.js';

export default function MapPage({ query: fragment }: { query: string }) {
  const mapRef = useRef<L.Map | null>(null);
  const footRef = useRef<HTMLDivElement>(null);

  /**
   * The same entries as `loaded`, reachable from a closure made before they arrived: a Leaflet layer's `click` handler
   * is attached as the layer is created, inside the load effect, whose closure captured the render where `loaded` was
   * still null. Reading the ref is what lets one `select` serve those callers and the sidebar's rows alike.
   */
  const loadedRef = useRef<Loaded | null>(null);

  /** What is typed in the filter box, which the address carries too. */
  const [filter, setFilter] = useState(() => filterIn(fragment));

  const list = useList(loadedRef);
  const selection = useSelection({ mapRef, loadedRef, openAbove: list.openAbove, setFilter });
  const { hiding, setHidden, setShowHidden } = useHiding();
  const { toast, say, warn, sayCopied } = useToast();

  const { selected, latest, select, deselect, letGo, press, moveToAll, showAll } = selection;
  const { showHidden } = hiding;

  const { mapNode, tilesFailed, forgetTiles } = useLeaflet({
    mapRef,
    footRef,
    latest,
    deselect,
    focusRow: list.focusRow,
  });

  const focusNamed = useLinked(fragment, { loadedRef, selection, setFilter, say, warn });

  const { loaded, fatal, loading, unreachable, rejected, retry, forgetFailures } = useLoad(
    mapRef,
    loadedRef,
    { press, sayCopied },
    (read) => {
      // One fit or the other: with both, the map would zoom to every entry and only then to those named. Neither is
      // made at once, the entries being put on the map as this is drawn.
      if (!focusNamed(read)) {
        moveToAll();
      }
    },
  );

  useLayers(mapRef, loaded, selected, hiding);

  const chosen = new Set(selected);
  const rows = rowsOf(loaded, termOf(filter), chosen, hiding);
  const hiddenCount = rows.filter((row) => row.hidden).length;

  /**
   * Showing the hidden ones ends once none is left hidden, as the toggle is taken away. Left on, it would draw the next
   * one hidden faded in place, a press that seemed to do nothing. Not while the entries load, with none counted yet.
   */
  useEffect(() => {
    if (loaded !== null && hiddenCount === 0) {
      setShowHidden(false);
    }
  }, [loaded, hiddenCount]);

  // Several are selected only by a link to the event they were all added for, which has no name until the events load.
  const [picked, ...others] = rows.filter(({ id }) => chosen.has(id));
  const named = others.length > 0 ? eventFor(picked?.event ?? '')?.name : picked?.title;

  useLayoutEffect(() => writeTitle('map', named ?? filter));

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

  function closeBanner() {
    keepFocus('#sidebar input');
    forgetFailures();
    forgetTiles();
  }

  return (
    <main class="app">
      <Sidebar
        loaded={loaded !== null}
        fatal={fatal}
        rows={rows}
        hiddenCount={hiddenCount}
        selected={selected}
        list={list}
        filter={filter}
        setFilter={setFilter}
        showHidden={showHidden}
        setShowHidden={setShowHidden}
        letGo={letGo}
        select={select}
        hide={hide}
        say={say}
        sayCopied={sayCopied}
      />

      <div class="map-wrap">
        <Banner
          fatal={fatal}
          loading={loading}
          unreachable={unreachable}
          rejected={rejected}
          tilesFailed={tilesFailed}
          onRetry={retry}
          onClose={closeBanner}
        />
        <Foot footRef={footRef} toast={toast} hide={hide} showAll={rows.length > 0 ? showAll : null} />
        <div id="map" ref={mapNode} />
      </div>
    </main>
  );
}
