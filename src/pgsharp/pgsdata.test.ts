/**
 * The whole of what the Build button computes, driven from a GPX file's text to the bytes a reader is handed.
 *
 * `favourites.ts` and `hlxbkup.mts` are each tested on their own; what this adds is the join — that the two
 * sections carry the right items, that the timezones are in the payload rather than filled in after, and that the
 * section hash matches what the app will recompute on import.
 *
 * The assertions decrypt the backup back to a JSON object. A digest over the bytes would be pinned to the gzip's
 * timestamp among other things; a read at the JSON level depends on this code and the fixture alone.
 */

import { expect, test } from 'vitest';

import { read, sectionHash } from '../core/hlxbkup.mts';
import { parseXml } from '../testing/xml.js';
import { gpxFavourites } from './favourites.js';
import { feedFilters, feedItems } from './filters.js';
import type { Choices } from './own-filters.js';
import { backupFileName, backupSummary, buildBackup, type RepoFavourites } from './pgsdata.js';
import type { Types } from '../pokedex/types.js';
import { marksOf } from '../testing/marks.js';

/** The password every test in this file seals with; `cli.test.mts` covers DEFAULT_BACKUP_PASSWORD on its own. */
const PASSWORD = 'test-password';

/** One species marked, so a build that ignored the Pokédex marks would come back with it still watched for. */
const MARKS = marksOf({ xxl: ['25'] });

/** A built-in filter off and one of the reader's own on, so a build that ignored either would carry the wrong four. */
const CHOICES: Choices = { off: new Set(['perfect']), own: [{ name: 'XXL · fire', search: 'm=xxl&q=fire' }] };

/** What that filter searches for, so a build that ignored the types would leave it out. */
const TYPES: Types = { 4: [['Fire']], 7: [['Water']] };

/** The feed filters a build with those marks, choices and types carries. */
const FILTERS = feedItems(feedFilters(MARKS, CHOICES, TYPES));

const gpx = (body: string) =>
  parseXml(
    '<gpx xmlns="http://www.topografix.com/GPX/1/1" ' +
      `xmlns:pgr="https://spence.com.au/pogo-utils/gpx/1">${body}</gpx>`,
  );

/** A waypoint at a named place, which is where the timezone in the encoded output comes from. */
const wpt = (name: string, lat: string, lon: string, country = 'Australia') =>
  `<wpt lat="${lat}" lon="${lon}"><name>${name}</name>` +
  `<extensions><pgr:country>${country}</pgr:country></extensions></wpt>`;

const trk = (name: string, country = 'Australia') =>
  `<trk><name>${name}</name><extensions><pgr:country>${country}</pgr:country></extensions>` +
  '<trkseg><trkpt lat="-37.8" lon="144.97"/><trkpt lat="-37.81" lon="144.98"/></trkseg></trk>';

/** The two lists as the page would have them, read out of one file's text. */
const favouritesFrom = (body: string): RepoFavourites => gpxFavourites(gpx(body));

/** The JSON object a backup decodes back to, using the same password the build sealed with. */
async function reread(bytes: Uint8Array) {
  return JSON.parse(new TextDecoder().decode(await read(bytes, PASSWORD))) as {
    scope: string;
    createdAt: number;
    data: Record<string, unknown>;
    personal: {
      version: number;
      owner: string;
      sections: {
        points: { version: number; count: number; items: unknown[]; sha256: string };
        routes: { version: number; count: number; items: unknown[]; sha256: string };
        pokemon: { version: number; count: number; items: unknown[]; sha256: string };
      };
      feedOptions: { quick1: number; quick2: number };
    };
  };
}

const MELBOURNE = wpt('Melbourne Zoo', '-37.7841', '144.9512');

/**
 * The composed path, asserted as the items the two sections carry. Three separate claims meet here: the GPX reader
 * got the name and the flag, `applyTimezones` found the zone from the coordinates, and `routeItems` wrapped the
 * triples with the neutral state.
 */
test('a file becomes the two favourite sections a backup carries', async () => {
  const backup = await buildBackup(favouritesFrom(MELBOURNE + trk('Tan Track')), MARKS, CHOICES, TYPES, PASSWORD);
  const payload = await reread(backup.bytes);

  expect(payload.scope).toBe('gameplay_and_app');
  expect(payload.personal.version).toBe(1);
  expect(payload.personal.sections.points.items).toEqual([
    { name: '🇦🇺 Melbourne Zoo, Australia', lat: -37.7841, lng: 144.9512, tz: 'Australia/Melbourne' },
  ]);
  expect(payload.personal.sections.routes.items).toEqual([
    {
      points: [
        [-37.8, 144.97, 65536],
        [-37.81, 144.98, 65536],
      ],
      mode: 2,
      state: { direction: 1, nextNodePos: 0, preNodePos: -1, loopcount: 0, lat: 0, lng: 0 },
      name: '🇦🇺 Tan Track, Australia',
    },
  ]);

  expect(backup).toMatchObject({ points: 1, routes: 1, pokemon: FILTERS.length, notes: [] });
});

test('a build carries the nearby-feed filter list as the `pokemon` section', async () => {
  // What each filter watches is `filters.ts`'s, which is tested on its own; here the join is that `buildBackup` builds
  // them from the marks, choices and types it is handed, rather than from none, and hashes what it wrote.
  const backup = await buildBackup({ points: [], routes: [], hidden: 0 }, MARKS, CHOICES, TYPES, PASSWORD);
  const { pokemon } = (await reread(backup.bytes)).personal.sections;

  expect(pokemon.count).toBe(FILTERS.length);
  expect(pokemon.version).toBe(1);
  expect(pokemon.items).toEqual(FILTERS);
  expect(FILTERS).not.toEqual(feedItems(feedFilters(marksOf(), CHOICES, TYPES)));
  expect(FILTERS.at(-1)?.pokemons).toEqual([4]);
  expect(pokemon.sha256).toBe(
    await sectionHash({ version: pokemon.version, count: pokemon.count, items: pokemon.items }),
  );
  expect(backup.pokemon).toBe(FILTERS.length);
});

test("every section's sha256 is of its own body, so PGSharp finds the hash it recomputes", async () => {
  // Over the same body, not a hand-written one — a hash and the body a reader saw must agree, or PGSharp refuses the
  // import. The reread is what the app would walk: the section the file actually carries, parsed back from gzipped
  // JSON, which is what this re-hashes.
  const backup = await buildBackup(favouritesFrom(MELBOURNE + trk('Tan Track')), MARKS, CHOICES, TYPES, PASSWORD);
  const { points, routes } = (await reread(backup.bytes)).personal.sections;

  expect(points.sha256).toBe(await sectionHash({ version: points.version, count: points.count, items: points.items }));
  expect(routes.sha256).toBe(await sectionHash({ version: routes.version, count: routes.count, items: routes.items }));
  expect(points.version).toBe(1);
  expect(points.count).toBe(1);
  expect(routes.version).toBe(1);
  expect(routes.count).toBe(1);
});

test('an empty backup still carries the two sections, each with zero items', async () => {
  const backup = await buildBackup({ points: [], routes: [], hidden: 0 }, MARKS, CHOICES, TYPES, PASSWORD);
  const { points, routes } = (await reread(backup.bytes)).personal.sections;

  expect(points.items).toEqual([]);
  expect(points.count).toBe(0);
  expect(routes.items).toEqual([]);
  expect(routes.count).toBe(0);
});

test('the opening bytes are the HLXBKUP magic and the password flag the app imports', async () => {
  const backup = await buildBackup({ points: [], routes: [], hidden: 0 }, MARKS, CHOICES, TYPES, PASSWORD);

  // Version 2, flag 1: the password-protected flavour, since the app refuses the plain one on import and an empty
  // password at its import prompt. `pgsdata.ts` says why the panel hands in a fixed one.
  expect([...backup.bytes.subarray(0, 10)]).toEqual([0x48, 0x4c, 0x58, 0x42, 0x4b, 0x55, 0x50, 0x00, 2, 1]);
});

test('`personal` carries the owner and feedOptions fields the importer refuses a backup without', async () => {
  // Pinned on device by a binary search of PGSharp's import: with `owner` and `feedOptions` left out, the app refuses
  // with "Wrong File Format" after decrypting. The values are what a real export carries — `pgsdata.ts` says why.
  const backup = await buildBackup({ points: [], routes: [], hidden: 0 }, MARKS, CHOICES, TYPES, PASSWORD);
  const payload = await reread(backup.bytes);

  expect(payload.personal.owner).toBe('application');
  expect(payload.personal.feedOptions).toEqual({ quick1: 4, quick2: 8 });
});

test('a backup is named for the day it is built', () => {
  expect(backupFileName(new Date(2026, 11, 26, 9))).toBe('PGSBackup-20261226.dat');
});

test('each waypoint is sorted by name, since PGSharp lists them in order', async () => {
  const backup = await buildBackup(
    favouritesFrom(wpt('Zebra', '0', '0') + wpt('Alpha', '0', '0') + wpt('Beta', '0', '0')),
    MARKS,
    CHOICES,
    TYPES,
    PASSWORD,
  );
  const items = (await reread(backup.bytes)).personal.sections.points.items as { name: string }[];

  expect(items.map((it) => it.name)).toEqual(['🇦🇺 Alpha, Australia', '🇦🇺 Beta, Australia', '🇦🇺 Zebra, Australia']);
});

test('a duplicate name keeps the first and is counted in the notes', async () => {
  const backup = await buildBackup(
    favouritesFrom(wpt('Zoo', '-37.78', '144.95') + wpt('Zoo', '-37.79', '144.96') + wpt('Park', '0', '0')),
    MARKS,
    CHOICES,
    TYPES,
    PASSWORD,
  );
  const items = (await reread(backup.bytes)).personal.sections.points.items as { name: string; lat: number }[];

  expect(items).toHaveLength(2);
  expect(items.find((it) => it.name.endsWith('Zoo, Australia'))?.lat).toBe(-37.78);
  expect(backup.notes).toContain('1 duplicate waypoint name skipped');
});

test('each route is sorted by name, since PGSharp lists them in order', async () => {
  const backup = await buildBackup(
    favouritesFrom(trk('Zebra') + trk('Alpha') + trk('Beta')),
    MARKS,
    CHOICES,
    TYPES,
    PASSWORD,
  );
  const items = (await reread(backup.bytes)).personal.sections.routes.items as { name: string }[];

  expect(items.map((it) => it.name)).toEqual(['🇦🇺 Alpha, Australia', '🇦🇺 Beta, Australia', '🇦🇺 Zebra, Australia']);
});

test('a duplicate route name keeps one and is counted in the notes', async () => {
  const backup = await buildBackup(
    favouritesFrom(trk('Loop') + trk('Loop') + trk('Out and back')),
    MARKS,
    CHOICES,
    TYPES,
    PASSWORD,
  );
  const items = (await reread(backup.bytes)).personal.sections.routes.items as { name: string }[];

  expect(items).toHaveLength(2);
  expect(backup.routes).toBe(2);
  expect(backup.notes).toContain('1 duplicate route name skipped');
});

test('a point outside tz-lookup gets no `tz` and the count lands in the notes', async () => {
  const backup = await buildBackup(
    { points: [{ name: 'None', lat: 999, lng: 999 }], routes: [], hidden: 0 },
    MARKS,
    CHOICES,
    TYPES,
    PASSWORD,
  );
  const items = (await reread(backup.bytes)).personal.sections.points.items as { tz?: string }[];

  expect(items[0]?.tz).toBeUndefined();
  expect(backup.notes).toContain('1 waypoint without a timezone');
});

test('the hidden count in the repo lands in the notes', async () => {
  const backup = await buildBackup({ points: [], routes: [], hidden: 3 }, MARKS, CHOICES, TYPES, PASSWORD);

  expect(backup.notes).toContain('3 hidden or dismissed left out');
});

test('a note counting more than one is in the plural', async () => {
  const none = (name: string) => ({ name, lat: 999, lng: 999 });
  const loop = { name: 'Loop', points: [] };
  const backup = await buildBackup(
    { points: [none('A'), none('A'), none('A'), none('B')], routes: [loop, loop, loop], hidden: 0 },
    MARKS,
    CHOICES,
    TYPES,
    PASSWORD,
  );

  expect(backup.notes).toEqual([
    '2 duplicate waypoint names skipped',
    '2 duplicate route names skipped',
    '2 waypoints without a timezone',
  ]);
});

test('backupSummary reads out counts, each in the singular or plural, with any notes bracketed', () => {
  expect(backupSummary({ points: 5, routes: 2, pokemon: 4, notes: [] })).toBe(
    'Downloaded 5 waypoints, 2 routes and 4 feed filters.',
  );
  expect(backupSummary({ points: 5, routes: 2, pokemon: 4, notes: ['1 hidden', '1 dup'] })).toBe(
    'Downloaded 5 waypoints, 2 routes and 4 feed filters (1 hidden; 1 dup).',
  );
  expect(backupSummary({ points: 1, routes: 1, pokemon: 1, notes: [] })).toBe(
    'Downloaded 1 waypoint, 1 route and 1 feed filter.',
  );
});
