/**
 * Fails where alexelgt's bot has stopped dumping the game master. `vend-game-master.mts` cannot tell that from a game
 * that has not changed: it downloads the same old dump, finds nothing new in it and passes, for as long as that lasts.
 *
 * A script of its own rather than a check in the vend, so that `vend.yaml` runs it once the vend's work is committed: a
 * stale dump then fails the job without holding back the names and pictures, which come from elsewhere.
 *
 * Read off when the bot last pushed rather than off the game's own version, which stands still for as long as the game
 * does.
 *
 * Usage, from the repository root:
 *
 *   pnpm check:game-master
 *     Say when the game master was last dumped, and fail where that is over ten days ago.
 *
 * `--help` or `-h` prints this.
 */

import { gameMasterVersion } from '../src/core/node/download.mts';
import { flagsOf, reportFailure } from '../src/core/node/flags.mts';

flagsOf(import.meta.url);
reportFailure();

/** The bot's longest gap was 6 days over the 120 dumps from 2026-06-12 to 2026-12-29, half of them within 1.1. */
const STALE_DAYS = 10;

const { batchId, uploadTime } = await gameMasterVersion();
const dumped = new Date(Number(uploadTime));

if (Date.now() - dumped.getTime() > STALE_DAYS * 24 * 60 * 60 * 1000) {
  throw new Error(
    `The game master was last dumped at ${dumped.toISOString()}, over ${STALE_DAYS} days ago, so the vended one may ` +
      'be behind the game. See whether https://github.com/alexelgt/game_masters is still updated.',
  );
}

console.log(`The game master was last dumped at ${dumped.toISOString()}, as batch ${batchId}`);
