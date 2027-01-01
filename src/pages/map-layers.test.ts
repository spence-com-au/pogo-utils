/**
 * What the Map's layers are told of what is selected and hidden, and what they have the page do. Leaflet is a fake that
 * draws nothing, and keeps how each layer was last styled and which are on the map.
 */

import { h, render } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { NOTHING_HIDDEN } from '../hidden-entries.js';
import type { Route, Waypoint } from '../routes.js';
import { drawn } from '../testing/drawn.js';
import type { Loaded } from './map-entries.js';
import type { Hiding } from './map-hiding.js';
import { routeEntry, useLayers, waypointEntry } from './map-layers.js';

/** Where a layer was pressed. */
const AT = { lat: 1, lng: 2 };

const { Layer, view } = vi.hoisted(() => {
  /** What the map has, the last of them drawn over the rest, its zoom and what it calls as one ends. */
  const held = { zoom: 10, onMap: [] as object[], ended: new Set<() => void>() };

  class FakeLayer {
    name = '';
    openedAt: unknown = null;
    popup = (): object => ({});
    readonly heard = new Map<string, (event: object) => void>();
    readonly style: Record<string, unknown>;

    constructor(style: object) {
      this.style = { ...style };
    }

    addTo() {
      if (!held.onMap.includes(this)) {
        held.onMap.push(this);
      }

      return this;
    }

    remove() {
      held.onMap = held.onMap.filter((layer) => layer !== this);

      return this;
    }

    setStyle(style: object) {
      Object.assign(this.style, style);
    }

    bringToFront() {
      if (held.onMap.includes(this)) {
        held.onMap = [...held.onMap.filter((layer) => layer !== this), this];
      }
    }

    bringToBack() {
      if (held.onMap.includes(this)) {
        held.onMap = [this, ...held.onMap.filter((layer) => layer !== this)];
      }
    }

    on(name: string, act: (event: object) => void) {
      this.heard.set(name, act);

      return this;
    }

    bindTooltip({ textContent }: { textContent: string }) {
      this.name = textContent;

      return this;
    }

    bindPopup(popup: () => object) {
      this.popup = popup;
    }

    openPopup(at: unknown) {
      this.openedAt = at;
    }
  }

  return { Layer: FakeLayer, view: held };
});

vi.mock('leaflet', () => ({
  Popup: { mergeOptions() {} },
  polyline: (_: unknown, style: object) => new Layer(style),
  circleMarker: (_: unknown, style: object) => new Layer(style),
}));

type Fake = InstanceType<typeof Layer>;
type LeafletMap = Parameters<typeof routeEntry>[0];

const MAP = {
  getZoom: () => view.zoom,
  project: ([y, x]: [number, number]) => ({ x, y }),
  on: (_: string, act: () => void) => view.ended.add(act),
  off: (_: string, act: () => void) => view.ended.delete(act),
  removeLayer: (layer: Fake) => layer.remove(),
} as unknown as LeafletMap;

const PIER: Route = {
  name: 'Pier',
  fullName: 'Pier (long), Australia',
  variant: 'long',
  country: 'Australia',
  event: '',
  gpx: '<gpx>the pier</gpx>',
  latlngs: [
    [1, 1],
    [1, 2],
  ],
};

const MUSEUM: Waypoint = {
  name: 'Museum',
  fullName: 'Museum, Australia',
  country: 'Australia',
  event: 'fossils',
  coords: [2, 2],
  coordStr: '2.0, 2.0',
};

const ALL_SHOWN: Hiding = { hidden: NOTHING_HIDDEN, dismissed: new Set(), showHidden: false };

/** An element of a popup, which `el` makes and Leaflet would put on the page. */
class Made {
  className = '';
  textContent = '';
  children: Made[] = [];
  dataset = {};
  classList = { add() {}, remove() {} };
  press = () => {};
  addEventListener = (_: string, act: () => void) => void (this.press = act);
  append = (...children: Made[]) => void this.children.push(...children);
}

beforeEach(() => {
  view.zoom = 10;
  view.onMap = [];
  view.ended.clear();
  vi.stubGlobal('document', { createElement: () => new Made() });
  onTestFinished(() => void vi.unstubAllGlobals());
});

/** A route and a waypoint with their layers, and what the page is asked as one is pressed or copied. */
function made() {
  const handlers = { press: vi.fn(), sayCopied: vi.fn() };
  const route = routeEntry(MAP, 'r0', PIER, handlers);
  const waypoint = waypointEntry('w0', MUSEUM, handlers);
  const loaded: Loaded = { routes: [route], waypoints: [waypoint] };
  const fakes = { line: route.line, mark: route.mark, dot: waypoint.marker } as unknown as Record<string, Fake>;

  return { ...handlers, route, waypoint, loaded, ...(fakes as { line: Fake; mark: Fake; dot: Fake }) };
}

/** The layers of `loaded` put on the map, and what tells them of another selection or of something hidden. */
function shown(loaded: Loaded) {
  const Page = ({ selected, hiding }: { selected: readonly string[]; hiding: Hiding }) => {
    useLayers({ current: MAP }, loaded, selected, hiding);

    return null;
  };

  const root = drawn(h(Page, { selected: [], hiding: ALL_SHOWN }));

  return {
    tell: (selected: readonly string[], hiding = ALL_SHOWN) => render(h(Page, { selected, hiding }), root),
    leave: () => render(null, root),
  };
}

/** The name on each dot on the map, in the order they are drawn, with a line for one that has none. */
const onMap = () => (view.onMap as Fake[]).map(({ name }) => name || 'line');

test('a press on a layer hands the page the entry it is for and where it was', () => {
  const { press, route, waypoint, line, mark, dot } = made();

  line.heard.get('click')?.({ latlng: AT });
  expect(press).toHaveBeenLastCalledWith(route, 'routes', line, AT);
  expect(line.openedAt).toBeNull();

  // Which has no popup of its own, and goes as its route is selected.
  mark.heard.get('click')?.({ latlng: AT });
  expect(press).toHaveBeenLastCalledWith(route, 'routes', line, AT);
  expect(line.openedAt).toBe(AT);

  dot.heard.get('click')?.({ latlng: AT });
  expect(press).toHaveBeenLastCalledWith(waypoint, 'waypoints', dot, AT);
  expect(press).toHaveBeenCalledTimes(3);
});

test('a popup names its entry, and its button copies what the entry is and has the page say so', async () => {
  const writeText = vi.fn(async () => {});

  vi.stubGlobal('navigator', { clipboard: { writeText } });
  vi.stubGlobal('window', { isSecureContext: true });

  const { sayCopied, line, dot } = made();
  const [name, detail, button] = (line.popup() as Made).children;

  expect(name?.textContent).toBe('Pier (long)');
  expect(detail?.textContent).toBe('Australia · 2 points · 111.18 km');

  button?.press();
  await vi.waitFor(() => expect(sayCopied).toHaveBeenLastCalledWith(true, '“Pier (long)” GPX'));
  expect(writeText).toHaveBeenLastCalledWith(PIER.gpx);

  (dot.popup() as Made).children[2]?.press();
  await vi.waitFor(() => expect(sayCopied).toHaveBeenLastCalledWith(true, 'Museum coordinates'));
  expect(writeText).toHaveBeenLastCalledWith(MUSEUM.coordStr);
});

test('a layer selected is drawn in the accent, a route between its Start and End, until it is let go', () => {
  const { loaded, line, dot } = made();
  const { tell } = shown(loaded);

  const atRest = [{ ...line.style }, { ...dot.style }];

  expect(atRest).toMatchObject([
    { color: 'var(--track)', weight: 2 },
    { fillColor: 'var(--event)', radius: 5 },
  ]);
  expect(onMap()).toEqual(['line', 'Museum']);

  tell(['r0', 'w0']);
  expect(line.style).toMatchObject({ color: 'var(--accent)', weight: 4, opacity: 1 });
  expect(dot.style).toMatchObject({ fillColor: 'var(--accent)', radius: 8 });
  expect(onMap()).toEqual(['line', 'Start', 'End', 'Museum']);

  tell([]);
  expect([line.style, dot.style]).toEqual(atRest);
  expect(onMap()).toEqual(['line', 'Museum']);
});

test('a hidden entry is off the map, unless it is selected or the hidden ones are shown, faded', () => {
  const { loaded, line, dot } = made();
  const { tell } = shown(loaded);
  const hiding = { ...ALL_SHOWN, hidden: { ...NOTHING_HIDDEN, routes: new Set([PIER.fullName]) } };

  tell([], hiding);
  expect(onMap()).toEqual(['Museum']);

  tell(['r0'], hiding);
  expect(onMap()).toEqual(['Museum', 'line', 'Start', 'End']);

  // By the event it was added for, where the other is by its name.
  tell([], { ...hiding, dismissed: new Set(['fossils']) });
  expect(onMap()).toEqual([]);

  tell([], { ...hiding, dismissed: new Set(['fossils']), showHidden: true });
  expect(onMap()).toEqual(['line', 'Museum']);
  expect([line.style['opacity'], dot.style['opacity']]).toEqual([0.25, 0.4]);
});

test('a route is marked as a zoom leaves its line too small to see, until the page is left', () => {
  const { loaded } = made();
  const { tell, leave } = shown(loaded);

  const zoomTo = (zoom: number) => {
    view.zoom = zoom;
    view.ended.forEach((act) => act());
  };

  zoomTo(2);
  expect(onMap()).toEqual(['line', 'Pier (long)', 'Museum']);

  // The selection it listens under is the last one it was told of, and no other.
  tell(['r0']);
  zoomTo(2);
  expect(view.ended.size).toBe(1);
  expect(onMap()).not.toContain('Pier (long)');

  leave();
  expect(view.ended.size).toBe(0);
});
