/**
 * The routes and waypoints as the Map page holds them once their files are read, and the rows its list has for them.
 *
 * Only the types are Leaflet's here, so the list can be drawn and tested without it.
 */

import type * as L from 'leaflet';

import { continentOf } from '../countries.js';
import { eventNamed, eventStore } from '../event-store.js';
import type { Kind } from '../hidden-entries.js';
import { byKey, matchesFilter, shownName, type Route, type Waypoint } from '../routes.js';
import type { Hiding } from './map-hiding.js';

/**
 * A route once the page has it: the line drawn for it, the route mark that stands for the line where that is too small
 * to see, how far the line reaches in pixels at zoom 0 and the distance measured off it.
 *
 * `id` is assigned as the entries are made, a name not being unique — two countries can both have a Central Park — and
 * is what the row and the layer are joined by, neither holding a pointer to the other.
 */
export type RouteEntry = Route & {
  id: string;
  line: L.Polyline;
  mark: L.CircleMarker;
  reach: number;
  distance: number;
};

/** A waypoint once the page has it. No distance: the dot is the entry, so selecting it restyles the one layer. */
export type WaypointEntry = Waypoint & { id: string; marker: L.CircleMarker };

/** Everything read off the files. */
export interface Loaded {
  routes: readonly RouteEntry[];
  waypoints: readonly WaypointEntry[];
}

/**
 * The event with an ID, which is all a `<pgr:event>` or a link says of it, from the same merged list the Events page
 * draws. A link written before a rename, as an `events.ics` a calendar has not refreshed, names the event's old ID,
 * where the vend has since pointed the files' references at its new one.
 *
 * There is none while the events are loading or where they could not be loaded. An entry then names its event by ID,
 * which reads well enough and still links to the right place, so a slow or missing calendar is not worth withholding a
 * page of routes over.
 */
export const eventFor = (id: string) => eventNamed(eventStore.events, id);

/** What the list shows for the event an entry was added for, or nothing for one that was added for none. */
export const eventShown = ({ event }: Pick<Route, 'event'>) => (event === '' ? '' : (eventFor(event)?.name ?? event));

/** What is typed in the filter as the entries are matched against it. */
export const termOf = (typed: string) => typed.trim().toLowerCase();

/**
 * One row in the sidebar, before it knows which group will hold it. `hidden` is true from either source: the Map-page
 * eye toggled it, or its event has been dismissed on the Events page. `dismissed` says which so the eye's label can
 * name the dismissal and send the reader back to Events to put it back.
 *
 * `drawn` is whether the entry is on the map, and `hit` whether it matches the filter, which the map takes no notice
 * of. Its row is listed when both hold.
 *
 * `title` is the name the row shows. Rows sort by the bare `name` and then by distance, which puts the short route of a
 * pair above the long one.
 */
export interface Row {
  id: string;
  kind: Kind;
  name: string;
  title: string;
  fullName: string;
  country: string;
  dist: number;
  event: string;
  hidden: boolean;
  dismissed: boolean;
  drawn: boolean;
  hit: boolean;
  gpx: string | null;
  coordStr: string | null;
}

/**
 * A row for every entry, `hit` where it matches the filter's `term`. Matched against the entries rather than attributes
 * written onto their rows, the store already holding both strings.
 */
export function rowsOf(
  loaded: Loaded | null,
  term: string,
  { isDismissed, isHidden, isDrawn }: Pick<Hiding, 'isDismissed' | 'isHidden' | 'isDrawn'>,
): Row[] {
  return [
    ...(loaded?.routes ?? []).map((route) => ({
      id: route.id,
      kind: 'routes' as const,
      name: route.name,
      title: shownName(route),
      fullName: route.fullName,
      country: route.country,
      dist: route.distance,
      event: route.event,
      hidden: isHidden('routes', route),
      dismissed: isDismissed(route),
      drawn: isDrawn('routes', route),
      hit: matchesFilter(route, term, eventShown(route)),
      gpx: route.gpx,
      coordStr: null,
    })),
    ...(loaded?.waypoints ?? []).map((waypoint) => ({
      id: waypoint.id,
      kind: 'waypoints' as const,
      name: waypoint.name,
      title: waypoint.name,
      fullName: waypoint.fullName,
      country: waypoint.country,
      dist: 0,
      event: waypoint.event,
      hidden: isHidden('waypoints', waypoint),
      dismissed: isDismissed(waypoint),
      drawn: isDrawn('waypoints', waypoint),
      hit: matchesFilter(waypoint, term, eventShown(waypoint)),
      gpx: null,
      coordStr: waypoint.coordStr,
    })),
  ];
}

/** Whether a row is in the list. */
export const isListed = (row: Row) => row.drawn && row.hit;

/** The rows, grouped the way the sidebar draws them: each continent with its countries, each of those with its rows. */
export type Groups = readonly (readonly [string, readonly (readonly [string, readonly Row[]])[]])[];

export function grouped(all: readonly Row[]): Groups {
  const byCountry = new Map<string, Row[]>();

  for (const row of all) {
    const held = byCountry.get(row.country);

    if (held === undefined) {
      byCountry.set(row.country, [row]);
    } else {
      held.push(row);
    }
  }

  const byContinent = new Map<string, [string, Row[]][]>();

  for (const [country, held] of byCountry) {
    const continent = continentOf(country);
    const group = byContinent.get(continent);

    // Within each country, routes and waypoints are interleaved and sorted alphabetically by name.
    held.sort((a, b) => a.name.localeCompare(b.name) || a.dist - b.dist);

    if (group === undefined) {
      byContinent.set(continent, [[country, held]]);
    } else {
      group.push([country, held]);
    }
  }

  return [...byContinent].map(([continent, countries]) => [continent, countries.sort(byKey)] as const).sort(byKey);
}
