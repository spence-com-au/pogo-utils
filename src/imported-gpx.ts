/**
 * The routes and waypoints a reader has imported on the Map page from a GPX file of their own, as against the ones the
 * repository ships under `data/`. Kept in IndexedDB under the namespace, so `src/backup.ts`'s sweep carries them in a
 * site backup without being told they exist, and a traced route of hundreds of points costs one record rather than a
 * rewrite of a `localStorage` string on every save.
 *
 * Each entry is kept as a GPX file of its own, written by `entryGpx`, so the Map and the PGSharp backup read an import
 * with the same readers they read the repository's files with. It is keyed by its kind and `entryName`, the identity
 * hiding already uses, so importing a file again replaces what it added rather than listing everything twice.
 */

import { loadChunk } from './chunks.js';
import COUNTRIES from './countries.js';
import { GPX_NS, PGR_NS } from './gpx-dialect.js';
import { eachTrack, entryCoords, entryGpx, entryName, extText } from './gpx.js';
import type { Kind } from './hidden-entries.js';
import { inStore } from './indexed-db.js';
import { gpxEntries, type Route, type Waypoint } from './routes.js';
import { KEY_PREFIX } from './storage-namespace.js';

const DATABASE = `${KEY_PREFIX}map`;
const STORE = 'imported';

const keyOf = (kind: Kind, fullName: string) => `${kind}:${fullName}`;

/** Every imported entry, each as the one-entry GPX file it was kept as. */
export async function loadImported(): Promise<string[]> {
  const held = await inStore(DATABASE, STORE, 'readonly', (store) => store.getAll());

  return (held ?? []).filter((text): text is string => typeof text === 'string');
}

/**
 * The name `COUNTRIES` gives the country `at` is in, looked up in country-coder's borders. Its answers run from the
 * most specific region out, so England is found before the United Kingdom and Hong Kong before China, and each is
 * matched by its code or, for a part of a country such as England that has no code of its own, by its English name.
 * Loaded only here, the borders being most of a megabyte that only an import needs.
 */
async function countryAt(el: Element, [lat, lon]: [number, number]): Promise<string> {
  const { featuresContaining } = await loadChunk(() => import('@rapideditor/country-coder'));
  const regions = featuresContaining([lon, lat]).map(({ properties }) => properties);

  for (const { iso1A2, nameEn } of regions) {
    const name = Object.keys(COUNTRIES).find((country) => country === nameEn || COUNTRIES[country]?.code === iso1A2);

    if (name !== undefined) {
      return name;
    }
  }

  const [nearest] = regions;

  throw new Error(
    nearest === undefined
      ? `<${el.localName}> at ${lat},${lon} is not in any country`
      : `<${el.localName}> at ${lat},${lon} is in ${nearest.nameEn}, which the Map does not list yet`,
  );
}

/**
 * Writes `<pgr:country>` into `el`'s `<extensions>`, making the block where there is none. A `<trk>`'s goes before its
 * first `<trkseg>` and a `<wpt>`'s last, where GPX 1.1 orders them.
 */
function setCountry(el: Element, country: string) {
  const doc = el.ownerDocument;
  let ext = [...el.children].find((child) => child.localName === 'extensions');

  if (ext === undefined) {
    ext = doc.createElementNS(GPX_NS, 'extensions');
    el.insertBefore(ext, [...el.children].find((child) => child.localName === 'trkseg') ?? null);
  }

  const field = doc.createElementNS(PGR_NS, 'pgr:country');

  field.textContent = country;
  ext.appendChild(field);
}

/**
 * Keeps every `<trk>` and `<wpt>` in `doc` and answers them as the Map draws them, or throws saying what is wrong and
 * keeps nothing. An entry without a `<pgr:country>` is given the one its first point is in, since a file from any
 * other tool carries none; one in a country `COUNTRIES` lacks is refused, having no continent to group under and no
 * flag for the PGSharp backup to name it with.
 *
 * `doc` is written into, being the caller's own fresh parse of the file. Every check `gpxEntries` makes of a file under
 * `data/` is made here too, so an import the Map accepts is one the PGSharp backup can build from.
 */
export async function importGpx(doc: Document): Promise<{ routes: Route[]; waypoints: Waypoint[] }> {
  if (doc.documentElement.localName !== 'gpx') {
    throw new Error('is not a GPX file');
  }

  const tracks = [...eachTrack(doc)].map(({ trk }) => trk);
  const waypoints = [...doc.getElementsByTagName('wpt')];

  for (const el of [...tracks, ...waypoints]) {
    const named = extText(el, 'country');
    const first = el.localName === 'wpt' ? el : el.getElementsByTagName('trkpt')[0];

    if (named !== null) {
      if (!Object.hasOwn(COUNTRIES, named)) {
        throw new Error(`<${el.localName}> is in ${named}, which the Map does not list yet`);
      }

      continue;
    }

    if (first !== undefined) {
      setCountry(el, await countryAt(el, entryCoords(first).coords));
    }
  }

  const read = gpxEntries(doc);

  const records = new Map<string, string>();

  for (const [kind, els] of [
    ['routes', tracks],
    ['waypoints', waypoints],
  ] as const) {
    for (const el of els) {
      const key = keyOf(kind, entryName(el));

      // Two under one name would be one record, so the Map would list a row that a reload loses.
      if (records.has(key)) {
        throw new Error(`has two <${el.localName}> named “${entryName(el)}”`);
      }

      records.set(key, entryGpx(el));
    }
  }

  // Every record is put before the one request `inStore` waits on is made, and all of them commit together or none do.
  await inStore(DATABASE, STORE, 'readwrite', (store) => {
    for (const [key, text] of records) {
      store.put(text, key);
    }

    return store.count();
  });

  return read;
}

/** Forgets one imported entry. */
export async function deleteImported(kind: Kind, fullName: string): Promise<void> {
  await inStore(DATABASE, STORE, 'readwrite', (store) => store.delete(keyOf(kind, fullName)));
}
