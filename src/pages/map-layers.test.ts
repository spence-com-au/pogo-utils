/** The layers the Map page has on Leaflet's map for its entries, with no page round them. */

import * as L from 'leaflet';

import { h, render } from 'preact';
import { beforeEach, expect, test, vi } from 'vitest';

import { NOTHING_HIDDEN } from '../hidden-entries.js';
import type { Route } from '../routes.js';
import { drawn } from '../testing/drawn.js';
import { dots, happen, onMap, point, view } from '../testing/leaflet.js';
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

const hiding = {
  hidden: NOTHING_HIDDEN,
  showHidden: false,
  dismissedEvents: new Set<string>(),
  isHidden: () => false,
  isDrawn: () => true,
};

test('a selected route is over the other layers with its Start and End dots, until it is let go', () => {
  const map = L.map('map');
  const loaded = {
    routes: [routeEntry(map, route(1), 'r0', HEARD), routeEntry(map, route(2), 'r1', HEARD)],
    waypoints: [waypointEntry({ ...place, coords: [3, 3], coordStr: '3,3' }, 'w0', HEARD)],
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

test.each([
  ['apart', [1, 1.01], ['Start', 'End'], false],
  ['at one place', [1, 1.00001], ['Start and end', 'Start and end'], true],
] as const)('a selected route with its ends %s has both dots in sight, each named', (_, ends, names, ringed) => {
  const map = L.map('map');
  const walk = ends.map((lat): [number, number] => [lat, 1]);
  const loaded = {
    routes: [routeEntry(map, { ...route(1), latlngs: [...walk.slice(0, 1), [2, 2], ...walk.slice(1)] }, 'r0', HEARD)],
    waypoints: [],
  };

  drawn(
    h(() => {
      useLayers({ current: map }, loaded, { selected: ['r0'], chosen: new Set(['r0']) }, hiding);

      return null;
    }, {}),
  );

  // The last is drawn over the one before it.
  const [start, end] = [...onMap.keys()].slice(-2).map((dot) => dots.get(dot));

  expect([start?.name, end?.name]).toEqual(names);
  expect((start?.radius ?? 0) > (end?.radius ?? 0)).toBe(ringed);
});

test('a tap just beside a line presses the nearest route with no mark, and a mouse has to be on the line', () => {
  const pressed: string[] = [];
  const heard = { ...HEARD, press: ({ id }: { id: string }) => void pressed.push(id) };
  const map = L.map('map');
  const loaded = {
    routes: [routeEntry(map, route(1), 'r0', heard), routeEntry(map, route(9), 'r1', heard)],
    waypoints: [],
  };

  drawn(
    h(() => {
      useLayers({ current: map }, loaded, { selected: [], chosen: new Set() }, hiding);

      return null;
    }, {}),
  );

  /** The routes pressed by a tap `y` pixels down the map. */
  const tap = (y: number, pointerType?: string) => {
    happen('click', { layerPoint: point(1, y), originalEvent: { pointerType } });

    return pressed.splice(0);
  };

  expect(tap(4, 'touch')).toEqual(['r0']);
  expect(tap(6, 'touch')).toEqual(['r1']);
  expect(tap(21, 'touch')).toEqual(['r1']);
  expect(tap(22, 'touch')).toEqual([]);
  expect(tap(6)).toEqual(['r1']);
  expect(tap(6, 'mouse')).toEqual([]);

  // Far enough out for each route to have its mark.
  view.zoom = 0;
  view.ended.forEach((act) => act());
  expect(tap(6, 'touch')).toEqual([]);
});
