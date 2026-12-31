/**
 * What the battle loop in `run.mts` drives the phone through rather than `adb`, so that a test can stand a scripted
 * phone in for a real one and a page one over WebUSB. And `phoneOf`, the one way `scripts/battle.mts` and the page's
 * `src/battle/phone.ts` build it out of what reaches the phone. On its own since the loop is handed a phone and never
 * builds one, so `phoneOf` is tested without it.
 */

import { replaceSearch, type Device } from '../../core/adb.mts';
import type { Point } from '../../core/layout.mts';
import { type Image } from '../../core/png.mts';
import { type Touchscreen } from '../../core/touchscreen.mts';
import { type Screen } from './screen.mts';

export interface Phone {
  /** The latest frame of the stream, or `undefined` before the first. */
  frame(): Image | undefined;
  screenshot(): Promise<Image>;
  tap(at: Point): Promise<void>;
  swipe(from: Point, to: Point, ms: number): Promise<void>;

  /** A screenshot of what shows while `at` is held, taken mid-hold, the hold let go after. */
  hold(at: Point): Promise<Image>;

  /** `text` typed into whatever has focus, in place of whatever it held, and Enter pressed. */
  search(text: string): Promise<void>;

  /** The views on the screen as `uiautomator dump` writes them, which PGSharp's overlay is found among. */
  views(): Promise<string>;
}

/**
 * How far into a hold of a Pokémon on the selection screen its panel is screenshot, in milliseconds. The panel goes as
 * the hold is let go, so the hold lasts until the screenshot is done, however long that takes: screenshots 1.8s into a
 * hold showed it on a Pixel 8 Pro.
 */
const PANEL_MS = 1_500;

/**
 * The phone as the loop plays through it: frames off `screen`, screenshots and typing through `device`, and touches
 * through `touch`. A hold screenshots what it shows as it goes on, a screenshot being a process of its own beside the
 * shell the touchscreen is held on, and waits out its panel through `sleep`.
 */
export function phoneOf(
  screen: Screen,
  device: Device,
  touch: Touchscreen,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Phone {
  return {
    frame: () => screen.latest()?.image,
    screenshot: () => device.screenshot(),
    tap: (point) => touch.tap(point),
    swipe: (from, to, ms) => touch.swipe(from, to, ms),
    hold: async (point) => {
      await touch.down(point);

      try {
        await sleep(PANEL_MS);

        return await device.screenshot();
      } finally {
        await touch.up(point);
      }
    },
    search: (text) => replaceSearch(device, text),
    views: () => device.views(),
  };
}
