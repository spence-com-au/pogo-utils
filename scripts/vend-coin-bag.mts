/**
 * Writes the current Pokémon GO Coin Bag release into `data/coin-bag-release.json`, read off where GitHub's latest
 * release link redirects. The Integrations page reads that committed copy to name the version on its download buttons.
 *
 * The redirect rather than the releases API, which allows a runner's shared address sixty unauthenticated requests an
 * hour and would want a token to be dependable. One hop, `…/releases/latest` to `…/releases/tag/r9`, followed by hand
 * so the run reads the `Location` and fetches nothing else.
 *
 * The clock is read only for a release not seen before, so an unchanged file after a run still means nothing was
 * released.
 */

import { redirectOf } from '../src/core/fetch-ok.mts';
import { writeRelease } from '../src/core/node/vended-release.mts';
import { LATEST_URL, releaseFromTagPage, VENDED_RELEASE } from '../src/coin-bag/release.ts';

writeRelease(VENDED_RELEASE, releaseFromTagPage(await redirectOf(LATEST_URL)), 'Coin Bag');
