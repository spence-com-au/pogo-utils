/**
 * The `adb` binary as a `Transport`. `adbCli` makes each call a fresh `adb` process, which costs a few tens of
 * milliseconds against animations that take most of a second and means a dropped USB connection fails one call loudly.
 * It is how `pnpm phone` reaches the phone, and how `pnpm battle` keeps the screen awake, puts the setting back and
 * reads the screen's size to record. `adbHeld`, which is how `pnpm battle` taps and swipes, writes its shell commands
 * to one `adb shell` held open, a battle's swipes coming too fast to start a process for each.
 */

import { NO_ANSWER, TIMEOUT_MS, type Transport } from '../adb.mts';
import { holdShell } from '../held-shell.mts';
import { hideSerial, logged, spawned, timed } from '../phone-log.mts';
import { execFile, spawn } from 'node:child_process';

/**
 * What `adb` is given ahead of a command to reach the phone `serial` names, or the only one attached where it names
 * none. The phone log is told to hide that serial, or the one `ANDROID_SERIAL` gives in its place, which `adb` names
 * the phone by where it fails.
 */
export function addressed(serial: string | undefined): string[] {
  hideSerial(serial ?? process.env.ANDROID_SERIAL);

  return serial ? ['-s', serial] : [];
}

/** `adb args` for the phone `serial` names, or the only one attached where it names none, resolving with its stdout. */
const run = (serial: string | undefined, args: readonly string[]): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    execFile(
      'adb',
      [...addressed(serial), ...args],
      { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024, timeout: TIMEOUT_MS },
      (error, stdout, stderr) => {
        const wrote = stderr.toString().trim();

        if (!error) {
          resolve(stdout);
        } else if (error.code === 'ENOENT') {
          reject(
            new Error(`could not run adb (${error.message}); install Android's platform tools and put adb on PATH`),
          );
        } else if (wrote.includes('more than one device')) {
          severalAttached().then(reject, reject);
        } else {
          reject(new Error(`adb ${args.join(' ')}: ${error.killed ? NO_ANSWER : wrote || error.message}`));
        }
      },
    );
  });

/** What a call naming no phone fails with where several are attached: the serials to choose from. */
async function severalAttached(): Promise<Error> {
  const listed = (await run(undefined, ['devices'])).toString();

  // Up to the tab rather than the first space, which the name a phone advertises over mDNS can hold, as
  // `adb-0A1B2C-d3E4f5 (2)._adb-tls-connect._tcp` does.
  const serials = [...listed.matchAll(/^(.+)\t/gm)].map(([, serial]) => serial);

  serials.forEach(hideSerial);

  return new Error(`more than one phone is attached; pass --serial with one of: ${serials.join(', ')}`);
}

/**
 * Refuses the phone `serial` names, or the only one attached, unless `adb` reaches it over USB, which `get-devpath`
 * says as `usb:` and the network as `unknown`. Over wireless debugging a Pixel 8 Pro's raw screenshot took a median 17s
 * rather than USB's 0.44s, and a PNG 0.9s with stalls of 15s, too slow to read the screen by, and `pnpm battle` keeps
 * the screen awake with `svc power stayon usb`, which holds only while USB powers the phone. So the cable is what the
 * command line is built for, and only `pnpm phone find` and `pull` are let off it: one file, which costs seconds over
 * Wi-Fi.
 */
export async function usbOnly(serial?: string): Promise<void> {
  const path = (await timed('adb', { command: 'get-devpath' }, () => run(serial, ['get-devpath']))).toString().trim();

  if (!path.startsWith('usb:')) {
    throw new Error(
      'the phone is reached other than over USB, and only `pnpm phone find` and `pnpm phone pull` run without it: ' +
        'plug it in, and where it is on Wi-Fi as well, pass --serial its USB serial',
    );
  }
}

/** The serial number of the phone `serial` names, or of the only one attached where it names none. */
export const serialOf = async (serial?: string): Promise<string> =>
  (await timed('adb', { command: 'get-serialno' }, () => run(serial, ['get-serialno']))).toString().trim();

/** The phone `serial` names, or the only one plugged in where it names none. */
export function adbCli(serial?: string): Transport {
  const adb = (args: readonly string[]) => run(serial, args);

  // Each call written to the phone log, the commands and screenshots as the pages write theirs.
  return logged({
    state: async () => (await timed('adb', { command: 'get-state' }, () => adb(['get-state']))).toString(),
    shell: (args) => adb(['shell', ...args]),

    // Raw pixels rather than `-p`'s PNG, which the phone takes longer to compress than USB takes to carry the pixels:
    // 0.87s a screenshot on a Pixel 4 XL against 1.2s, and no inflating it again here.
    //
    // Over the shell protocol, which keeps stderr apart from the pixels where `exec-out` would put it ahead of the
    // header: a phone with two screens, a foldable, warns there that it took the first. A screenshot that fails exits
    // non-zero, so `adb` rejects with `screencap`'s own words.
    screencap: () => adb(['shell', 'screencap']),
  });
}

/**
 * As `adbCli`, but with shell commands written one after another to a single `adb shell` held open, as
 * `../held-shell.mts` holds one, which is how `pnpm battle` taps and swipes: a fresh `adb` process for each of a
 * battle's six swipes a second cost a median 50ms over a Training battle on a Pixel 4 XL, against a fast move's 80ms
 * swipe. The state, being no shell command, and the screenshot, being binary, stay a process each.
 */
export function adbHeld(serial?: string): Transport & { close(): void; unlogged: Transport['shell'] } {
  const cli = adbCli(serial);
  const child = spawn('adb', [...addressed(serial), 'shell'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const ended = spawned('shell');
  let errors = '';

  const held = holdShell(
    {
      write: (text) => child.stdin.write(text),
      end: () => child.stdin.end(),
      kill: () => child.kill(),
    },
    'adb shell',
  );

  child.stdout.on('data', (chunk: Buffer) => held.output(chunk));

  // What `adb` itself writes, such as why it lost the phone, the phone's own stderr coming on stdout.
  child.stderr.on('data', (chunk: Buffer) => (errors += chunk.toString()));
  child.stdin.on('error', (error) =>
    held.fail(new Error(`adb shell: ${error.message}; is the phone still connected?`)),
  );
  child.on('error', (error) => held.fail(new Error(`adb shell: ${error.message}`)));

  // `close` rather than `exit`: it waits for both streams to end, so a marker or a reason adb wrote is not lost.
  child.on('close', (code, signal) => {
    ended(code === null ? { signal: signal ?? '' } : { exit: code });
    held.exited(errors.trim());
  });

  // `unlogged` for the touchscreen's taps and swipes, which the phone log counts rather than lists.
  return {
    state: () => cli.state(),
    shell: held.shell,
    unlogged: held.unlogged,
    screencap: () => cli.screencap(),
    close: held.close,
  };
}
