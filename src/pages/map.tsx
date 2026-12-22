/**
 * The GPX route map: every route and waypoint in the repository and every one the reader has imported, drawn on
 * Leaflet and listed in a sidebar grouped by continent and country.
 *
 * Leaflet's stylesheet is not imported here, though this is the only module that needs it: a sheet imported from a
 * dynamically imported page lands in that page's own CSS file, which esbuild emits and ships no runtime to fetch — see
 * `src/main.tsx`, which imports them all.
 *
 * The split between state and imperative code follows who owns the object. The sidebar is this component's and is
 * rendered from state; the layers are Leaflet's, which owns their styling, popups and viewport, so they are created
 * once and then told about selection from an effect rather than rebuilt by a render.
 */

import * as L from 'leaflet';

import { Fragment } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import COUNTRIES from '../countries.js';
import { byKey, fmtDist, gpxEntries, routeDistance, type Route, type Waypoint } from '../routes.js';
import { copyText, el } from '../dom.js';
import { eventStore } from '../event-store.js';
import { fetchOk } from '../core/fetch-ok.mts';
import { FileButton } from '../file-button.js';
import { GPX_PATHS } from '../generated.js';
import { loadManifest, parseGpxDocument } from '../gpx.js';
import { loadHidden, toggleHidden, type Kind } from '../hidden-entries.js';
import { COPY_ICON, DONE_ICON, EYE_ICON, EYE_OFF_ICON, icon } from '../icons.js';
import { deleteImported, importGpx, loadImported } from '../imported-gpx.js';
import { said } from '../errors.js';
import { toHash } from '../router.js';

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** A cross, for deleting an imported entry. Only this page draws it. */
const DELETE_ICON = 'M6 6l12 12M18 6L6 18';

/** What the banner names an imported entry it could not read by, there being no file to name. */
const IMPORTED = 'Imported GPX';

/**
 * A route once the page has it: the layer drawn for it and the distance measured off it.
 *
 * `id` is assigned as the entries are made, a name not being unique — two countries can both have a Central Park — and
 * is what the row and the layer are joined by, neither holding a pointer to the other. `imported` is true for one the
 * reader imported, which their row can delete, where one from `data/` can only be hidden.
 */
type RouteEntry = Route & { id: string; imported: boolean; line: L.Polyline; distance: number };

/** A waypoint once the page has it. No distance: the dot is the entry, so selecting it restyles the one layer. */
type CityEntry = Waypoint & { id: string; imported: boolean; marker: L.CircleMarker };

/** The layer an entry is drawn as. */
const layerOf = (entry: RouteEntry | CityEntry) => ('line' in entry ? entry.line : entry.marker);

/** `n` of `noun`, as `1 route` or `2 routes`. */
const counted = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** Everything read off the files, and the names for the events they were added for. */
interface Loaded extends EventIndex {
  routes: readonly RouteEntry[];
  cities: readonly CityEntry[];
}

/**
 * Each event's name by its `eventID`, each ID an event was renamed from, mapped to the one it now has, and the events
 * the reader has dismissed on the Events page.
 */
interface EventIndex {
  eventNames: ReadonlyMap<string, string>;
  renamedTo: ReadonlyMap<string, string>;

  /**
   * The PGSharp backup leaves out every entry added for a dismissed event, so the rows have to say so too — otherwise
   * the eye reads as "Hide" when the entry is already out, and "Put back" when toggling it will not put it back.
   * Read-only here: dismissing an event is the Events page's job, and a round trip through this page would only lose
   * the context the badge there carries.
   */
  dismissedEvents: ReadonlySet<string>;
}

/** One file that could not be read, and why. */
interface Failure {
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
  let res;

  try {
    res = await fetchOk(encodeURI(file));
  } catch (e) {
    throw new FetchError(said(e));
  }

  return gpxEntries(parseGpxDocument(await res.text()));
}

/**
 * The name to show for a `<pgr:event>`, which the files record only by `eventID`, read from the same merged list the
 * Events page draws, so an override's name wins here as it does there. And the ID a renamed event has now, for a link
 * that names one it had before.
 *
 * A load that fails leaves every entry naming its event by ID, which reads well enough and still links to the right
 * place, so a missing calendar is not worth withholding a page of routes over.
 */
async function loadEventIndex(): Promise<EventIndex> {
  await eventStore.ensureLoaded();

  const { events } = eventStore;

  return {
    eventNames: new Map(events.map((event) => [event.eventID, event.name])),
    renamedTo: new Map(events.flatMap((event) => event.renamedFrom.map((old) => [old, event.eventID] as const))),

    /*
     * Read once the store has loaded, which is when it moves a dismissal from a renamed event's old ID onto the new one
     * the GPX files already name. Through `eventStore.reloadPrefs()` rather than a bare `loadPrefs()`, so a dismissal
     * the browser refused to save — full quota or blocked storage — is still carried from the store's in-memory copy,
     * which a fresh read would miss. The reload also picks up changes made by another tab.
     */
    dismissedEvents: eventStore.reloadPrefs().dismissed,
  };
}

/**
 * How an unselected line and dot are drawn. Both the layer's creation and the deselect that returns it here read these,
 * so the two cannot disagree about what "not selected" looks like — which matters because the colour is a decision
 * rather than a constant: an entry added for an event is drawn in `--event`, and the sidebar row mirrors it.
 */
function routeStyle(route: Route): L.PolylineOptions {
  return { color: cssVar(route.event ? '--event' : '--track'), weight: 2, opacity: 0.55 };
}

function cityStyle(place: Waypoint): L.CircleMarkerOptions {
  return { radius: 5, color: '#fff', weight: 2, fillColor: cssVar(place.event ? '--event' : '--city'), fillOpacity: 1 };
}

/**
 * A map popup: a bold title, a detail line, and a copy button.
 *
 * Built with the DOM rather than rendered, and the one place in this file that is. A popup belongs to Leaflet, which
 * decides when the element is attached, moved and thrown away, so handing it a node it owns outright is less machinery
 * than keeping a second Preact root alive inside someone else's lifecycle.
 */
function buildPopup(name: string, detail: string, copyLabel: string, text: string, onCopied: (ok: boolean) => void) {
  const popup = el('div');
  const button = el('button', 'popup-copy', copyLabel);

  button.type = 'button';

  button.addEventListener('click', () => {
    void copyText(text).then((ok) => {
      // Read back off the element rather than captured, so a second click inside the window restores the label rather
      // than the "Copied" the first one left.
      const restore = button.dataset['label'] ?? button.textContent;

      button.dataset['label'] = restore ?? '';
      button.textContent = ok ? 'Copied' : 'Failed';
      button.classList.add('done');

      setTimeout(() => {
        button.textContent = restore;
        button.classList.remove('done');
        delete button.dataset['label'];
      }, 1400);

      onCopied(ok);
    });
  });

  popup.append(el('b', null, name), el('div', null, detail), button);

  return popup;
}

/**
 * A copy button that says how it went: the Search page's copy icon, turned to a tick for a moment once a copy has
 * worked. A copy that failed leaves the icon be, the toast saying so in words a tick has no opposite for. Its own
 * component so the tick is state belonging to the one button.
 */
function CopyButton({ text, title, onCopied }: { text: string; title: string; onCopied: (ok: boolean) => void }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }

    const restore = setTimeout(() => setCopied(false), 1400);

    return () => clearTimeout(restore);
  }, [copied]);

  return (
    <button
      type="button"
      class={copied ? 'copy done' : 'copy'}
      title={title}
      aria-label={copied ? 'Copied' : title}
      onClick={(event) => {
        // The row behind it would select the entry otherwise, which a reader reaching for Copy did not ask for.
        event.stopPropagation();

        void copyText(text).then((ok) => {
          setCopied(ok);
          onCopied(ok);
        });
      }}
    >
      {icon(copied ? DONE_ICON : COPY_ICON)}
    </button>
  );
}

/**
 * One row in the sidebar, before it knows which group will hold it. `hidden` is true when the PGSharp backup will leave
 * the entry out, from either source: the Map-page eye toggled it, or its event has been dismissed on the Events page.
 * `dismissed` says which so the eye's label can name the dismissal and send the reader back to Events to put it back.
 */
interface Row {
  id: string;
  kind: Kind;
  name: string;
  fullName: string;
  country: string;
  dist: number;
  event: string;
  hidden: boolean;
  dismissed: boolean;
  imported: boolean;
  hit: boolean;
  gpx: string | null;
  coordStr: string | null;
}

export default function MapPage({ query: fragment }: { query: string }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  /**
   * The same entries, reachable from a closure made before they arrived: a Leaflet layer's `click` handler is attached
   * as the layer is created, inside the load effect, whose closure captured the render where `loaded` was still null.
   * Reading the ref is what lets one `select` serve those callers and the sidebar's rows alike.
   */
  const loadedRef = useRef<Loaded | null>(null);

  /**
   * The page could not even read the manifest, so there is nothing to draw and the message says what to do about it.
   */
  const [fatal, setFatal] = useState<string | null>(null);
  const [unreachable, setUnreachable] = useState<readonly Failure[]>([]);
  const [rejected, setRejected] = useState<readonly Failure[]>([]);

  const [filter, setFilter] = useState('');

  /**
   * What is selected, as a list rather than one of each: a link from the Events page names an event rather than an
   * entry, and an event can have been given several routes and waypoints, all selected together.
   */
  const [selected, setSelected] = useState<readonly string[]>([]);

  /** Which groups are open. Everything starts closed, and the filter reopens whatever still has rows in it. */
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());

  const [toast, setToast] = useState<string | null>(null);

  /**
   * How the last import went, held on a line of its own rather than in the toast, which is gone before a refusal naming
   * what was wrong with the file has been read.
   */
  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState<{ message: string; failed: boolean } | null>(null);

  /**
   * The next entry's id, counted rather than taken from how many entries there are, since deleting an import shortens
   * the list and an id taken from its length would repeat one a row still wears.
   */
  const nextId = useRef(0);

  /**
   * What the reader has hidden from the PGSharp backup, as storage had it when the page opened or as the last toggle
   * left it. Only the rows say so: the map draws every entry either way, hiding being for the PGSharp backup.
   */
  const [hidden, setHidden] = useState(loadHidden);

  const mapNode = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);

  /** The start and end dots, which exist only while a route is selected, by the route they belong to. */
  const markers = useRef(new Map<string, L.CircleMarker[]>());

  /** Each row's element, for scrolling the first of a selection into view. Keyed by entry id. */
  const rows = useRef(new Map<string, HTMLElement>());

  /**
   * An `?event=` the fragment named that has not been applied yet, because the files it names entries in had not
   * arrived. Spent once, so a hashchange lands it and nothing else re-applies it.
   */
  const pending = useRef<string | null>(null);

  useEffect(() => {
    loadedRef.current = loaded;
  }, [loaded]);

  /** The first of a selection, scrolled to once the groups above it are open — which is the render this runs after. */
  useEffect(() => {
    const first = selected[0];

    if (first !== undefined) {
      rows.current.get(first)?.scrollIntoView({ block: 'nearest' });
    }
  }, [selected]);

  useEffect(() => {
    if (toast === null) {
      return;
    }

    const clear = setTimeout(() => setToast(null), 1800);

    return () => clearTimeout(clear);
  }, [toast]);

  /**
   * The map itself, made once. `zoomSnap: 0` lets fitBounds land on a fractional zoom; snapping to whole levels rounds
   * down, which can leave the fitted layers filling as little as half the map — a lot of dead space on a narrow phone
   * viewport.
   */
  useEffect(() => {
    const node = mapNode.current;

    if (node === null) {
      return;
    }

    const map = L.map(node, { worldCopyJump: true, zoomSnap: 0 }).setView([20, 0], 2);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);

    mapRef.current = map;

    // Leaflet keeps listeners on the window and a resize observer of its own, so leaving the page has to remove them.
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  /** Draw one file's entries on `map`, answering them as the page holds them. */
  function draw(map: L.Map, gpx: { routes: Route[]; waypoints: Waypoint[] }, imported: boolean) {
    const routes: RouteEntry[] = [];
    const cities: CityEntry[] = [];

    for (const route of gpx.routes) {
      const line = L.polyline(route.latlngs, routeStyle(route)).addTo(map);
      const distance = routeDistance(route.latlngs);
      const entry: RouteEntry = { ...route, id: `r${nextId.current++}`, imported, line, distance };

      // Bound as the layer is made, so Leaflet's own click handler is there for the first click; built as it opens.
      line.bindPopup(() => {
        const detail = `${route.country} · ${route.latlngs.length} points · ${fmtDist(entry.distance)}`;

        return buildPopup(route.name, detail, 'Copy GPX', route.gpx, (ok) =>
          setToast(ok ? `Copied “${route.name}” GPX to clipboard` : 'Copy failed'),
        );
      });
      line.on('click', () => select([entry.id], { pan: false }));
      routes.push(entry);
    }

    for (const place of gpx.waypoints) {
      const marker = L.circleMarker(place.coords, cityStyle(place)).addTo(map);
      const entry: CityEntry = { ...place, id: `w${nextId.current++}`, imported, marker };

      // An element rather than the string: Leaflet assigns string content with innerHTML, and the name is read out of
      // a GPX file.
      marker.bindTooltip(el('span', null, place.name));
      marker.bindPopup(() =>
        buildPopup(place.name, `${place.country} · ${place.coordStr}`, 'Copy coordinates', place.coordStr, (ok) =>
          setToast(ok ? `Copied ${place.name} coordinates to clipboard` : 'Copy failed'),
        ),
      );
      marker.on('click', () => select([entry.id], { pan: false }));
      cities.push(entry);
    }

    return { routes, cities };
  }

  /** Take an entry off the map, with the start and end dots a selected route carries. */
  function undraw(entry: RouteEntry | CityEntry) {
    markers.current.get(entry.id)?.forEach((marker) => marker.remove());
    markers.current.delete(entry.id);
    layerOf(entry).remove();
  }

  /** Read every file, draw what each holds, and report the ones that could not be read. */
  useEffect(() => {
    const map = mapRef.current;

    if (map === null) {
      return;
    }

    let live = true;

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
          setFatal(said(e));
        }

        return;
      }

      // Started alongside the GPX files rather than ahead of them: the names are only labels, so every file fetch would
      // otherwise queue behind this one.
      const indexed = loadEventIndex();

      /*
       * One bad file does not hide the others, but it is still reported. Each outcome is caught inside its own callback
       * rather than read out of `Promise.allSettled` by index, so the file and what went wrong travel together.
       */
      const fetched = Promise.all(
        files.map(async (file) => {
          try {
            return { file, read: await loadGpxFile(file), failure: null as unknown, imported: false };
          } catch (e) {
            return { file, read: null, failure: e, imported: false };
          }
        }),
      );

      // The reader's own imports, each kept as a file of one entry, read beside the repository's.
      const kept = loadImported().then(
        (texts) =>
          texts.map((text) => {
            try {
              return {
                file: IMPORTED,
                read: gpxEntries(parseGpxDocument(text)),
                failure: null as unknown,
                imported: true,
              };
            } catch (e) {
              return { file: IMPORTED, read: null, failure: e, imported: true };
            }
          }),
        (e: unknown) => [{ file: IMPORTED, read: null, failure: e, imported: true }],
      );

      const results = [...(await fetched), ...(await kept)];

      // Leaving the page while the files were in flight has removed the map, and a layer added to it then throws. The
      // loop below has no `await` for the page to be left during, so this one check covers it.
      if (!live) {
        return;
      }

      const routes: RouteEntry[] = [];
      const cities: CityEntry[] = [];
      const missing: Failure[] = [];
      const bad: Failure[] = [];

      for (const { file, read: gpx, failure, imported } of results) {
        if (gpx === null) {
          (failure instanceof FetchError ? missing : bad).push({ file, reason: said(failure) });
          continue;
        }

        const drawn = draw(map, gpx, imported);

        routes.push(...drawn.routes);
        cities.push(...drawn.cities);
      }

      const index = await indexed;

      if (!live) {
        return;
      }

      const read: Loaded = { routes, cities, ...index };

      loadedRef.current = read;
      setUnreachable(missing);
      setRejected(bad);
      setLoaded(read);

      // Every file listed failed; the banner already names each one, and there is no layer to fit the map to.
      if (routes.length === 0 && cities.length === 0) {
        return;
      }

      /*
       * One fit or the other, never both. Leaflet animates a zoom of less than `zoomAnimationThreshold` levels as a CSS
       * transition and defers the move to its end, so fitting the world first and the event second would leave the
       * transition to finish afterwards and restore the world. Ordering cannot fix it.
       */
      if (!focusEvent(read)) {
        const world = L.featureGroup([...routes.map((r) => r.line), ...cities.map((c) => c.marker)]);

        map.fitBounds(world.getBounds(), { padding: [16, 16] });
      }
    })();

    return () => {
      live = false;
    };
  }, []);

  const chosen = new Set(selected);

  /**
   * Tell the layers what is selected. An effect rather than part of the click, selection being state several entries
   * can hold at once: every layer is either in the set or returned to its resting style, which is also what deselects
   * whatever the last selection held without anything having to remember it.
   *
   * A layout effect, so it runs in the task that changed the selection and before any zoom that task asked for, which
   * Leaflet starts on the next frame. Restyling a waypoint's dot redraws it at the map's zoom, and once a zoom
   * animation has begun that is the zoom it is heading for, while the SVG the dots are drawn in is still at the one it
   * left and is only being scaled toward the new one. Run after the zoom began, as an ordinary effect is, every dot
   * jumped ahead of the tiles, was carried further by the zoom and snapped back as it ended — on every page load, the
   * fit to the entries having just begun when `loaded` arrived here.
   */
  useLayoutEffect(() => {
    const map = mapRef.current;

    if (map === null || loaded === null) {
      return;
    }

    for (const route of loaded.routes) {
      const dots = markers.current.get(route.id);

      if (dots) {
        dots.forEach((marker) => map.removeLayer(marker));
        markers.current.delete(route.id);
      }

      if (!chosen.has(route.id)) {
        route.line.setStyle(routeStyle(route));
        route.line.bringToBack();
        continue;
      }

      route.line.setStyle({ color: cssVar('--accent'), weight: 4, opacity: 1 });
      route.line.bringToFront();

      /*
       * Read as slots rather than assumed: `loadGpxFile` rejects a `<trk>` with fewer than two usable `<trkpt>`, but
       * nothing carries that length from there to here.
       */
      const a = route.latlngs[0];
      const b = route.latlngs[route.latlngs.length - 1];

      if (!a || !b) {
        throw new Error(`“${route.name}” has no points to mark`);
      }

      const dot = (at: [number, number], color: string, label: string) =>
        L.circleMarker(at, { radius: 6, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 }).bindTooltip(
          label,
        );

      markers.current.set(route.id, [
        dot(a, cssVar('--start'), 'Start').addTo(map),
        dot(b, cssVar('--end'), 'End').addTo(map),
      ]);
    }

    for (const city of loaded.cities) {
      if (!chosen.has(city.id)) {
        city.marker.setStyle(cityStyle(city));
        continue;
      }

      city.marker.setStyle({ radius: 8, fillColor: cssVar('--accent') });
      city.marker.bringToFront();
    }
  }, [selected, loaded]);

  /**
   * Select a set of entries, opening the groups above their rows and scrolling the first into view. Only one place can
   * be scrolled to, so the first stands for the rest — which the groups being open is what makes reachable.
   */
  function select(ids: readonly string[], { pan = true }: { pan?: boolean } = {}) {
    setSelected(ids);
    setOpen((was) => {
      const next = new Set(was);

      for (const id of ids) {
        for (const key of groupKeys(id)) {
          next.add(key);
        }
      }

      return next;
    });

    const map = mapRef.current;
    const held = loadedRef.current;
    const first = ids[0];

    if (!pan || map === null || held === null || first === undefined || ids.length !== 1) {
      return;
    }

    const route = held.routes.find((candidate) => candidate.id === first);

    if (route) {
      map.fitBounds(route.line.getBounds(), { padding: [24, 24], maxZoom: 17 });
      route.line.openPopup();
      return;
    }

    const city = held.cities.find((candidate) => candidate.id === first);

    if (city) {
      map.setView(city.coords, Math.max(map.getZoom(), 12));
      city.marker.openPopup();
    }
  }

  /** Hide an entry from the PGSharp backup, or put it back. */
  function hide(row: Row) {
    const next = toggleHidden(row.kind, row.fullName);

    if (next === null) {
      setToast('This browser could not save that');

      return;
    }

    setHidden(next);
  }

  /** The continent and country group keys an entry's row sits under, so selecting it can open both. */
  function groupKeys(id: string): readonly string[] {
    const held = loadedRef.current;
    const country = [...(held?.routes ?? []), ...(held?.cities ?? [])].find((entry) => entry.id === id)?.country;

    if (country === undefined) {
      return [];
    }

    const continent = COUNTRIES[country]?.continent ?? 'Other';

    return [continent, `${continent}/${country}`];
  }

  /**
   * A link from the Events page arrives as `#/map?event=<eventID>` and lands on every route and waypoint added for
   * that event, not one of them: all highlighted, their rows marked, the groups opened and the map fitted to the set.
   *
   * Nothing is hidden. Filtering the sidebar down would read as the search box having been used, leaving the reader to
   * work out how to get the other rows back, where selecting answers "which ones are they" and leaves the page in a
   * state they already know how to leave.
   *
   * Returns whether it moved the map, which is what lets the initial fit happen only when no event claimed the view.
   */
  function focusEvent(against: Loaded): boolean {
    const asked = pending.current;

    if (asked === null) {
      return false;
    }

    // A link written before a rename, as an `events.ics` a calendar has not refreshed, names the event's old ID, where
    // the vend has since pointed the files' references at its new one.
    const id = against.renamedTo.get(asked) ?? asked;

    const routes = against.routes.filter((route) => route.event === id);
    const places = against.cities.filter((city) => city.event === id);
    const name = against.eventNames.get(id) ?? id;

    pending.current = null;

    // Said out loud rather than silently ignored: the link came from somewhere, so landing nowhere needs explaining.
    if (routes.length === 0 && places.length === 0) {
      setToast(`No routes or places for “${name}”`);

      return false;
    }

    const entries = [...routes, ...places];

    // No popup for a set: one would name a single entry and so contradict the point of selecting all of them. The
    // count says it.
    if (!selectAll(entries)) {
      setToast(`Selected all ${entries.length} entries for “${name}”`);
    }

    return true;
  }

  /**
   * Select `entries` and fit the map to them. A lone entry is selected exactly as clicking its row would, tight fit and
   * popup included, and answers true; only a set needs what follows, where no one of them can own the view or be the
   * one the popup names.
   */
  function selectAll(entries: readonly (RouteEntry | CityEntry)[]): boolean {
    const ids = entries.map((entry) => entry.id);

    if (ids.length === 1) {
      select(ids);

      return true;
    }

    select(ids, { pan: false });

    /*
     * One fit, not two, for the reason the load effect gives: selecting an entry with its own pan and then widening to
     * the set would land the wide view and have it silently undone a moment later.
     */
    mapRef.current?.fitBounds(L.featureGroup(entries.map(layerOf)).getBounds(), { padding: [24, 24], maxZoom: 16 });

    return false;
  }

  /**
   * Keep a GPX file's entries and draw them, or say why the file was refused. An entry imported again replaces the one
   * kept under its name, as storage does, rather than drawing a second row for it.
   */
  async function importFile(file: File) {
    setImporting(true);

    try {
      const read = await importGpx(parseGpxDocument(await file.text()));
      const map = mapRef.current;
      const held = loadedRef.current;

      // The page was left while the file was being read; it is kept, and the next visit draws it.
      if (map === null || held === null) {
        return;
      }

      const drawn = draw(map, read, true);
      const replaces = (entry: RouteEntry | CityEntry, among: readonly (RouteEntry | CityEntry)[]) =>
        entry.imported && among.some((other) => other.fullName === entry.fullName);
      const replaced = [
        ...held.routes.filter((route) => replaces(route, drawn.routes)),
        ...held.cities.filter((city) => replaces(city, drawn.cities)),
      ];

      replaced.forEach(undraw);

      const next: Loaded = {
        ...held,
        routes: [...held.routes.filter((route) => !replaced.includes(route)), ...drawn.routes],
        cities: [...held.cities.filter((city) => !replaced.includes(city)), ...drawn.cities],
      };

      loadedRef.current = next;
      setLoaded(next);
      selectAll([...drawn.routes, ...drawn.cities]);

      const added = (
        [
          [drawn.routes.length, 'route'],
          [drawn.cities.length, 'waypoint'],
        ] as const
      ).flatMap(([n, noun]) => (n > 0 ? [counted(n, noun)] : []));

      setImportStatus({ message: `Added ${added.join(' and ')} from ${file.name}`, failed: false });
    } catch (e) {
      setImportStatus({ message: `Could not import ${file.name}: ${said(e)}`, failed: true });
    } finally {
      setImporting(false);
    }
  }

  /** Delete an imported entry from storage and from the map. */
  async function remove(row: Row) {
    try {
      await deleteImported(row.kind, row.fullName);
    } catch {
      setToast('This browser could not delete that');

      return;
    }

    const held = loadedRef.current;

    if (held === null) {
      return;
    }

    [...held.routes, ...held.cities].filter((entry) => entry.id === row.id).forEach(undraw);

    const next: Loaded = {
      ...held,
      routes: held.routes.filter((route) => route.id !== row.id),
      cities: held.cities.filter((city) => city.id !== row.id),
    };

    loadedRef.current = next;
    setLoaded(next);
    setSelected((was) => was.filter((id) => id !== row.id));
    setToast(`Deleted “${row.name}”`);
  }

  // The fragment's `?event=`, read on arrival and whenever a link changes it. The files may not have arrived yet, in
  // which case the load above spends it once they have. Keyed on the fragment alone: keyed on `loaded` too, the render
  // the load's own `setLoaded` causes would read it back into `pending` and apply it a second time.
  useEffect(() => {
    pending.current = new URLSearchParams(fragment).get('event');

    const held = loadedRef.current;

    if (held !== null) {
      focusEvent(held);
    }
  }, [fragment]);

  /**
   * The rows, grouped the way the sidebar draws them, with the filter already applied. Matched against the entries
   * rather than attributes written onto their rows, the store already holding both strings.
   */
  const term = filter.trim().toLowerCase();
  const dismissedEvents: ReadonlySet<string> = loaded?.dismissedEvents ?? new Set();

  const all: Row[] = [
    ...(loaded?.routes ?? []).map((route) => {
      const dismissed = route.event !== '' && dismissedEvents.has(route.event);

      return {
        id: route.id,
        kind: 'routes' as const,
        name: route.name,
        fullName: route.fullName,
        country: route.country,
        dist: route.distance,
        event: route.event,
        hidden: hidden.routes.has(route.fullName) || dismissed,
        dismissed,
        imported: route.imported,
        hit: !term || route.name.toLowerCase().includes(term) || route.country.toLowerCase().includes(term),
        gpx: route.gpx,
        coordStr: null,
      };
    }),
    ...(loaded?.cities ?? []).map((city) => {
      const dismissed = city.event !== '' && dismissedEvents.has(city.event);

      return {
        id: city.id,
        kind: 'waypoints' as const,
        name: city.name,
        fullName: city.fullName,
        country: city.country,
        dist: 0,
        event: city.event,
        hidden: hidden.waypoints.has(city.fullName) || dismissed,
        dismissed,
        imported: city.imported,
        hit: !term || city.name.toLowerCase().includes(term) || city.country.toLowerCase().includes(term),
        gpx: null,
        coordStr: city.coordStr,
      };
    }),
  ];

  const byCountry = new Map<string, Row[]>();

  for (const row of all) {
    const held = byCountry.get(row.country);

    if (held === undefined) {
      byCountry.set(row.country, [row]);
    } else {
      held.push(row);
    }
  }

  const byContinent = new Map<string, [string, Row[]][]>();

  for (const [country, held] of byCountry) {
    const continent = COUNTRIES[country]?.continent ?? 'Other';
    const group = byContinent.get(continent);

    // Within each country, routes and waypoints are interleaved and sorted alphabetically by name.
    held.sort((a, b) => a.name.localeCompare(b.name) || a.dist - b.dist);

    if (group === undefined) {
      byContinent.set(continent, [[country, held]]);
    } else {
      group.push([country, held]);
    }
  }

  const continents = [...byContinent].sort(byKey);

  /**
   * Every group reopened for the rows the filter leaves, and everything closed again when the box is emptied, so a
   * reader's own collapsing lasts until the next keystroke. Keyed on the term, so it is the filter changing that
   * resets them rather than any of the other reasons this component renders.
   */
  useEffect(() => {
    if (term === '') {
      setOpen(new Set());

      return;
    }

    const next = new Set<string>();

    for (const [continent, countries] of byContinent) {
      for (const [country, held] of countries) {
        if (held.some((row) => row.hit)) {
          next.add(continent);
          next.add(`${continent}/${country}`);
        }
      }
    }

    setOpen(next);
  }, [term]);

  const toggle = (key: string) =>
    setOpen((was) => {
      const next = new Set(was);

      if (!next.delete(key)) {
        next.add(key);
      }

      return next;
    });

  const routeCount = loaded?.routes.length ?? 0;
  const cityCount = loaded?.cities.length ?? 0;

  const count =
    loaded === null
      ? 'Loading routes…'
      : cityCount > 0
        ? `${routeCount} routes · ${cityCount} waypoints`
        : `${routeCount} routes across ${new Set(loaded.routes.map((route) => route.country)).size} countries`;

  return (
    <div class="app">
      <aside id="sidebar">
        <header>
          <h1 class="sr">Routes</h1>
          <div class="sub">{count}</div>
        </header>

        <div class="search">
          <input
            type="search"
            placeholder="Filter routes &amp; waypoints…"
            autocomplete="off"
            value={filter}
            onInput={(event) => setFilter(event.currentTarget.value)}
          />
        </div>

        <div class="import">
          <FileButton
            accept=".gpx,application/gpx+xml"
            title="Add the routes and waypoints in a GPX file of your own"
            disabled={loaded === null || importing}
            onFile={(file) => void importFile(file)}
          >
            {importing ? 'Importing…' : 'Import GPX'}
          </FileButton>

          {/* Present while empty, so a refusal is announced as a change rather than as a region appearing. */}
          <p class={importStatus?.failed ? 'status err' : 'status'} aria-live="polite">
            {importStatus?.message}
          </p>
        </div>

        <div id="list">
          {continents.map(([continent, countries]) => {
            const shownHere = countries.reduce((sum, [, held]) => sum + held.filter((row) => row.hit).length, 0);
            const classes = ['continent-group'];

            if (!open.has(continent)) {
              classes.push('collapsed');
            }

            if (shownHere === 0) {
              classes.push('hidden');
            }

            return (
              <div key={continent} class={classes.join(' ')}>
                <button
                  type="button"
                  class="continent"
                  aria-expanded={open.has(continent)}
                  onClick={() => toggle(continent)}
                >
                  <span class="chev">▾</span>
                  <span>{continent}</span>
                  <span class="gcount">{shownHere}</span>
                </button>

                <div class="continent-items">
                  {countries.sort(byKey).map(([country, held]) => {
                    const key = `${continent}/${country}`;
                    const shown = held.filter((row) => row.hit).length;
                    const inner = ['country-group'];

                    if (!open.has(key)) {
                      inner.push('collapsed');
                    }

                    if (shown === 0) {
                      inner.push('hidden');
                    }

                    return (
                      <div key={country} class={inner.join(' ')}>
                        <button
                          type="button"
                          class="country"
                          data-country={country}
                          aria-expanded={open.has(key)}
                          onClick={() => toggle(key)}
                        >
                          <span class="chev">▾</span>
                          <span>{country}</span>
                          <span class="gcount">{shown}</span>
                        </button>

                        <div class="country-items">
                          {held.map((row) => {
                            const routeClasses = ['route'];

                            // A waypoint carries coordinates where a route carries GPX, which is also what the
                            // stylesheet tells the two apart by — so the one field decides the class, the glyph and
                            // what Copy copies.
                            const place = row.coordStr !== null;

                            if (place) {
                              routeClasses.push('city');
                            }

                            if (!row.hit) {
                              routeClasses.push('hidden');
                            }

                            if (row.hidden) {
                              routeClasses.push('faded');
                            }

                            if (chosen.has(row.id)) {
                              routeClasses.push('active');
                            }

                            const action = row.dismissed
                              ? 'Left out with its dismissed event — restore the event to put this back in'
                              : row.hidden
                                ? 'Put back in the PGSharp backup'
                                : 'Hide from the PGSharp backup';

                            return (
                              <div
                                key={row.id}
                                class={routeClasses.join(' ')}
                                ref={(node) => {
                                  if (node === null) {
                                    rows.current.delete(row.id);
                                  } else {
                                    rows.current.set(row.id, node);
                                  }
                                }}
                                onClick={() => select([row.id])}
                              >
                                {/*
                                 * The row is not a button itself, as it holds the Copy, eye and delete buttons and a
                                 * link, so the name is the one control a keyboard reaches. It takes no handler of its
                                 * own: its click, from a pointer or Enter or Space, bubbles to the row's.
                                 */}
                                <button type="button" class="name">
                                  {row.name}
                                </button>
                                <span class="end">
                                  {!place && <span class="meta">{fmtDist(row.dist)}</span>}
                                  <CopyButton
                                    text={row.coordStr ?? row.gpx ?? ''}
                                    title={place ? 'Copy coordinates to clipboard' : 'Copy this route as a GPX file'}
                                    onCopied={(ok) =>
                                      setToast(
                                        ok
                                          ? place
                                            ? `Copied ${row.name} coordinates to clipboard`
                                            : `Copied “${row.name}” GPX to clipboard`
                                          : 'Copy failed',
                                      )
                                    }
                                  />

                                  {/*
                                   * The Search page's eye: open while the entry goes into the PGSharp backup, struck
                                   * through while it is hidden from it. The map draws it either way. Stopped short of
                                   * the row for the reason Copy is. Disabled while the event is dismissed, since
                                   * toggling the Map-page hide would not change what the PGSharp backup carries: the
                                   * event has to be restored on the Events page first.
                                   */}
                                  <button
                                    type="button"
                                    class="eye"
                                    title={action}
                                    aria-label={`${row.name}: ${action}`}
                                    disabled={row.dismissed}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      hide(row);
                                    }}
                                  >
                                    {icon(row.hidden ? EYE_OFF_ICON : EYE_ICON)}
                                  </button>

                                  {row.imported && (
                                    <button
                                      type="button"
                                      class="delete"
                                      title="Delete this imported entry"
                                      aria-label={`Delete ${row.name}`}
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        void remove(row);
                                      }}
                                    >
                                      {icon(DELETE_ICON)}
                                    </button>
                                  )}
                                </span>

                                {/*
                                 * A link through to the event on the Events page. The click is stopped short of the
                                 * row, which would otherwise select the entry as the page changes under it.
                                 *
                                 * The span has to be absent rather than empty: three stylesheet rules key off
                                 * `:has(.eventline)`, and an empty one would still recolour the marker and wrap the
                                 * row.
                                 */}
                                {row.event && (
                                  <span class="eventline">
                                    <a
                                      class="event"
                                      href={toHash('events', `event=${encodeURIComponent(row.event)}`)}
                                      title="Show this event on the Events page"
                                      onClick={(event) => event.stopPropagation()}
                                    >
                                      {loaded?.eventNames.get(row.event) ?? row.event}
                                    </a>
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <footer>
          Map data ©{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
            OpenStreetMap
          </a>{' '}
          contributors. Click a route or waypoint to zoom.
        </footer>
      </aside>

      <div class="map-wrap">
        <div id="banner" hidden={fatal === null && unreachable.length === 0 && rejected.length === 0}>
          {fatal !== null && (
            <>
              <b>
                Could not read <code>{GPX_PATHS}</code> — {fatal}.
              </b>
              <br />
              This page loads its routes and <code>.gpx</code> files from a build of the site. To try it locally, run:
              <br />
              <code>pnpm build &amp;&amp; pnpm serve</code> and open the address it prints, or use the published site.
            </>
          )}

          {/*
           * Name every file that could not be read, and why, under a heading saying what kind of failure it was: the
           * two want opposite things from the reader, so a server that is down must not read as metadata to correct.
           *
           * The `<Fragment>` is keyed because this is a list, even though a two-row one whose order never changes: an
           * anonymous fragment is matched by position, so the pair would be told apart by where they sit rather than by
           * which they are.
           */}
          {(
            [
              ['unreachable', `${unreachable.length} file(s) could not be fetched — try reloading:`, unreachable],
              ['rejected', `${rejected.length} file(s) rejected — fix the GPX metadata:`, rejected],
            ] as const
          ).map(
            ([kind, heading, failures]) =>
              failures.length > 0 && (
                <Fragment key={kind}>
                  <b>{heading}</b>
                  <ul>
                    {failures.map(({ file, reason }) => (
                      <li key={file}>
                        <code>{file}</code> — {reason}
                      </li>
                    ))}
                  </ul>
                </Fragment>
              ),
          )}
        </div>

        <div id="toast" class={toast === null ? undefined : 'show'}>
          {toast}
        </div>
        <div id="map" ref={mapNode} />
      </div>
    </div>
  );
}
