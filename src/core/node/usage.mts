/**
 * The synopsis a command prints for `help`, read out of its own header comment so the two cannot drift apart, and how
 * it refuses what it was given beside that synopsis.
 */

import { readFileSync } from 'node:fs';

/**
 * The block from `Usage` to the end of the header comment of the module at `url`, with each line's ` * ` dropped. Pass
 * the command's own `import.meta.url`. Empty rather than `undefined` where the header no longer matches.
 */
export function usageOf(url: string): string {
  return (
    readFileSync(new URL(url), 'utf8')
      .match(/Usage[^]*?(?=\n \*\/)/)?.[0]
      .replace(/^ \* ?/gm, '') ?? ''
  );
}

/**
 * Ends a command that cannot take what it was given, with its `usage` and then the `reason`. In that order because the
 * usage of most is longer than a terminal is tall, and the last line is the one left on the screen.
 */
export function refuse(usage: string, reason: string): never {
  console.error(`${usage}\n\n${reason}`);
  process.exit(1);
}

/**
 * Refuses a `--serial` given blank, as `--serial "$PIXEL"` is with the variable unset. `adb` takes a blank one as none
 * given, and so would reach whichever phone is attached.
 */
export function refuseBlankSerial(usage: string, serial: string | undefined): void {
  if (serial?.trim() === '') {
    refuse(usage, '--serial is blank; pass a serial `adb devices` lists, or leave the flag out');
  }
}
