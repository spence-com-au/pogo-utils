/** What a link to the Map selects, as its fragment names an event, an entry or nothing that is there. */

import type * as L from 'leaflet';

import { h, render } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { eventStore } from '../event-store.js';
import { drawn } from '../testing/drawn.js';
import type { Named } from './map-address.js';
import type { Loaded, RouteEntry, WaypointEntry } from './map-entries.js';
import { useLinked } from './map-linked.js';
import { fitTo } from './map-move.js';

// Run as the page is drawn, there being no frame to wait for.
vi.mock('preact/hooks', async (original) => {
  const hooks = await original<typeof import('preact/hooks')>();

  return { ...hooks, useEffect: hooks.useLayoutEffect };
});

// Leaflet makes the move, and is a browser's.
vi.mock('./map-move.js', () => ({ fitTo: vi.fn() }));

const MAP = {} as L.Map;
const [LINE, DOT] = [{} as L.Polyline, {} as L.CircleMarker];

const LOADED: Loaded = {
  routes: [
    { id: 'r0', fullName: 'Pier, Australia', event: 'fossils', line: LINE } as RouteEntry,
    { id: 'r1', fullName: 'Park, Australia', event: '', line: {} } as RouteEntry,
  ],
  waypoints: [
    { id: 'w0', fullName: 'Museum, Australia', event: 'fossils', marker: DOT } as WaypointEntry,
    { id: 'w1', fullName: 'Pier, Australia', event: 'tour', marker: {} } as WaypointEntry,
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', async () => Response.json([]));
  onTestFinished(() => void vi.unstubAllGlobals());
});

/** A page whose files have been read, or `waiting` for them, arrived at by a link that carries `fragment`. */
function arrived(fragment: string, waiting = false) {
  const loadedRef = { current: waiting ? null : LOADED };
  const latest = { current: [] as readonly string[] };
  const asked = { setFilter: vi.fn(), say: vi.fn(), warn: vi.fn() };
  let focusNamed: ((against: Loaded) => boolean) | undefined;

  const selection = {
    latest,
    pending: { current: null as Named | null },
    select: vi.fn((ids: readonly string[]) => void (latest.current = ids)),
    moveTo: vi.fn((_: readonly string[], move: (map: L.Map) => void) => move(MAP)),
    showAll: vi.fn(),
  };

  const Page = ({ query }: { query: string }) => {
    focusNamed = useLinked(query, { loadedRef, selection, ...asked });

    return null;
  };

  const root = drawn(h(Page, { query: fragment }));

  return {
    ...asked,
    ...selection,
    follow: (query: string) => render(h(Page, { query }), root),
    focusNamed: () => focusNamed?.(LOADED),
  };
}

test('a link to an event selects every entry added for it and fits the map to them, and says how many', async () => {
  const { select, setFilter, say } = arrived('event=fossils&q=pier');

  expect(setFilter).toHaveBeenCalledExactlyOnceWith('pier');
  expect(select).toHaveBeenCalledExactlyOnceWith(['r0', 'w0'], { pan: false });
  expect(fitTo).toHaveBeenCalledExactlyOnceWith(MAP, [LINE, DOT]);
  await vi.waitFor(() => expect(say).toHaveBeenCalledExactlyOnceWith('Selected all 2 entries for “fossils”'));
});

test('a link to an event with one entry, or to an entry, selects it as a press on its row would', () => {
  const { select, follow } = arrived('event=tour');

  expect(select).toHaveBeenLastCalledWith(['w1']);

  // A name that a waypoint has too.
  follow('route=Pier%2C+Australia');
  expect(select).toHaveBeenLastCalledWith(['r0']);
  expect(fitTo).not.toHaveBeenCalled();
});

test('a link followed before the files are read is landed once, as they arrive', () => {
  const { select, focusNamed } = arrived('waypoint=Museum%2C+Australia', true);

  expect(select).not.toHaveBeenCalled();
  expect(focusNamed()).toBe(true);
  expect(focusNamed()).toBe(false);
  expect(select).toHaveBeenCalledExactlyOnceWith(['w0']);
});

test('a link to nothing that is there says so, and one that names nothing shows the whole map', async () => {
  await eventStore.load();

  const { select, warn, showAll, follow } = arrived('route=Tower%2C+Japan');

  expect(warn).toHaveBeenLastCalledWith('No route or waypoint called “Tower, Japan”');

  follow('event=none');
  expect(warn).toHaveBeenLastCalledWith('No routes or waypoints for that event');
  expect(showAll).not.toHaveBeenCalled();

  follow('');
  expect(showAll).toHaveBeenCalledOnce();
  expect(select).not.toHaveBeenCalled();
});
