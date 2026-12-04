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
 *   pnpm phone pull NAME [LOCAL] [OPTIONS]
 *     Locate the newest file called NAME on the phone's shared storage and pull it to LOCAL, or to the current
 *     directory under its own name where LOCAL is left out, matching `adb pull`'s own default. Locate and pull run
 *     under one hold of `bin/adb`, so another session cannot tap over the file or leave the picked path stale
 *     between the two. Prints the resulting local path; exits 1 when there is no such file, or `adb pull` writes to
 *     stderr.
 *
 *     --serial SERIAL  the phone to drive, where more than one is plugged in
 */

import { Device } from '../src/core/adb.mts';
import { said } from '../src/errors.ts';
import { screenPower } from '../src/tools/adb/screen-power.mts';
import { adbCli } from '../src/core/node/adb-cli.mts';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs, promisify } from 'node:util';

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
} else if (command === 'pull' && rest[0] !== undefined && rest.length <= 2) {
  const [name, local = basename(name)] = rest;

  try {
    const remote = await new Device(adbCli(options.serial)).locate(name);

    if (remote === null) {
      throw new Error(`no file called ${JSON.stringify(name)} on the phone`);
    }

    // `adb pull`'s own call, outside the `Transport`: the transport carries `state`, `shell` and `screencap` only.
    // Anything `adb` wrote to stderr is what the pull itself said about what went wrong, which beats a reworded
    // summary.
    const serial = options.serial ? ['-s', options.serial] : [];
    await promisify(execFile)('adb', [...serial, 'pull', remote, local]).catch((error: unknown) => {
      const stderr = (error as { stderr?: string }).stderr?.trim();
      throw new Error(stderr || said(error));
    });

    console.log(local);
  } catch (error) {
    console.error(said(error));
    process.exitCode = 1;
  }
} else {
  (command === 'help' ? console.log : console.error)(USAGE);
  process.exitCode = command === 'help' ? 0 : 1;
}
