/** The layers the Map page has on Leaflet's map for its entries, with no page round them. */

import * as L from 'leaflet';

import { h, render } from 'preact';
import { beforeEach, expect, test, vi } from 'vitest';

import { NOTHING_HIDDEN } from '../hidden-entries.js';
import type { Route } from '../routes.js';
import { drawn } from '../testing/drawn.js';
import { onMap, view } from '../testing/leaflet.js';
import { routeEntry, useLayers, waypointEntry } from './map-layers.js';

vi.mock('leaflet', () => import('../testing/leaflet.js'));

const HEARD = { press() {}, sayCopied() {} };

const place = { country: 'Australia', event: '', fullName: 'Pier, Australia', name: 'Pier' };

const route = (at: number): Route => ({
  ...place,
  latlngs: [
    [at, 1],
    [at, 2],
  ],
  variant: '',
  gpx: '',
});

beforeEach(() => {
  onMap.clear();

  // Close enough for a route's line to be seen.
  view.zoom = 10;
  vi.stubGlobal('document', { createElement: () => ({}) });
});

test('a selected route is over the other layers with its Start and End dots, until it is let go', () => {
  const map = L.map('map');
  const loaded = {
    routes: [routeEntry(map, route(1), 'r0', HEARD), routeEntry(map, route(2), 'r1', HEARD)],
    waypoints: [waypointEntry({ ...place, coords: [3, 3], coordStr: '3,3' }, 'w0', HEARD)],
  };
  const hiding = {
    hidden: NOTHING_HIDDEN,
    showHidden: false,
    dismissedEvents: new Set<string>(),
    isHidden: () => false,
    isDrawn: () => true,
  };

  function Layers({ selected }: { selected: readonly string[] }) {
    useLayers({ current: map }, loaded, { selected, chosen: new Set(selected) }, hiding);

    return null;
  }

  const root = drawn(h(Layers, { selected: [] }));

  expect([...onMap.values()]).toEqual(['route', 'route', 'waypoint']);

  render(h(Layers, { selected: ['r0'] }), root);
  expect([...onMap.values()]).toEqual(['route', 'waypoint', 'route', 'start', 'end']);
  expect([...onMap.keys()][2]).toBe(loaded.routes[0]?.line);

  render(h(Layers, { selected: [] }), root);
  expect([...onMap.values()]).toEqual(['route', 'route', 'waypoint']);
});
