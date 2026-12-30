/**
 * `scripts/phone.mts` driven as a subprocess, with an `adb` of the test's own first on the path in place of a phone.
 */

import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, onTestFinished, test, vi } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../../../scripts/phone.mts', import.meta.url));

/**
 * The line of each `adb` below that answers as an attached phone does, `get-state` as one ready and `get-devpath` as
 * `DEVPATH` says, or as one on USB where it is unset. It goes ahead of writing down what was asked, which leaves both
 * out.
 */
const ATTACHED = 'case "$*" in *get-state) echo device; exit ;; *get-devpath) echo "${DEVPATH:-usb:1-1}"; exit ;; esac';

/** An empty directory for an `adb` of the test's own, removed when the test is over. */
function emptyBin() {
  const bin = mkdtempSync(join(tmpdir(), 'adb-'));
  onTestFinished(() => rmSync(bin, { recursive: true, force: true }));

  return bin;
}

/**
 * The script's exit code and output, with `bin` and Node's own directory the whole of the path. A non-zero exit is an
 * answer here rather than a failure.
 */
function phone(bin: string, args: string[]) {
  const env = { ...process.env, PATH: `${bin}:${dirname(process.execPath)}` };

  return promisify(execFile)('node', [SCRIPT, ...args], { env }).then(
    (output) => ({ code: 0, ...output }),
    (error: { code: number; stdout: string; stderr: string }) => error,
  );
}

/**
 * As `phone`, with an `adb` on the path that writes the arguments it was given, one to a line, to `args` in its
 * directory and then runs `then`.
 */
async function adb(then: string, ...args: string[]) {
  const bin = emptyBin();
  writeFileSync(join(bin, 'adb'), `#!/bin/sh\n${ATTACHED}\nprintf '%s\\n' "$@" > "${bin}/args"\n${then}\n`, {
    mode: 0o755,
  });

  const { code, stdout, stderr } = await phone(bin, args);
  const said = existsSync(join(bin, 'args'))
    ? readFileSync(join(bin, 'args'), 'utf8').trimEnd().split('\n')
    : undefined;

  return { code, stdout, stderr, said };
}

/**
 * As `adb`, but for a run that reaches the phone more than once: the shim appends every invocation's arguments to its
 * `args` file with a blank line between, so a `then` body keyed on `$1`/`$2` can answer each call differently. Returns
 * the invocations in order, each a list of its arguments.
 */
async function adbMulti(then: string, ...args: string[]) {
  const bin = emptyBin();
  const shim = `#!/bin/sh
${ATTACHED}
{ for arg in "$@"; do printf '%s\\n' "$arg"; done; printf '\\n'; } >> "${bin}/args"
${then}
`;
  writeFileSync(join(bin, 'adb'), shim, { mode: 0o755 });

  const { code, stdout, stderr } = await phone(bin, args);
  const calls = existsSync(join(bin, 'args'))
    ? readFileSync(join(bin, 'args'), 'utf8')
        .replace(/\n+$/, '')
        .split('\n\n')
        .map((block) => block.split('\n'))
    : [];

  return { code, stdout, stderr, calls };
}

test.each([
  [[]],
  [['help']],
  [['--help']],
  [['screen-off', '--help']],
  [['about', '--help']],
  [['find', '--help']],
  [['pull', '--help']],
])('%j prints the usage', async (args) => {
  const { code, stdout, said } = await adb('exit 1', ...args);

  expect(code).toBe(0);
  expect(stdout).toContain('pnpm phone screen-off [OPTIONS]');
  expect(stdout).toContain('pnpm phone about [OPTIONS]');
  expect(stdout).toContain('pnpm phone find NAME [OPTIONS]');
  expect(stdout).toContain('pnpm phone pull NAME [LOCAL]');
  expect(said).toBeUndefined();
});

test.each([
  [['screen-dim'], 'no command is called "screen-dim"'],
  [['screen-off', 'now'], 'screen-off takes no arguments'],
  [['find'], 'find takes one NAME'],
  [['find', 'a', 'b'], 'find takes one NAME'],
  [['pull'], 'pull takes a NAME and at most one LOCAL'],
  [['pull', 'a', 'b', 'c'], 'pull takes a NAME and at most one LOCAL'],
  [['about', '--serial', ''], '--serial is blank; pass a serial `adb devices` lists, or leave the flag out'],
  [['find', 'a', '--serial', ' '], '--serial is blank; pass a serial `adb devices` lists, or leave the flag out'],
])('refuses %j with the usage, and why under it', async (args, reason) => {
  const { code, stderr, said } = await adb('exit 1', ...args);

  expect(code).toBe(1);
  expect(stderr).toContain('pnpm phone screen-off [OPTIONS]');
  expect(stderr.endsWith(`\n\n${reason}\n`), stderr).toBe(true);
  expect(said).toBeUndefined();
});

test.each([[['about', '--serial']], [['about', '--nope']]])(
  '%j exits 1 with a message, not a stack trace',
  async (args) => {
    const { code, stderr, said } = await adb('exit 1', ...args);

    expect(code).toBe(1);
    expect(stderr).not.toContain('    at ');
    expect(said).toBeUndefined();
  },
);

test.each([
  ['screen-off', 'off'],
  ['screen-on', 'on'],
])('%s runs ScreenPower %s on the phone named', async (command, power) => {
  const { code, said } = await adb('exit 0', command, '--serial', 'PHONE');

  expect(code).toBe(0);
  expect(said?.slice(0, 4)).toStrictEqual(['-s', 'PHONE', 'shell', 'echo']);
  expect(said?.slice(-3)).toStrictEqual(['/', 'ScreenPower', power]);
});

test.each([[['about']], [['screen-off']], [['screen-on']]])(
  '%j refuses a phone reached other than over USB, asking it nothing',
  async (args) => {
    vi.stubEnv('DEVPATH', 'unknown');
    onTestFinished(() => void vi.unstubAllEnvs());

    const { code, stderr, said } = await adb('exit 0', ...args);

    expect(code).toBe(1);
    expect(stderr).toContain('the phone is reached other than over USB');
    expect(said).toBeUndefined();
  },
);

test.each([[['find', 'PGSStats.json']], [['pull', 'PGSStats.json']]])(
  '%j runs on a phone reached over wireless debugging',
  async (args) => {
    vi.stubEnv('DEVPATH', 'unknown');
    onTestFinished(() => void vi.unstubAllEnvs());

    const { stderr, said } = await adb('exit 1', ...args);

    expect(stderr).not.toContain('other than over USB');
    expect(said?.[0], 'the phone was asked nothing').toBe('shell');
  },
);

// `about` asks `adb` for the phone's USB path first and the others for its state, by which `find` and `pull` name what
// is wrong rather than the search it stopped.
const COMMANDS = [[['about']], [['find', 'foo.json']], [['pull', 'foo.json']]];

test.each(COMMANDS)('%j says to install an adb it cannot find', async (args) => {
  const { code, stderr } = await phone(emptyBin(), args);

  expect(code).toBe(1);
  expect(stderr).toBe("could not run adb (spawn adb ENOENT); install Android's platform tools and put adb on PATH\n");
});

/** Refused in the words of `adb` 34.0.4, which `get-state` and `get-devpath` put after `error:` and the rest `adb:`. */
const refusing = (reason: string) =>
  `case "$1" in shell|pull) echo 'adb: ${reason}' >&2 ;; *) echo 'error: ${reason}' >&2 ;; esac\nexit 1\n`;

test.each(COMMANDS)('%j names the serials to choose from where several phones are attached', async (args) => {
  const bin = emptyBin();
  const listed =
    'List of devices attached\\n0A1B2C\\tdevice\\nadb-3D4E5F-a1B2c3 (2)._adb-tls-connect._tcp\\tdevice\\n\\n';
  writeFileSync(
    join(bin, 'adb'),
    `#!/bin/sh\n[ "$*" = devices ] && printf '${listed}' && exit\n${refusing('more than one device/emulator')}`,
    { mode: 0o755 },
  );

  const { code, stderr } = await phone(bin, args);

  expect(code).toBe(1);
  expect(stderr).toBe(
    'more than one phone is attached; pass --serial with one of: ' +
      '0A1B2C, adb-3D4E5F-a1B2c3 (2)._adb-tls-connect._tcp\n',
  );
});

test.each(COMMANDS)('%j with no phone attached says so, and not what it would have run', async (args) => {
  const bin = emptyBin();
  writeFileSync(join(bin, 'adb'), `#!/bin/sh\n${refusing('no devices/emulators found')}`, { mode: 0o755 });

  const { code, stderr } = await phone(bin, args);

  expect(code).toBe(1);
  expect(stderr).toMatch(/^adb get-(state|devpath): error: no devices\/emulators found\n$/);
});

test("reports adb's failure and exits 1", async () => {
  const { code, stderr } = await adb(
    `echo "adb: device 'PHONE' not found" >&2; exit 1`,
    'screen-off',
    '--serial',
    'PHONE',
  );

  expect(code).toBe(1);
  expect(stderr).toContain("ScreenPower off: adb: device 'PHONE' not found");
});

/**
 * `Device.about` fires `getprop`, `wm size` and `dumpsys battery` in parallel as three separate `adb` processes, so
 * the shim has to tell them apart. With `--serial PHONE` the arguments arrive as `-s PHONE shell <cmd> ...`, which
 * puts the subcommand at `$4`. Each call writes its own `args` file and the last to finish overwrites what was there,
 * so the test reads the formatted stdout instead — one field a line, each from one of the three answered calls.
 */
const aboutShim = (props: string) => `
case "$4" in
  getprop) printf '${props}' ;;
  wm) echo 'Physical size: 1344x2992' ;;
  dumpsys) echo '  level: 85' ;;
esac
`;

test('about prints the maker, model, Android version, screen and battery', async () => {
  const { code, stdout } = await adb(
    aboutShim(
      '[ro.product.manufacturer]: [Google]\\n[ro.product.model]: [Pixel 8 Pro]\\n[ro.build.version.release]: [14]\\n',
    ),
    'about',
    '--serial',
    'PHONE',
  );

  expect(code).toBe(0);
  expect(stdout).toContain('maker: Google');
  expect(stdout).toContain('model: Pixel 8 Pro');
  expect(stdout).toContain('android: 14');
  expect(stdout).toContain('screen: 1344x2992');
  expect(stdout).toContain('battery: 85%');
});

test('--debug writes the phone log to stderr, each call timed and sized but none of what came back', async () => {
  const props = '[ro.product.model]: [Pixel 8 Pro]\\n';
  const quiet = await adb(aboutShim(props), 'about', '--serial', 'PHONE');
  const { code, stdout, stderr } = await adb(aboutShim(props), 'about', '--serial', 'PHONE', '--debug');

  expect(quiet.stderr, 'without --debug').toBe('');
  expect(code).toBe(0);
  expect(stdout).toBe('model: Pixel 8 Pro\nscreen: 1344x2992\nbattery: 85%\n');

  const lines = stderr.trimEnd().split('\n');

  expect(lines).toHaveLength(4);
  expect(lines[0]).toMatch(/^\+\d+\.\d{3}s phone adb \{ command: 'get-devpath', ms: \d+ \}$/);

  // In whichever order the three calls `about` makes at once came back.
  expect(lines.slice(1)).toStrictEqual(
    expect.arrayContaining([
      expect.stringMatching(/^\+\d+\.\d{3}s phone shell \{ command: 'dumpsys battery', ms: \d+, bytes: 12 \}$/),
      expect.stringMatching(/^\+\d+\.\d{3}s phone shell \{ command: 'getprop', ms: \d+, bytes: 34 \}$/),
      expect.stringMatching(/^\+\d+\.\d{3}s phone shell \{ command: 'wm size', ms: \d+, bytes: 25 \}$/),
    ]),
  );
  expect(stderr, 'what the phone answered, or its serial').not.toMatch(/Pixel|PHONE/);
});

test.each([
  ['what adb wrote', `echo "error: device 'MADEUPSERIAL' not found" >&2; exit 1`, ['--serial', 'MADEUPSERIAL'], {}],
  ['the command that failed', 'exit 1', ['--serial', 'MADEUPSERIAL'], {}],
  [
    'what adb wrote of the phone the environment names',
    `echo "error: device '$ANDROID_SERIAL' not found" >&2; exit 1`,
    [],
    { ANDROID_SERIAL: 'MADEUPSERIAL' },
  ],
  [
    'the list of phones attached',
    `[ "$1" = devices ] && printf 'List of devices attached\\nMADEUPSERIAL\\tdevice\\nMADEUPTOO\\tdevice\\n' && exit
echo 'error: more than one device/emulator' >&2
exit 1`,
    [],
    {},
  ],
])('--debug keeps a serial in %s out of the phone log, and the reader is told it', async (_, then, args, env) => {
  Object.entries(env).forEach(([name, value]) => vi.stubEnv(name, value));
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });

  const { code, stderr } = await adb(then, 'about', ...args, '--debug');
  const [logged, told] = [true, false].map((entry) =>
    stderr.split('\n').filter((line) => /^\+\d+\.\d{3}s /.test(line) === entry),
  );

  expect(code).toBe(1);
  expect(logged?.filter((line) => line.includes(' warn phone shell '))).not.toHaveLength(0);
  expect(logged?.join('\n')).not.toContain('MADEUP');
  expect(told?.join('\n')).toContain('MADEUPSERIAL');
});

test('about leaves out a field the phone did not name', async () => {
  const { code, stdout } = await adb(
    aboutShim('[ro.product.manufacturer]: [Google]\\n[ro.build.version.release]: [14]\\n'),
    'about',
    '--serial',
    'PHONE',
  );

  expect(code).toBe(0);
  expect(stdout).toContain('maker: Google');
  expect(stdout).not.toContain('model:');
  expect(stdout).toContain('android: 14');
  expect(stdout).toContain('screen: 1344x2992');
  expect(stdout).toContain('battery: 85%');
});

// `$2` is the command passed to `adb shell`, as `Device.locate` writes it, where no `--serial` is given: `content` is
// MediaStore's query and `stat` is the newest-wins check `locate` runs over the paths it returned.
test('find prints the path of the newest file the phone has', async () => {
  const then = `case "$2" in
    content) echo 'Row: 0 _data=/sdcard/Download/foo.json' ;;
    stat) echo '1700000000 /sdcard/Download/foo.json' ;;
  esac`;
  const { code, stdout, stderr } = await adb(then, 'find', 'foo.json');

  expect(code, stderr).toBe(0);
  expect(stdout).toBe('/sdcard/Download/foo.json\n');
});

/**
 * The computer's own `find` over a directory standing in for the phone's storage, with no MediaStore to ask, so that
 * what `find` makes of the name is what is tested. `stat` is a stand-in, since macOS's takes other flags.
 */
test.each([
  ['IMG [2].jpg', 'IMG [2].jpg'],
  ['back\\slash.txt', 'back\\slash.txt'],
  ['*.json', undefined],
  ['plain.jso?', undefined],
])('find takes %j as a name rather than a pattern', async (name, found) => {
  const sdcard = mkdtempSync(join(tmpdir(), 'sdcard-'));
  onTestFinished(() => rmSync(sdcard, { recursive: true, force: true }));

  for (const file of ['plain.json', 'IMG [2].jpg', 'IMG 2.jpg', 'back\\slash.txt', 'backslash.txt']) {
    writeFileSync(join(sdcard, file), '');
  }

  const then = `PATH="$PATH:/usr/bin:/bin"
    [ "$1" = shell ] || exit 0
    shift
    stat() { shift 2; printf '1700000000 %s\\n' "$@"; }
    eval "$(printf '%s' "$*" | sed "s#/sdcard/#${sdcard}/#g")"`;
  const { stdout, stderr } = await adb(then, 'find', name);

  expect(stdout, stderr).toBe(found === undefined ? '' : `${join(sdcard, found)}\n`);
});

test('find exits 1 naming the file where the phone does not have it', async () => {
  const { code, stdout, stderr } = await adb('exit 0', 'find', 'foo.json');

  expect(code).toBe(1);
  expect(stdout).toBe('');
  expect(stderr).toContain('foo.json');
  expect(stderr).toContain('not found');
});

/**
 * MediaStore rows for the content query, a `<time> <path>` line for the stat that reads them, and `exit 0` for the
 * pull itself. `$1` is `-s` on `--serial`, `shell` otherwise; stripping the serial prefix leaves `shell` or `pull`
 * at `$1`, and the first argument of the shell command at `$2`, so one case keys on each.
 */
const LOCATED_AND_PULLED = `
if [ "$1" = -s ]; then shift 2; fi
case "$1" in
  shell)
    case "$2" in
      content) printf 'Row: 0 _data=/sdcard/Download/foo.bin\\n' ;;
      stat) printf '1700000000 /sdcard/Download/foo.bin\\n' ;;
    esac
    ;;
  pull) exit 0 ;;
esac
`;

test('pull finds the newest file and pulls it to the current directory', async () => {
  const { code, stdout, calls } = await adbMulti(LOCATED_AND_PULLED, 'pull', 'foo.bin');

  expect(code).toBe(0);
  expect(stdout.trim()).toBe('foo.bin');

  const pull = calls.find((call) => call[0] === 'pull');
  expect(pull).toStrictEqual(['pull', '/sdcard/Download/foo.bin', 'foo.bin']);
});

test('pull passes --serial through to both the locate and the pull', async () => {
  const { code, stdout, calls } = await adbMulti(LOCATED_AND_PULLED, 'pull', 'foo.bin', 'out.bin', '--serial', 'PHONE');

  expect(code).toBe(0);
  expect(stdout.trim()).toBe('out.bin');
  expect(calls.every((call) => call[0] === '-s' && call[1] === 'PHONE')).toBe(true);

  const pull = calls.find((call) => call[2] === 'pull');
  expect(pull).toStrictEqual(['-s', 'PHONE', 'pull', '/sdcard/Download/foo.bin', 'out.bin']);
});

test('pull prints LOCAL/basename(remote) when LOCAL names an existing directory', async () => {
  // `adb pull` writes a directory destination as `<dir>/basename(remote)`; the printed path tracks that so the caller
  // can act on the real file rather than the folder it asked for.
  const dir = mkdtempSync(join(tmpdir(), 'pull-dest-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const { code, stdout } = await adbMulti(LOCATED_AND_PULLED, 'pull', 'foo.bin', dir);

  expect(code).toBe(0);
  expect(stdout.trim()).toBe(join(dir, 'foo.bin'));
});

test('pull exits 1 and names the file where the phone has none', async () => {
  // MediaStore and `find` both come back empty, so `locate` returns null without ever calling `stat` or `pull`.
  const { code, stdout, stderr, calls } = await adbMulti('', 'pull', 'missing.bin');

  expect(code).toBe(1);
  expect(stdout).toBe('');
  expect(stderr).toContain('"missing.bin"');
  expect(calls.some((call) => call[0] === 'pull')).toBe(false);
});

test('pull exits 1 and reports what `adb pull` said when the pull itself fails', async () => {
  const { code, stderr } = await adbMulti(
    `
if [ "$1" = -s ]; then shift 2; fi
case "$1" in
  shell)
    case "$2" in
      content) printf 'Row: 0 _data=/sdcard/Download/foo.bin\\n' ;;
      stat) printf '1700000000 /sdcard/Download/foo.bin\\n' ;;
    esac
    ;;
  pull)
    echo "adb: error: remote object '/sdcard/Download/foo.bin' does not exist" >&2
    exit 1
    ;;
esac
`,
    'pull',
    'foo.bin',
  );

  expect(code).toBe(1);
  expect(stderr).toContain("adb: error: remote object '/sdcard/Download/foo.bin' does not exist");
});

test('--debug logs a failed pull without what `adb pull` said, which names where the file was to go', async () => {
  const { code, stderr } = await adbMulti(
    `
case "$1" in
  shell)
    case "$2" in
      content) printf 'Row: 0 _data=/sdcard/Download/foo.bin\\n' ;;
      stat) printf '1700000000 /sdcard/Download/foo.bin\\n' ;;
    esac
    ;;
  pull)
    echo "adb: error: cannot create '/home/trainer/foo.bin': Permission denied" >&2
    exit 1
    ;;
esac
`,
    'pull',
    'foo.bin',
    '/home/trainer/foo.bin',
    '--debug',
  );
  const warned = stderr.split('\n').filter((line) => / warn phone /.test(line));

  expect(code).toBe(1);
  expect(warned).toStrictEqual([
    expect.stringMatching(
      /^\+\d+\.\d{3}s warn phone adb \{ command: 'pull \/sdcard\/Download\/foo\.bin', ms: \d+ \} adb pull failed; /,
    ),
  ]);
  expect(warned.join('\n')).not.toContain('trainer');
  expect(stderr, 'as the reader is told').toContain("cannot create '/home/trainer/foo.bin'");
});
