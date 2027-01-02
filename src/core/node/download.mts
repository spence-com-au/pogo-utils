/**
 * The game master, the string table and the icon listing, downloaded and cached on disk, which is the half of
 * `../game-master.mts` only `pnpm battle` and the build scripts have: a browser has no disk to keep a week's copy on,
 * and the pages read the vended `data/game-master.json` the build publishes rather than the 23 MB it is made from. What
 * the downloads say is read elsewhere, the templates by `templates.mts` and the protocol's typings by `protocol.mts`,
 * and `loadGameData` wires the two together.
 *
 * Every download is cached for a week, the game master being 19 MB.
 */

import { messageOf, said } from '../../errors.ts';
import { BACKGROUND_DIR, ICON_DIR, listingUrl, POGO_ASSETS } from '../../pokemon/pogo-assets.ts';
import { fetchJson, fetchOk, httpStatus } from '../fetch-ok.mts';
import type { GameData } from '../game-master.mts';
import {
  backgroundEffectsOf,
  backgroundImagesOf,
  backgroundNamesOf,
  backgroundsOf,
  costumesOf,
  fromProtocol,
  profileBackgroundsOf,
} from './protocol.mts';
import {
  adventureMovesOf,
  battleOnlyOf,
  combatMovesOf,
  costumeFormsOf,
  costumeIconsOf,
  cpmOf,
  effectivenessOf,
  femaleIconsOf,
  formsOf,
  gendersOf,
  gigantamaxIconsOf,
  grantedMovesOf,
  megaMovesOf,
  movesOf,
  powerUpsOf,
  sizeBandsOf,
  speciesIconsOf,
  speciesNamesOf,
  stringsOf,
  typeNamer,
  type Template,
} from './templates.mts';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * The game master as alexelgt's bot dumps it from the game, about once a day: the array of `{ templateId, data }` the
 * templates below are read from, current within a day or so of each season's rebalance of moves. How current matters
 * to `pnpm battle`, which judges every shield and throw by the power, energy and move pools in it.
 */
const GAME_MASTER = 'https://raw.githubusercontent.com/alexelgt/game_masters/master/GAME_MASTER.json';

/** What the bot writes beside its dump to say which game master it is, the dump itself holding no version. */
const VERSION = new URL('timestamp.json', GAME_MASTER).href;

/** Which game master the dump is, each a time in milliseconds since 1970 as the string the bot writes it as. */
export interface GameMasterVersion {
  /**
   * The game's own version: the `batch_id` its servers send the game master with. Two dumps can share one and still
   * differ, as those of 2026-12-26 and 2026-12-29 did.
   */
  batchId: string;

  /** When the bot pushed the dump, which with `batchId` tells any two dumps apart. */
  uploadTime: string;
}

/**
 * The version of the game master as last dumped. Throws where either half is not a time, so that a field renamed
 * upstream fails its reader rather than being read as no version at all.
 */
export async function gameMasterVersion(): Promise<GameMasterVersion> {
  const { batchId, uploadTime } = (await fetchJson(VERSION)) as Record<string, unknown>;
  const isTime = (value: unknown): value is string => typeof value === 'string' && /^\d{13}$/.test(value);

  if (!isTime(batchId) || !isTime(uploadTime)) {
    throw new Error(`${VERSION}: no \`batchId\` and \`uploadTime\` in milliseconds`);
  }

  return { batchId, uploadTime };
}

/** Whose repository an address on `raw.githubusercontent.com` is in, for the name of the file it is cached as. */
const ownerOf = (url: string) => new URL(url).pathname.split('/')[1]?.toLowerCase();

/** The name the listing of a directory of `pogo_assets` is cached under. */
const listingCache = (kind: string, dir: string) =>
  `${kind}-${ownerOf(POGO_ASSETS)}-${dir.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}.json`;

/** What GitHub lists a directory of `pogo_assets` as holding. */
interface Listing {
  tree?: { path: string; type: string; sha: string }[];
  truncated?: boolean;
}

/**
 * The listing in `bytes`, refused rather than read where it is truncated, which is the stale directory's failure by
 * another route: every name it carries resolves, and the ones it dropped go unread with nothing to say so. Headroom
 * under the tree endpoint's 7 MB limit is not a guard.
 */
function listingIn(bytes: Buffer): Listing {
  const listing = JSON.parse(String(bytes)) as Listing;

  if (listing.truncated) {
    throw new Error('the listing is truncated, so it names only some of the files');
  }

  return listing;
}

/** Each file `listing` names, against the blob git holds it as. */
const blobsIn = ({ tree = [] }: Listing): ReadonlyMap<string, string> =>
  new Map(tree.filter((entry) => entry.type === 'blob').map((entry) => [entry.path, entry.sha]));

/** The English string table, from `pogo_assets`, there being none beside alexelgt's game master. */
const STRINGS = `${POGO_ASSETS}Texts/Latest%20APK/JSON/i18n_english.json`;

/** What `pogo_assets` holds under `ICON_DIR`, the only thing that says whether a form has artwork at all. */
const ICON_INDEX = listingUrl(ICON_DIR);

/**
 * Where that listing is cached, derived from `ICON_DIR` and `POGO_ASSETS` rather than written down beside them.
 * `cachedAs` keys on the file name and a week's grace alone, so a fixed name across a change of directory or repository
 * answers the new URL with the old one's listing until the week is out.
 *
 * Exported for `seedCache` in `test-cache.mts`, which seeds a cache to keep the tests off the network: a name
 * transcribed there would seed a file the reader no longer asks for, and the test would pass on a download it meant to
 * have prevented.
 */
export const ICON_CACHE = listingCache('icons', ICON_DIR);

/**
 * What `pogo_assets` holds under `BACKGROUND_DIR`, which spells each picture's name as its file is. The game master
 * writes `lc_citysafari2025_amsterdam` for the file `lc_CitySafari2025_amsterdam.png`, nine pictures differing so on
 * 2026-12-13, and a raw file's URL is case-sensitive.
 */
const BACKGROUND_INDEX = listingUrl(BACKGROUND_DIR);

/** Where that listing is cached, derived from `BACKGROUND_DIR` and exported for `seedCache` as `ICON_CACHE` is. */
export const BACKGROUND_CACHE = listingCache('pictures', BACKGROUND_DIR);

/**
 * Each file the listing of `BACKGROUND_DIR` cached under `dir` names, against the blob git holds it as, for
 * `vend-game-master.mts` to keep the site's copies of the pictures in step with. Null where the listing was never
 * cached, and so never read, which the vend refuses: `cachedAs` keeps it only once it has read the whole of it.
 */
export function backgroundBlobs(dir: string): ReadonlyMap<string, string> | null {
  const path = join(dir, BACKGROUND_CACHE);

  if (!existsSync(path)) {
    return null;
  }

  return blobsIn(listingIn(readFileSync(path)));
}

/**
 * Each form icon `pogo_assets` holds as of now, against the blob git holds it as, for `vend-silhouettes.mts` to tell
 * which of its copies are still upstream's. Downloaded every time, since a listing out of a cache could only say what
 * was upstream's when it was kept.
 */
export async function iconBlobs(): Promise<ReadonlyMap<string, string>> {
  try {
    return blobsIn(listingIn(await download(ICON_INDEX)));
  } catch (error) {
    throw new Error(`${ICON_INDEX}: ${messageOf(error)}`, { cause: error });
  }
}

/**
 * Where the game master is cached, named for whose dump it is and derived from `GAME_MASTER` for the reason
 * `ICON_CACHE` is: a fixed name across a change of source answers the new one with the old one's copy until the week
 * is out. Exported for `seedCache`, which seeds it.
 */
export const GAME_MASTER_CACHE = `game-master-${ownerOf(GAME_MASTER)}.json`;

/** Where the string table is cached, exported for `seedCache` as `ICON_CACHE` is. */
export const STRINGS_CACHE = `english-${ownerOf(POGO_ASSETS)}.json`;

const WEEK = 7 * 24 * 60 * 60 * 1000;

/**
 * Where the downloads are kept between runs, under the working directory and resolved against it once, as the module
 * loads. Absolute because a relative one spins a core forever once the working directory is deleted: `cachedAs`'s
 * recursive `mkdirSync` retries a relative path's `ENOENT` without end on Node 24, which Node fixed in 26.11.0 and has
 * not backported ([nodejs/node#66268](https://github.com/nodejs/node/issues/66268)). Resolved here, a directory already
 * gone throws `ENOENT` from `process.cwd()` before anything starts, and one deleted later is made again.
 */
export const CACHE = resolve('.cache/inventory');

/** Where the form icons are kept, for `pnpm battle` and `pnpm vend:silhouettes` to share the one copy of each. */
export const FORM_ICONS = join(CACHE, 'icons');

/**
 * The files one directory of `pogo_assets` holds, cached as `file`, or none where it cannot be read, `without` saying
 * what that costs. An improvement rather than a prerequisite for both of its callers, so failing to read one costs a
 * run nothing more than that.
 */
async function listingOf(dir: string, file: string, url: string, without: string): Promise<ReadonlySet<string>> {
  try {
    // `listingIn` as the decode, so that `cachedAs` never keeps a listing it refuses, which would answer for the week.
    const listing = await cachedAs(dir, file, url, listingIn);

    return new Set((listing.tree ?? []).map((entry) => entry.path));
  } catch (error) {
    console.error(`  ${said(error)}; ${without}`);

    return new Set();
  }
}

/**
 * The artwork's listing, which makes a form's artwork addressable without probing for it: fetching the files that exist
 * beats probing every candidate name, and it is what lets a family short of one icon be reported once ahead of the
 * download rather than discovered as a 404 per form on every run.
 */
const iconIndex = (dir: string) => listingOf(dir, ICON_CACHE, ICON_INDEX, 'no form is narrowed by its artwork');

export async function loadGameData(cacheDir: string): Promise<GameData> {
  const templates = (await cachedJson(cacheDir, GAME_MASTER_CACHE, GAME_MASTER)) as Template[];
  const index = await iconIndex(cacheDir);
  const pictures = await listingOf(
    cacheDir,
    BACKGROUND_CACHE,
    BACKGROUND_INDEX,
    "no background picture's name is spelt as its file is",
  );
  const flat = ((await cachedJson(cacheDir, STRINGS_CACHE, STRINGS)) as { data: string[] }).data;
  const strings = stringsOf(flat);
  const typeName = typeNamer(strings);
  const { moves, byId, moveNumbers, moveTypes, animations } = movesOf(templates, strings, typeName);
  const combat = combatMovesOf(templates, strings, typeName);
  const megaMoves = megaMovesOf(templates, animations, moves, combat, typeName);
  const { forms, megas } = formsOf(templates, {
    index,
    strings,
    typeName,
    costumes: costumeFormsOf(templates),
    byId,
    megaMoves,
    granted: grantedMovesOf(templates),
    heights: sizeBandsOf(templates),
    genders: gendersOf(templates),
    battleOnly: battleOnlyOf(templates),
    speciesName: speciesNamesOf(templates, strings),
  });
  const speciesIcons = speciesIconsOf(forms, index);
  const costumed = costumeIconsOf(forms, index);
  const gigantamaxIcons = gigantamaxIconsOf(index);
  const femaleIcons = femaleIconsOf(index);
  const cpm = cpmOf(templates);
  const powerUps = powerUpsOf(templates);

  const protocol = fromProtocol((typings) => ({
    costumes: costumesOf(typings),
    backgrounds: backgroundsOf(typings, templates),
    backgroundNames: backgroundNamesOf(typings),
    backgroundImages: backgroundImagesOf(typings, templates, pictures),
    backgroundEffects: backgroundEffectsOf(typings, templates),
    profileBackgrounds: profileBackgroundsOf(typings, templates),
  }));

  return {
    forms: forms.sort((a, b) => a.dex - b.dex),
    costumeIcons: costumed.sort((a, b) => a.dex - b.dex || a.icon.localeCompare(b.icon)),
    costumes: protocol.costumes,
    moves,
    moveNumbers,
    moveTypes,
    backgrounds: protocol.backgrounds,
    backgroundNames: protocol.backgroundNames,
    backgroundImages: protocol.backgroundImages,
    backgroundEffects: protocol.backgroundEffects,
    profileBackgrounds: protocol.profileBackgrounds,
    species: [...new Set(forms.map((f) => f.species))],
    speciesIcons,
    gigantamaxIcons,
    femaleIcons,
    types: [...new Set(forms.flatMap((f) => f.types))],
    megas: megas.sort((a, b) => a.dex - b.dex),
    cpm,
    powerUps,
    combat,
    adventure: [...adventureMovesOf(templates, moveNumbers, megaMoves)],
    effectiveness: effectivenessOf(templates, typeName),
  };
}

/**
 * `GITHUB_TOKEN` for GitHub's API, and for nowhere else: the artwork listing is the one download it answers, and with
 * no token it answers an address only 60 times an hour, which a few cold runs and anything else on the network can
 * spend.
 */
function authorised(url: string): Record<string, string> {
  const token = process.env.GITHUB_TOKEN;

  return token && new URL(url).host === 'api.github.com' ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * `fetchOk`, with the token where `authorised` has one for `url`. GitHub answers 401 to one that has expired or been
 * revoked, though the listings are public and it answers with none, so a refused token is named and left out.
 */
async function fetchAuthorised(url: string, signal: AbortSignal): Promise<Response> {
  const headers = authorised(url);
  const response = await fetch(url, { headers, signal });

  if (response.status === 401 && headers.Authorization) {
    console.error(`  ${url}: GitHub refused GITHUB_TOKEN, which may have expired; asking again without it`);

    return fetchOk(url, { signal });
  }

  if (!response.ok) {
    throw new Error(httpStatus(response));
  }

  return response;
}

/** The longest a download may go with nothing arriving, where `fetch` alone would wait five minutes. */
const QUIET = 30_000;

/**
 * What `url` holds, given up on once nothing has arrived for `QUIET`. The wait starts again with each piece rather than
 * covering the whole, as `AbortSignal.timeout` would: the game master is 19 MB, minutes on a slow line that is still
 * bringing it.
 */
async function download(url: string): Promise<Buffer> {
  const quiet = new AbortController();
  const timer = setTimeout(() => quiet.abort(new Error(`nothing arrived for ${QUIET / 1000} seconds`)), QUIET);

  try {
    const response = await fetchAuthorised(url, quiet.signal);
    const pieces: Uint8Array[] = [];

    timer.refresh();

    for await (const piece of response.body ?? []) {
      pieces.push(piece);
      timer.refresh();
    }

    return Buffer.concat(pieces);
  } finally {
    clearTimeout(timer);
  }
}

/** What `cachedAs` says of a file it has no copy of from this week. */
export interface Telling {
  downloading(url: string): void;

  /** It could not be downloaded, or what came could not be read, for `reason`, so the copy from before is read. */
  stale(url: string, reason: string): void;
}

/**
 * A line for each file on stderr, for a few large ones: a caller with many small ones says so of them together.
 *
 * The second names the URL rather than leaning on the line above it, so a `fetch failed; using the copy from before`
 * says which file went stale rather than reading as a continuation of whichever `Downloading` was last printed, which
 * with downloads running at once need not be the line before it.
 */
const LINES: Telling = {
  downloading: (url) => console.error(`Downloading ${url}`),
  stale: (url, reason) => console.error(`  ${url}: ${reason}; using the copy from before`),
};

/**
 * A download read into whatever it holds by `decode` and kept under `dir` for a week, or the copy from before where a
 * new one cannot be had. Throws where there is neither, with the URL named whichever step failed: a caller relays a
 * failure as a two-space continuation rather than a crash, and a message naming nothing says neither which of the three
 * files nor which icon went unread.
 *
 * Decoded before it takes the copy's place, because `response.ok` passes a 200 carrying an error page in place of JSON
 * or a PNG, and the copy may be the only good one there is.
 */
export async function cachedAs<T>(
  dir: string,
  file: string,
  url: string,
  decode: (bytes: Buffer) => T,
  telling = LINES,
): Promise<T> {
  const path = join(dir, file);

  // A copy that will not decode is dropped, this being the only place that knows it is no good: kept, it would be read
  // back for the rest of the week.
  const kept = () => {
    try {
      return decode(readFileSync(path));
    } catch (error) {
      rmSync(path, { force: true });

      throw new Error(`${url}: ${messageOf(error)}`, { cause: error });
    }
  };

  if (existsSync(path) && Date.now() - statSync(path).mtimeMs < WEEK) {
    return kept();
  }

  // Ungated, because the week's grace above already gates it: this line is reached only where the copy is missing or
  // out of date, so it prints on the cold or stale run and never on the warm one. That is also the run that has minutes
  // of silence to account for, and a flag cannot be added once the wait has started.
  telling.downloading(url);

  let bytes: Buffer;
  let read: T;

  try {
    // `fetch` rejects rather than answering when there is no network at all, which is the case a stale copy is most
    // wanted for, so the fallback has to cover a throw as well as a status: `fetchAuthorised` makes the status one too.
    bytes = await download(url);
    read = decode(bytes);
  } catch (error) {
    const reason = messageOf(error);

    if (existsSync(path)) {
      telling.stale(url, reason);
      return kept();
    }

    throw new Error(`${url}: ${reason}`, { cause: error });
  }

  // Written beside the copy and renamed over it, because the week's grace above trusts any file it finds: one cut short
  // by a run killed mid-write or a full disk would otherwise be read back, and fail to parse, until the week was out.
  const partial = `${path}.${process.pid}`;

  mkdirSync(dir, { recursive: true });
  writeFileSync(partial, bytes);
  renameSync(partial, path);

  return read;
}

async function cachedJson(dir: string, file: string, url: string): Promise<unknown> {
  return cachedAs(dir, file, url, (bytes) => JSON.parse(String(bytes)));
}
