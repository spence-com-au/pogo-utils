/**
 * The phone's screen taken as it settles: a screenshot of a screen that has stopped moving, which a fixed wait after a
 * tap can only guess at.
 */

import { type Device } from '../../core/adb.mts';
import { difference, type Image } from '../../core/png.mts';

/**
 * The band a screen is watched for movement in: the game's own panel, since the artwork above it holds an animated
 * Pokémon that never stops and the status bar ticks with the clock.
 */
const SETTLE_BAND = { from: 0.34, to: 0.95 };
export const SETTLE_ATTEMPTS = 4;

/**
 * How still a screen has to be to count as settled: no more than `share` of `SETTLE_BAND` changing between two
 * screenshots running, a pixel changing where a channel moves by more than `by`. A panel swiped goes 31%, then 6.2%,
 * then 0.54% and steady.
 */
const STILL = { by: 8, share: 0.02 };

/**
 * A screenshot of a screen that has stopped moving. The cost is one extra screenshot where the screen was already
 * still, and the gain is that a walk slowed down by anything — a phone thinking, an animation that ran long — waits for
 * it rather than reading through it. A screen whose backdrop moves of itself never settles, and pays for every attempt
 * instead.
 */
export async function settled(device: Device): Promise<Image> {
  let previous = await device.screenshot();

  for (let attempt = 1; attempt < SETTLE_ATTEMPTS; attempt++) {
    const image = await device.screenshot();

    if (difference(previous, image, SETTLE_BAND.from, SETTLE_BAND.to, STILL.by) < STILL.share) {
      return image;
    }

    previous = image;
  }

  return previous;
}
