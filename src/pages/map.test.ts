/**
 * What hiding a route or a waypoint takes off the Map page, and what brings it back: an entry's layer on the map and
 * its row in the list go and come together. Leaflet draws nothing here, and is asked only which layers it was given.
 */

import { h, options, render } from 'preact';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import MapPage from './map.js';
import { KEYS } from '../event-prefs.js';
import { eventStore } from '../event-store.js';
import { HIDDEN_KEYS } from '../hidden-entries.js';
import { drawn, press, send } from '../testing/drawn.js';
import { installFakeStorage, type FakeStorage } from '../testing/storage.js';

/** The kind of each layer on the map, the last of them drawn over the rest. */
const { onMap, view } = vi.hoisted(() => ({
  onMap: new Map<object, string>(),

  /** The map's zoom, and what it calls as one ends. */
  view: { zoom: 0, ended: new Set<() => void>() },
}));

// Leaflet hands most of what is called on it back to be called again, and so does this.
vi.mock('leaflet', () => {
  const fake = (own: object): object => {
    const layer: object = new Proxy(own, { get: (held, name) => Reflect.get(held, name) ?? (() => layer) });

    return layer;
  };

  const layerOf = (kind: string) => {
    const layer = fake({
      addTo: () => (onMap.set(layer, kind), layer),
      remove: () => (onMap.delete(layer), layer),
      bringToBack: () => {
        const others = [...onMap].filter(([other]) => other !== layer);

        if (others.length < onMap.size) {
          onMap.clear();
          [[layer, kind] as const, ...others].forEach(([one, its]) => onMap.set(one, its));
        }

        return layer;
      },
      getElement: () => null,
    });

    return layer;
  };

  /** The dots at the ends of a selected route, by the colour that sets each apart from a waypoint's. */
  const ends: Record<string, string> = { 'var(--start)': 'start', 'var(--end)': 'end' };

  return {
    Popup: { mergeOptions() {} },
    map: () =>
      fake({
        attributionControl: { getContainer: () => null },
        removeLayer: (layer: object) => onMap.delete(layer),
        getZoom: () => view.zoom,
        project: ([y, x]: [number, number]) => ({ x, y }),
        on: (name: string, act: () => void) => name === 'zoomend' && view.ended.add(act),
        off: (_name: string, act: () => void) => view.ended.delete(act),
      }),
    tileLayer: () => fake({}),
    polyline: () => layerOf('route'),
    circleMarker: (_at: unknown, { fillColor }: { fillColor: string }) =>
      layerOf(ends[fillColor] ?? (fillColor === 'var(--track)' ? 'mark' : 'waypoint')),
  };
});

vi.mock('../still-map.js', () => ({ goStraight() {} }));

// Run as the page is drawn, there being no frame to wait for.
vi.mock('preact/hooks', async (original) => {
  const hooks = await original<typeof import('preact/hooks')>();

  return { ...hooks, useEffect: hooks.useLayoutEffect };
});

// A browser's parser answers `querySelector`, which the one here does not.
vi.mock('../gpx.js', async (original) => ({
  ...(await original<object>()),
  loadManifest: async () => ['data/Australia.gpx'],
  parseGpxDocument: (await import('../testing/xml.js')).parseXml,
}));

const GPX = `<gpx xmlns="http://www.topografix.com/GPX/1/1" xmlns:pgr="https://spence.com.au/pogo-utils/gpx/1">
  <wpt lat="1" lon="1"><name>Pier</name><extensions><pgr:country>Australia</pgr:country></extensions></wpt>
  <wpt lat="2" lon="2"><name>Museum</name><extensions>
    <pgr:country>Australia</pgr:country><pgr:event>fossils</pgr:event>
  </extensions></wpt>
  <trk><name>Pier</name><extensions><pgr:country>Australia</pgr:country></extensions>
    <trkseg><trkpt lat="1" lon="1"/><trkpt lat="1" lon="2"/></trkseg></trk>
</gpx>`;

const PIER = 'Pier, Australia';

let storage: FakeStorage;
let root: Element;

beforeEach(() => {
  storage = installFakeStorage();
  onMap.clear();

  // Close enough for a route's line to be seen.
  view.zoom = 10;

  const nothing = () => {};

  vi.stubGlobal('document', {
    baseURI: 'https://example.invalid/',
    activeElement: null,
    addEventListener: nothing,
    removeEventListener: nothing,
    createElement: () => ({}),
    querySelectorAll: () => [],
  });
  vi.stubGlobal('window', {});
  vi.stubGlobal('history', { state: null, replaceState: nothing });
  vi.stubGlobal('addEventListener', nothing);
  vi.stubGlobal('removeEventListener', nothing);
  vi.stubGlobal('requestAnimationFrame', nothing);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', async (url: string) => (url.endsWith('.gpx') ? new Response(GPX) : Response.json([])));
});

afterEach(() => {
  // Left open, it would be drawn again as the next test's events load, and put its layers on the map.
  render(null, root);
  vi.unstubAllGlobals();
});

/** The page at the fragment `query`, once its file has been read. */
async function opened(query = '') {
  // The one store outlives a test, and a dismissal is among what it read in the last.
  eventStore.reloadPrefs();

  root = drawn(h(MapPage, { query }));

  // As a browser draws it again, for what the file holds.
  options.debounceRendering = (redraw) => queueMicrotask(redraw);
  await vi.waitFor(() => expect(root.getElementsByTagName('a').length).toBeGreaterThan(1));

  const withClass = (tag: string, name: string) =>
    [...root.getElementsByTagName(tag)].filter((one) => one.getAttribute('class')?.split(' ').includes(name));

  const nameOf = (row: Element) =>
    `${row.getElementsByTagName('a')[0]?.textContent} ${withClass('div', 'waypoint').includes(row) ? 'waypoint' : 'route'}`;

  return {
    count: () => withClass('div', 'sub')[0]?.textContent,
    onMap: () => [...onMap.values()].sort(),
    listed: () => {
      const [out, faded] = [withClass('div', 'hidden'), withClass('div', 'faded')];

      return withClass('div', 'route')
        .filter((row) => !out.includes(row))
        .map((row) => `${nameOf(row)}${faded.includes(row) ? ', faded' : ''}`)
        .sort();
    },
    toggle: () => withClass('label', 'toggle')[0]?.textContent,
    undo: () => withClass('button', 'undo')[0],
    show: (checked: boolean) =>
      send(withClass('label', 'toggle')[0]?.getElementsByTagName('input')[0] as Element, {
        type: 'change',
        currentTarget: { checked },
      }),
    pressEye: (name: string) => {
      const row = withClass('div', 'route').find((one) => nameOf(one) === name);

      press(withClass('button', 'eye').find((eye) => eye.parentNode?.parentNode === row) as Element, 0, {
        stopPropagation() {},
      });
    },
  };
}

test('a hidden entry goes from the map and the list, and comes back faded to be put back', async () => {
  const page = await opened();

  expect(page.onMap()).toEqual(['route', 'waypoint', 'waypoint']);
  expect(page.listed()).toEqual(['Museum waypoint', 'Pier route', 'Pier waypoint']);
  expect(page.toggle()).toBeUndefined();

  page.pressEye('Pier route');
  expect(page.onMap()).toEqual(['waypoint', 'waypoint']);
  expect(page.listed()).toEqual(['Museum waypoint', 'Pier waypoint']);
  expect(page.toggle()).toBe('Show 1 hidden');

  page.show(true);
  expect(page.onMap()).toEqual(['route', 'waypoint', 'waypoint']);
  expect(page.listed()).toEqual(['Museum waypoint', 'Pier route, faded', 'Pier waypoint']);

  page.pressEye('Pier route');
  expect(page.listed()).toEqual(['Museum waypoint', 'Pier route', 'Pier waypoint']);
  expect(page.toggle()).toBeUndefined();

  // Not drawn faded in place, as it would be with the hidden ones still shown.
  page.pressEye('Pier route');
  expect(page.onMap()).toEqual(['waypoint', 'waypoint']);
});

test('Undo puts an entry just hidden back, and goes a few seconds later unless the reader is on it', async () => {
  const page = await opened();

  page.pressEye('Pier route');
  press(page.undo() as Element, 0);
  expect(page.onMap()).toEqual(['route', 'waypoint', 'waypoint']);
  expect(page.listed()).toEqual(['Museum waypoint', 'Pier route', 'Pier waypoint']);
  expect(storage.getItem(HIDDEN_KEYS.routes)).toBe('[]');
  expect(page.undo()).toBeUndefined();

  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());

  /** The Undo the reader has the pointer or the focus on. */
  let on: object | null = {};

  Object.assign(document, { querySelector: () => on });
  page.pressEye('Pier route');

  // For what the timer changes, a press being all that is drawn otherwise.
  options.debounceRendering = (redraw) => redraw();

  vi.advanceTimersByTime(60_000);
  expect(page.undo()).toBeDefined();

  on = null;
  vi.advanceTimersByTime(5000);
  expect(page.undo()).toBeUndefined();
  expect(page.listed()).toEqual(['Museum waypoint', 'Pier waypoint']);
});

test('what was hidden before, or was added for a dismissed event, is not drawn as the page opens', async () => {
  storage.setItem(HIDDEN_KEYS.waypoints, JSON.stringify([PIER]));
  storage.setItem(KEYS.dismissed, JSON.stringify(['fossils']));

  const page = await opened();

  expect(page.onMap()).toEqual(['route']);
  expect(page.listed()).toEqual(['Pier route']);
  expect(page.toggle()).toBe('Show 2 hidden');
});

test('a link to a hidden entry shows that one alone, until it is let go', async () => {
  storage.setItem(HIDDEN_KEYS.routes, JSON.stringify([PIER]));
  storage.setItem(HIDDEN_KEYS.waypoints, JSON.stringify([PIER]));

  const page = await opened(`route=${encodeURIComponent(PIER)}`);

  expect(page.listed()).toEqual(['Museum waypoint', 'Pier route, faded']);
  expect(page.onMap()).toEqual(['end', 'route', 'start', 'waypoint']);

  page.show(true);
  page.show(false);
  expect(page.listed()).toEqual(['Museum waypoint']);
  expect(page.onMap()).toEqual(['waypoint']);
});

test('the dots at the ends of a selected route are over every waypoint, one shown again among them', async () => {
  storage.setItem(HIDDEN_KEYS.waypoints, JSON.stringify([PIER]));

  const page = await opened(`route=${encodeURIComponent(PIER)}`);

  expect([...onMap.values()].slice(-2)).toEqual(['start', 'end']);

  page.show(true);
  expect(page.onMap()).toEqual(['end', 'route', 'start', 'waypoint', 'waypoint']);
  expect([...onMap.values()].slice(-2)).toEqual(['start', 'end']);
});

test('the count goes by what is shown, and says so where everything is hidden', async () => {
  storage.setItem(HIDDEN_KEYS.waypoints, JSON.stringify([PIER]));
  storage.setItem(KEYS.dismissed, JSON.stringify(['fossils']));

  const page = await opened();

  expect(page.count()).toBe('1 route');

  page.pressEye('Pier route');
  expect(page.count()).toBe('All hidden');

  page.show(true);
  expect(page.count()).toBe('1 route · 2 waypoints');
});

test('a route has a mark while its line is too small to see, unless it is selected or hidden', async () => {
  const zoomTo = (zoom: number) => {
    view.zoom = zoom;
    view.ended.forEach((act) => act());
  };

  view.zoom = 2;

  const page = await opened();

  expect(page.onMap()).toEqual(['mark', 'route', 'waypoint', 'waypoint']);

  zoomTo(10);
  expect(page.onMap()).toEqual(['route', 'waypoint', 'waypoint']);

  zoomTo(2);
  expect(page.onMap()).toEqual(['mark', 'route', 'waypoint', 'waypoint']);

  page.pressEye('Pier route');
  expect(page.onMap()).toEqual(['waypoint', 'waypoint']);

  // As the zoom ends after the route was hidden, which the marks go by too.
  zoomTo(2);
  expect(page.onMap()).toEqual(['waypoint', 'waypoint']);

  page.show(true);
  expect(page.onMap()).toEqual(['mark', 'route', 'waypoint', 'waypoint']);
});

test('a route selected where its line is too small to see has its Start and End dots and no mark', async () => {
  view.zoom = 2;

  const page = await opened(`route=${encodeURIComponent(PIER)}`);

  expect(page.onMap()).toEqual(['end', 'route', 'start', 'waypoint', 'waypoint']);
});

test('every route mark is over every line and under every waypoint', async () => {
  const pier = /<trk>.*<\/trk>/s.exec(GPX)?.[0] ?? '';
  const two = GPX.replace(pier, pier + pier.replace('Pier', 'Museum'));

  vi.stubGlobal('fetch', async (url: string) => (url.endsWith('.gpx') ? new Response(two) : Response.json([])));
  view.zoom = 2;
  await opened();

  const order = ['route', 'route', 'mark', 'mark', 'waypoint', 'waypoint'];

  expect([...onMap.values()]).toEqual(order);

  view.ended.forEach((act) => act());
  expect([...onMap.values()]).toEqual(order);
});
