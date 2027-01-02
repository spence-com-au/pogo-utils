/**
 * Has the routes and waypoints on the Map wherever the reader looks. The background repeats sideways without end, and
 * Leaflet draws a line or a dot on one copy of the world alone.
 */

import type * as L from 'leaflet';

/** How many degrees take a longitude to the copy of the world nearest to `middle`: whole turns, and often none. */
export const turnTo = (lng: number, middle: number) => 360 * Math.round((middle - lng) / 360);

/**
 * Keeps each line, dot and popup on the copy of the world nearest to the middle of the map: as it is added, and as the
 * map stops moving. All of a line goes by its first point, or a line could be drawn right across the map.
 */
export function followCopies(map: L.Map) {
  const follow = (layer: L.Layer) => {
    if ('getLatLngs' in layer) {
      const line = layer as L.Polyline;
      const points = line.getLatLngs() as L.LatLng[];
      const turn = turnTo(points[0]?.lng ?? 0, map.getCenter().lng);

      if (turn !== 0) {
        line.setLatLngs(points.map(({ lat, lng }) => [lat, lng + turn]));
      }
    } else if ('getLatLng' in layer) {
      const dot = layer as L.CircleMarker;
      const { lat, lng } = dot.getLatLng();
      const turn = turnTo(lng, map.getCenter().lng);

      if (turn !== 0) {
        dot.setLatLng([lat, lng + turn]);
      }
    }
  };

  map.on('layeradd', ({ layer }) => follow(layer));
  map.on('moveend', () => map.eachLayer(follow));
}
