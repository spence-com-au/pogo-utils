#!/usr/bin/env node

/**
 * Things done to an Android phone over `adb` that neither `pnpm inventory` nor `pnpm battle` does for itself.
 *
 * Usage, from the repository root, with the phone plugged in and USB debugging on:
 *
 *   pnpm phone screen-off [OPTIONS]
 *     Turn the phone's panel off beneath Android, to spare an OLED a long battle's still HUD. The game goes on
 *     drawing, `screenrecord` on recording and touches on landing as if it were lit, since Android is not told. It
 *     stays dark until screen-on, or until the phone sleeps and is woken, which Pokémon GO's own wake lock puts off
 *     for as long as the game is in front.
 *
 *     --serial SERIAL  the phone to drive, where more than one is plugged in
 *
 *   pnpm phone screen-on [OPTIONS]
 *     Turn the panel back on.
 *
 *     --serial SERIAL  the phone to drive, where more than one is plugged in
 *
 *   pnpm phone about [OPTIONS]
 *     Print what the phone says of itself — maker, model, Android version, screen size and battery charge — one
 *     field a line. A field the phone did not name is left out rather than printed empty.
 *
 *     --serial SERIAL  the phone to drive, where more than one is plugged in
 *
 *   pnpm phone find NAME [OPTIONS]
 *     Print the absolute path on the phone of the newest file called NAME under shared storage, one line to stdout.
 *     Exits 1 where there is none. MediaStore is asked first and the storage walked with `find` where it cannot be —
 *     see `Device.locate` for why.
 *
 *     --serial SERIAL  the phone to drive, where more than one is plugged in
 *
 * `help`, or `--help` beside any command, prints this.
 */

import { Device } from '../src/core/adb.mts';
import { said } from '../src/errors.ts';
import { screenPower } from '../src/tools/adb/screen-power.mts';
import { adbCli } from '../src/core/node/adb-cli.mts';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    serial: { type: 'string' },
    help: { type: 'boolean', default: false },
  },
});

const [command = 'help', ...rest] = options.help ? [] : positionals;

/** The synopsis out of this file's own header, as `inventory.mts` reads its own. */
const USAGE = readFileSync(new URL(import.meta.url), 'utf8')
  .match(/Usage[^]*?(?=\n \*\/)/)?.[0]
  .replace(/^ \* ?/gm, '');

const power = command === 'screen-off' ? 'off' : command === 'screen-on' ? 'on' : undefined;

if (power && rest.length === 0) {
  const dex = readFileSync(new URL('../src/tools/adb/screen-power/ScreenPower.dex', import.meta.url));

  try {
    await screenPower(adbCli(options.serial), dex, power);
  } catch (error) {
    console.error(said(error));
    process.exitCode = 1;
  }
} else if (command === 'about' && rest.length === 0) {
  try {
    const { maker, model, android, screen, battery } = await new Device(adbCli(options.serial)).about();

    // One line per field the phone named, in the order a reader skims; a field it did not name — as the demo phone
    // says of none, and an older Android may of one of the `ro.product.*` properties — is left out rather than
    // printed as `undefined`.
    const lines = [
      maker !== undefined && `maker: ${maker}`,
      model !== undefined && `model: ${model}`,
      android !== undefined && `android: ${android}`,
      screen !== undefined && `screen: ${screen[0]}x${screen[1]}`,
      battery !== undefined && `battery: ${battery}%`,
    ].filter((line): line is string => typeof line === 'string');

    console.log(lines.join('\n'));
  } catch (error) {
    console.error(said(error));
    process.exitCode = 1;
  }
} else if (command === 'find' && rest.length === 1 && rest[0] !== undefined) {
  const name = rest[0];

  try {
    const path = await new Device(adbCli(options.serial)).locate(name);

    if (path === null) {
      console.error(`${name}: not found on the phone`);
      process.exitCode = 1;
    } else {
      console.log(path);
    }
  } catch (error) {
    console.error(said(error));
    process.exitCode = 1;
  }
} else {
  (command === 'help' ? console.log : console.error)(USAGE);
  process.exitCode = command === 'help' ? 0 : 1;
}
