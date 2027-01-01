/**
 * Writes `data/silhouettes.json`, every form's outline that `pnpm battle` reads a party card against, for a page to
 * fetch once rather than fetching every form icon to outline them itself. The forms are the vended game master's, which
 * is the one a page reads, and `silhouettes.test.mts` fails where the two have drifted apart, so
 * `vend-game-master.mts` runs this when its forms' icons move.
 *
 * Vended rather than built, for the reason `build-ics.mts` gives: the build touches nothing on the network, and this
 * would be a download per form icon on every deploy and on every pull request's `lint:types`. As with the game master,
 * the icons go into an empty directory rather than `CACHE`, so the output is a function of upstream as it is now and
 * `git diff` after a run says whether any outline has moved.
 *
 * Usage, from the repository root:
 *
 *   pnpm vend:silhouettes
 *     Download every form icon and write their outlines to `data/silhouettes.json`.
 *
 * `--help` or `-h` prints this.
 */

import { GAME_MASTER, SILHOUETTES } from '../src/generated.ts';
import { cachedAs } from '../src/core/node/download.mts';
import { flagsOf, reportFailure } from '../src/core/node/flags.mts';
import type { Download } from '../src/core/fetch-ok.mts';
import type { GameData } from '../src/core/game-master.mts';
import { encodeSilhouettes, formIcons, silhouettesFor } from '../src/core/silhouettes.mts';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import prettier from 'prettier';

flagsOf(import.meta.url);
reportFailure();

const data = JSON.parse(readFileSync(GAME_MASTER, 'utf8')) as GameData;
const wanted = formIcons(data).size;
const dir = mkdtempSync(join(tmpdir(), 'silhouettes-'));
const download: Download = (file, url, decode) => cachedAs(dir, file, url, decode);
let icons;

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
  rmSync(dir, { recursive: true });
}

if (icons.size < wanted) {
  throw new Error(`only ${icons.size} of ${wanted} form icons could be had, so nothing is written`);
}

// Through Prettier, as `vend-game-master.mts` writes its own, which puts each form's entry on lines of its own.
const options = await prettier.resolveConfig(SILHOUETTES);
const text = await prettier.format(JSON.stringify(encodeSilhouettes(icons)), { ...options, filepath: SILHOUETTES });

writeFileSync(SILHOUETTES, text);

console.error(`${SILHOUETTES}: ${icons.size} silhouettes in ${Math.round(Buffer.byteLength(text) / 1024)} KB`);
