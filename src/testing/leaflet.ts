/**
 * Leaflet as the Map page's tests have it, for `vi.mock('leaflet', () => import('../testing/leaflet.js'))`. It draws
 * nothing, and is asked only which layers it was given.
 */

/** The kind of each layer on the map, the last of them drawn over the rest. */
export const onMap = new Map<object, string>();

/** How large each dot is and the name it shows under the pointer. */
export const dots = new WeakMap<object, { radius: number; name: string | null }>();

/** The map's zoom, and what it calls as one ends. */
export const view = { zoom: 0, ended: new Set<() => void>() };

/** Leaflet hands most of what is called on it back to be called again, and so does this. */
function fake(own: object): object {
  const layer: object = new Proxy(own, { get: (held, name) => Reflect.get(held, name) ?? (() => layer) });

  return layer;
}

function layerOf(kind: string, own: object = {}) {
  const layer = fake({
    ...own,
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

export const map = () =>
  fake({
    attributionControl: { getContainer: () => null },
    removeLayer: (layer: object) => onMap.delete(layer),
    getZoom: () => view.zoom,
    project: ([y, x]: [number, number]) => ({ x, y }),
    on: (name: string, act: () => void) => name === 'zoomend' && view.ended.add(act),
    off: (_name: string, act: () => void) => view.ended.delete(act),
  });

export const tileLayer = () => fake({});

export const polyline = () => layerOf('route');

export function circleMarker(_at: unknown, { fillColor, radius }: { fillColor: string; radius: number }) {
  const dot = layerOf(ends[fillColor] ?? (fillColor === 'var(--track)' ? 'mark' : 'waypoint'), {
    bindTooltip: ({ textContent }: Element) => (dots.set(dot, { radius, name: textContent }), dot),
  });

  return dot;
}
