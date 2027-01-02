/**
 * Leaflet as the Map page's tests have it, for `vi.mock('leaflet', () => import('../testing/leaflet.js'))`. It draws
 * nothing, and is asked only which layers it was given.
 */

/** The kind of each layer on the map, the last of them drawn over the rest. */
export const onMap = new Map<object, string>();

/** How large each dot is and the name it shows under the pointer. */
export const dots = new WeakMap<object, { radius: number; name: string | null }>();

/**
 * How long the map takes to start a zoom after a turn of the mouse wheel, in milliseconds. Leaflet takes up to 40,
 * which is long for a test to wait.
 */
export const WHEEL_WAIT = 2;

/** The zoom that has all of any bounds in view on a map of no height. Each 100 pixels of height add a level. */
export const FITTED = 3;

/**
 * The map's zoom, middle and size, what it calls as a zoom ends, what it was last told to show, which is a middle and a
 * zoom or `fitted` to its entries, whether a popup is open on it and whether it has been removed.
 */
export const view = {
  zoom: 0,
  centre: { lat: 0, lng: 0 },
  size: { x: 0, y: 0 },
  ended: new Set<() => void>(),
  told: null as unknown,
  popup: false,
  removed: false,
};

/** The HTML of the map's credit: Leaflet's own part of it, and the background map's. */
export const credit = { leaflet: '', tiles: '' };

/** What the last map made calls as anything else happens to it, by the name of the event. */
const heard = new Map<string, ((event: object) => void)[]>();

/** Has `name` happen to the map. */
export const happen = (name: string, event: object = {}) => heard.get(name)?.forEach((act) => act(event));

/** A point of the map in pixels. The screen has a pixel to a degree, and its `y` is the latitude. */
export const point = (x: number, y: number) => ({
  x,
  y,
  distanceTo: (other: { x: number; y: number }) => Math.hypot(other.x - x, other.y - y),
});

/** Leaflet hands most of what is called on it back to be called again, and so does this. */
function fake(own: object): object {
  const layer: object = new Proxy(own, { get: (held, name) => Reflect.get(held, name) ?? (() => layer) });

  return layer;
}

function layerOf(kind: string, own: object = {}) {
  let opensAt: unknown;

  const popup = fake({
    isOpen: () => view.popup,
    getElement: () => undefined,
    setLatLng: (at: unknown) => void (opensAt = at),
    getLatLng: () => opensAt,
  });

  const layer = fake({
    ...own,
    getPopup: () => popup,
    openPopup: () => void (view.popup = true),
    addTo: () => (onMap.set(layer, kind), layer),
    remove: () => (onMap.delete(layer), layer),
    bringToFront: () => {
      if (onMap.delete(layer)) {
        onMap.set(layer, kind);
      }

      return layer;
    },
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
}

/** The dots at the ends of a selected route, by the colour that sets each apart from a waypoint's. */
const ends: Record<string, string> = { 'var(--start)': 'start', 'var(--end)': 'end' };

export const Popup = { mergeOptions() {} };

export const latLng = (lat: number, lng: number) => ({ lat, lng });

/** Around the middle that the map starts at, whatever they hold. */
export const latLngBounds = () => ({
  isValid: () => true,
  getSouthWest: () => [0, 0],
  getNorthEast: () => [0, 0],
});

export function map() {
  const fitted = () => FITTED + view.size.y / 100;

  const on = (name: string, act: () => void) => {
    if (name === 'zoomend') {
      view.ended.add(act);
    } else {
      heard.set(name, [...(heard.get(name) ?? []), act]);
    }
  };

  const once = (name: string, act: () => void) => {
    const first = () => {
      heard.set(name, heard.get(name)?.filter((other) => other !== first) ?? []);
      act();
    };

    on(name, first);
  };

  let removed = false;

  const made = fake({
    options: { wheelDebounceTime: WHEEL_WAIT },
    remove: () => void (removed = view.removed = true),
    attributionControl: {
      options: { prefix: '<a href="https://leafletjs.com">Leaflet</a>' },
      setPrefix: (prefix: string) => void (credit.leaflet = prefix),
      getContainer: () => null,
    },
    zoomControl: { getContainer: () => null },
    removeLayer: (layer: object) => onMap.delete(layer),
    hasLayer: (layer: object) => onMap.has(layer),
    getPane: (name: string) => (name === 'popupPane' ? { childElementCount: Number(view.popup) } : undefined),
    getZoom: () => view.zoom,
    getCenter() {
      // As Leaflet's does, which measures from a part of the map that goes with it.
      if (removed) {
        throw new TypeError("Cannot read properties of undefined (reading '_leaflet_pos')");
      }

      return view.centre;
    },
    setView: (...told: unknown[]) => ((view.told = told[1] === fitted() ? 'fitted' : told), made),
    getBoundsZoom: fitted,
    getSize: () => view.size,
    closePopup: () => void (view.popup = false),
    project: (at: [number, number] | typeof view.centre) =>
      Array.isArray(at) ? point(at[1], at[0]) : point(at.lng, at.lat),
    unproject: ([x, y]: [number, number]) => ({ lat: y, lng: x }),
    on,
    once,
    off: (_name: string, act: () => void) => view.ended.delete(act),
  });

  heard.clear();
  view.removed = false;

  return made;
}

export function tileLayer(_url: string, { attribution }: { attribution: string }) {
  credit.tiles = attribution;

  return fake({});
}

/** A line, which is no nearer to a point than the nearest of its own, and which a `click` fired at it presses. */
export function polyline(latlngs: readonly [number, number][]) {
  const presses: ((event: object) => void)[] = [];

  const line = layerOf('route', {
    on: (_name: string, act: (event: object) => void) => (presses.push(act), line),
    fire: (_name: string, event: object) => (presses.forEach((act) => act(event)), line),
    closestLayerPoint: (to: ReturnType<typeof point>) =>
      latlngs.map(([lat, lng]) => point(lng, lat)).sort((a, b) => a.distanceTo(to) - b.distanceTo(to))[0],
  });

  return line;
}

export function circleMarker(_at: unknown, { fillColor, radius }: { fillColor: string; radius: number }) {
  const dot = layerOf(ends[fillColor] ?? (fillColor === 'var(--track)' ? 'mark' : 'waypoint'), {
    bindTooltip: ({ textContent }: Element) => (dots.set(dot, { radius, name: textContent }), dot),
  });

  return dot;
}
