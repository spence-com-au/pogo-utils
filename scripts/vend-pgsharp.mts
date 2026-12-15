/**
 * Writes the current PGSharp release into `data/pgsharp-release.json`, read off where PGSharp's download link
 * redirects. The Integrations page reads that committed copy to name the version on its download button.
 *
 * Follows the redirects by hand rather than letting `fetch` do it, so the run stops at the APK's URL and never
 * downloads the APK — `api.pgsharp.com/download` goes by way of `www.pgsharp.com/download64` to `dl.pgsharp.com`.
 *
 * The clock is read only for a release not seen before, so an unchanged file after a run still means PGSharp has not
 * released.
 */

import { redirectOf } from '../src/core/fetch-ok.mts';
import { writeRelease } from '../src/core/node/vended-release.mts';
import { DOWNLOAD_URL, releaseFromApk, VENDED_RELEASE } from '../src/pgsharp/release.ts';

let url = DOWNLOAD_URL;

for (let hops = 0; !new URL(url).pathname.endsWith('.apk'); hops++) {
  if (hops === 5) {
    throw new Error(`${DOWNLOAD_URL}: no APK after ${hops} redirects`);
  }

  url = await redirectOf(url);
}

writeRelease(VENDED_RELEASE, releaseFromApk(url), 'PGSharp');
