/**
 * Moving the map: to one entry and its popup, to the spot pressed on one or to every entry on it. Where each of them
 * puts the map is `route-view.ts`'s to work out.
 */

import * as L from 'leaflet';

import { clearOfButtons, placeView, routeView, type Pair, type View } from '../route-view.js';
import type { Loaded } from './map-entries.js';
import { turnTo } from '../world-copies.js';

/** A place as `route-view.ts` takes it. */
export function flat(map: L.Map, at: L.LatLngExpression): Pair {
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
export function afterZoom(map: L.Map, act: () => void) {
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
 * Makes the view of an entry from the size of the map and of the entry's popup, and how far the + and − buttons reach
 * from the map's top left corner.
 */
type Place = (size: Pair, popup: Pair, buttons: Pair) => View;

/**
 * A view of the map, and what made it for the map's size: what `fit` was given, the `place` that `show` was, or both
 * where an entry was shown without the map having to move.
 */
export interface MapView {
  centre: L.LatLng;
  zoom: number;
  fitted?: readonly [bounds: L.LatLngBounds, padding: number, closest: number];
  place?: Place;
}

/** The view that each map was last moved to by `goTo`. */
const made = new WeakMap<L.Map, MapView>();

const viewNow = (map: L.Map): MapView => ({ centre: map.getCenter(), zoom: map.getZoom() });

/** Whether two views are the same, as Leaflet keeps the middle of the map only to within a pixel or two. */
const isSame = (map: L.Map, a: MapView, b: MapView) =>
  a.zoom === b.zoom && map.project(a.centre, a.zoom).distanceTo(map.project(b.centre, b.zoom)) < 3;

/** The view the map has, with what made it unless the map has been moved since. */
export function viewOf(map: L.Map): MapView {
  const [last, now] = [made.get(map), viewNow(map)];

  return last && isSame(map, last, now) ? last : now;
}

/**
 * Move the map to a view made for its size, and have it made `again` as that changes, as it does when a phone is turned
 * on its side. Not where the view is no longer `wanted`, nor where the map has been moved since. `resized` is whether
 * this is it made again.
 */
function goTo(map: L.Map, view: MapView, resized: boolean, wanted: () => boolean, again: () => void) {
  const last = viewOf(map);

  // An entry can be shown without moving a map that was fitted, which is fitted at its next size if the popup has gone.
  made.set(map, !resized && isSame(map, last, view) ? { ...last, ...view } : view);

  // At the same zoom Leaflet glides there, and ends in the wrong place if the size of the map changes meanwhile, which
  // one turn of a phone can do more than once.
  map.setView(view.centre, view.zoom, resized && view.zoom === map.getZoom() ? { animate: false } : {});

  map.once('resize', () =>
    afterZoom(map, () => {
      // `wanted` comes first, as it is false on a map that has been removed, which throws at the rest.
      if (wanted() && isSame(map, view, viewNow(map))) {
        again();
      }
    }),
  );
}

/** Open a layer's popup, which has to be open to have a size, and move the map to the view `place` makes of the two. */
export function show(map: L.Map, layer: L.Polyline | L.CircleMarker, place: Place, resized = false) {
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

  // All of it is 0 where the stylesheet hides them.
  const { offsetLeft = 0, offsetTop = 0, offsetWidth = 0, offsetHeight = 0 } = map.zoomControl.getContainer() ?? {};

  const { at, centre, zoom } = place(
    [x, y],
    [box?.offsetWidth ?? 0, box?.offsetHeight ?? 0],
    [offsetLeft + offsetWidth, offsetTop + offsetHeight],
  );

  /** A place on the copy of the world nearest to another, for the map to go the short way round. */
  const beside = (spot: Pair, { lng: near }: L.LatLng) => {
    const { lat, lng } = map.unproject([...spot], 0);

    return L.latLng(lat, lng + turnTo(lng, near));
  };

  const middle = beside(centre, map.getCenter());
  const anchor = beside(at, middle);

  popup.setLatLng(anchor);

  goTo(
    map,
    { centre: middle, zoom, place },
    resized,
    () => popup.isOpen() && popup.getLatLng() === anchor,
    () => show(map, layer, place, true),
  );
}

/** What holds some entries, by where they are, since their layers can be on different copies of the world. */
export const boundsOf = ({ routes, waypoints }: Loaded) =>
  L.latLngBounds([...routes.flatMap(({ latlngs }) => latlngs), ...waypoints.map(({ coords }) => coords)]);

/**
 * Fit the map to `bounds`, no closer in than `closest` and with `padding` pixels clear at each side, and again as its
 * size changes. Not while a popup is open, as `show` then makes the view again.
 */
export function fit(map: L.Map, bounds: L.LatLngBounds, padding: number, closest = Infinity, resized = false) {
  const [west, south] = flat(map, bounds.getSouthWest());
  const [east, north] = flat(map, bounds.getNorthEast());

  goTo(
    map,
    {
      centre: map.unproject([(west + east) / 2, (south + north) / 2], 0),
      zoom: Math.min(map.getBoundsZoom(bounds, false, L.point(2 * padding, 2 * padding)), closest),
      fitted: [bounds, padding, closest],
    },
    resized,
    () => map.getPane('popupPane')?.childElementCount === 0,
    () => fit(map, bounds, padding, closest, true),
  );
}

/**
 * Fit the map to every entry on it. There is none to fit it to where every file was rejected, which the banner says, or
 * where every entry is hidden, which the list does.
 */
export function fitAll(map: L.Map, held: Loaded | null) {
  const { routes = [], waypoints = [] } = held ?? {};

  const bounds = boundsOf({
    routes: routes.filter(({ line }) => map.hasLayer(line)),
    waypoints: waypoints.filter(({ marker }) => map.hasLayer(marker)),
  });

  if (bounds.isValid()) {
    fit(map, bounds, 16);
  }
}

/**
 * Have a map just put at the view `left` go on from it as the map before it would have. One that was fitted is fitted
 * again at once, as the phone may have been turned meanwhile, and one that showed an entry waits for `visit`.
 */
export function goOn(map: L.Map, left: MapView) {
  made.set(map, left);

  if (left.fitted) {
    fit(map, ...left.fitted);
  }
}

/**
 * Move the map to one entry and its popup. With `stay` the map has come back to the entry: it has the view that was
 * made of it then, or where the reader had moved the map since, stays where it is and only opens the popup.
 */
export function visit(map: L.Map, held: Loaded | null, id: string | undefined, stay = false) {
  const now = viewOf(map);
  const here = { centre: flat(map, now.centre), zoom: now.zoom };

  const from = (place: Place): Place =>
    stay ? (now.place ?? ((...sizes) => ({ ...place(...sizes), ...here }))) : place;

  const route = held?.routes.find((candidate) => candidate.id === id);

  if (route) {
    const points = route.latlngs.map((at) => flat(map, at));

    show(map, route.line, from(clearOfButtons((size, popup) => routeView(points, size, popup))));

    return;
  }

  const waypoint = held?.waypoints.find((candidate) => candidate.id === id);

  if (waypoint) {
    const at = flat(map, waypoint.coords);
    const zoom = Math.max(map.getZoom(), 12);

    show(map, waypoint.marker, from(clearOfButtons((size, popup) => placeView(at, zoom, size, popup))));
  }
}
