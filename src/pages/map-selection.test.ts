/** What is selected on the Map page, and where the map and the address go for it, with no page round them. */

import type * as L from 'leaflet';

import { h, render } from 'preact';
import { beforeEach, expect, test, vi } from 'vitest';

import { lastQuery, readFragment } from '../router.js';
import { drawn } from '../testing/drawn.js';
import type { RouteEntry, WaypointEntry } from './map-entries.js';
import { visit } from './map-moves.js';
import { useSelection, type Selection } from './map-selection.js';

/** What waits for the map to stop moving. */
const { waiting } = vi.hoisted(() => ({ waiting: [] as (() => void)[] }));

vi.mock('./map-moves.js', () => ({ afterZoom: (_map: unknown, act: () => void) => waiting.push(act), visit: vi.fn() }));

const MAP = {} as L.Map;

/** The entries, with as much of each as being selected asks for. */
const LOADED = {
  routes: [{ id: 'r0', name: 'Pier', fullName: 'Pier, Australia', country: 'Australia', event: '' } as RouteEntry],
  waypoints: [{ id: 'w0', name: 'Fort', fullName: 'Fort, India', country: 'India', event: '' } as WaypointEntry],
};

beforeEach(() => {
  waiting.length = 0;
  vi.mocked(visit).mockClear();
});

/** The selection at the address `query`, as it stands each time it is asked for. */
function opened(query = '') {
  const setFilter = vi.fn();
  let selection: Selection | undefined;

  function Page() {
    selection = useSelection({ current: MAP }, { current: LOADED }, () => {}, setFilter);

    return null;
  }

  const root = drawn(h(Page, null));
  const location = { hash: `#/map?${query}` };

  vi.stubGlobal('location', location);
  vi.stubGlobal('history', {
    state: null,
    replaceState: (_state: unknown, _title: string, hash: string) => (location.hash = hash),
  });
  readFragment();

  return {
    setFilter,
    now: () => {
      render(h(Page, null), root);

      return selection as Selection;
    },
  };
}

test('the map goes to the entry selected last, once it can move', () => {
  const { now } = opened();

  now().select(['r0']);
  now().select(['w0']);
  expect(now().selected).toEqual(['w0']);
  expect(visit).not.toHaveBeenCalled();

  waiting.forEach((act) => act());
  expect(visit).toHaveBeenCalledExactlyOnceWith(MAP, LOADED, 'w0', false);
});

test('what is selected is let go of as it leaves the map, and is out of the address once none is left', () => {
  const { now } = opened('event=harbour&q=a');

  now().select(['r0', 'w0']);
  now().letGo(['r0']);
  expect(now().selected).toEqual(['w0']);
  expect(lastQuery('map')).toBe('event=harbour&q=a');

  now().letGo(['r0', 'w0']);
  expect(now().selected).toEqual([]);
  expect(lastQuery('map')).toBe('q=a');
});

test('an entry pressed on the map is in the address, and empties a filter that leaves it out', () => {
  const { now, setFilter } = opened('q=pier');
  const [route] = LOADED.routes;
  const [waypoint] = LOADED.waypoints;
  const at = {} as L.LatLng;

  now().press(route as RouteEntry, 'routes', {} as L.Polyline, at);
  expect(now().selected).toEqual(['r0']);
  expect(new URLSearchParams(lastQuery('map')).get('route')).toBe('Pier, Australia');
  expect(setFilter).not.toHaveBeenCalled();

  now().press(waypoint as WaypointEntry, 'waypoints', {} as L.CircleMarker, at);
  expect(now().selected).toEqual(['w0']);
  expect([...new URLSearchParams(lastQuery('map'))]).toEqual([['waypoint', 'Fort, India']]);
  expect(setFilter).toHaveBeenCalledExactlyOnceWith('');
});
