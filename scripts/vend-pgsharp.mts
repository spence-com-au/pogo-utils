/**
 * Writes the current PGSharp release into `data/pgsharp-release.json`, read off where PGSharp's download link
 * redirects. The Integrations page reads that committed copy to name the version on its download button.
 *
 * Follows the redirects by hand rather than letting `fetch` do it, so the run stops at the APK's URL and never
 * downloads the APK — `api.pgsharp.com/download` goes by way of `www.pgsharp.com/download64` to `dl.pgsharp.com`.
 *
 * The clock is read only for a release not seen before, so an unchanged file after a run still means PGSharp has not
 * released.
 *
 * Usage, from the repository root:
 *
 *   pnpm vend:releases:pgsharp
 *     Look up the current release and write it to `data/pgsharp-release.json`.
 *
 * `--help` or `-h` prints this.
 */

import { redirectOf, writeRelease } from '../src/core/node/vended-release.mts';
import { flagsOf, reportFailure } from '../src/core/node/flags.mts';
import { DOWNLOAD_URL, releaseFromApk, VENDED_RELEASE } from '../src/pgsharp/release.ts';

flagsOf(import.meta.url);
reportFailure();

let url = DOWNLOAD_URL;

for (let hops = 0; !new URL(url).pathname.endsWith('.apk'); hops++) {
  if (hops === 5) {
    throw new Error(`${DOWNLOAD_URL}: no APK after ${hops} redirects`);
  }

  url = await redirectOf(url);
}

writeRelease(VENDED_RELEASE, releaseFromApk(url), 'PGSharp');
