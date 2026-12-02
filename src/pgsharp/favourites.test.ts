import { expect, test } from 'vitest';

import { parseXml } from '../testing/xml.js';
import {
  applyTimezones,
  byName,
  dedupeByName,
  gpxFavourites,
  pointItems,
  routeItems,
  type Point,
} from './favourites.js';

/**
 * A GPX tree holding whatever the case needs, with the two namespaces a real file carries — the readers match on local
 * name, so the prefix is the file's own business, but a fixture that skipped them would not be the thing under test.
 */
const gpx = (body: string) =>
  parseXml(
    '<gpx xmlns="http://www.topografix.com/GPX/1/1" ' +
      `xmlns:pgr="https://spence.com.au/pogo-utils/gpx/1">${body}</gpx>`,
  );

const MELBOURNE_ZOO =
  '<wpt lat="-37.7841" lon="144.9512"><name>Melbourne Zoo</name>' +
  '<extensions><pgr:city>Melbourne</pgr:city><pgr:country>Australia</pgr:country></extensions></wpt>';

test('a <wpt> becomes a flagged Point and a <trk> a Route of triples', () => {
  // The `Cleared` track is gpx.studio's emptied <trk> for a cleared route, which is a skip rather than a nameless
  // route.
  const { points, routes } = gpxFavourites(
    gpx(
      MELBOURNE_ZOO +
        '<trk><name>Tan Track</name><extensions><pgr:city>Melbourne</pgr:city>' +
        '<pgr:country>Australia</pgr:country><pgr:variant>long</pgr:variant></extensions>' +
        '<trkseg><trkpt lat="-37.8" lon="144.97"/><trkpt lat="-37.81" lon="144.98"/></trkseg></trk>' +
        '<trk><name>Cleared</name><extensions><pgr:country>Australia</pgr:country></extensions></trk>',
    ),
  );

  expect(points).toEqual([{ name: '🇦🇺 Melbourne Zoo, Melbourne, Australia', lat: -37.7841, lng: 144.9512 }]);
  expect(routes).toEqual([
    {
      // The variant is suffixed in brackets, which is what tells one of a short/long pair from the other.
      name: '🇦🇺 Tan Track, Melbourne, Australia (long)',

      points: [
        [-37.8, 144.97, 65536],
        [-37.81, 144.98, 65536],
      ],
    },
  ]);
});

/**
 * England is the one subdivision in COUNTRIES, so it is the only row reaching the tag-sequence branch. Written as code
 * points rather than pasted, because the five tag characters are invisible and a diff over them says nothing: this is
 * U+1F3F4 then `gbeng` in the tag block then U+E007F, which is the sequence Unicode gives England's flag.
 */
test('a subdivision gets a tag sequence rather than a pair of regional indicators', () => {
  const { points } = gpxFavourites(
    gpx(
      '<wpt lat="51.513" lon="-0.136"><name>Soho</name>' +
        '<extensions><pgr:city>London</pgr:city><pgr:country>England</pgr:country></extensions></wpt>',
    ),
  );

  expect(points[0]?.name).toBe('\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F} Soho, London, England');
});

/**
 * What the reader hid on the Map page is matched by the whole name the map knows, locality and variant included, and
 * within its own kind: the track and the waypoint here share a name, as Pier 39's do, and only the track is hidden.
 * The short track shows the variant is part of the match rather than ignored, which would hide both of a pair.
 */
test('an entry hidden on the Map page is left out by kind and counted', () => {
  const track = (variant: string) =>
    '<trk><name>Melbourne Zoo</name><extensions><pgr:city>Melbourne</pgr:city>' +
    `<pgr:country>Australia</pgr:country><pgr:variant>${variant}</pgr:variant></extensions>` +
    '<trkseg><trkpt lat="-37.8" lon="144.97"/><trkpt lat="-37.81" lon="144.98"/></trkseg></trk>';

  const { points, routes, hidden } = gpxFavourites(gpx(MELBOURNE_ZOO + track('long') + track('short')), {
    routes: new Set(['Melbourne Zoo, Melbourne, Australia (long)']),
    waypoints: new Set(),
  });

  expect(points.map((point) => point.name)).toEqual(['🇦🇺 Melbourne Zoo, Melbourne, Australia']);
  expect(routes.map((route) => route.name)).toEqual(['🇦🇺 Melbourne Zoo, Melbourne, Australia (short)']);
  expect(hidden).toBe(1);
});

/**
 * An event the reader dismissed on the Events page takes every entry added for it out of the backup, <wpt> and <trk>
 * alike. Dismissal is the one place that choice belongs, so the backup honours it rather than making the reader say it
 * twice. Entries whose `<pgr:event>` names an event not in the dismissed set, or carry no event at all, are left in,
 * so the Melbourne Zoo waypoint beside the two Pier 39 entries is untouched.
 */
test('an entry whose event the reader dismissed is left out and counted', () => {
  const PIER_WPT =
    '<wpt lat="37.8085" lon="-122.4098"><name>Pier 39</name>' +
    '<extensions><pgr:city>San Francisco</pgr:city><pgr:country>United States</pgr:country>' +
    '<pgr:event>communityday2026-09-13</pgr:event></extensions></wpt>';

  const PIER_TRK =
    '<trk><name>Pier 39</name><extensions><pgr:city>San Francisco</pgr:city>' +
    '<pgr:country>United States</pgr:country><pgr:event>communityday2026-09-13</pgr:event></extensions>' +
    '<trkseg><trkpt lat="37.8" lon="-122.41"/><trkpt lat="37.81" lon="-122.42"/></trkseg></trk>';

  const { points, routes, hidden } = gpxFavourites(
    gpx(MELBOURNE_ZOO + PIER_WPT + PIER_TRK),
    { routes: new Set(), waypoints: new Set() },
    new Set(['communityday2026-09-13']),
  );

  expect(points.map((point) => point.name)).toEqual(['🇦🇺 Melbourne Zoo, Melbourne, Australia']);
  expect(routes).toEqual([]);
  expect(hidden).toBe(2);
});

/** A dismissal that names no event this file carries, or an entry with no `<pgr:event>`, leaves every entry in. */
test('entries without a dismissed event are left in', () => {
  const PIER_WPT =
    '<wpt lat="37.8085" lon="-122.4098"><name>Pier 39</name>' +
    '<extensions><pgr:city>San Francisco</pgr:city><pgr:country>United States</pgr:country>' +
    '<pgr:event>communityday2026-09-13</pgr:event></extensions></wpt>';

  const { points, hidden } = gpxFavourites(
    gpx(MELBOURNE_ZOO + PIER_WPT),
    { routes: new Set(), waypoints: new Set() },
    new Set(['someotherevent2027-01-01']),
  );

  expect(points.map((point) => point.name)).toEqual([
    '🇦🇺 Melbourne Zoo, Melbourne, Australia',
    '🇺🇸 Pier 39, San Francisco, United States',
  ]);
  expect(hidden).toBe(0);
});

/**
 * The Map-page eye and the Events-page dismissal can both apply to the one entry, as a reader who dismissed an event
 * and then hid a single stop for good measure would see. The entry still only counts once.
 */
test('a Map-hidden entry whose event is also dismissed counts once', () => {
  const PIER_WPT =
    '<wpt lat="37.8085" lon="-122.4098"><name>Pier 39</name>' +
    '<extensions><pgr:city>San Francisco</pgr:city><pgr:country>United States</pgr:country>' +
    '<pgr:event>communityday2026-09-13</pgr:event></extensions></wpt>';

  const { points, hidden } = gpxFavourites(
    gpx(PIER_WPT),
    { routes: new Set(), waypoints: new Set(['Pier 39, San Francisco, United States']) },
    new Set(['communityday2026-09-13']),
  );

  expect(points).toEqual([]);
  expect(hidden).toBe(1);
});

test('a locality is optional where a name and a country are not', () => {
  const { points } = gpxFavourites(
    gpx(
      '<wpt lat="1" lon="2"><name>Lone Place</name>' +
        '<extensions><pgr:country>Australia</pgr:country></extensions></wpt>',
    ),
  );

  expect(points[0]?.name).toBe('🇦🇺 Lone Place, Australia');
});

/**
 * Each of the three ways an entry can be unusable, named by the element at fault and without the file — which the
 * caller adds, since it is the half this does not know. A backup that imported any of them would carry a favourite
 * PGSharp cannot show, so these are refusals rather than fallbacks.
 */
test.for([
  { fault: 'no country', body: '<wpt lat="1" lon="2"><name>Nowhere</name></wpt>', says: '<wpt> has no <pgr:country>' },
  {
    fault: 'a country COUNTRIES does not carry',
    body: '<wpt lat="1" lon="2"><name>Nowhere</name><extensions><pgr:country>Wakanda</pgr:country></extensions></wpt>',
    says: 'no flag for "Wakanda"',
  },
  {
    fault: 'no name',
    body: '<wpt lat="1" lon="2"><extensions><pgr:country>Australia</pgr:country></extensions></wpt>',
    says: '<wpt> has no <name>',
  },
  {
    fault: 'an unparseable coordinate',
    body:
      '<wpt lat="1" lon="east"><name>Nowhere</name>' +
      '<extensions><pgr:country>Australia</pgr:country></extensions></wpt>',
    says: '<wpt> at 1,east has an unparseable coordinate',
  },
])('an entry with $fault is refused', ({ body, says }) => {
  expect(() => gpxFavourites(gpx(body))).toThrow(says);
});

/**
 * `pointItems` returns the item objects a backup's `points` section holds. A Point with a `tz` carries the field; one
 * without is written with no `tz` at all, which the app accepts, rather than a null one.
 */
test('pointItems carries a timezone when there is one', () => {
  expect(pointItems([{ name: 'Praça', lat: 1.5, lng: -2.25, tz: 'America/Sao_Paulo' }])).toEqual([
    { name: 'Praça', lat: 1.5, lng: -2.25, tz: 'America/Sao_Paulo' },
  ]);
});

test('pointItems omits an absent timezone rather than writing null', () => {
  expect(pointItems([{ name: 'A', lat: 0, lng: 0 }])).toEqual([{ name: 'A', lat: 0, lng: 0 }]);
});

/**
 * `routeItems` adds the `mode` and neutral `state` PGSharp keeps beside every route — the same for all of them —
 * around the triples the GPX gave. The route point is a fixed `[lat, lng, flag]` triple, where the third element is
 * PGSharp's own flag.
 */
test('routeItems wraps the GPX triples with mode and the neutral state', () => {
  expect(routeItems([{ name: 'São', points: [[1, 2, 65536]] }])).toEqual([
    {
      points: [[1, 2, 65536]],
      mode: 2,
      state: { direction: 1, nextNodePos: 0, preNodePos: -1, loopcount: 0, lat: 0, lng: 0 },
      name: 'São',
    },
  ]);
});

test('dedupeByName keeps the first of a repeated name and counts the rest', () => {
  const entries = [
    { name: 'Zoo', lat: 1 },
    { name: 'Park', lat: 2 },
    { name: 'Zoo', lat: 3 },
    { name: 'Zoo', lat: 4 },
  ];

  expect(dedupeByName(entries)).toEqual({
    out: [
      { name: 'Zoo', lat: 1 },
      { name: 'Park', lat: 2 },
    ],
    dropped: 2,
  });
});

/**
 * The accent fold, which only shows in an order where some name's third character falls past the accented one: `ã`
 * decomposes to `a` plus a combining tilde, so folded "São Paulo" sorts under "Sao" and lands before Sapporo, where
 * unfolded the bare `ã` (U+00E3) is above every ASCII letter and would put it after. Sand Dunes is the control — `n`
 * is below both readings, so it leads either way and its place says nothing about the fold.
 */
test('byName folds accents, so São Paulo files under Sao', () => {
  const names = ['Sapporo', 'São Paulo', 'Sand Dunes'].map((name) => ({ name }));
  expect(names.sort(byName).map((e) => e.name)).toEqual(['Sand Dunes', 'São Paulo', 'Sapporo']);
});

/**
 * The leading flag is folded out too. Australia's regional indicators are below Japan's, so sorting by the name as
 * stored would put the zoo first — it is stripping the decoration that gets the list into the order a reader reads.
 */
test('byName sorts past the flag rather than by it', () => {
  const names = ['🇦🇺 Zoo, Melbourne, Australia', '🇯🇵 Akihabara, Tokyo, Japan'].map((name) => ({ name }));

  expect(names.sort(byName).map((e) => e.name)).toEqual(['🇯🇵 Akihabara, Tokyo, Japan', '🇦🇺 Zoo, Melbourne, Australia']);
});

/** Two names the fold cannot tell apart still order deterministically, on the spelling the files gave. */
test('byName breaks a folded tie on the exact spelling', () => {
  const names = ['São Paulo', 'Sao Paulo'].map((name) => ({ name }));

  expect(names.sort(byName).map((e) => e.name)).toEqual(['Sao Paulo', 'São Paulo']);
  expect(byName({ name: 'Sao Paulo' }, { name: 'Sao Paulo' })).toBe(0);
});

/**
 * A zone name is a property of a boundary rather than of an offset, which is the whole reason this comes out of
 * tz-lookup's boundary data: Melbourne and Brisbane are both UTC+10 in July and no formula over a coordinate would tell
 * them apart. A coordinate outside ±90 is counted rather than guessed at, and leaves the field absent.
 */
test('applyTimezones names each zone from its boundary and counts the ones it cannot', () => {
  const points: Point[] = [
    { name: 'Melbourne', lat: -37.8136, lng: 144.9631 },
    { name: 'Brisbane', lat: -27.4698, lng: 153.0251 },
    { name: 'Off the globe', lat: 91, lng: 0 },
  ];

  expect(applyTimezones(points)).toBe(1);
  expect(points.map((p) => p.tz)).toEqual(['Australia/Melbourne', 'Australia/Brisbane', undefined]);
});
