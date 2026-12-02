/**
 * The two favourite lists a PGSharp backup carries, and how a GPX tree turns into them — everything `pgsdata.ts` does
 * to a file between parsing it and handing the result to the serializer, ported from pgsedit.
 *
 * None of it touches the DOM beyond the `Document` it is handed, which is what lets a test drive the real encoders
 * over a real tree rather than the page having to be opened to reach them.
 */

import tzlookup from 'tz-lookup';

import COUNTRIES from '../countries.js';
import { eachTrack, entryCoords, entryCountry, entryName, extText } from '../gpx.js';
import { NOTHING_HIDDEN, type Hidden } from '../hidden-entries.js';

/** Nothing dismissed, the default when the Events page's saved choices are not in play. */
const NO_DISMISSED: ReadonlySet<string> = new Set();

/**
 * Third element of every stored route point, and the neutral playback state of a route that has not been walked — both
 * copied from PGSharp's own output.
 */
const ROUTE_POINT_FLAG = 65536;
const ROUTE_MODE = 2;
const newRouteState = () => ({
  direction: 1,
  nextNodePos: 0,
  preNodePos: -1,
  loopcount: 0,
  lat: 0,
  lng: 0,
});

/**
 * The two favourite schemas, one per section. Here rather than in `src/types.d.ts` because these have an owner:
 * nothing outside the PGSharp page reads or writes either.
 *
 * `tz` is optional because `applyTimezones` writes it after the fact. A Route holds only what the GPX says: the `mode`
 * and `state` PGSharp wants beside every route are the same for all of them, so `routeItems` writes them. A route
 * point is a fixed triple rather than a list of numbers.
 */
type RoutePoint = [number, number, number];
export type Point = { name: string; lat: number; lng: number; tz?: string };
export type Route = { name: string; points: RoutePoint[] };

/**
 * The items a backup's `points` and `routes` sections hold, as objects rather than text: the serializer writes the
 * JSON and the section hash walks these same objects, so neither wants a pre-spelled string. A Point carries only a
 * `tz` it has; a Route carries the `mode` and neutral `state` PGSharp keeps beside every path, the same for all of
 * them, so written here rather than read from the GPX.
 */

export const pointItems = (entries: readonly Point[]): Point[] =>
  entries.map((e) =>
    e.tz ? { name: e.name, lat: e.lat, lng: e.lng, tz: e.tz } : { name: e.name, lat: e.lat, lng: e.lng },
  );

export const routeItems = (entries: readonly Route[]) =>
  entries.map((e) => ({ points: e.points, mode: ROUTE_MODE, state: newRouteState(), name: e.name }));

/**
 * A subdivision flag is a black flag, the region and subdivision letters as tag characters (ASCII shifted into the tag
 * block), then the cancel tag.
 */
const REGIONAL_INDICATOR_A = 0x1f1e6,
  TAG_BLOCK = 0xe0000,
  CANCEL_TAG = 0xe007f;
const BLACK_FLAG = '\u{1F3F4}';

/**
 * The emoji flag for a country, derived from its alpha-2 code in `COUNTRIES`. PGSharp's own hot places carry one at
 * the front of the name — "🇺🇸 Pier 39, California, USA" — the format having no icon field, and both favourite kinds
 * follow that convention. A country with no entry in `COUNTRIES` errors rather than importing without a flag.
 */
function countryFlag(country: string) {
  const code = COUNTRIES[country]?.code;

  if (!code) {
    throw new Error(`no flag for "${country}" — add it to COUNTRIES`);
  }

  if (code.includes('-')) {
    const tags = [...code.replace('-', '').toLowerCase()].map((c) => String.fromCodePoint(TAG_BLOCK + c.charCodeAt(0)));
    return BLACK_FLAG + tags.join('') + String.fromCodePoint(CANCEL_TAG);
  }

  return [...code].map((c) => String.fromCodePoint(REGIONAL_INDICATOR_A + c.charCodeAt(0) - 65)).join('');
}

/**
 * A favourite's name with its country's flag in front.
 */
function flaggedName(el: Element) {
  return `${countryFlag(entryCountry(el))} ${entryName(el)}`;
}

/**
 * Split one GPX tree into Points and Routes by element, not by filename: a <wpt> is one coordinate (a Point), a <trk>
 * is a path (a Route keeping all of its <trkpt>). A file may hold either or both. Mirrors pgsedit's parse_gpx — an
 * empty <trk> is skipped (gpx.studio writes one for a cleared track) rather than treated as a route. Both kinds are
 * flagged, so the two lists read alike in the app even though PGSharp shows them on separate tabs.
 *
 * It takes the parsed tree rather than the file's text, so the one call a browser is needed for stays at the caller.
 *
 * What the reader hid on the Map page is left out here, by kind, and counted as `hidden` so the summary can say so. An
 * entry is matched before it is flagged: `hidden` holds the names the map knows, which carry no flag. An entry whose
 * `<pgr:event>` names an event the reader has dismissed on the Events page is left out the same way: dismissing an
 * event is the one place that choice belongs, so the backup honours it rather than making the reader say it twice.
 */
export function gpxFavourites(
  doc: Document,
  hidden: Hidden = NOTHING_HIDDEN,
  dismissedEvents: ReadonlySet<string> = NO_DISMISSED,
) {
  const points: Point[] = [];

  const routes: Route[] = [];
  let left = 0;

  const dismissed = (el: Element) => {
    const event = extText(el, 'event');
    return event !== null && dismissedEvents.has(event);
  };

  for (const wpt of doc.getElementsByTagName('wpt')) {
    if (hidden.waypoints.has(entryName(wpt)) || dismissed(wpt)) {
      left++;
      continue;
    }

    const [lat, lng] = entryCoords(wpt).coords;
    points.push({ name: flaggedName(wpt), lat, lng });
  }

  for (const { trk, trkpts } of eachTrack(doc)) {
    if (hidden.routes.has(entryName(trk)) || dismissed(trk)) {
      left++;
      continue;
    }

    const pts: RoutePoint[] = [];

    for (const p of trkpts) {
      const [lat, lng] = entryCoords(p).coords;
      pts.push([lat, lng, ROUTE_POINT_FLAG]);
    }

    routes.push({ name: flaggedName(trk), points: pts });
  }

  return { points, routes, hidden: left };
}

/**
 * A coordinate's IANA zone, or `null` where tz-lookup will not name one. It throws a `RangeError` outside ±90/±180 and
 * answers a zone for every coordinate inside them, so the `catch` is the whole of the failure case — nothing guards the
 * call itself, the library being in this module's own bundle rather than a `<script>` that may not have run yet.
 */
function zoneOf(lat: number, lng: number) {
  try {
    return tzlookup(lat, lng);
  } catch {
    return null;
  }
}

/**
 * Fill in each Point's IANA timezone from its coordinates, mirroring pgsedit's `apply_timezones`. The name is a
 * property of a boundary polygon rather than anything a formula derives from a coordinate — Melbourne and Sydney share
 * a UTC offset but not a zone name — so it comes from the boundary data tz-lookup carries. Routes have no `tz` field.
 * A point whose zone cannot be found is left without one, PGSharp accepting that; the count is returned so the caller
 * can say so once.
 */
export function applyTimezones(points: Point[]) {
  let unknown = 0;

  for (const p of points) {
    const tz = zoneOf(p.lat, p.lng);

    if (tz) {
      p.tz = tz;
    } else {
      unknown++;
    }
  }

  return unknown;
}

/**
 * Names must be unique within a kind (PGSharp lists and deletes by name), so drop any repeated name, keeping the first.
 * It is generic over the two kinds rather than taking a `{name: string}`, because the caller sorts and timezones what
 * it hands back: a parameter naming only the field this reads would answer with only that field.
 */
export function dedupeByName<T extends { name: string }>(entries: readonly T[]) {
  const seen = new Set();

  const out: T[] = [];
  let dropped = 0;

  for (const e of entries) {
    if (seen.has(e.name)) {
      dropped++;
      continue;
    }

    seen.add(e.name);
    out.push(e);
  }

  return { out, dropped };
}

/**
 * Order favourites the way pgsedit's `reorder` does: fold accents (decompose with NFKD, then drop the combining marks)
 * and case, so "São Paulo" files under S rather than after every ASCII name. A tie on the folded key falls back to the
 * exact spelling, so names differing only by accent still order deterministically. Each kind is sorted within itself,
 * as PGSharp lists them separately. A favourite's leading flag is decoration rather than part of how the list reads, so
 * it is folded out too — otherwise every place would sort by its country's regional-indicator code instead of by name.
 */
const sortKey = (name: string) =>
  (name || '')
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

export function byName(a: { name: string }, b: { name: string }) {
  const ka = sortKey(a.name),
    kb = sortKey(b.name);

  if (ka !== kb) {
    return ka < kb ? -1 : 1;
  }

  if (a.name !== b.name) {
    return a.name < b.name ? -1 : 1;
  }

  return 0;
}
