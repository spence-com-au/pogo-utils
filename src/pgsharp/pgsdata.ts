/**
 * The HLXBKUP backup a build amounts to: the favourite lists and the nearby-feed filter list composed into the JSON
 * payload PGSharp imports, gzipped and sealed with AES-GCM under the password the caller passes in, in the
 * password-flagged HLXBKUP envelope `hlxbkup.mts` writes.
 *
 * A password is mandatory because the app refuses the plain envelope on import as "Wrong File Format" — the two
 * flavours it writes itself are a password-protected v2 (`02 01`) and a device-keyed v3 (`03 02`), and the v2
 * importer only takes the first of those. It also refuses an empty one at the prompt, so the panel hands
 * `DEFAULT_BACKUP_PASSWORD` in rather than offering the reader a field that would only ever hold the same value, and
 * prints the string in the paragraph above the button for the reader to type back into PGSharp on import. It is
 * advertised rather than secret, since the backup is theirs to download.
 *
 * `personal` must carry `owner` and `feedOptions` alongside `sections` or the importer still refuses with "Wrong File
 * Format" after accepting the password — a stricter check than the older reverse-engineered format had, pinned by a
 * binary search on device with backups built from a real PGSharp export. See `buildBackup` below for what each field
 * is set to and why those values.
 *
 * `favourites.ts` and `filters.ts` say what each list holds and `hlxbkup.mts` says how a payload becomes bytes; this
 * is the one place that joins them, and the join is where the contract lives. Which section gets which items, what
 * the top-level fields are set to, and what order anything lands in are all decisions neither of those modules can
 * make — and each of them is a backup PGSharp reads wrongly rather than refuses, so none of them surfaces as an error.
 *
 * Here rather than in the page's click handler, which is reachable only by opening the page: both halves could sit
 * fully tested while nothing checked that they were wired together the right way round.
 */

import { dated } from '../backup.js';
import { encrypt, sectionHash } from '../core/hlxbkup.mts';
import { applyTimezones, byName, dedupeByName, pointItems, routeItems, type Point, type Route } from './favourites.js';
import { feedFilters, feedItems } from './filters.js';
import type { Choices } from './own-filters.js';
import type { Marks } from '../pokedex/marks.js';
import type { Types } from '../pokedex/types.js';

export { DEFAULT_BACKUP_PASSWORD } from './password.js';

/**
 * The two lists as `gpxFavourites` builds them, before any duplicate has been dropped, ordered or timezoned, and how
 * many entries it left out — those the reader hid on the Map page, plus those added for an event the reader has
 * dismissed on the Events page.
 */
export interface RepoFavourites {
  points: Point[];
  routes: Route[];
  hidden: number;
}

/**
 * What a build amounts to: the bytes to hand over, how many of each kind survived, and the caveats worth saying out
 * loud. `notes` is a list rather than a sentence so that `backupSummary` is what decides how they read — and so a test
 * can ask which caveats fired rather than matching prose.
 */
export interface Backup {
  bytes: Uint8Array<ArrayBuffer>;
  points: number;
  routes: number;
  pokemon: number;
  notes: string[];
}

/**
 * The version each section carries. Read from a real backup: both `points` and `routes` were version 1, which is what
 * the app's import checks. Written as a constant rather than taken from the caller so a reader cannot pass a version
 * the app refuses.
 */
const SECTION_VERSION = 1;

/** `1 route` or `2 routes`, for a noun that takes an `s`. */
const counted = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/**
 * Synthesize a partial HLXBKUP from scratch, carrying the favourite and the nearby-feed-filter sections. Nothing is
 * read from an existing backup, so importing this leaves the rest of the profile as PGSharp had it, apart from the
 * feed menu's two quick slots the payload below has to carry and the three sections that go in.
 *
 * Three of the steps are ordered. `pointItems` has to run after `applyTimezones`, the `tz` the one writes being a
 * field the other emits — reversed, every favourite lands in PGSharp without a timezone, which it accepts in silence.
 * The dedupe looks as though it had to precede the sort, keeping the *first* of a repeated name, but `byName` answers
 * 0 for two identical names and `Array#sort` has been stable since ES2019. `section` builds the body and hashes it
 * from the same object, so the `sha256` cannot drift from what it names.
 */
export async function buildBackup(
  repo: RepoFavourites,
  marks: Marks,
  choices: Choices,
  types: Types,
  password: string,
): Promise<Backup> {
  const notes: string[] = [];
  const filters = feedItems(feedFilters(marks, choices, types));

  if (repo.hidden) {
    notes.push(`${repo.hidden} hidden or dismissed left out`);
  }

  const p = dedupeByName(repo.points);
  const r = dedupeByName(repo.routes);
  const points = p.out;
  const routes = r.out;

  if (p.dropped) {
    notes.push(`${counted(p.dropped, 'duplicate waypoint name')} skipped`);
  }

  if (r.dropped) {
    notes.push(`${counted(r.dropped, 'duplicate route name')} skipped`);
  }

  points.sort(byName);
  routes.sort(byName);

  const noTz = applyTimezones(points);

  if (noTz) {
    notes.push(`${counted(noTz, 'waypoint')} without a timezone`);
  }

  /**
   * One object a section's `{version, count, items}` is pulled from, because the same three fields have to be the
   * ones hashed: a drift between the written section and the hash would land as a backup PGSharp refuses on import,
   * and nothing at the type level ties a separate hash to the section it names.
   */
  const section = async <T>(items: readonly T[]) => {
    const body = { version: SECTION_VERSION, count: items.length, items };

    return { ...body, sha256: await sectionHash(body) };
  };

  const payload = {
    scope: 'gameplay_and_app',
    createdAt: Date.now(),
    data: {},
    personal: {
      // The current app refuses a `personal` without `owner` and `feedOptions` as "Wrong File Format" — pinned by a
      // binary search of its import, having the user try backups that peeled each field off a real export. `owner` is
      // "application" to say the backup was built by one, which it was; `feedOptions` are the feed-menu quick slots
      // the importer stores on the reader's profile — `4` and `8` are what a real export carries, and PGSharp accepts
      // nothing else tried. The three other sections a full export has (`raid`, `quest`, `pokestop`) and the 47-entry
      // `data` dictionary are not needed on import, so this stays a partial backup that leaves the rest of the
      // reader's PGSharp profile alone, as the panel promises — only their feed-menu quick slots and the nearby-feed
      // filter list change.
      version: 1,
      owner: 'application',
      sections: {
        points: await section(pointItems(points)),
        routes: await section(routeItems(routes)),
        pokemon: await section(filters),
      },
      feedOptions: { quick1: 4, quick2: 8 },
    },
  };

  const bytes = await encrypt(new TextEncoder().encode(JSON.stringify(payload)), password);

  return { bytes, points: points.length, routes: routes.length, pokemon: filters.length, notes };
}

/**
 * What a build downloads as, so a reader with several can tell which is the newest. The date has no hyphens, as in the
 * names PGSharp gives its own, such as `PGSBackup-20261203-002355.dat`.
 */
export const backupFileName = (when: Date) => `PGSBackup-${dated(when).replaceAll('-', '')}.dat`;

/**
 * The line the page shows once a build has been handed over: how many of each kind the file holds, with any caveats
 * bracketed after them. The brackets are omitted when there are no caveats, so a clean build does not trail an empty
 * `()`. Here rather than in the page so a test can pin the exact output.
 */
export function backupSummary({ points, routes, pokemon, notes }: Omit<Backup, 'bytes'>) {
  const detail = notes.length ? ` (${notes.join('; ')})` : '';

  const counts = `${counted(points, 'waypoint')}, ${counted(routes, 'route')} and ${counted(pokemon, 'feed filter')}`;

  return `Downloaded ${counts}${detail}.`;
}
