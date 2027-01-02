/**
 * Where the Map goes when one entry is selected: a view with both the entry and its popup inside the map, worked out
 * before the map moves so that it moves once. `src/pages/map-moves.ts` cannot be reached outside a browser, where this
 * is arithmetic.
 *
 * A point is `[x, y]` as Leaflet projects it at zoom 0, y growing southwards, and each zoom level doubles the pixels
 * between two of them. A size is `[width, height]` in pixels on the screen.
 */

export type Pair = readonly [number, number];

/** What the map is centred on, how far in, and the point the popup opens at. */
export interface View {
  at: Pair;
  centre: Pair;
  zoom: number;
}

/**
 * Makes the view of an entry from the size of the map, or of the part of it to keep to, and that of its popup. `aside`
 * is how many pixels the middle of that part is to the right of the map's own.
 */
type Place = (size: Pair, popup: Pair, aside: number) => View;

/** Pixels kept clear around a route, and above a popup, where they take in the tip it stands on as well. */
const GAP = 24;

/** Pixels kept clear at either side of a popup, as many as Leaflet's own `autoPan` would leave. */
const SIDE = 5;

/** Pixels between a popup and the point it opens at, which its tip and Leaflet's own offset take. */
const TIP = 13;

/** Pixels kept clear under a route on a map too short for `GAP` there, or under a place, which their dots need. */
const FOOT = 8;

/** The zoom a short route stops at, rather than filling the map with a few houses. */
const CLOSEST = 17;

/** How far a line reaches from side to side or from top to bottom, whichever is further. */
export function reachOf(points: readonly Pair[]): number {
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];

  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

/** The view with its centre moved north, which moves the map down, by what the popup would be past the top of it. */
function lowered({ at, centre: [x, y], zoom }: View, [, height]: Pair, [, popup]: Pair): View {
  return { at, centre: [x, Math.min(y, at[1] + (height / 2 - popup - GAP) / 2 ** zoom)], zoom };
}

/**
 * Where a line can be furthest north or south between two longitudes: at each of its points there, and where it enters
 * and leaves. The longitudes can be close enough together for the line to have no point between them.
 */
function between(points: readonly Pair[], from: number, to: number): Pair[] {
  return points.flatMap((b, i) => {
    const a = points[i - 1] ?? b;

    if (Math.max(a[0], b[0]) < from || Math.min(a[0], b[0]) > to) {
      return [];
    }

    return [a, b].map(([x, y]): Pair => {
      const inside = Math.min(Math.max(x, from), to);

      return inside === x ? [x, y] : [inside, a[1] + ((inside - a[0]) / (b[0] - a[0])) * (b[1] - a[1])];
    });
  });
}

/**
 * The view of a whole route and its popup, as close in as shows both.
 *
 * The popup opens at the most northern part of the route that is near enough the middle for the popup to fit across the
 * map, which is where it covers least of the route, passing over any where it would cover the Start or End.
 *
 * A map too short to leave the route as much height as the popup takes, as on a phone held sideways, opens the popup
 * over the route instead, at the most southern part of it that keeps the route its size. Where every such part would
 * leave some of the route past the foot of the map, it is the part that has the route drawn least smaller. Both are
 * inside the map, so closing the popup shows all of the route.
 */
export function routeView(points: readonly Pair[], size: Pair, popup: Pair): View {
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  const [west, east, north, south] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const centre: Pair = [(west + east) / 2, (north + south) / 2];

  // Never less than the gap, for a map that has shrunk to nothing behind an on-screen keyboard.
  const [width, height] = [Math.max(GAP, size[0] - 2 * GAP), Math.max(GAP, size[1] - 2 * GAP)];
  const fitted = Math.min(2 ** CLOSEST, width / (east - west), height / (south - north));

  const spare = height - popup[1];
  const short = spare < popup[1];

  // For both to be inside the map, how far the route can go south of the place its popup opens at, and how far that
  // place can be from the middle. Never nothing, for a popup as big as the map.
  const under = Math.max(1, short ? spare + GAP - FOOT : spare);
  const beside = Math.max(1, (size[0] - popup[0]) / 2 - SIDE);

  const scaleAt = ([x, y]: Pair) => Math.min(fitted, under / Math.max(0, south - y), beside / Math.abs(x - centre[0]));

  const covers = (place: Pair) =>
    [points[0], points.at(-1)].some(
      (end) =>
        end !== undefined &&
        Math.abs(end[0] - place[0]) * scaleAt(place) < popup[0] / 2 + SIDE &&
        end[1] < place[1] &&
        (place[1] - end[1]) * scaleAt(place) < popup[1] + GAP,
    );

  const reach = beside / fitted;
  const middle = between(points, centre[0] - reach, centre[0] + reach);
  const [at] = short
    ? [...middle, ...points].sort((a, b) => scaleAt(b) - scaleAt(a) || b[1] - a[1])
    : middle.sort((a, b) => Number(covers(a)) - Number(covers(b)) || a[1] - b[1]);

  if (at === undefined) {
    throw new Error('a route with no points has no view');
  }

  return lowered({ at, centre, zoom: Math.log2(scaleAt(at)) }, size, popup);
}

/** The view of one place at a zoom, in the middle of the map unless the map is too short for its popup above that. */
export function placeView(at: Pair, zoom: number, size: Pair, popup: Pair): View {
  return lowered({ at, centre: at, zoom }, size, popup);
}

/**
 * The view of a place pressed on the map, from the middle and the zoom the map has then: the zoom is kept, and the
 * middle moves only as far as it takes to have the place and its popup inside the map, or the part of it that `size`
 * and `aside` are of.
 */
export function pressedView(at: Pair, middle: Pair, zoom: number, size: Pair, popup: Pair, aside = 0): View {
  const beside = Math.max(0, (size[0] - popup[0]) / 2 - SIDE) / 2 ** zoom;
  const under = Math.max(0, size[1] / 2 - FOOT) / 2 ** zoom;
  const x = middle[0] + aside / 2 ** zoom;
  const centre: Pair = [Math.min(Math.max(x, at[0] - beside), at[0] + beside), Math.max(middle[1], at[1] - under)];

  return lowered({ at, centre, zoom }, size, popup);
}

/**
 * `place`, for a map with buttons in its top left corner, which Leaflet draws over a popup. `buttons` is how far they
 * reach from that corner, and nothing where there are none. A view with the popup under them is made again for only the
 * part of the map to the right of them.
 */
export const clearOfButtons =
  (place: Place) =>
  (size: Pair, popup: Pair, buttons: Pair): View => {
    const view = place(size, popup, 0);
    const { at, centre, zoom } = view;

    const left = size[0] / 2 + (at[0] - centre[0]) * 2 ** zoom - popup[0] / 2;
    const top = size[1] / 2 + (at[1] - centre[1]) * 2 ** zoom - TIP - popup[1];

    if (left >= buttons[0] + SIDE || top >= buttons[1] + SIDE) {
      return view;
    }

    const aside = buttons[0] / 2;
    const beside = place([size[0] - buttons[0], size[1]], popup, aside);

    return { ...beside, centre: [beside.centre[0] - aside / 2 ** beside.zoom, beside.centre[1]] };
  };
