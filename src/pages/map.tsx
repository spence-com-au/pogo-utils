/**
 * The GPX route map: every route and waypoint in the repository, drawn on Leaflet and listed in a sidebar grouped by
 * continent and country.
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

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { continentOf } from '../countries.js';
import {
  byKey,
  fmtDist,
  gpxEntries,
  matchesFilter,
  routeDistance,
  shownName,
  type Route,
  type Waypoint,
} from '../routes.js';
import { copyText, el, isModified } from '../dom.js';
import { routeSummary } from '../event-feed.js';
import { eventNamed, eventStore, useEventStore } from '../event-store.js';
import { fetchOrCached, PATIENCE_MS } from '../core/fetch-ok.mts';
import { GPX_PATHS } from '../generated.js';
import { countryOf } from '../gpx-dialect.js';
import { loadManifest, parseGpxDocument } from '../gpx.js';
import { HIDDEN_KEYS, loadHidden, toggleHidden, type Kind } from '../hidden-entries.js';
import { COPY_ICON, DONE_ICON, EYE_ICON, EYE_OFF_ICON, icon } from '../icons.js';
import { placeView, pressedView, reachOf, routeView, type Pair, type View } from '../route-view.js';
import { said } from '../errors.js';
import { greyed, keepFocus, pressOnce, useUndoExpiry } from '../focus.js';
import { useKept, useKeptScroll } from '../kept.js';
import { passOverSecond } from '../press.js';
import { lastQuery, replaceQuery, toHash, writeTitle } from '../router.js';
import { onSavedElsewhere } from '../saved-elsewhere.js';
import { goStraight } from '../still-map.js';

/**
 * A route once the page has it: the line drawn for it, the route mark that stands for the line where that is too small
 * to see, how far the line reaches in pixels at zoom 0 and the distance measured off it.
 *
 * `id` is assigned as the entries are made, a name not being unique — two countries can both have a Central Park — and
 * is what the row and the layer are joined by, neither holding a pointer to the other.
 */
type RouteEntry = Route & { id: string; line: L.Polyline; mark: L.CircleMarker; reach: number; distance: number };

/** A waypoint once the page has it. No distance: the dot is the entry, so selecting it restyles the one layer. */
type WaypointEntry = Waypoint & { id: string; marker: L.CircleMarker };

/** Everything read off the files. */
interface Loaded {
  routes: readonly RouteEntry[];
  waypoints: readonly WaypointEntry[];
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
  let text;

  try {
    text = await (await fetchOrCached(encodeURI(file), PATIENCE_MS)).text();
  } catch (e) {
    throw new FetchError(said(e));
  }

  return gpxEntries(parseGpxDocument(text));
}

/**
 * The event with an ID, which is all a `<pgr:event>` or a link says of it, from the same merged list the Events page
 * draws. A link written before a rename, as an `events.ics` a calendar has not refreshed, names the event's old ID,
 * where the vend has since pointed the files' references at its new one.
 *
 * There is none while the events are loading or where they could not be loaded. An entry then names its event by ID,
 * which reads well enough and still links to the right place, so a slow or missing calendar is not worth withholding a
 * page of routes over.
 */
const eventFor = (id: string) => eventNamed(eventStore.events, id);

/** What the list shows for the event an entry was added for, or nothing for one that was added for none. */
const eventShown = ({ event }: Pick<Route, 'event'>) => (event === '' ? '' : (eventFor(event)?.name ?? event));

/**
 * How an unselected line and dot are drawn. Both the layer's creation and the deselect that returns it here read these,
 * so the two cannot disagree about what "not selected" looks like — which matters because the colour is a decision
 * rather than a constant: an entry added for an event is drawn in `--event`, and the sidebar row mirrors it.
 *
 * Leaflet writes a colour on the SVG as it is given, so one given as a `var()` is `theme.css`'s to say, which keeps the
 * map in the light palette whatever the theme.
 *
 * `faded` is a hidden entry, drawn while the hidden ones are shown and fainter than the rest, as its row is.
 */
function routeStyle(route: Route, faded = false): L.PolylineOptions {
  return { color: routeColour(route), weight: 2, opacity: faded ? 0.25 : 0.55 };
}

const routeColour = ({ event }: Route) => (event ? 'var(--event)' : 'var(--track)');

function dotStyle(radius: number, fillColor: string, faded: boolean): L.CircleMarkerOptions {
  const opacity = faded ? 0.4 : 1;

  return { radius, color: '#fff', weight: 2, opacity, fillColor, fillOpacity: opacity };
}

const waypointStyle = (place: Waypoint, faded = false) =>
  dotStyle(5, place.event ? 'var(--event)' : 'var(--waypoint)', faded);

/** A route mark, in its line's colour and smaller than a waypoint's dot, as most routes start beside one. */
const markStyle = (route: Route, faded = false) => dotStyle(4, routeColour(route), faded);

/** How far a route's line has to reach on the screen to stand for the route without its mark, in pixels. */
const SEEN = 16;

/**
 * A dot whose name shows while the pointer is over it, for the caller to put on the map.
 *
 * Leaflet shows the name while the dot has the focus too, and a browser lets Tab stop at an SVG element that listens
 * for that. Every dot would then come between the list and the popup, most of them out of view, so Tab passes over them
 * and a keyboard reaches an entry by its row in the list. A dot can still take the focus, since Chrome moves a tap that
 * lands just beside something to it only where it can.
 */
function makeDot(at: [number, number], style: L.CircleMarkerOptions, name: string) {
  // An element rather than the string: Leaflet assigns string content with innerHTML, and a waypoint's name is read out
  // of a GPX file.
  const dot = L.circleMarker(at, style).bindTooltip(el('span', null, name));

  // Each time it is added, as Leaflet makes a new SVG element for it then.
  return dot.on('add', () => dot.getElement()?.setAttribute('tabindex', '-1'));
}

const LIST = new Intl.ListFormat('en-AU', { type: 'conjunction' });

/** What is typed in the filter as the entries are matched against it. */
const termOf = (typed: string) => typed.trim().toLowerCase();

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

/** A place as `route-view.ts` takes it. */
function flat(map: L.Map, at: L.LatLngExpression): Pair {
  const { x, y } = map.project(at, 0);

  return [x, y];
}

/**
 * Move the map, or remove it, once it is not animating a zoom, which takes it a quarter of a second. Leaflet ignores a
 * view it is given meanwhile, and throws as the zoom ends if the map has been removed.
 *
 * A zoom starts on the frame after it is asked for, with no sign of it before that. A double press asks for one just
 * after its second press is heard, so on the next frame it has yet to start, and this looks on the one after.
 */
function afterZoom(map: L.Map, act: () => void) {
  const look = () => {
    // The class is what Leaflet puts on the map for as long as the zoom lasts.
    if (map.getPane('mapPane')?.classList.contains('leaflet-zoom-anim')) {
      map.once('zoomend', act);
    } else {
      act();
    }
  };

  requestAnimationFrame(() => requestAnimationFrame(look));
}

// Leaflet's own `autoPan` measures from the view the map is leaving, so its movement and the one `show` makes would run
// together and end in neither's place.
L.Popup.mergeOptions({ autoPan: false });

/**
 * Open a layer's popup and move the map to the view `place` makes for the two of them, from the size of the map and of
 * the popup, which has to be open to have one.
 */
function show(
  map: L.Map,
  layer: L.Polyline | L.CircleMarker,
  place: (size: Pair, popup: Pair) => View,
  resized = false,
) {
  const popup = layer.getPopup();

  if (popup === undefined) {
    throw new Error('the layer has no popup to open');
  }

  // Opening one that is open builds its contents again, which takes the focus off its copy button.
  if (!popup.isOpen()) {
    layer.openPopup();
  }

  const { x, y } = map.getSize();
  const box = popup.getElement();
  const { at, centre, zoom } = place([x, y], [box?.offsetWidth ?? 0, box?.offsetHeight ?? 0]);

  const [anchor, middle] = [map.unproject([...at], 0), map.unproject([...centre], 0)];

  popup.setLatLng(anchor);

  // At the same zoom Leaflet glides there, and ends in the wrong place if the size of the map changes meanwhile, which
  // one turn of a phone can do more than once.
  map.setView(middle, zoom, resized && zoom === map.getZoom() ? { animate: false } : {});

  // The view is made for the size of the map, so it is made again as a phone is turned on its side, unless the popup
  // has been closed or opened elsewhere or the map moved since. Leaflet keeps the middle of the map to within a pixel
  // or two meanwhile.
  map.once('resize', () =>
    afterZoom(map, () => {
      // Asked only while the popup is open, as a map that has been removed closes it and throws at this.
      const off = () => map.latLngToContainerPoint(middle).distanceTo(map.getSize().divideBy(2));

      if (popup.isOpen() && popup.getLatLng() === anchor && map.getZoom() === zoom && off() < 3) {
        show(map, layer, place, true);
      }
    }),
  );
}

/**
 * A copy button that says how it went: the Search page's copy icon, turned to a tick for a moment once a copy has
 * worked. A copy that failed leaves the icon be, the toast saying so in words a tick has no opposite for. Its own
 * component so the tick is state belonging to the one button.
 */
function CopyButton({
  text,
  title,
  onCopied,
  entry,
}: {
  text: string;
  title: string;
  onCopied: (ok: boolean) => void;

  /** The entry's name, which the label gives for a screen reader's list of buttons, where no row is round it. */
  entry: string;
}) {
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
      aria-label={copied ? 'Copied' : `${entry}: ${title}`}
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
 * One row in the sidebar, before it knows which group will hold it. `hidden` is true from either source: the Map-page
 * eye toggled it, or its event has been dismissed on the Events page. `dismissed` says which so the eye's label can
 * name the dismissal and send the reader back to Events to put it back.
 *
 * `drawn` is whether the entry is on the map, and `hit` whether it matches the filter, which the map takes no notice
 * of. Its row is listed when both hold.
 *
 * `title` is the name the row shows. Rows sort by the bare `name` and then by distance, which puts the short route of a
 * pair above the long one.
 */
interface Row {
  id: string;
  kind: Kind;
  name: string;
  title: string;
  fullName: string;
  country: string;
  dist: number;
  event: string;
  hidden: boolean;
  dismissed: boolean;
  drawn: boolean;
  hit: boolean;
  gpx: string | null;
  coordStr: string | null;
}

/** What a fragment asks for by name: every entry added for an event, or the one the reader last selected. */
type Named = { event: string } | { kind: Kind; fullName: string };

/** What an entry of each kind is named by in the fragment. */
const PARAMS: Readonly<Record<Kind, string>> = { routes: 'route', waypoints: 'waypoint' };

/** Take whatever the fragment names out of it, leaving the filter. */
const unname = (params: URLSearchParams) => ['event', ...Object.values(PARAMS)].forEach((name) => params.delete(name));

/** The address with an entry selected under what is typed in the filter, as a press on its row leaves it. */
function addressOf({ kind, fullName }: Row, filter: string) {
  const q = filter.trim();

  return toHash('map', `${new URLSearchParams({ ...(q && { q }), [PARAMS[kind]]: fullName })}`);
}

/** What a fragment names. Nothing for an empty `event=`, which every entry added for no event would match. */
function namedIn(fragment: string): Named | null {
  const params = new URLSearchParams(fragment);
  const event = params.get('event');

  if (event) {
    return { event };
  }

  for (const kind of ['routes', 'waypoints'] as const) {
    const fullName = params.get(PARAMS[kind]);

    if (fullName) {
      return { kind, fullName };
    }
  }

  return null;
}

/** The filter a fragment carries, which is typed into the box as the page opens. */
const filterIn = (fragment: string) => new URLSearchParams(fragment).get('q') ?? '';

/** Change the page's query, which the address can be a moment behind, leaving the rest of it as it was. */
function write(change: (params: URLSearchParams) => void) {
  const params = new URLSearchParams(lastQuery('map'));

  change(params);
  replaceQuery('map', `${params}`);
}

export default function MapPage({ query: fragment }: { query: string }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  /**
   * The same entries, reachable from a closure made before they arrived: a Leaflet layer's `click` handler is attached
   * as the layer is created, inside the load effect, whose closure captured the render where `loaded` was still null.
   * Reading the ref is what lets one `select` serve those callers and the sidebar's rows alike.
   */
  const loadedRef = useRef<Loaded | null>(null);

  /** Whether there is nothing to draw, for want of the list of files or of every file in it. */
  const [fatal, setFatal] = useState(false);

  /** Whether the files are being asked for, and how many times the reader has asked again. */
  const [loading, setLoading] = useState(true);
  const [retries, setRetries] = useState(0);

  /** The files that could not be fetched, and those that were and could not be read. */
  const [unreachable, setUnreachable] = useState<readonly string[]>([]);
  const [rejected, setRejected] = useState<readonly Failure[]>([]);

  /** Whether the background map came to nothing, with every tile of the first view failing and none loaded since. */
  const [tilesFailed, setTilesFailed] = useState(false);

  /** What is typed in the filter box, which the address carries too. */
  const [filter, setFilter] = useState(() => filterIn(fragment));

  /**
   * What is selected, as a list rather than one of each: a link from the Events page names an event rather than an
   * entry, and an event can have been given several routes and waypoints, all selected together.
   */
  const [selected, setSelected] = useState<readonly string[]>([]);

  /** The same list as of the last press, so that one waiting for the map to stop can tell it has been overtaken. */
  const latest = useRef<readonly string[]>([]);

  /**
   * Which groups are open, and the filter's term and the rows it found that they were opened for. Everything starts
   * closed, and the filter reopens whatever still has rows in it.
   */
  const [opened, setOpened] = useKept<{ term: string; found: string; keys: ReadonlySet<string> }>('opened', {
    term: '',
    found: '',
    keys: new Set(),
  });

  /** How far down the list was when the reader left it, where they have come back to it. */
  const [left, keepPlace] = useKeptScroll('list');

  /** Whether they have come back and the list is yet to be drawn as they left it. */
  const returning = useRef(left !== undefined);

  /**
   * The message at the foot of the map, and whether it stays longer, as one nothing else on the page explains does. One
   * about an entry just hidden has that entry as `undo`, for the button beside it that puts the entry back.
   */
  const [toast, setToast] = useState<{ text: string; longer: boolean; undo: Row | null } | null>(null);

  const say = (text: string, longer = false, undo: Row | null = null) => setToast({ text, longer, undo });
  const warn = (text: string) => say(text, true);
  const sayCopied = (ok: boolean, what: string) => (ok ? say(`Copied ${what} to clipboard`) : warn('Copy failed'));

  /** What the reader has hidden from the map, the list and the PGSharp backup, as storage has it. */
  const [hidden, setHidden] = useState(loadHidden);

  /** Whether the hidden entries are shown, faded, for the reader to put back. Not stored, nor is the Search page's. */
  const [showHidden, setShowHidden] = useKept('showHidden', false);

  /**
   * Every entry added for a dismissed event is hidden too, here as in the PGSharp backup. Read-only here: dismissing an
   * event is the Events page's job, and a round trip through this page would only lose the context the badge there
   * carries.
   *
   * The store's own set rather than what storage holds, so a dismissal the browser refused to save — full quota or
   * blocked storage — is among them. Once it has loaded it knows a renamed event by the new ID the GPX files already
   * name, so until then an entry of one is still shown.
   */
  const dismissedEvents = useEventStore().dismissedIDs;

  const mapNode = useRef<HTMLDivElement>(null);
  const footRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);

  /** The start and end dots, which exist only while a route is selected, by the route they belong to. */
  const markers = useRef(new Map<string, L.CircleMarker[]>());

  /** Each row's element, for scrolling the first of a selection into view. Keyed by entry id. */
  const rows = useRef(new Map<string, HTMLElement>());

  /**
   * What the fragment named that has not been selected yet, because the files its entries are in had not arrived, or
   * the events that know the ID an `?event=` had before a rename. Spent once, so a hashchange lands it and nothing else
   * re-applies it.
   */
  const pending = useRef<Named | null>(null);

  useEffect(() => {
    loadedRef.current = loaded;
  }, [loaded]);

  useEffect(() => onSavedElsewhere(Object.values(HIDDEN_KEYS), () => setHidden(loadHidden())), []);

  /** Put the list back where the reader left it. The whole sidebar scrolls on a phone, and the list alone elsewhere. */
  useLayoutEffect(() => {
    if (loaded !== null) {
      keepPlace(left ?? 0);

      for (const box of document.querySelectorAll('#sidebar, #list')) {
        box.scrollTop = left ?? 0;
      }
    }
  }, [loaded]);

  /**
   * The first of a selection, scrolled to once the groups above it are open, which is the render this runs after. A
   * frame later still, since a press that empties the filter then has every other group closed, moving the row. Not
   * for one the address had as the reader came back, who may have scrolled on from it.
   */
  useEffect(() => {
    const first = selected[0];

    if (first !== undefined && !returning.current) {
      requestAnimationFrame(() => rows.current.get(first)?.scrollIntoView({ block: 'nearest' }));
    }

    if (loaded !== null) {
      returning.current = false;
    }
  }, [selected, loaded]);

  useUndoExpiry(toast, toast && (toast.longer ? 5000 : 1800), () => setToast(null));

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

    goStraight(map);

    const tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    });

    // `load` is Leaflet's word for every tile in view having loaded or failed, so one missing among many says nothing.
    const settled = () => setTilesFailed(true);

    tiles
      .once('load', settled)
      .once('tileload', () => {
        tiles.off('load', settled);
        setTilesFailed(false);
      })
      .addTo(map);

    // Leaflet's credit takes more lines the larger the text, so Show all and the message are kept on top of it.
    const credit = map.attributionControl.getContainer();

    const credited = new ResizeObserver(() =>
      footRef.current?.style.setProperty('bottom', `${credit?.offsetHeight}px`),
    );

    if (credit) {
      credited.observe(credit);
    }

    const gone = new AbortController();

    // Leaflet leaves a tile that failed blank until a zoom, so each is asked for again once the browser is back online.
    // One off the page by then, as the map has moved on from it, is not. It is asked for by the address it had, as past
    // the edge of the world the event's `coords` are not wrapped, and there is no tile at the address they give.
    tiles.on('tileerror', ({ tile }) => {
      const image = tile as HTMLImageElement;
      const { src } = image;

      const ask = () => {
        if (image.isConnected) {
          image.src = src;
        }
      };

      addEventListener('online', ask, { once: true, signal: gone.signal });
    });

    // Not heard for a drag, nor for a press on an entry, which its popup stops short of the map. With nothing selected
    // it is left alone, as a link can still be waiting for its entries to load.
    map.on('click', () => {
      if (latest.current.length > 0) {
        deselect();
      }
    });

    // A popup takes the focus with it as it goes. One closed by a key gives it to the row of the entry selected.
    map.on('popupclose', ({ popup }) => {
      const focused = document.activeElement;

      if (focused?.matches(':focus-visible') && popup.getElement()?.contains(focused)) {
        rows.current
          .get(latest.current[0] ?? '')
          ?.querySelector<HTMLElement>('.name')
          ?.focus();
      }
    });

    mapRef.current = map;

    // Leaflet keeps listeners on the window and a resize observer of its own, so leaving the page has to remove them.
    return () => {
      gone.abort();
      credited.disconnect();
      mapRef.current = null;
      afterZoom(map, () => map.remove());
    };
  }, []);

  /**
   * Escape closes a popup wherever the focus is. Leaflet closes one only while the map itself has it, and pressing a
   * dot leaves it on the body. The filter keeps its Escape, which empties it, and so do a dialog and an open menu of
   * the top bar, which it closes. Heard on the way down, while such a menu is still open.
   */
  useEffect(() => {
    const escape = ({ key, target }: KeyboardEvent) => {
      const taken =
        target instanceof HTMLInputElement ||
        document.querySelector('dialog[open], .topbar [aria-expanded="true"]') !== null;

      if (key === 'Escape' && !taken) {
        mapRef.current?.closePopup();
      }
    };

    document.addEventListener('keydown', escape, { capture: true });

    return () => document.removeEventListener('keydown', escape, { capture: true });
  }, []);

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
          const line = L.polyline(route.latlngs, routeStyle(route));
          const [start] = route.latlngs;

          if (!start) {
            throw new Error(`“${route.name}” has no points to mark`);
          }

          const mark = makeDot(start, { ...markStyle(route), bubblingMouseEvents: false }, shownName(route));
          const entry: RouteEntry = {
            ...route,
            id: `r${routes.length}`,
            line,
            mark,
            reach: reachOf(route.latlngs.map((at) => flat(map, at))),
            distance: routeDistance(route.latlngs),
          };

          // Bound as the layer is made, so Leaflet's own click handler is there for the first click; built as it opens.
          line.bindPopup(() => {
            const detail = `${route.country} · ${route.latlngs.length} points · ${fmtDist(entry.distance)}`;
            const title = shownName(route);

            return buildPopup(title, detail, 'Copy GPX', route.gpx, (ok) => sayCopied(ok, `“${title}” GPX`));
          });
          line.on('click', ({ latlng }) => press(entry, 'routes', line, latlng));

          // The line's own popup, since the mark goes as the route is selected and would take one of its own with it.
          mark.on('click', ({ latlng }) => {
            line.openPopup(latlng);
            press(entry, 'routes', line, latlng);
          });

          routes.push(entry);
        }

        for (const place of gpx.waypoints) {
          const marker = makeDot(place.coords, waypointStyle(place), place.name);
          const entry: WaypointEntry = { ...place, id: `w${waypoints.length}`, marker };

          marker.bindPopup(() =>
            buildPopup(place.name, `${place.country} · ${place.coordStr}`, 'Copy coordinates', place.coordStr, (ok) =>
              sayCopied(ok, `${place.name} coordinates`),
            ),
          );
          marker.on('click', ({ latlng }) => press(entry, 'waypoints', marker, latlng));
          waypoints.push(entry);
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

      // One fit or the other: with both, the map would zoom to every entry and only then to those named. Neither is
      // made at once, the entries being put on the map as this is drawn.
      if (!focusNamed(read)) {
        moveTo(latest.current, fitAll);
      }
    })();

    return () => {
      live = false;
    };
  }, [retries]);

  const chosen = new Set(selected);

  const isDismissed = ({ event }: Route | Waypoint) => event !== '' && dismissedEvents.has(event);
  const isHidden = (kind: Kind, entry: Route | Waypoint) => hidden[kind].has(entry.fullName) || isDismissed(entry);

  /**
   * Whether an entry is on the map. One selected is even while it is hidden, so a link to it has something to land on
   * and whatever is selected can always be seen.
   */
  const isDrawn = (kind: Kind, entry: RouteEntry | WaypointEntry) =>
    showHidden || chosen.has(entry.id) || !isHidden(kind, entry);

  /**
   * Tell the layers what is selected and what is hidden. An effect rather than part of the click, selection being state
   * several entries can hold at once: every layer is either in the set or returned to its resting style, which is also
   * what deselects whatever the last selection held without anything having to remember it. Hiding works the same way,
   * Leaflet passing over a layer that is added while on the map or removed while off it.
   *
   * A layout effect, so it runs in the task that changed the selection and before any zoom that task asked for, which
   * Leaflet starts on the next frame. Restyling a waypoint's dot redraws it at the map's zoom, and once a zoom
   * animation has begun that is the zoom it is heading for, while the SVG the dots are drawn in is still at the one it
   * left and is only being scaled toward the new one. Run after the zoom began, as an ordinary effect is, every dot
   * jumped ahead of the tiles, was carried further by the zoom and snapped back as it ended.
   */
  useLayoutEffect(() => {
    const map = mapRef.current;

    if (map === null || loaded === null) {
      return;
    }

    // Ahead of the dots at a selected route's ends, as the last layer added is drawn over the rest.
    for (const [layer, isShown] of [
      ...loaded.routes.map((route) => [route.line, isDrawn('routes', route)] as const),
      ...loaded.waypoints.map((waypoint) => [waypoint.marker, isDrawn('waypoints', waypoint)] as const),
    ]) {
      if (isShown) {
        layer.addTo(map);
      } else {
        layer.remove();
      }
    }

    for (const route of loaded.routes) {
      const dots = markers.current.get(route.id);

      if (dots) {
        dots.forEach((marker) => map.removeLayer(marker));
        markers.current.delete(route.id);
      }

      if (!chosen.has(route.id)) {
        route.line.setStyle(routeStyle(route, isHidden('routes', route)));
        route.mark.setStyle(markStyle(route, isHidden('routes', route)));
        route.line.bringToBack();
        continue;
      }

      route.line.setStyle({ color: 'var(--accent)', weight: 4, opacity: 1 });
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

      // Neither has a popup to stop a press on it reaching the map, which would deselect the route it is on.
      const dot = (at: [number, number], color: string, label: string) =>
        makeDot(
          at,
          { radius: 6, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1, bubblingMouseEvents: false },
          label,
        ).addTo(map);

      markers.current.set(route.id, [dot(a, 'var(--start)', 'Start'), dot(b, 'var(--end)', 'End')]);
    }

    for (const waypoint of loaded.waypoints) {
      if (!chosen.has(waypoint.id)) {
        waypoint.marker.setStyle(waypointStyle(waypoint, isHidden('waypoints', waypoint)));
        continue;
      }

      waypoint.marker.setStyle({ ...waypointStyle(waypoint), radius: 8, fillColor: 'var(--accent)' });
      waypoint.marker.bringToFront();
    }

    /**
     * Mark each route whose line is too small to see at the map's zoom, over every line and under every waypoint, so
     * that a press on a spot a mark shares with a waypoint is still the waypoint's. Not a route selected, whose Start
     * dot is on the same spot and whose line stays over the rest.
     */
    const markRoutes = () => {
      const unselected = loaded.routes.filter((route) => isDrawn('routes', route) && !chosen.has(route.id));
      const marked = new Set(unselected.filter(({ reach }) => reach * 2 ** map.getZoom() < SEEN));

      for (const route of loaded.routes) {
        if (marked.has(route)) {
          route.mark.addTo(map).bringToBack();
        } else {
          route.mark.remove();
        }
      }

      // After every mark, since the last sent to the back is under the rest.
      unselected.forEach(({ line }) => line.bringToBack());
    };

    markRoutes();
    map.on('zoomend', markRoutes);

    return () => void map.off('zoomend', markRoutes);

    // The dismissed events as text, their set being a new one at every render.
  }, [selected, loaded, hidden, showHidden, [...dismissedEvents].join()]);

  /**
   * Select a set of entries, opening the groups above their rows and scrolling the first into view. Only one place can
   * be scrolled to, so the first stands for the rest — which the groups being open is what makes reachable. A reader
   * who has come back to the page has the list as they left it instead.
   */
  function select(ids: readonly string[], { pan = true }: { pan?: boolean } = {}) {
    // A link still waiting for the events gives way to what has been selected meanwhile.
    pending.current = null;

    setSelected(ids);

    if (!returning.current) {
      setOpened((was) => ({ ...was, keys: new Set([...was.keys, ...ids.flatMap(groupKeys)]) }));
    }

    latest.current = ids;

    if (pan && ids.length === 1) {
      moveTo(ids, (map) => visit(map, ids[0]));
    }
  }

  /** Leave nothing selected, here or in the address, and the map where it is. */
  function deselect() {
    select([]);
    write(unname);
  }

  /** Let go of whatever is selected among the entries about to leave the map, since what is selected stays on it. */
  function letGo(isLeaving: (row: Row) => boolean) {
    const leaving = new Set(all.filter(isLeaving).map(({ id }) => id));
    const kept = selected.filter((id) => !leaving.has(id));

    if (kept.length === selected.length) {
      return;
    }

    if (kept.length === 0) {
      deselect();
    } else {
      select(kept, { pan: false });
    }
  }

  /**
   * Fit the map to every entry on it. There is none to fit it to where every file was rejected, which the banner says,
   * or where every entry is hidden, which the list does.
   */
  function fitAll(map: L.Map) {
    const { routes = [], waypoints = [] } = loadedRef.current ?? {};
    const layers = [...routes.map(({ line }) => line), ...waypoints.map(({ marker }) => marker)];
    const bounds = L.featureGroup(layers.filter((layer) => map.hasLayer(layer))).getBounds();

    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [16, 16] });
    }
  }

  /** Put the map back to how it opens, with every entry on it in view and none selected. */
  function showAll() {
    deselect();
    mapRef.current?.closePopup();
    moveTo(latest.current, fitAll);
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

  /** Move the map to one entry and its popup. */
  function visit(map: L.Map, id: string | undefined) {
    const held = loadedRef.current;
    const route = held?.routes.find((candidate) => candidate.id === id);

    if (route) {
      const points = route.latlngs.map((at) => flat(map, at));

      show(map, route.line, (size, popup) => routeView(points, size, popup));

      return;
    }

    const waypoint = held?.waypoints.find((candidate) => candidate.id === id);

    if (waypoint) {
      const zoom = Math.max(map.getZoom(), 12);

      show(map, waypoint.marker, (size, popup) => placeView(flat(map, waypoint.coords), zoom, size, popup));
    }
  }

  /**
   * Put an entry the reader has selected in the address, so that Back, a reload and a shared link select it again, in
   * place of whatever was selected there before it.
   */
  function record(kind: Kind, fullName: string) {
    write((params) => {
      unname(params);
      params.set(PARAMS[kind], fullName);
    });
  }

  /**
   * Select an entry pressed on the map itself, whose popup Leaflet has opened where it was pressed. The map takes no
   * notice of what is typed, so one the filter leaves out empties it, to have its row in the list.
   */
  function press(entry: RouteEntry | WaypointEntry, kind: Kind, layer: L.Polyline | L.CircleMarker, at: L.LatLng) {
    const ids = [entry.id];

    // The page's query rather than `filter`, which is still as it was when the layers were drawn.
    if (!matchesFilter(entry, termOf(filterIn(lastQuery('map'))), eventShown(entry))) {
      setFilter('');
      write((params) => params.delete('q'));
    }

    select(ids, { pan: false });
    record(kind, entry.fullName);

    moveTo(ids, (map) => {
      const [middle, zoom] = [flat(map, map.getCenter()), map.getZoom()];

      show(map, layer, (size, popup) => pressedView(flat(map, at), middle, zoom, size, popup));
    });
  }

  function closeBanner() {
    keepFocus('#sidebar input');
    setUnreachable([]);
    setRejected([]);
    setTilesFailed(false);
  }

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
      letGo(({ id }) => id === row.id);
    }

    setHidden(next);
    say(`“${row.title}” is ${out ? 'hidden' : 'shown again'}`, true, out ? row : null);
  }

  /** The continent and country group keys an entry's row sits under, so selecting it can open both. */
  function groupKeys(id: string): readonly string[] {
    const held = loadedRef.current;
    const country = [...(held?.routes ?? []), ...(held?.waypoints ?? [])].find((entry) => entry.id === id)?.country;

    if (country === undefined) {
      return [];
    }

    const continent = continentOf(country);

    return [continent, `${continent}/${country}`];
  }

  /**
   * A link from the Events page arrives as `#/map?event=<eventID>` and lands on every route and waypoint added for
   * that event, not one of them: all highlighted, their rows marked, the groups opened and the map fitted to the set.
   *
   * The rest stay listed. Filtering the sidebar down would read as the search box having been used, leaving the reader
   * to work out how to get the other rows back, where selecting answers "which ones are they" and is undone by a press
   * on the map or on Show all.
   *
   * One the reader selected here themselves is named by `?route=` or `?waypoint=` instead, and lands on that alone.
   *
   * Returns whether it moved the map, which is what lets the initial fit happen only when nothing claimed the view.
   */
  function focusNamed(against: Loaded): boolean {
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

      select([entry.id]);

      return true;
    }

    const id = eventFor(asked.event)?.eventID ?? asked.event;
    const routes = against.routes.filter((route) => route.event === id);
    const places = against.waypoints.filter((waypoint) => waypoint.event === id);
    const none = routes.length === 0 && places.length === 0;

    // An ID from before a rename finds nothing until the events have loaded.
    if (none && eventStore.loading) {
      void eventStore.ensureLoaded().then(() => focusNamed(against));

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
      select(ids);

      return true;
    }

    select(ids, { pan: false });

    const layers = [...routes.map((route) => route.line), ...places.map((waypoint) => waypoint.marker)];

    moveTo(ids, (map) => map.fitBounds(L.featureGroup(layers).getBounds(), { padding: [24, 24], maxZoom: 16 }));

    // No popup: one would name a single entry and so contradict the point of selecting all of them. The count says it,
    // once the event's name is known, unless something else has been selected by then.
    void eventStore.ensureLoaded().then(() => {
      if (latest.current === ids) {
        say(`Selected all ${layers.length} entries for “${eventFor(id)?.name ?? id}”`);
      }
    });

    return true;
  }

  // What the fragment names, read on arrival and whenever a link changes it. The files may not have arrived yet, in
  // which case the load above spends it once they have. Keyed on the fragment alone: keyed on `loaded` too, the render
  // the load's own `setLoaded` causes would read it back into `pending` and apply it a second time.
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

  /**
   * The rows, grouped the way the sidebar draws them, with the filter already applied. Matched against the entries
   * rather than attributes written onto their rows, the store already holding both strings.
   */
  const term = termOf(filter);

  const all: Row[] = [
    ...(loaded?.routes ?? []).map((route) => ({
      id: route.id,
      kind: 'routes' as const,
      name: route.name,
      title: shownName(route),
      fullName: route.fullName,
      country: route.country,
      dist: route.distance,
      event: route.event,
      hidden: isHidden('routes', route),
      dismissed: isDismissed(route),
      drawn: isDrawn('routes', route),
      hit: matchesFilter(route, term, eventShown(route)),
      gpx: route.gpx,
      coordStr: null,
    })),
    ...(loaded?.waypoints ?? []).map((waypoint) => ({
      id: waypoint.id,
      kind: 'waypoints' as const,
      name: waypoint.name,
      title: waypoint.name,
      fullName: waypoint.fullName,
      country: waypoint.country,
      dist: 0,
      event: waypoint.event,
      hidden: isHidden('waypoints', waypoint),
      dismissed: isDismissed(waypoint),
      drawn: isDrawn('waypoints', waypoint),
      hit: matchesFilter(waypoint, term, eventShown(waypoint)),
      gpx: null,
      coordStr: waypoint.coordStr,
    })),
  ];

  const drawn = all.filter((row) => row.drawn);
  const isListed = (row: Row) => row.drawn && row.hit;
  const hiddenCount = all.filter((row) => row.hidden).length;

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
  const [picked, ...others] = all.filter(({ id }) => chosen.has(id));
  const named = others.length > 0 ? eventFor(picked?.event ?? '')?.name : picked?.title;

  useLayoutEffect(() => writeTitle('map', named ?? filter));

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
    const continent = continentOf(country);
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

  /** The rows the filter leaves, by their ids, or nothing while it is empty and leaves them all. */
  const found = term === '' ? '' : all.flatMap(({ id, hit }) => (hit ? [id] : [])).join(' ');

  /**
   * Every group reopened for the rows the filter leaves, the hidden ones among them for when they are shown, and
   * everything but what is selected closed again when the box is emptied, so a reader's own collapsing lasts until the
   * next keystroke. Keyed on the term and on the rows it finds, for one typed before the entries arrive or before the
   * events that name some of them do, so it is those changing that resets them rather than any of the other reasons
   * this component renders. Nor does coming back to the page, whose groups were opened for the term it still has.
   */
  useEffect(() => {
    if (loaded === null || (term === opened.term && found === opened.found)) {
      return;
    }

    if (term === '') {
      setOpened({ term, found, keys: new Set(selected.flatMap(groupKeys)) });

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

    setOpened({ term, found, keys: next });
  }, [term, found, loaded]);

  const open = opened.keys;

  const toggle = (key: string) =>
    setOpened((was) => {
      const next = new Set(was.keys);

      if (!next.delete(key)) {
        next.add(key);
      }

      return { ...was, keys: next };
    });

  const onScroll = ({ currentTarget }: { currentTarget: HTMLElement }) => keepPlace(currentTarget.scrollTop);

  const routeCount = drawn.filter(({ kind }) => kind === 'routes').length;

  const count =
    loaded === null && !fatal
      ? 'Loading routes…'
      : all.length === 0
        ? 'No routes loaded'
        : drawn.length === 0
          ? 'All hidden'
          : term !== ''
            ? `${drawn.filter((row) => row.hit).length} of ${drawn.length} match`
            : routeSummary({ routes: routeCount, waypoints: drawn.length - routeCount });

  const justHidden = toast?.undo;

  return (
    <main class="app">
      <aside id="sidebar" onScroll={onScroll}>
        <header>
          <h1 class="sr">Map</h1>
          <div class="sub" aria-live="polite">
            {count}
          </div>
          <div class="sub">Walking routes and places to teleport to, for PGSharp. Press one to see it on the map.</div>
        </header>

        <div class="search">
          <input
            type="search"
            placeholder="Filter routes &amp; waypoints…"
            autocomplete="off"
            value={filter}
            onInput={(event) => {
              const typed = event.currentTarget.value;

              setFilter(typed);
              write((params) => (typed.trim() ? params.set('q', typed.trim()) : params.delete('q')));
            }}
          />

          {hiddenCount > 0 && (
            <label class="toggle">
              <input
                type="checkbox"
                checked={showHidden}
                onChange={({ currentTarget: { checked } }) => {
                  if (!checked) {
                    letGo((row) => row.hidden);
                  }

                  setShowHidden(checked);
                }}
              />
              Show {hiddenCount} hidden
            </label>
          )}
        </div>

        <div id="list" onScroll={onScroll}>
          {continents.map(([continent, countries]) => {
            const shownHere = countries.reduce((sum, [, held]) => sum + held.filter(isListed).length, 0);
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
                    const shown = held.filter(isListed).length;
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
                              routeClasses.push('waypoint');
                            }

                            if (!isListed(row)) {
                              routeClasses.push('hidden');
                            }

                            if (row.hidden) {
                              routeClasses.push('faded');
                            }

                            if (chosen.has(row.id)) {
                              routeClasses.push('active');
                            }

                            const action = row.dismissed
                              ? 'Hidden with its dismissed event — restore the event to show this again'
                              : row.hidden
                                ? 'Show, and put back in the PGSharp backup'
                                : 'Hide, and leave out of the PGSharp backup';

                            return (
                              <div
                                key={row.id}
                                data-entry={row.id}
                                class={routeClasses.join(' ')}
                                ref={(node) => {
                                  if (node === null) {
                                    rows.current.delete(row.id);
                                  } else {
                                    rows.current.set(row.id, node);
                                  }
                                }}
                                onClick={() => {
                                  select([row.id]);
                                  record(row.kind, row.fullName);
                                }}
                              >
                                {/*
                                 * The row is not a link itself, as it holds the Copy and eye buttons and another, so
                                 * the name is the one control for it that a keyboard reaches. A press that has the
                                 * browser open a new tab stops here. Any other bubbles to the row, whose handler
                                 * selects the entry without a visit to the address.
                                 */}
                                <a
                                  class="name"
                                  href={addressOf(row, filter)}
                                  aria-current={chosen.has(row.id) || undefined}
                                  onClick={(event) => {
                                    if (isModified(event)) {
                                      event.stopPropagation();
                                    } else {
                                      event.preventDefault();
                                    }
                                  }}
                                >
                                  {row.title}
                                </a>
                                <span class="end">
                                  {!place && <span class="meta">{fmtDist(row.dist)}</span>}
                                  <CopyButton
                                    text={row.coordStr ?? row.gpx ?? ''}
                                    title={place ? 'Copy coordinates to clipboard' : 'Copy this route as a GPX file'}
                                    onCopied={(ok) =>
                                      sayCopied(ok, place ? `${row.title} coordinates` : `“${row.title}” GPX`)
                                    }
                                    entry={row.title}
                                  />

                                  {/*
                                   * The Search page's eye: open while the entry is shown, struck through while it is
                                   * hidden. Stopped short of the row for the reason Copy is. While the event is
                                   * dismissed it only says why the entry is hidden, since toggling the Map-page hide
                                   * would not show it: the event has to be restored on the Events page first.
                                   */}
                                  <button
                                    type="button"
                                    class="eye"
                                    title={action}
                                    aria-label={`${row.title}: ${action}`}
                                    onClick={(event) => {
                                      event.stopPropagation();

                                      if (row.dismissed) {
                                        say(action, true);

                                        return;
                                      }

                                      // The row goes, or the toggle over the list does with the last one hidden.
                                      if (row.hidden || !showHidden) {
                                        passOverSecond(event);
                                      }

                                      hide(row);
                                    }}
                                    onKeyDown={pressOnce}
                                  >
                                    {icon(row.hidden ? EYE_OFF_ICON : EYE_ICON)}
                                  </button>
                                </span>

                                {/*
                                 * A link through to the event on the Events page. The click is stopped short of the
                                 * row, which would otherwise select the entry as the page changes under it.
                                 *
                                 * The span has to be absent rather than empty: an empty one would still give the marker
                                 * the colour of an event (`.route:has(.eventline)::before`) and take a line of its own.
                                 */}
                                {row.event && (
                                  <span class="eventline">
                                    <a
                                      class="event"
                                      href={toHash('events', `event=${encodeURIComponent(row.event)}`)}
                                      title="Show this event on the Events page"
                                      onClick={(event) => event.stopPropagation()}
                                    >
                                      {eventShown(row)}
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

          {/* With no entries at all it is the count or the banner that says why, not the filter. */}
          <p class="nomatch" hidden={all.length === 0 || all.some(isListed)}>
            {all.some((row) => row.hit)
              ? 'The routes and waypoints that would be here are hidden.'
              : 'No routes or waypoints match that filter.'}
          </p>
        </div>

        <footer>
          Map data ©{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
            OpenStreetMap
          </a>{' '}
          contributors
        </footer>
      </aside>

      <div class="map-wrap">
        <div
          id="banner"
          role="alert"
          hidden={!fatal && !tilesFailed && unreachable.length === 0 && rejected.length === 0}
        >
          {fatal ? (
            <>
              Could not load the routes and waypoints. Check your connection and try again.
              <button type="button" class="run" {...greyed(loading, () => setRetries(retries + 1))}>
                Try again
              </button>
            </>
          ) : (
            <button type="button" class="close" aria-label="Close" onClick={closeBanner}>
              ×
            </button>
          )}

          {/*
           * What could not be fetched is kept apart from what could not be read: the two want opposite things from the
           * reader, so a server that is down must not read as metadata to correct. A file holds one country, named for
           * it, which is what the first is told by. The second names the file and why, for whoever is changing it.
           */}
          {unreachable.length > 0 && (
            <p>
              Could not load {LIST.format(unreachable.map(countryOf))}, so {unreachable.length === 1 ? 'its' : 'their'}{' '}
              places are missing. Reload the page to try again.
            </p>
          )}

          {tilesFailed && !fatal && <p>The background map could not be loaded.</p>}

          {rejected.length > 0 && (
            <>
              <b>
                {rejected.length} file{rejected.length === 1 ? '' : 's'} rejected — fix the GPX metadata:
              </b>
              <ul>
                {rejected.map(({ file, reason }) => (
                  <li key={file}>
                    <code>{file}</code> — {reason}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        <div class="foot" ref={footRef}>
          <div id="toast" role="status" class={toast === null ? undefined : 'show'}>
            {toast?.text}

            {justHidden && (
              <button
                type="button"
                class="undo"
                aria-label={`Undo hiding “${justHidden.title}”`}
                onClick={(event) => {
                  // The button goes, and the map is behind it.
                  passOverSecond(event);

                  keepFocus(`#sidebar input[type="search"], [data-entry="${justHidden.id}"]`, '.eye');
                  hide(justHidden);
                }}
              >
                Undo
              </button>
            )}
          </div>

          {all.length > 0 && (
            <button type="button" class="show-all" onClick={showAll}>
              Show all
            </button>
          )}
        </div>

        <div id="map" ref={mapNode} />
      </div>
    </main>
  );
}
