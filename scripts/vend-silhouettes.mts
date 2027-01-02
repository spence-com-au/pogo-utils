/**
 * Writes `data/silhouettes.json`, every form's outline that `pnpm battle` reads a party card against, for a page to
 * fetch once rather than fetching every form icon to outline them itself. The forms are the vended game master's, which
 * is the one a page reads, and `silhouettes.test.mts` fails where the two have drifted apart, so
 * `vend-game-master.mts` runs this when its forms' icons move.
 *
 * Vended rather than built, for the reason `build-ics.mts` gives: the build touches nothing on the network, and this
 * would be a download per form icon on every deploy and on every pull request's `lint:types`.
 *
 * The icons are kept in `FORM_ICONS`, where `pnpm battle` keeps its own, and a copy is read only where its bytes are
 * the blob `pogo_assets` lists for it now, not for the week `cachedAs` would trust it. So the output is a function of
 * upstream as it is now, as the game master's is, and `git diff` after a run says whether any outline has moved.
 *
 * Usage, from the repository root:
 *
 *   pnpm vend:silhouettes
 *     Download every form icon that is new or has changed since the copy in `.cache/`, and write the outlines of them
 *     all to `data/silhouettes.json`.
 *
 * `--help` or `-h` prints this.
 */

import { GAME_MASTER, SILHOUETTES } from '../src/generated.ts';
import { blobOf } from '../src/core/node/backgrounds.mts';
import { cachedAs, FORM_ICONS, iconBlobs } from '../src/core/node/download.mts';
import { flagsOf, reportFailure } from '../src/core/node/flags.mts';
import type { Download } from '../src/core/fetch-ok.mts';
import type { GameData } from '../src/core/game-master.mts';
import { encodeSilhouettes, formIcons, silhouettesFor } from '../src/core/silhouettes.mts';
import { said } from '../src/errors.ts';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import prettier from 'prettier';

flagsOf(import.meta.url);
reportFailure();

const data = JSON.parse(readFileSync(GAME_MASTER, 'utf8')) as GameData;
const names = [...formIcons(data).keys()];
const wanted = names.length;

// Without the listing nothing says which copies are current, so none is read: every icon goes into an empty directory.
const blobs = await iconBlobs().catch((error: unknown) => {
  console.error(`  ${said(error)}; downloading every form icon`);

  return null;
});

const dir = blobs ? FORM_ICONS : mkdtempSync(join(tmpdir(), 'silhouettes-'));
let icons;

// Refused where it is not the blob listed, as `vendPictures` refuses a picture: GitHub's raw files can trail a push for
// a few minutes, and the bytes from before it would be vended, and kept for `pnpm battle`, as the icon is now.
const download: Download = (file, url, decode) =>
  cachedAs(dir, file, url, (bytes) => {
    const got = blobOf(bytes);

    if (blobs && got !== blobs.get(file)) {
      throw new Error(`its bytes are blob ${got}, where the listing names ${blobs.get(file) ?? 'none'}`);
    }

    return decode(bytes);
  });

// A copy that is still upstream's has its week in `cachedAs` begun again, and any other is dropped, so that `cachedAs`
// neither downloads the first nor falls back on the second.
if (blobs) {
  const now = new Date();

  for (const name of names) {
    const path = join(dir, name);

    if (!existsSync(path)) {
      continue;
    }

    if (blobOf(readFileSync(path)) === blobs.get(name)) {
      utimesSync(path, now, now);
    } else {
      rmSync(path);
    }
  }
}

/*
 * `silhouettesFor` leaves out an icon it could not have, and a form left out here is one a page can never match. A few
 * of the downloads time out on most cold runs — 1 to 5 in each of four, a different few each time, each `ETIMEDOUT` and
 * each there when asked again — so a second pass over the same directory fetches only those, and anything still
 * missing after it is refused.
 */
try {
  icons = await silhouettesFor(data, download);

  if (icons.size < wanted) {
    console.error(`${wanted - icons.size} of ${wanted} form icons could not be had; asking for them again`);
    icons = await silhouettesFor(data, download);
  }
} finally {
  if (!blobs) {
    rmSync(dir, { recursive: true });
  }
}

if (icons.size < wanted) {
  throw new Error(`only ${icons.size} of ${wanted} form icons could be had, so nothing is written`);
}

// Through Prettier, as `vend-game-master.mts` writes its own, which puts each form's entry on lines of its own.
const options = await prettier.resolveConfig(SILHOUETTES);
const text = await prettier.format(JSON.stringify(encodeSilhouettes(icons)), { ...options, filepath: SILHOUETTES });

writeFileSync(SILHOUETTES, text);

console.error(`${SILHOUETTES}: ${icons.size} silhouettes in ${Math.round(Buffer.byteLength(text) / 1024)} KB`);
