/** The Map page's files: read, made into entries with their layers, and reported where they could not be. */

import type * as L from 'leaflet';

import type { RefObject } from 'preact';
import { useEffect, useState } from 'preact/hooks';

import { fetchOrCached, PATIENCE_MS } from '../core/fetch-ok.mts';
import { said } from '../errors.js';
import { eventStore } from '../event-store.js';
import { keepFocus } from '../focus.js';
import { GPX_PATHS } from '../generated.js';
import { loadManifest, parseGpxDocument } from '../gpx.js';
import { gpxEntries, type Route, type Waypoint } from '../routes.js';
import type { Loaded, RouteEntry, WaypointEntry } from './map-entries.js';
import { routeEntry, waypointEntry, type LayerHandlers } from './map-layers.js';

/** One file that could not be read, and why. */
export interface Failure {
  file: string;
  reason: string;
}

/**
 * A file the server would not hand over — a status the fetch rejected on, or a connection that never got there. The
 * banner keeps these apart from the defects gpxEntries throws for: a 503 is a hiccup to reload through, not metadata
 * anyone can go and fix.
 */
class FetchError extends Error {}

/**
 * Read one file: fetch it, parse it, and let `gpxEntries` split it by element. The text is not kept — a file holds a
 * whole country, and each route carries its own GPX for the copy button (see `Route#gpx`).
 */
async function loadGpxFile(file: string): Promise<{ routes: Route[]; waypoints: Waypoint[] }> {
  let text;

  try {
    text = await (await fetchOrCached(encodeURI(file), PATIENCE_MS)).text();
  } catch (e) {
    throw new FetchError(said(e));
  }

  return gpxEntries(parseGpxDocument(text));
}

/**
 * What the files hold, once they are read, and what went wrong with them. Called after `useLeaflet`, as the effect that
 * reads the files needs the map that one makes.
 *
 * `loadedRef` has the entries ahead of the render that draws them, for `onLoaded` to select among. It and the
 * `handlers` are kept from the render that asked for the files, so they read nothing of a render's own.
 */
export function useLoad(
  mapRef: RefObject<L.Map | null>,
  loadedRef: RefObject<Loaded | null>,
  handlers: LayerHandlers,
  onLoaded: (read: Loaded) => void,
) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  /** Whether there is nothing to draw, for want of the list of files or of every file in it. */
  const [fatal, setFatal] = useState(false);

  /** Whether the files are being asked for, and how many times the reader has asked again. */
  const [loading, setLoading] = useState(true);
  const [retries, setRetries] = useState(0);

  /** The files that could not be fetched, and those that were and could not be read. */
  const [unreachable, setUnreachable] = useState<readonly string[]>([]);
  const [rejected, setRejected] = useState<readonly Failure[]>([]);

  /** Read every file, draw what each holds, and report the ones that could not be read. */
  useEffect(() => {
    const map = mapRef.current;

    if (map === null) {
      return;
    }

    let live = true;

    /** The reason goes to the console, as it is the browser's own words for what happened. */
    const failed = (reason: string) => {
      console.error(reason);
      setFatal(true);
      setLoading(false);
    };

    setLoading(true);

    void (async () => {
      /**
       * Nothing can be drawn without the list, and reading it is the page's first fetch — so this is also where opening
       * the page from disk lands.
       */
      let files;

      try {
        files = await loadManifest();
      } catch (e) {
        if (live) {
          failed(`${GPX_PATHS}: ${said(e)}`);
        }

        return;
      }

      // Asked for again beside the GPX files, which can name an event by an ID it was given since this tab loaded the
      // events. They only label the rows and say which are left out, so they are not waited for.
      void eventStore.load();

      /*
       * One bad file does not hide the others, but it is still reported. Each outcome is caught inside its own callback
       * rather than read out of `Promise.allSettled` by index, so the file and what went wrong travel together.
       */
      const results = await Promise.all(
        files.map(async (file) => {
          try {
            return { file, read: await loadGpxFile(file), failure: null as unknown };
          } catch (e) {
            return { file, read: null, failure: e };
          }
        }),
      );

      // Leaving the page while the files were in flight has removed the map, and a layer added to it then throws. The
      // loop below has no `await` for the page to be left during, so this one check covers it.
      if (!live) {
        return;
      }

      const routes: RouteEntry[] = [];
      const waypoints: WaypointEntry[] = [];
      const missing: string[] = [];
      const bad: Failure[] = [];

      for (const { file, read: gpx, failure } of results) {
        if (gpx === null) {
          if (failure instanceof FetchError) {
            console.error(`${file}: ${said(failure)}`);
            missing.push(file);
          } else {
            bad.push({ file, reason: said(failure) });
          }

          continue;
        }

        for (const route of gpx.routes) {
          routes.push(routeEntry(map, `r${routes.length}`, route, handlers));
        }

        for (const place of gpx.waypoints) {
          waypoints.push(waypointEntry(`w${waypoints.length}`, place, handlers));
        }
      }

      if (missing.length === files.length) {
        failed(`None of the ${files.length} files could be fetched`);

        return;
      }

      const read: Loaded = { routes, waypoints };

      // Only now, so that the button that asked again keeps the focus until it has worked.
      keepFocus('#sidebar input');
      setFatal(false);
      setLoading(false);
      loadedRef.current = read;
      setUnreachable(missing);
      setRejected(bad);
      setLoaded(read);
      onLoaded(read);
    })();

    return () => {
      live = false;
    };
  }, [retries]);

  return {
    loaded,
    fatal,
    loading,
    unreachable,
    rejected,
    retry: () => setRetries(retries + 1),

    /** Say no more of the files that could not be read. */
    forgetFailures() {
      setUnreachable([]);
      setRejected([]);
    },
  };
}
