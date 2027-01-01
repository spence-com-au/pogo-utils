/**
 * `scripts/battle.mts` driven as a subprocess, which is the one way a test reaches it: nothing imports it, and
 * importing it would run it. What is refused before a phone is asked for needs no `adb` or device, and a run that
 * changes the phone's setting and then fails or is stopped is driven against a fake `adb` on the `PATH`, which answers
 * as a phone does and logs what it was asked.
 */

import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { devNull, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, onTestFinished, test } from 'vitest';
import { reads } from '../../core/node/test-cache.mts';
import { cliSource, offered } from '../../core/node/test-cli-source.mts';
import { tessdata } from '../../core/node/test-wasm.mts';

const SCRIPT = fileURLToPath(new URL('../../../scripts/battle.mts', import.meta.url));

/** The script's exit code and output, a non-zero exit being an answer here rather than a failure. */
async function battle(...args: string[]) {
  try {
    const { stdout, stderr } = await promisify(execFile)('node', [SCRIPT, ...args]);

    return { code: 0, stdout, stderr };
  } catch (error) {
    const { code, stdout, stderr } = error as { code: number; stdout: string; stderr: string };

    return { code, stdout, stderr };
  }
}

test('help prints the usage out of the header', async () => {
  const { code, stdout } = await battle('help');

  expect(code).toBe(0);
  expect(stdout).toContain('pnpm battle record [OPTIONS] OUT');
});

test.each([[[]], [['run']], [['record', 'out.h264']]])('--help after %j prints the usage', async (args) => {
  const { code, stdout } = await battle(...args, '--help');

  expect(code).toBe(0);
  expect(stdout).toContain('pnpm battle record [OPTIONS] OUT');
});

/** A typo's usage goes with the refusal on stderr, leaving stdout to the `help` that was asked for. */
test('an unknown command is named under the usage on stderr and fails', async () => {
  const { code, stdout, stderr } = await battle('rnu');

  expect(code).toBe(1);
  expect(stderr).toMatch(/^Usage[^]*\n\nno command is called "rnu"\n$/);
  expect(stdout).toBe('');
});

// What `parseArgs` cannot read is refused in the last line, under the usage as a flag a command does not act on is,
// rather than thrown as a stack trace. Last, since the usage is longer than most terminals are tall.
test.each([
  [['record', '--seconds=5', '--loud', 'out.h264'], /^Usage[^]*\n\nUnknown option '--loud'[^\n]*\n$/],
  [['run', '--leader'], /^Usage[^]*\n\nOption '--leader <value>' argument missing\n$/],
])('refuses %j in a line, not a stack trace', async (args, refusal) => {
  const { code, stderr } = await battle(...args);

  expect(code).toBe(1);
  expect(stderr).toMatch(refusal);
  expect(stderr).not.toContain('    at ');
});

const SOURCE = readFileSync(SCRIPT, 'utf8');

const { options: OPTIONS, flags: FLAGS, entries: ENTRIES, honoured: HONOURED } = cliSource(SOURCE);

test('the flags are read off `parseArgs` whole, not some readable subset of it', () => {
  expect(OPTIONS, 'the `options` block was not found, so every claim about flags below is vacuous').not.toBe('');
  expect(FLAGS.length, 'an option is declared in a form the flag pattern cannot read').toBe(ENTRIES);
  expect(FLAGS).toContain('serial');
});

test('`HONOURED` accounts for every flag `parseArgs` accepts, and no others', () => {
  expect(HONOURED.size, 'the `HONOURED` table was not read, so the comparisons here are vacuous').toBeGreaterThan(0);

  // `--help` stands in for the `help` command rather than being acted on by one.
  expect([...new Set([...HONOURED.values()].flatMap((flags) => [...flags]))].sort()).toStrictEqual(
    FLAGS.filter((flag) => flag !== 'help').sort(),
  );
});

test('the usage lists each command the flags it acts on, and only those', async () => {
  const usage = offered((await battle('help')).stdout, 'battle');

  expect([...usage.keys()].sort(), 'a command is in the table or the usage but not both').toStrictEqual(
    [...HONOURED.keys()].sort(),
  );

  for (const [command, flags] of HONOURED) {
    expect(usage.get(command), `the ${command} usage disagrees with what ${command} acts on`).toStrictEqual(flags);
  }
});

test.each([
  ['record', ['--verbose', 'out.h264'], '--verbose'],
  ['record', ['--no-graphics', 'out.h264'], '--no-graphics'],
  ['record', ['--keep-video', 'run.ts', 'out.h264'], '--keep-video'],
  ['run', ['--leader', 'spark', '--league', 'great', '--seconds', '5'], '--seconds'],
])('refuses a flag %s does not act on', async (command, args, flag) => {
  const { code, stderr } = await battle(command, ...args);

  expect(code).toBe(1);
  expect(stderr).toContain(`${command} does not act on ${flag}`);
});

test('run acts on --no-graphics', async () => {
  // Refused for the league it lacks, which is asked after the flags each command acts on.
  const { code, stderr } = await battle('run', '--no-graphics', '--leader', 'spark');

  expect(code).toBe(1);
  expect(stderr).toContain('--league takes one of great, ultra, master');
});

test.each([
  [['--league', 'great'], '--leader takes one of blanche, candela, spark'],
  [['--leader', 'arlo', '--league', 'great'], '--leader takes one of blanche, candela, spark'],
  [['--leader', 'spark'], '--league takes one of great, ultra, master'],
  [['--leader', 'spark', '--league', 'great', '--count', '0'], '--count takes a whole number of battles'],
  [['--mode', 'rocket', '--league', 'great'], '--mode takes one of training, gbl'],
  [['--mode', 'gbl'], '--league is needed for GO Battle League'],
  [['--mode', 'gbl', '--league', ' '], '--league is needed for GO Battle League'],
  [['--mode', 'gbl', '--league', 'ultra', '--leader', 'spark'], '--leader is for training'],
  [['--leader', 'spark', '--league', 'great', '--party', 'GBL'], '--party is for GO Battle League'],
  [['--mode', 'gbl', '--league', 'ultra', '--party', ' '], '--party takes the name of a party'],
  [['--mode', 'gbl', '--league', 'ultra', '--recheck'], '--recheck needs the name of the party to recheck'],
])('refuses run %j', async (args, message) => {
  const { code, stderr } = await battle('run', ...args);

  expect(code).toBe(1);
  expect(stderr).toContain(message);
});

test.each([[['run', '--leader', 'spark', '--league', 'great']], [['record', 'out.h264']]])(
  '%j refuses a blank --serial',
  async (args) => {
    const { code, stderr } = await battle(...args, '--serial', '');

    expect(code).toBe(1);
    expect(stderr).toMatch(/\n\n--serial is blank; [^\n]*\n$/);
  },
);

test.each([['0'], ['181'], ['2.5'], ['ten']])('refuses --seconds %s', async (seconds) => {
  const { code, stderr } = await battle('record', '--seconds', seconds, 'out.h264');

  expect(code).toBe(1);
  expect(stderr).toContain('--seconds takes a whole number from 1 to 180');
});

// Said in a line, with no stack trace or `Node.js` banner behind it.
test.each([[['record', '--seconds', '1', devNull]], [['run', '--leader', 'spark', '--league', 'great']]])(
  '%j reports an adb it cannot find rather than throwing',
  async (args) => {
    const { code, stderr } = await promisify(execFile)('node', [SCRIPT, ...args], {
      env: { ...process.env, PATH: dirname(process.execPath) },
    }).then(
      () => ({ code: 0, stderr: '' }),
      (error: { code: number; stderr: string }) => error,
    );

    expect(code).toBe(1);
    expect(stderr).toBe("could not run adb (spawn adb ENOENT); install Android's platform tools and put adb on PATH\n");
  },
);

/**
 * A directory holding an `adb` that runs `body` as a shell script, `body` being handed the directory to keep files in.
 * It is removed when the test is over.
 */
function fakeAdb(body: (dir: string) => string) {
  const dir = mkdtempSync(join(tmpdir(), 'battle-adb-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'adb'), `#!/bin/sh\n${body(dir)}`, { mode: 0o755 });

  return dir;
}

/**
 * A fake `adb`'s first lines, answering `get-devpath` as a phone on USB and `wm size` with `answer`, so that what else
 * it is asked is the recording.
 */
const sized = (answer: string) =>
  `[ "$*" = get-devpath ] && echo usb:1-1 && exit\n[ "$*" = "shell wm size" ] && echo '${answer}' && exit\n`;

/** `record` to `out` for a second, with the `adb` in `bin` the first on the PATH. */
function record(bin: string, out: string) {
  return promisify(execFile)('node', [SCRIPT, 'record', '--seconds', '1', out], {
    env: { ...process.env, PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}` },
    timeout: 10_000,
  }).then(
    ({ stderr }) => ({ code: 0, stderr }),
    (error: { code: number; stderr: string }) => error,
  );
}

// `/dev/full` is Linux only, and `ubuntu-latest` is every runner in `.github/workflows/`.
test.skipIf(process.platform !== 'linux')('reports an OUT it cannot write and stops recording', async () => {
  // An `adb` that answers `wm size`, then writes its pid and a byte before it records for a minute. A script that left
  // it running would leave that pid alive, which is what is checked: the child's piped stdio lets the script exit
  // whether or not it stopped the child. `/dev/full` takes the byte only to fail it, so the failure comes after the pid
  // is written.
  const bin = fakeAdb(
    (dir) => `${sized('Physical size: 1440x3040')}echo $$ > ${join(dir, 'pid')}\necho x\nexec sleep 60\n`,
  );
  const pidFile = join(bin, 'pid');

  try {
    const { code, stderr } = await record(bin, '/dev/full');

    expect(code).toBe(1);
    expect(stderr).toContain('could not write /dev/full');
    expect(stderr).toContain('ENOSPC');

    const pid = Number(readFileSync(pidFile, 'utf8'));

    await expect
      .poll(() => {
        try {
          process.kill(pid, 0);

          return true;
        } catch {
          return false;
        }
      })
      .toBe(false);
  } finally {
    try {
      process.kill(Number(readFileSync(pidFile, 'utf8')));
    } catch {
      // Stopped already, which is the point.
    }
  }
});

// The screen is recorded at the size `wm size` answers with, an override ahead of the physical size: 1440×3040 is
// 360×760 and 1080×1920 is 360×640.
test.each([
  ['Physical size: 1440x3040', '360x760'],
  ['Physical size: 1440x3040\nOverride size: 1080x1920', '360x640'],
])('records %j at %s and writes it to OUT', async (answer, size) => {
  const bin = fakeAdb((dir) => `${sized(answer)}echo "$@" > ${join(dir, 'args')}\nprintf x\n`);
  const out = join(bin, 'out.h264');
  writeFileSync(out, 'an earlier recording');

  const { code, stderr } = await record(bin, out);

  expect(code).toBe(0);
  expect(stderr).toContain(`recording 1s to ${out}`);
  expect(readFileSync(join(bin, 'args'), 'utf8')).toContain(`--size=${size}`);
  expect(readFileSync(out, 'utf8')).toBe('x');
});

test('record --debug writes the phone log to stderr, the recording as it starts and ends but none of the video', async () => {
  const bin = fakeAdb(() => `${sized('Physical size: 1440x3040')}printf VIDEO\n`);
  const out = join(bin, 'out.h264');
  const { code, stderr } = await promisify(execFile)('node', [SCRIPT, 'record', '--seconds', '1', '--debug', out], {
    env: { ...process.env, PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}` },
    timeout: 10_000,
  }).then(
    ({ stderr: wrote }) => ({ code: 0, stderr: wrote }),
    (error: { code: number; stderr: string }) => error,
  );
  const logged = stderr.split('\n').filter((line) => / phone /.test(line));

  expect(code).toBe(0);
  expect(readFileSync(out, 'utf8')).toBe('VIDEO');
  expect(logged).toStrictEqual([
    expect.stringMatching(/^\+\d+\.\d{3}s phone adb \{ command: 'get-devpath', ms: \d+ \}$/),
    expect.stringMatching(/^\+\d+\.\d{3}s phone shell \{ command: 'wm size', ms: \d+, bytes: 25 \}$/),
    expect.stringMatching(
      /^\+\d+\.\d{3}s phone spawn \{ command: 'screenrecord .*--size=360x760.*', event: 'started' \}$/,
    ),
    expect.stringMatching(
      /^\+\d+\.\d{3}s phone spawn \{ command: 'screenrecord .*', event: 'ended', seconds: [\d.]+, exit: 0 \}$/,
    ),
  ]);
  expect(stderr).not.toContain('VIDEO');
});

test('record writes no phone log without --debug', async () => {
  const bin = fakeAdb(() => `${sized('Physical size: 1440x3040')}printf x\n`);
  const { code, stderr } = await record(bin, join(bin, 'out.h264'));

  expect(code).toBe(0);
  expect(stderr).not.toContain(' phone ');
});

test.each([[''], ['Error: no display']])('refuses a wm size that answered %j', async (answer) => {
  const bin = fakeAdb((dir) => `${sized(answer)}echo recorded > ${join(dir, 'args')}\n`);

  const { code, stderr } = await record(bin, join(bin, 'out.h264'));

  expect(code).toBe(1);
  expect(stderr).toContain(`wm size answered ${JSON.stringify(answer)} rather than the screen's size`);
  expect(existsSync(join(bin, 'args'))).toBe(false);
});

// A `screenrecord` that refuses exits 0 with its reason on stderr, so the exit code is not all there is to go by.
test.each([
  ['exits 0 with its reason on stderr', 'echo "Unable to get output buffers" >&2', 'Unable to get output buffers'],
  ['exits non-zero without a reason', 'exit 3', 'exit 3, nothing recorded'],
])('reports a screenrecord that %s and leaves OUT as it was', async (_, body, reason) => {
  const bin = fakeAdb(() => `${sized('Physical size: 1440x3040')}${body}\n`);
  const earlier = join(bin, 'earlier.h264');
  const absent = join(bin, 'absent.h264');
  writeFileSync(earlier, 'an earlier recording');

  for (const out of [earlier, absent]) {
    const { code, stderr } = await record(bin, out);

    expect(code).toBe(1);
    expect(stderr).toContain(`screenrecord failed: ${reason}`);
  }

  expect(readFileSync(earlier, 'utf8')).toBe('an earlier recording');
  expect(existsSync(absent)).toBe(false);
});

// `adb` records on until it is stopped, so an OUT in a directory that is not there is not found out at the end.
test('reports an OUT it cannot open as soon as there is something to write', async () => {
  const bin = fakeAdb(() => `${sized('Physical size: 1440x3040')}echo x\nexec sleep 60\n`);

  const { code, stderr } = await record(bin, join(bin, 'absent', 'out.h264'));

  expect(code).toBe(1);
  expect(stderr).toMatch(/could not write .*: ENOENT/);
});

// A FIFO stands for any OUT that is not a regular file, such as `/dev/stdout` piped to a player, which reading back
// once the recording is done would wait on for good. Not `/dev/stdout` itself, which `execFile` makes a socket that
// cannot be opened by that name.
test.each([
  ['h264', 0, ''],
  ['', 1, 'screenrecord failed: refused\n'],
])('records %j into a FIFO and exits %i', async (recorded, expectedCode, failure) => {
  const bin = fakeAdb(() => `${sized('Physical size: 1440x3040')}printf '${recorded}'\necho refused >&2\n`);
  const out = join(bin, 'out.h264');
  await promisify(execFile)('mkfifo', [out]);

  const [read, { code, stderr }] = await Promise.all([readFile(out, 'utf8'), record(bin, out)]);

  expect(code).toBe(expectedCode);
  expect(read).toBe(recorded);
  expect(stderr).toBe(`recording 1s to ${out}\n${failure}`);
});

test.each([[['run', '--leader', 'spark', '--league', 'great']], [['record', '--seconds', '1', 'out.h264']]])(
  '%j refuses a phone reached other than over USB, before it changes or records anything',
  async (args) => {
    const bin = fakeAdb(
      (dir) =>
        `echo "$*" >> ${join(dir, 'calls')}\ncase "$*" in get-state) echo device ;; get-devpath) echo unknown ;; esac\n`,
    );

    const { code, stderr } = await promisify(execFile)('node', [SCRIPT, ...args], {
      cwd: bin,
      env: { ...process.env, PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}` },
      timeout: 10_000,
    }).then(
      () => ({ code: 0, stderr: '' }),
      (error: { code: number; stderr: string }) => error,
    );

    expect(code).toBe(1);
    expect(stderr).toBe(
      'the phone is reached other than over USB, and only `pnpm phone find` and `pnpm phone pull` run without it: ' +
        'plug it in, and where it is on Wi-Fi as well, pass --serial its USB serial\n',
    );
    expect(readFileSync(join(bin, 'calls'), 'utf8')).not.toMatch(/^shell ./m);
  },
);

test('run refuses a computer with no ffmpeg, before it downloads anything or changes the phone', async () => {
  const bin = fakeAdb(
    (dir) =>
      `echo "$*" >> ${join(dir, 'calls')}\ncase "$*" in get-state) echo device ;; get-devpath) echo usb:1-1 ;; esac\n`,
  );

  const { code, stderr } = await promisify(execFile)(
    'node',
    [SCRIPT, 'run', '--leader', 'spark', '--league', 'great'],
    { cwd: bin, env: { ...process.env, PATH: `${bin}:${dirname(process.execPath)}` }, timeout: 10_000 },
  ).then(
    () => ({ code: 0, stderr: '' }),
    (error: { code: number; stderr: string }) => error,
  );

  expect(code).toBe(1);
  expect(stderr).toBe('could not run ffmpeg (spawn ffmpeg ENOENT); install it and put ffmpeg on PATH\n');
  expect(readFileSync(join(bin, 'calls'), 'utf8')).not.toMatch(/^shell ./m);
});

test('refuses a recording with nowhere to go', async () => {
  const { code, stderr } = await battle('record');

  expect(code).toBe(1);
  expect(stderr).toContain('record takes one OUT file');
});

/**
 * A working directory holding the cache `run` would otherwise download, so that a run reaches no network. The game
 * master is the least that loads and still names one form, because a run with no form icon to outline stops before it
 * changes the phone; its icon is a single pixel, which outlines as readily as any. The model is the installed
 * Tesseract's own, the one file that cannot be made up, since `run` holds it to the hash of `tessdata_fast` 4.1.0.
 * With `spoilt` a second form's icon is there and is no picture, which the run warns of before it changes the phone.
 * With `unlisted` the artwork's listing names nothing, as `loadGameData` goes on where it could not be had.
 */
function seeded(spoilt: boolean, unlisted: boolean): string {
  const form = (dex: number, pokemonId: string) => ({
    templateId: `V000${dex}_POKEMON_${pokemonId}`,
    data: { pokemonSettings: { pokemonId, stats: {} } },
  });
  const dir = spoilt
    ? reads([form(1, 'BULBASAUR'), form(2, 'IVYSAUR')], ['pm1.icon.png', 'pm2.icon.png'])
    : reads([form(1, 'BULBASAUR')], unlisted ? [] : ['pm1.icon.png']);
  const cache = join(dir, '.cache', 'inventory');
  const model = join(cache, 'tessdata');

  if (spoilt) {
    writeFileSync(join(cache, 'icons', 'pm2.icon.png'), 'no picture');
  }

  mkdirSync(model);
  copyFileSync(join(tessdata(), 'eng.traineddata'), join(model, 'eng.traineddata'));

  return dir;
}

/**
 * An `adb` that logs each call's arguments to `$LOG`, one line apiece, and answers as a phone does: the setting as
 * `$SETTING`, and a screenshot that fails, the first thing a run asks of the screen. With `$HANG` it fails only once a
 * `settings put` has been logged, so that a run held at its screenshot is stopped by the test and not by the fake. The
 * `put` takes its time after logging, so that a second one a run started would be logged well before the first ended,
 * and logs `put back` as it ends, which a run that did not wait for it is over before.
 */
const ADB = `#!/bin/sh
echo "$*" >> "$LOG"
case "$*" in
  get-state) echo device ;;
  get-devpath) echo usb:1-1 ;;
  'shell settings get '*) echo "$SETTING" ;;
  'shell settings put '*) sleep 0.3; echo 'put back' >> "$LOG" ;;
  shell) cat > /dev/null ;;
  'shell screencap')
    i=0
    while [ -n "$HANG" ] && ! grep -q 'settings put' "$LOG" && [ $i -lt 200 ]; do sleep 0.05; i=$((i + 1)); done
    echo 'screencap: no display' >&2
    exit 1 ;;
esac
`;

/**
 * `run` against that `adb`, the setting reading `setting`. Its working directory is the child's own, so a relative
 * `--keep-video` lands there. `calls` is what the `adb` has been asked so far, and `changes` in the result the part of
 * that which changes the phone, taken once the run is over and its directory removed. `waited` is whether the run saw
 * the setting put back before it ended.
 */
function drive(setting: string, args: string[] = [], { hang = false, spoilt = false, unlisted = false } = {}) {
  const dir = seeded(spoilt, unlisted);
  const bin = join(dir, 'bin');
  const log = join(dir, 'adb.log');

  mkdirSync(bin);
  writeFileSync(join(bin, 'adb'), ADB, { mode: 0o755 });
  writeFileSync(log, '');

  const child = promisify(execFile)('node', [SCRIPT, 'run', '--leader', 'spark', '--league', 'great', ...args], {
    cwd: dir,
    env: {
      ...process.env,
      PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}`,
      LOG: log,
      SETTING: setting,
      HANG: hang ? '1' : '',
    },
    timeout: 30_000,
  });
  const calls = () => readFileSync(log, 'utf8').split('\n').filter(Boolean);

  return {
    process: child.child,
    calls,
    result: child
      .then(
        ({ stderr }) => ({ code: 0, stderr }),
        (error: { code: number; stderr: string }) => error,
      )
      .then(({ code, stderr }) => {
        const changes = calls().filter((call) => /^shell (svc|settings put) /.test(call));
        const waited = calls().includes('put back');
        rmSync(dir, { recursive: true, force: true });

        return { code, stderr, changes, waited };
      }),
  };
}

test.each([
  ['2', '2'],

  // What `awake.test.ts` holds the Battle tab to as well: a setting Android answers with no number is read as off.
  ['null', '0'],
])('puts stay_on_while_plugged_in, found as %j, back as %s where the run fails', async (found, back) => {
  const { code, stderr, changes } = await drive(found).result;

  expect(code).toBe(1);
  expect(stderr).toContain('screencap: no display');
  expect(stderr, 'the seeded cache was not read, so the run went to the network').not.toContain('Downloading');
  expect(changes).toEqual(['shell svc power stayon usb', `shell settings put global stay_on_while_plugged_in ${back}`]);
});

test('names the listing of the artwork where it could not be had, before the phone is changed', async () => {
  const { code, stderr, changes } = await drive('2', [], { unlisted: true }).result;

  expect(code).toBe(1);
  expect(stderr).toBe("the listing of the game's artwork could not be had, so no party could be read\n");
  expect(changes).toEqual([]);
});

test('puts the setting back once where a signal stops the run, and exits as the signal does', async () => {
  const { calls, process: child, result } = drive('2', [], { hang: true });

  // The handler is in place before the phone is changed, which comes before its screen is asked for.
  await expect.poll(() => calls().some((call) => call === 'shell screencap'), { timeout: 20_000 }).toBe(true);
  child.kill('SIGTERM');

  // The screenshot fails once the `put` is logged, so the run's own way out follows the handler's; it is the handler's
  // alone that puts the setting back.
  const { code, changes } = await result;

  expect(code, '128 and the signal').toBe(143);
  expect(changes).toEqual(['shell svc power stayon usb', 'shell settings put global stay_on_while_plugged_in 2']);
});

test('tells a --keep-video nothing reached, and still puts the setting back', async () => {
  const { code, stderr, changes } = await drive('2', ['--keep-video', 'video.ts']).result;

  expect(code).toBe(1);
  expect(stderr).toContain('no picture of the screen came, so video.ts is empty');
  expect(changes.at(-1)).toBe('shell settings put global stay_on_while_plugged_in 2');
});

test('puts the setting back where what reads its output has gone, as under `| head`', async () => {
  // Node passes over the first write to a closed pipe and reports a later one, so the run needs something to say before
  // it changes the phone as well as the line it fails with.
  const { process: child, result } = drive('2', [], { spoilt: true });
  child.stdout?.destroy();
  child.stderr?.destroy();

  const { code, changes, waited } = await result;

  expect(code).toBe(1);
  expect(changes).toEqual(['shell svc power stayon usb', 'shell settings put global stay_on_while_plugged_in 2']);
  expect(waited, 'the run was over before the setting was back').toBe(true);
});

test('refuses a --keep-video it cannot open before the phone is changed', async () => {
  // Under the fake `adb`, which is no directory.
  const { code, stderr, changes } = await drive('2', ['--keep-video', 'bin/adb/video.ts']).result;

  expect(code).toBe(1);
  expect(stderr).toContain('could not write bin/adb/video.ts');
  expect(changes).toEqual([]);
});

test('refuses a --keep-frames it cannot make before the phone is changed, in a line', async () => {
  // Under the fake `adb`, which is no directory.
  const { code, stderr, changes } = await drive('2', ['--keep-frames', 'bin/adb/frames']).result;

  expect(code).toBe(1);
  expect(stderr).toMatch(/^could not keep frames in bin\/adb\/frames: ENOTDIR\b[^\n]*\n$/);
  expect(changes).toEqual([]);
});
