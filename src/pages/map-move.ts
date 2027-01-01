/**
 * How the Map moves: to an entry with its popup, to where one was pressed or to fit many of them. `route-view.ts` works
 * out each view that has a popup in it, and Leaflet is given it here.
 */

import * as L from 'leaflet';

import { placeView, pressedView, routeView, type Pair, type View } from '../route-view.js';
import type { Loaded } from './map-entries.js';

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

/** Move the map to one entry and its popup. */
export function visit(map: L.Map, held: Loaded | null, id: string | undefined) {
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

/** Move the map to have the place a layer was pressed at, and the popup there, inside it. */
export function visitPressed(map: L.Map, layer: L.Polyline | L.CircleMarker, at: L.LatLng) {
  const [middle, zoom] = [flat(map, map.getCenter()), map.getZoom()];

  show(map, layer, (size, popup) => pressedView(flat(map, at), middle, zoom, size, popup));
}

/**
 * Fit the map to every entry on it. There is none to fit it to where every file was rejected, which the banner says, or
 * where every entry is hidden, which the list does.
 */
export function fitAll(map: L.Map, held: Loaded | null) {
  const { routes = [], waypoints = [] } = held ?? {};
  const layers = [...routes.map(({ line }) => line), ...waypoints.map(({ marker }) => marker)];
  const bounds = L.featureGroup(layers.filter((layer) => map.hasLayer(layer))).getBounds();

  if (bounds.isValid()) {
    map.fitBounds(bounds, { padding: [16, 16] });
  }
}

/** Fit the map to the layers of a few entries. */
export const fitTo = (map: L.Map, layers: L.Layer[]) =>
  map.fitBounds(L.featureGroup(layers).getBounds(), { padding: [24, 24], maxZoom: 16 });
