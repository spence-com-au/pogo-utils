/**
 * Has the Map go straight to a place where Leaflet would slide there, for a reader whose device asks for less movement.
 * `map.css` does the same to Leaflet's zooms and fades, so this is only what a stylesheet cannot reach.
 */

import type * as L from 'leaflet';

/** Asks at every move rather than once, as the reader can change the setting while the page is open. */
export function goStraight(map: L.Map) {
  const less = matchMedia('(prefers-reduced-motion: reduce)');

  // Every slide comes through this, those Leaflet makes for the arrow keys among them.
  const panBy = map.panBy.bind(map);

  map.panBy = (offset, options) => panBy(offset, less.matches ? { ...options, animate: false } : options);

  // The glide after a flick goes to no place the reader has picked, so it is left out rather than jumped to the end of.
  // Leaflet asks for this just after the event, and again as the drag ends.
  map.on('dragstart', () => {
    map.options.inertia = !less.matches;
  });
}
