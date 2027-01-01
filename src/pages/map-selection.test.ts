/** What selecting an entry on the Map does, by its row or on the map itself, and where it has the map go. */

import type * as L from 'leaflet';

import { h, options } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { readFragment } from '../router.js';
import { drawn } from '../testing/drawn.js';
import type { Loaded, RouteEntry, WaypointEntry } from './map-entries.js';
import { fitAll, visit, visitPressed } from './map-move.js';
import { useSelection, type Selection } from './map-selection.js';

/** What waits for the map to be still, as every move does. */
let waiting: (() => void)[];

// Leaflet makes each of these moves, and is a browser's.
vi.mock('./map-move.js', () => ({
  afterZoom: (_: unknown, act: () => void) => void waiting.push(act),
  fitAll: vi.fn(),
  visit: vi.fn(),
  visitPressed: vi.fn(),
}));

const closePopup = vi.fn();
const MAP = { closePopup } as unknown as L.Map;

const entry = (id: string, name: string) => ({
  id,
  name,
  fullName: `${name}, Australia`,
  country: 'Australia',
  event: '',
});

const PIER = entry('r0', 'Pier') as RouteEntry;
const MUSEUM = entry('w0', 'Museum') as WaypointEntry;
const LOADED: Loaded = { routes: [PIER], waypoints: [MUSEUM] };

/** What is at the far end of a press on the map. */
const [LAYER, AT] = [{} as L.Polyline, {} as L.LatLng];

beforeEach(() => {
  waiting = [];
  vi.clearAllMocks();
  vi.stubGlobal('location', { hash: '' });
  vi.stubGlobal('history', {
    state: null,
    replaceState: (_state: unknown, _title: string, url: string) => Object.assign(location, { hash: url }),
  });
  onTestFinished(() => void vi.unstubAllGlobals());
});

/** The selection of a page at `fragment`, as it stands after each thing it is asked for. */
function opened(fragment = '#/map') {
  const mapRef = { current: MAP as L.Map | null };
  const openAbove = vi.fn();
  const setFilter = vi.fn();
  let selection: Selection | undefined;

  const Page = () => {
    selection = useSelection({ mapRef, loadedRef: { current: LOADED }, openAbove, setFilter });

    return null;
  };

  drawn(h(Page, {}));
  options.debounceRendering = (redraw) => redraw();

  location.hash = fragment;
  readFragment();

  return {
    openAbove,
    setFilter,
    now: () => selection as Selection,
    leave: () => void (mapRef.current = null),

    /** Has the map come to rest, and make whichever moves still hold. */
    rest: () => waiting.splice(0).forEach((act) => act()),
  };
}

test('an entry selected has the groups above its row opened and the map go to it', () => {
  const { now, openAbove, rest } = opened();

  now().pending.current = { event: 'fossils' };
  now().select(['r0']);

  expect(now().selected).toEqual(['r0']);
  expect(openAbove).toHaveBeenCalledExactlyOnceWith(['r0']);

  // A link still waiting would take the map somewhere else.
  expect(now().pending.current).toBeNull();

  expect(visit).not.toHaveBeenCalled();
  rest();
  expect(visit).toHaveBeenCalledExactlyOnceWith(MAP, LOADED, 'r0');
});

test('the map stays where it is for several at once, which no one of them can have', () => {
  const { now, openAbove, rest } = opened();

  now().select(['r0', 'w0']);
  rest();

  expect(now().selected).toEqual(['r0', 'w0']);
  expect(openAbove).toHaveBeenCalledExactlyOnceWith(['r0', 'w0']);
  expect(visit).not.toHaveBeenCalled();
});

test('a move the map was not still for is dropped once another entry is selected or the page is left', () => {
  const { now, leave, rest } = opened();

  now().select(['r0']);
  now().select(['w0']);
  rest();
  expect(visit).toHaveBeenCalledExactlyOnceWith(MAP, LOADED, 'w0');

  now().select(['r0']);
  leave();
  rest();
  expect(visit).toHaveBeenCalledOnce();
});

test('an entry pressed on the map is put in the address in place of the last, and keeps a filter that finds it', () => {
  const { now, setFilter, rest } = opened('#/map?q=pier&event=fossils');

  now().press(PIER, 'routes', LAYER, AT);

  expect(now().selected).toEqual(['r0']);
  expect(location.hash).toBe('#/map?q=pier&route=Pier%2C+Australia');
  expect(setFilter).not.toHaveBeenCalled();

  rest();
  expect(visitPressed).toHaveBeenCalledExactlyOnceWith(MAP, LAYER, AT);
  expect(visit).not.toHaveBeenCalled();
});

test('an entry pressed on the map that the filter leaves out empties the filter', () => {
  const { now, setFilter } = opened('#/map?q=pier');

  now().press(MUSEUM, 'waypoints', LAYER, AT);

  expect(setFilter).toHaveBeenCalledExactlyOnceWith('');
  expect(location.hash).toBe('#/map?waypoint=Museum%2C+Australia');
});

test('entries leaving the map are let go of, and the address once none is left selected', () => {
  const { now, rest } = opened('#/map?q=a&event=fossils');

  now().select(['r0', 'w0']);

  const before = now().selected;

  now().letGo(['r1']);
  expect(now().selected).toBe(before);

  now().letGo(['r0']);
  expect(now().selected).toEqual(['w0']);
  expect(location.hash).toBe('#/map?q=a&event=fossils');

  // One is left, and it is no press that left it.
  rest();
  expect(visit).not.toHaveBeenCalled();

  now().letGo(['w0']);
  expect(now().selected).toEqual([]);
  expect(location.hash).toBe('#/map?q=a');
});

test('Show all leaves nothing selected and no popup open, and fits the map to every entry', () => {
  const { now, rest } = opened('#/map?route=Pier%2C+Australia');

  now().select(['r0']);
  now().showAll();
  rest();

  expect(now().selected).toEqual([]);
  expect(location.hash).toBe('#/map');
  expect(closePopup).toHaveBeenCalledOnce();
  expect(fitAll).toHaveBeenCalledExactlyOnceWith(MAP, LOADED);
  expect(visit).not.toHaveBeenCalled();
});
