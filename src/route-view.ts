/**
 * Where the Map goes when one entry is selected: a view with both the entry and its popup inside the map, worked out
 * before the map moves so that it moves once. `src/pages/map.tsx` cannot be reached outside a browser, where this is
 * arithmetic.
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

/** Pixels kept clear around a route, and above a popup, where they take in the tip it stands on as well. */
const GAP = 24;

/** Pixels kept clear at either side of a popup, as many as Leaflet's own `autoPan` leaves. */
const SIDE = 5;

/** The zoom a short route stops at, rather than filling the map with a few houses. */
const CLOSEST = 17;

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
 * A map too short to leave the route as much height as the popup takes, as on a phone held sideways, gives the route
 * the whole of it and opens the popup at the southern end instead. The popup is then over the route, but both are
 * inside the map, so closing it shows all of the route.
 */
export function routeView(points: readonly Pair[], size: Pair, popup: Pair): View {
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  const [west, east, north, south] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const centre: Pair = [(west + east) / 2, (north + south) / 2];

  // Never less than the gap, for a map that has shrunk to nothing behind an on-screen keyboard.
  const [width, height] = [Math.max(GAP, size[0] - 2 * GAP), Math.max(GAP, size[1] - 2 * GAP)];
  const under = height - popup[1];
  const fitted = Math.min(2 ** CLOSEST, width / (east - west), height / (south - north));

  // With the popup open at a place, what is south of there has only the height under the popup to fit into.
  const scaleAt = ([, y]: Pair) => (under < popup[1] ? fitted : Math.min(fitted, under / Math.max(0, south - y)));

  const covers = (place: Pair) =>
    [points[0], points.at(-1)].some(
      (end) =>
        end !== undefined &&
        Math.abs(end[0] - place[0]) * scaleAt(place) < popup[0] / 2 + SIDE &&
        end[1] < place[1] &&
        (place[1] - end[1]) * scaleAt(place) < popup[1] + GAP,
    );

  const reach = Math.max(0, (size[0] - popup[0]) / 2 - SIDE) / fitted;
  const [at] = between(points, centre[0] - reach, centre[0] + reach).sort((a, b) =>
    under < popup[1] ? b[1] - a[1] : Number(covers(a)) - Number(covers(b)) || a[1] - b[1],
  );

  if (at === undefined) {
    throw new Error('a route with no points has no view');
  }

  return lowered({ at, centre, zoom: Math.log2(scaleAt(at)) }, size, popup);
}

/** The view of one place at a zoom, in the middle of the map unless the map is too short for its popup above that. */
export function placeView(at: Pair, zoom: number, size: Pair, popup: Pair): View {
  return lowered({ at, centre: at, zoom }, size, popup);
}
