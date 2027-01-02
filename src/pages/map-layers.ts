/**
 * What the Map page draws on Leaflet: each entry's layers, made once with their popups as its file is read, and how
 * they look as entries are selected and hidden.
 */

import * as L from 'leaflet';

import type { RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';

import { copyText, el } from '../dom.js';
import type { Kind } from '../hidden-entries.js';
import { reachOf } from '../route-view.js';
import { fmtDist, haversine, routeDistance, shownName, type Route, type Waypoint } from '../routes.js';
import type { Loaded, RouteEntry, WaypointEntry } from './map-entries.js';
import type { Hiding } from './map-hiding.js';
import { flat } from './map-moves.js';
import type { Selection } from './map-selection.js';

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

/**
 * How near to each other a route's ends are where it comes back to the place it starts at, in metres. Of the 24 routes
 * here 15 do, to within 3 m, and the ends of the rest are 41 m apart or more.
 */
const SAME_PLACE = 20;

/** How far a route's line has to reach on the screen to stand for the route without its mark, in pixels. */
const SEEN = 16;

/** How far from a route's line a tap still presses it, in pixels, as a fingertip covers more than the line. */
const NEAR = 12;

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

/**
 * A map popup: a bold title, a detail line, and a copy button.
 *
 * Built with the DOM rather than rendered, and the one part of the page that is. A popup belongs to Leaflet, which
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
      button.classList.toggle('worked', ok);

      setTimeout(() => {
        button.textContent = restore;
        button.classList.remove('worked');
        delete button.dataset['label'];
      }, 1400);

      onCopied(ok);
    });
  });

  popup.append(el('b', null, name), el('div', null, detail), button);

  return popup;
}

/** What the page does for a layer: it selects the entry pressed, and says how a copy from its popup went. */
export interface Heard {
  press: (entry: RouteEntry | WaypointEntry, kind: Kind, layer: L.Polyline | L.CircleMarker, at: L.LatLng) => void;
  sayCopied: (ok: boolean, what: string) => void;
}

/** A route off a file with the layers made for it, which are not on the map until `useLayers` puts them there. */
export function routeEntry(map: L.Map, route: Route, id: string, { press, sayCopied }: Heard): RouteEntry {
  const line = L.polyline(route.latlngs, routeStyle(route));
  const [start] = route.latlngs;

  if (!start) {
    throw new Error(`“${route.name}” has no points to mark`);
  }

  const mark = makeDot(start, { ...markStyle(route), bubblingMouseEvents: false }, shownName(route));
  const entry: RouteEntry = {
    ...route,
    id,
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

  return entry;
}

/** `routeEntry` for a waypoint. */
export function waypointEntry(place: Waypoint, id: string, { press, sayCopied }: Heard): WaypointEntry {
  const marker = makeDot(place.coords, waypointStyle(place), place.name);
  const entry: WaypointEntry = { ...place, id, marker };

  marker.bindPopup(() =>
    buildPopup(place.name, `${place.country} · ${place.coordStr}`, 'Copy coordinates', place.coordStr, (ok) =>
      sayCopied(ok, `${place.name} coordinates`),
    ),
  );
  marker.on('click', ({ latlng }) => press(entry, 'waypoints', marker, latlng));

  return entry;
}

/**
 * Has a tap on the map just beside a route's line press the line, or the nearest of several, at the spot on it nearest
 * the tap. The map hears only a tap that lands on no entry, so this takes none from a dot. Not for a route with its
 * mark on the map, whose line is too small to see, nor for a mouse, whose pointer changes over what it would press. A
 * browser that does not say what pressed is taken to be a phone's.
 */
function pressBeside(map: L.Map, routes: readonly RouteEntry[], { layerPoint, originalEvent }: L.LeafletMouseEvent) {
  if ((originalEvent as Partial<PointerEvent>).pointerType === 'mouse') {
    return;
  }

  const [nearest] = routes
    .filter(({ line, mark }) => map.hasLayer(line) && !map.hasLayer(mark))
    .flatMap(({ line }) => {
      // Null for a line out of view, whatever its types say.
      const spot = line.closestLayerPoint(layerPoint) as L.Point | null;

      return spot === null ? [] : [{ line, spot, away: spot.distanceTo(layerPoint) }];
    })
    .filter(({ away }) => away <= NEAR)
    .sort((a, b) => a.away - b.away);

  nearest?.line.fire('click', { latlng: map.layerPointToLatLng(nearest.spot) });
}

/** Keeps the layers on the map as what is selected and what is hidden have them. */
export function useLayers(
  mapRef: RefObject<L.Map | null>,
  loaded: Loaded | null,
  { selected, chosen }: Pick<Selection, 'selected' | 'chosen'>,
  hiding: Pick<Hiding, 'hidden' | 'showHidden' | 'dismissedEvents' | 'isHidden' | 'isDrawn'>,
) {
  const { hidden, showHidden, dismissedEvents, isHidden, isDrawn } = hiding;

  /** The start and end dots, which exist only while a route is selected, by the route they belong to. */
  const markers = useRef(new Map<string, L.CircleMarker[]>());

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
      const dot = (at: [number, number], radius: number, color: string, label: string) =>
        makeDot(
          at,
          { radius, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1, bubblingMouseEvents: false },
          label,
        ).addTo(map);

      // At one place the End dot is drawn over the Start one, which is made large enough to show as a ring round it.
      const together = haversine(a, b) < SAME_PLACE;

      markers.current.set(route.id, [
        dot(a, together ? 11 : 6, 'var(--start)', together ? 'Start and end' : 'Start'),
        dot(b, 6, 'var(--end)', together ? 'Start and end' : 'End'),
      ]);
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

  useLayoutEffect(() => {
    const map = mapRef.current;

    if (map === null || loaded === null) {
      return;
    }

    const tapped = (tap: L.LeafletMouseEvent) => pressBeside(map, loaded.routes, tap);

    map.on('click', tapped);

    return () => void map.off('click', tapped);
  }, [loaded]);
}
