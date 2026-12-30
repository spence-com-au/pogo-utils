/**
 * The `Phone` the battle loop in `src/tools/battle/run.mts` plays through, over WebUSB, built by the same `phoneOf` as
 * `scripts/battle.mts` builds one over the `adb` binary: screenshots and typing through a `Device`, taps, swipes and
 * holds through the uhid touchscreen made on one shell held open, and frames from `Screen` over `screenrecord`, decoded
 * by WebCodecs.
 */

import type { Phone as Connection } from '../core/browser/webusb.js';
import { type Size } from '../tools/battle/layout.mts';
import { phoneOf, type Phone } from '../tools/battle/phone.mts';
import { streamSize } from '../tools/battle/record-command.mts';
import { Screen, type Feed } from '../tools/battle/screen.mts';
import { Device } from '../core/adb.mts';
import { heldShell } from '../core/browser/held-shell.js';
import { type Image } from '../core/png.mts';
import { touchscreen } from '../core/touchscreen.mts';
import { feed } from './feed.js';

/**
 * The phone `connection` reaches, as the battle loop plays through it, once its screen has sent a frame. `close` stops
 * the recording and the shell, the touchscreen going with the shell, and leaves the connection to whoever opened it.
 *
 * `failed` settles with why the phone stopped answering, where it did before `close`: its screen's recording failing or
 * its shell ending. The loop would hear of either from its next frame or touch, but a Worker that is asked for nothing
 * meanwhile would hold the phone until it was. `last` is the latest frame as `frame` answers it, and goes on answering
 * once the recording has failed.
 *
 * Its screen is watched through `watch`: WebCodecs' `feed`, or in a test one decoding with `ffmpeg`, Node having none.
 */
export async function battlePhone(
  connection: Pick<Connection, 'transport' | 'spawn'>,
  watch: (connection: Pick<Connection, 'spawn'>, size: Size) => Feed = feed,
): Promise<Phone & { close(): void; failed: Promise<Error>; last(): Image | undefined }> {
  // Shell commands through the shell held open, as `pnpm battle` sends them, and the screenshot a process of its own.
  // The touchscreen's taps and swipes, dozens a second, are only counted in the phone log; the rest are each logged.
  const held = await heldShell(connection);
  const device = new Device({ ...connection.transport, shell: held.shell });
  let screen: Screen | undefined;
  let closed = false;

  const close = () => {
    closed = true;
    screen?.close();
    held.close();
  };

  const shellEnded = held.ended.then((why) =>
    closed
      ? new Promise<never>(() => {})
      : new Error(`the phone's shell ended${why ? `: ${why}` : ''}; is the phone still connected?`),
  );

  try {
    // A screenshot for the screen's size, which the stream takes its shape from.
    const size = streamSize(await device.screenshot());
    const shown = new Screen(() => watch(connection, size));
    screen = shown;
    const touch = await touchscreen({ ...connection.transport, shell: held.unlogged });
    await shown.first();

    return {
      ...phoneOf(shown, device, touch),
      close,
      failed: Promise.race([shown.failed, shellEnded]),
      last: () => shown.last?.image,
    };
  } catch (error) {
    close();
    throw error;
  }
}
