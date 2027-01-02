/** Which copy of the world the Map's routes, dots and popups are on, on a stand-in for Leaflet's map. */

import type * as L from 'leaflet';
import { expect, test } from 'vitest';

import { followCopies } from './world-copies.js';

/** A map that `goes` to the longitude it is then centred on, and has a layer `added` to it. */
function open() {
  const heard = new Map<string, (event: object) => void>();
  const layers: object[] = [];
  let lng = 0;

  const map = {
    getCenter: () => ({ lat: 0, lng }),
    eachLayer: (act: (layer: object) => void) => layers.forEach(act),
    on: (type: string, act: (event: object) => void) => heard.set(type, act),
  };

  followCopies(map as unknown as L.Map);

  return {
    added<T extends object>(layer: T) {
      layers.push(layer);
      heard.get('layeradd')?.({ layer });

      return layer;
    },
    goes(to: number) {
      lng = to;
      heard.get('moveend')?.({});
    },
  };
}

/** A dot at a longitude, and a line along some. */
const dotAt = (lng: number) => ({
  at: { lat: 1, lng },
  getLatLng() {
    return this.at;
  },
  setLatLng([lat, moved]: [number, number]) {
    this.at = { lat, lng: moved };
  },
});

const lineAlong = (...lngs: number[]) => ({
  along: lngs.map((lng) => ({ lat: 1, lng })),
  getLatLngs() {
    return this.along;
  },
  setLatLngs(moved: [number, number][]) {
    this.along = moved.map(([lat, lng]) => ({ lat, lng }));
  },
});

test('a dot and a line go to the copy of the world that the map goes to, and back', () => {
  const { added, goes } = open();
  const dot = added(dotAt(151));
  const line = added(lineAlong(150, 152));

  const lngs = () => [dot.at.lng, ...line.along.map(({ lng }) => lng)];

  goes(-20);
  expect(lngs()).toEqual([151, 150, 152]);

  goes(-209);
  expect(lngs()).toEqual([-209, -210, -208]);

  goes(200);
  expect(lngs()).toEqual([151, 150, 152]);

  // Two turns round the world.
  goes(871);
  expect(lngs()).toEqual([871, 870, 872]);
});

test('a layer is on the copy of the world that the map is at as it is added', () => {
  const { added, goes } = open();

  goes(-209);
  expect(added(dotAt(151)).at).toEqual({ lat: 1, lng: -209 });

  // The background, which is at no place.
  expect(() => added({})).not.toThrow();
});

test('a line with the edge between two copies running through it stays in one piece', () => {
  const { added, goes } = open();
  const line = added(lineAlong(179, 181));

  goes(0);
  expect(line.along.map(({ lng }) => lng)).toEqual([179, 181]);

  goes(-0.5);
  expect(line.along.map(({ lng }) => lng)).toEqual([179, 181]);

  goes(-2);
  expect(line.along.map(({ lng }) => lng)).toEqual([-181, -179]);
});
