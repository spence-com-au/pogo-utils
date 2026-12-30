#!/usr/bin/env node

/**
 * Things done to an Android phone over `adb` that `pnpm battle` does not do for itself.
 *
 * Usage, from the repository root, with the phone plugged in and USB debugging on, or for `find` and `pull` alone
 * connected over wireless debugging:
 *
 *   pnpm phone about [OPTIONS]
 *     Print what the phone says of itself — maker, model, Android version, screen size and battery charge — one
 *     field a line. A field the phone did not name is left out rather than printed empty.
 *
 *     --serial SERIAL  the phone to drive, where more than one is plugged in
 *     --debug          write the phone log to stderr
 *
 *   pnpm phone find NAME [OPTIONS]
 *     Print the absolute path on the phone of the newest file called NAME under shared storage, one line to stdout.
 *     Exits 1 where there is none. MediaStore is asked first and the storage walked with `find` where it cannot be —
 *     see `Device.locate` for why.
 *
 *     --serial SERIAL  the phone to drive, where more than one is plugged in
 *     --debug          write the phone log to stderr
 *
 *   pnpm phone pull NAME [LOCAL] [OPTIONS]
 *     Locate the newest file called NAME on the phone's shared storage — a search `adb` on its own does not run —
 *     and pull it to LOCAL, or to the current directory under its own name where LOCAL is left out, matching
 *     `adb pull`'s own default. Prints the local path the file landed at, resolving LOCAL to `LOCAL/NAME` where
 *     LOCAL names an existing directory; exits 1 when there is no such file, or `adb pull` fails.
 *
 *     --serial SERIAL  the phone to drive, where more than one is plugged in
 *     --debug          write the phone log to stderr
 *
 *   pnpm phone screen-off [OPTIONS]
 *     Turn the phone's panel off beneath Android, to spare an OLED a long battle's still HUD. The game goes on
 *     drawing, `screenrecord` on recording and touches on landing as if it were lit, since Android is not told. It
 *     stays dark until screen-on, or until the phone sleeps and is woken, which Pokémon GO's own wake lock puts off
 *     for as long as the game is in front.
 *
 *     --serial SERIAL  the phone to drive, where more than one is plugged in
 *     --debug          write the phone log to stderr
 *
 *   pnpm phone screen-on [OPTIONS]
 *     Turn the panel back on.
 *
 *     --serial SERIAL  the phone to drive, where more than one is plugged in
 *     --debug          write the phone log to stderr
 *
 * `--debug` writes the phone log to stderr: each `adb` call, how long it took and how much came back, though never
 * what came back, a line apiece after how long the command has gone on.
 *
 * `help`, or `--help` or `-h` beside any command, prints this.
 */

import { Device } from '../src/core/adb.mts';
import { said } from '../src/errors.ts';
import { screenPower } from '../src/tools/adb/screen-power.mts';
import { adbCli, usbOnly } from '../src/core/node/adb-cli.mts';
import { stderrLog } from '../src/core/node/debug-log.mts';
import { loggedAs, setPhoneLog, timed } from '../src/core/phone-log.mts';
import { refuse, refuseBlankSerial, usageOf } from '../src/core/node/usage.mts';
import { execFile } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseArgs, promisify } from 'node:util';

/** The synopsis out of this file's own header. */
const USAGE = usageOf(import.meta.url);

/** What each command takes beyond its flags, for refusing it anything else. */
const TAKES: Record<string, string> = {
  'about': 'no arguments',
  'find': 'one NAME',
  'pull': 'a NAME and at most one LOCAL',
  'screen-off': 'no arguments',
  'screen-on': 'no arguments',
};

/**
 * The newest file called `name` on the phone `serial` names, or null where there is none. The phone is asked after
 * first, so that one that cannot be reached is named as that rather than as a search that failed.
 */
async function locate(name: string, serial: string | undefined): Promise<string | null> {
  const device = new Device(adbCli(serial));
  await device.check();

  return device.locate(name);
}

// Everything that can throw, `parseArgs` on a bad flag included, runs in here so the one `catch` below reports it.
async function run() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      serial: { type: 'string' },
      debug: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (options.debug) {
    setPhoneLog(stderrLog());
  }

  const [command = 'help', ...rest] = options.help ? [] : positionals;
  const power = command === 'screen-off' ? 'off' : command === 'screen-on' ? 'on' : undefined;

  if (Object.hasOwn(TAKES, command)) {
    refuseBlankSerial(USAGE, options.serial);
  }

  if (power && rest.length === 0) {
    const dex = readFileSync(new URL('../src/tools/adb/screen-power/ScreenPower.dex', import.meta.url));

    await usbOnly(options.serial);
    await screenPower(adbCli(options.serial), dex, power);
  } else if (command === 'about' && rest.length === 0) {
    await usbOnly(options.serial);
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
  } else if (command === 'find' && rest.length === 1 && rest[0] !== undefined) {
    const name = rest[0];
    const path = await locate(name, options.serial);

    if (path === null) {
      console.error(`${name}: not found on the phone`);
      process.exitCode = 1;
    } else {
      console.log(path);
    }
  } else if (command === 'pull' && rest[0] !== undefined && rest.length <= 2) {
    // `rest[0]` here rather than a destructure, so `noUncheckedIndexedAccess` narrows the first argument with the
    // guard above: a destructured binding does not pick up the narrowing on `rest[0]` that the condition carries.
    const name = rest[0];
    const local = rest[1];
    const remote = await locate(name, options.serial);

    if (remote === null) {
      throw new Error(`no file called ${JSON.stringify(name)} on the phone`);
    }

    // `adb pull`'s own call, outside the `Transport`: the transport carries `state`, `shell` and `screencap` only.
    // Anything `adb` wrote to stderr on a failure is what the pull itself said about what went wrong, which beats a
    // reworded summary. Logged without where it lands, which may be a path under the user's home folder, which is
    // named for them: so a failure is too, since what `adb` said, or Node's `Command failed: adb pull ...`, names it.
    const dest = local ?? basename(remote);
    const serial = options.serial ? ['-s', options.serial] : [];
    await timed('adb', { command: `pull ${remote}` }, () =>
      promisify(execFile)('adb', [...serial, 'pull', remote, dest]).catch((error: unknown) => {
        const stderr = (error as { stderr?: string }).stderr?.trim();

        const unsaid = new Error('adb pull failed; what it said is left out, as it names where the file was to go');

        throw loggedAs(new Error(stderr || said(error)), unsaid);
      }),
    );

    // `adb pull` writes a directory destination as `<dir>/basename(remote)` and anything else as the destination
    // itself; resolve that here so the printed path is what landed on disk rather than what the caller passed.
    // `throwIfNoEntry: false` falls back to `dest` where nothing is at the path after a pull the shell reported
    // succeeded, since reporting a readable path beats an ENOENT from the follow-up stat.
    const landed = statSync(dest, { throwIfNoEntry: false })?.isDirectory() ? join(dest, basename(remote)) : dest;
    console.log(landed);
  } else if (command === 'help') {
    console.log(USAGE);
  } else {
    refuse(
      USAGE,
      Object.hasOwn(TAKES, command)
        ? `${command} takes ${TAKES[command]}`
        : `no command is called ${JSON.stringify(command)}`,
    );
  }
}

try {
  await run();
} catch (error) {
  console.error(said(error));
  process.exitCode = 1;
}
