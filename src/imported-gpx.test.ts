/**
 * What an import keeps and what it refuses, driven through real country-coder borders and a fake IndexedDB: that a file
 * from another tool is given the countries its entries are in, that what is kept reads back through the same readers
 * the repository's files go through, and that a refused file leaves storage as it was. The Map page's drawing of it
 * is the page's own.
 */

import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, expect, test, vi } from 'vitest';

import { deleteImported, importGpx, loadImported } from './imported-gpx.js';
import { gpxEntries } from './routes.js';
import { parseXml } from './testing/xml.js';

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});

const gpx = (body: string) =>
  parseXml(
    '<gpx xmlns="http://www.topografix.com/GPX/1/1" xmlns:pgr="https://spence.com.au/pogo-utils/gpx/1" ' +
      `version="1.1" creator="gpx.studio">${body}</gpx>`,
  );

const THAMES =
  '<trk><name>Thames Path</name><trkseg>' +
  '<trkpt lat="51.5007" lon="-0.1246"/><trkpt lat="51.5033" lon="-0.1196"/></trkseg></trk>';

const FED_SQUARE = '<wpt lat="-37.818" lon="144.969"><name>Federation Square</name></wpt>';

/** What storage holds, read back as the Map reads it. */
const kept = async () =>
  (await loadImported()).flatMap((text) => {
    const { routes, waypoints } = gpxEntries(parseXml(text));

    return [...routes, ...waypoints].map((entry) => entry.fullName);
  });

test('a file with no pgr fields is kept with the country each entry is in', async () => {
  const read = await importGpx(gpx(THAMES + FED_SQUARE));

  expect(read.routes.map((route) => route.fullName)).toEqual(['Thames Path, England']);
  expect(read.waypoints.map((place) => place.fullName)).toEqual(['Federation Square, Australia']);
  expect((await kept()).sort()).toEqual(['Federation Square, Australia', 'Thames Path, England']);
});

/** Hong Kong is inside China's borders as well as its own, and is a country of its own in `COUNTRIES`. */
test('the most specific region the site lists wins', async () => {
  const read = await importGpx(gpx('<wpt lat="22.2988" lon="114.1722"><name>Star Ferry</name></wpt>'));

  expect(read.waypoints[0]?.country).toBe('Hong Kong');
});

test('a country the file names is kept rather than looked up', async () => {
  await importGpx(
    gpx(
      '<wpt lat="51.5" lon="-0.12"><name>Elsewhere</name>' +
        '<extensions><pgr:country>Japan</pgr:country></extensions></wpt>',
    ),
  );

  expect(await kept()).toEqual(['Elsewhere, Japan']);
});

test('importing a file again replaces its entries rather than keeping them twice', async () => {
  await importGpx(gpx(THAMES + FED_SQUARE));
  await importGpx(gpx(THAMES + FED_SQUARE));

  expect(await loadImported()).toHaveLength(2);
});

test('deleting an entry forgets it alone', async () => {
  await importGpx(gpx(THAMES + FED_SQUARE));
  await deleteImported('routes', 'Thames Path, England');

  expect(await kept()).toEqual(['Federation Square, Australia']);
});

test.each([
  { refused: 'a file that is not GPX', doc: () => parseXml(`<kml>${FED_SQUARE}</kml>`), reason: 'is not a GPX file' },
  { refused: 'a file with no entries', doc: () => gpx('<metadata/>'), reason: 'has no <trk> or <wpt>' },
])('$refused is refused and keeps nothing', async ({ doc, reason }) => {
  await expect(importGpx(doc())).rejects.toThrow(reason);
  expect(await loadImported()).toEqual([]);
});

test.each([
  {
    refused: 'an entry in a country the site does not list',
    entry: '<wpt lat="55.9533" lon="-3.1883"><name>Edinburgh</name></wpt>',
    reason: '<wpt> at 55.9533,-3.1883 is in Scotland, which the Map does not list yet',
  },
  {
    refused: 'an entry naming a country the site does not list',
    entry:
      '<wpt lat="0" lon="0"><name>Atlantis</name><extensions><pgr:country>Atlantis</pgr:country></extensions></wpt>',
    reason: '<wpt> is in Atlantis, which the Map does not list yet',
  },
  {
    refused: 'an entry naming a property every object inherits as its country',
    entry: '<wpt lat="0" lon="0"><name>Proto</name><extensions><pgr:country>toString</pgr:country></extensions></wpt>',
    reason: '<wpt> is in toString, which the Map does not list yet',
  },
  {
    refused: 'a second entry under a name the file already used',
    entry: FED_SQUARE,
    reason: 'has two <wpt> named “Federation Square, Australia”',
  },
  {
    refused: 'an entry out at sea',
    entry: '<wpt lat="0" lon="0"><name>Null Island</name></wpt>',
    reason: '<wpt> at 0,0 is not in any country',
  },
  { refused: 'a nameless entry', entry: '<wpt lat="-37.818" lon="144.969"/>', reason: '<wpt> has no <name>' },
  {
    refused: 'a route of one point',
    entry: '<trk><name>Stub</name><trkseg><trkpt lat="51.5" lon="-0.12"/></trkseg></trk>',
    reason: '<trk> has fewer than two usable <trkpt>',
  },
])('$refused is refused, and keeps nothing of the file around it', async ({ entry, reason }) => {
  await expect(importGpx(gpx(FED_SQUARE + entry))).rejects.toThrow(reason);
  expect(await loadImported()).toEqual([]);
});
