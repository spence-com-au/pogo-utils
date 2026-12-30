import { expect, test } from 'vitest';

import { placeView, pressedView, reachOf, routeView, type Pair, type View } from './route-view.js';

/** The map at 1280x800, on a phone at 390x844 and on one held sideways at 568x320, and a popup of the usual size. */
const DESKTOP: Pair = [960, 759];
const PHONE: Pair = [390, 438];
const SIDEWAYS: Pair = [568, 148];
const POPUP: Pair = [308, 95];

/** Where a point is drawn in a view, in pixels from the map's top left corner. */
const drawn = ({ centre, zoom }: View, size: Pair, [x, y]: Pair): Pair => [
  (x - centre[0]) * 2 ** zoom + size[0] / 2,
  (y - centre[1]) * 2 ** zoom + size[1] / 2,
];

/** The least room between the edge of the map and any of a route's points, which is negative for one past it. */
const room = (view: View, size: Pair, points: readonly Pair[]) =>
  Math.min(
    ...points.map((point) => {
      const [x, y] = drawn(view, size, point);

      return Math.min(x, y, size[0] - x, size[1] - y);
    }),
  );

/** The popup's box, which Leaflet stands 13px above the point it opens at. */
const box = (view: View, size: Pair) => {
  const [x, y] = drawn(view, size, view.at);

  return { left: x - POPUP[0] / 2, right: x + POPUP[0] / 2, top: y - 13 - POPUP[1], bottom: y - 13 };
};

const inside = ({ left, right, top, bottom }: ReturnType<typeof box>, size: Pair) =>
  left >= 0 && right <= size[0] && top >= 0 && bottom <= size[1];

const covers = ({ left, right, top, bottom }: ReturnType<typeof box>, [x, y]: Pair) =>
  x > left && x < right && y > top && y < bottom;

/** Out along one street and back along the next, so that the middle of its length is at its far end. */
const OUT_AND_BACK: Pair[] = [
  [10, 10],
  [10.02, 10.001],
  [10.02, 10.006],
  [10, 10.005],
];

/** Tall and thin, all of it on one longitude. */
const STRAIGHT_UP: Pair[] = [
  [10, 10.01],
  [10, 10.004],
  [10, 10],
];

const DIAGONAL: Pair[] = [
  [10, 10],
  [10.01, 10.01],
];

test.for([
  ['out and back on the desktop', OUT_AND_BACK, DESKTOP],
  ['out and back on a phone', OUT_AND_BACK, PHONE],
  ['one longitude on the desktop', STRAIGHT_UP, DESKTOP],
  ['one longitude on a phone', STRAIGHT_UP, PHONE],
  ['two points on the desktop', DIAGONAL, DESKTOP],
  ['two points on a phone', DIAGONAL, PHONE],
] as const)('a route and its popup are both inside the map: %s', ([, points, size]) => {
  const view = routeView(points, size, POPUP);

  expect(room(view, size, points)).toBeGreaterThan(23.9);
  expect(inside(box(view, size), size)).toBe(true);
});

test('the popup opens on the line, between two of its points when none is near the middle', () => {
  const { at } = routeView(DIAGONAL, PHONE, POPUP);

  expect(DIAGONAL).not.toContainEqual(at);
  expect(at[0]).toBeCloseTo(at[1], 9);
});

/** A valley, whose middle is low enough for the popup to stand between the two ends. */
test('a route the popup fits over without more room is as close in as it would be alone', () => {
  const points: Pair[] = [
    [10, 10],
    [10.005, 10.01],
    [10.01, 10],
  ];

  expect(0.01 * 2 ** routeView(points, PHONE, POPUP).zoom).toBeCloseTo(PHONE[0] - 48, 6);
});

/** The highest place near enough the middle is just below the Start, and the next is a peak clear of both ends. */
test('the popup opens where it covers neither the Start nor the End', () => {
  const [start, peak, end]: [Pair, Pair, Pair] = [
    [10.017, 10],
    [10.004, 10.0008],
    [10, 10.004],
  ];
  const view = routeView([start, [10.0145, 10.0005], [10.01, 10.002], peak, end], DESKTOP, POPUP);

  expect(view.at).toEqual(peak);
  expect([start, end].map((point) => covers(box(view, DESKTOP), drawn(view, DESKTOP, point)))).toEqual([false, false]);
});

/** Sharing 148 pixels with the popup would leave the route none, so it keeps all of them and the popup goes over it. */
test('a map too short for both keeps the route its size, with the popup inside the map', () => {
  const view = routeView(OUT_AND_BACK, SIDEWAYS, POPUP);
  const [, north] = drawn(view, SIDEWAYS, [10, 10]);
  const [, south] = drawn(view, SIDEWAYS, [10, 10.006]);

  expect(south - north).toBeCloseTo(100, 6);
  expect(room(view, SIDEWAYS, OUT_AND_BACK)).toBeGreaterThan(0);
  expect(inside(box(view, SIDEWAYS), SIDEWAYS)).toBe(true);
});

/** The lowest part is off to the side, and a popup in the middle of the map would push it past the foot. */
test.for<[string, Pair[]]>([
  [
    'one side',
    [
      [10, 10],
      [10.01, 10],
      [10.01, 10.002],
    ],
  ],
  [
    'both sides',
    [
      [10, 10.002],
      [10, 10],
      [10.01, 10],
      [10.01, 10.002],
    ],
  ],
])('a map too short for both still has all of a route that is lowest at %s', ([, points]) => {
  const view = routeView(points, SIDEWAYS, POPUP);

  expect(room(view, SIDEWAYS, points)).toBeGreaterThan(7.9);
  expect(inside(box(view, SIDEWAYS), SIDEWAYS)).toBe(true);
});

test('a map that has shrunk to nothing still gets a view', () => {
  expect(routeView(OUT_AND_BACK, [390, 20], POPUP).zoom).toBeGreaterThan(10);
});

test('a place is in the middle of the map, or lower where its popup would not fit above that', () => {
  const place: Pair = [10, 10];
  const lower = placeView(place, 12, SIDEWAYS, POPUP);

  expect(placeView(place, 12, PHONE, POPUP)).toEqual({ at: place, centre: place, zoom: 12 });
  expect(drawn(lower, SIDEWAYS, place)[0]).toBe(284);
  expect(inside(box(lower, SIDEWAYS), SIDEWAYS)).toBe(true);
});

/** Where a place is drawn on the map before the view of it is made, as pixels from the middle of the map. */
test.for<[string, Pair]>([
  ['the top', [0, -70]],
  ['the foot', [0, 200]],
  ['the left', [-280, 0]],
  ['the right', [280, 0]],
])('a place pressed on the map and its popup are both inside it once it is turned: %s', ([, [x, y]]) => {
  const at: Pair = [10, 10];
  const middle: Pair = [at[0] - x / 2 ** 12, at[1] - y / 2 ** 12];
  const view = pressedView(at, middle, 12, SIDEWAYS, POPUP);

  expect(view).toMatchObject({ at, zoom: 12 });
  expect(room(view, SIDEWAYS, [at])).toBeGreaterThan(7.9);
  expect(inside(box(view, SIDEWAYS), SIDEWAYS)).toBe(true);
});

test('a place pressed where its popup fits leaves the map as it is', () => {
  const middle: Pair = [10, 10];

  expect(pressedView([10.005, 10.01], middle, 12, PHONE, POPUP).centre).toEqual(middle);
});

test('a line reaches as far as the longer of its two ways, whichever that is', () => {
  const points: Pair[] = [
    [10, 5],
    [12, 9],
    [11, 6],
  ];

  expect(reachOf(points)).toBe(4);
  expect(reachOf(points.map(([x, y]): Pair => [y, x]))).toBe(4);
});
