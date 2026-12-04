/**
 * `scripts/phone.mts` driven as a subprocess, with an `adb` of the test's own first on the path in place of a phone.
 */

import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, test } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../../../scripts/phone.mts', import.meta.url));

/**
 * The script's exit code and output, with an `adb` on the path that writes the arguments it was given, one to a line,
 * to `args` in its directory and then runs `then`. A non-zero exit is an answer here rather than a failure.
 */
async function adb(then: string, ...args: string[]) {
  const bin = mkdtempSync(join(tmpdir(), 'adb-'));
  writeFileSync(join(bin, 'adb'), `#!/bin/sh\nprintf '%s\\n' "$@" > "${bin}/args"\n${then}\n`, { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${dirname(process.execPath)}` };

  const { code, stdout, stderr } = await promisify(execFile)('node', [SCRIPT, ...args], { env }).then(
    (output) => ({ code: 0, ...output }),
    (error: { code: number; stdout: string; stderr: string }) => error,
  );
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
  const bin = mkdtempSync(join(tmpdir(), 'adb-'));
  const shim = `#!/bin/sh
{ for arg in "$@"; do printf '%s\\n' "$arg"; done; printf '\\n'; } >> "${bin}/args"
${then}
`;
  writeFileSync(join(bin, 'adb'), shim, { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${dirname(process.execPath)}` };

  const { code, stdout, stderr } = await promisify(execFile)('node', [SCRIPT, ...args], { env }).then(
    (output) => ({ code: 0, ...output }),
    (error: { code: number; stdout: string; stderr: string }) => error,
  );
  const calls = existsSync(join(bin, 'args'))
    ? readFileSync(join(bin, 'args'), 'utf8')
        .replace(/\n+$/, '')
        .split('\n\n')
        .map((block) => block.split('\n'))
    : [];

  return { code, stdout, stderr, calls };
}

test.each([[[]], [['help']], [['--help']], [['screen-off', '--help']], [['pull', '--help']]])(
  '%j prints the usage',
  async (args) => {
    const { code, stdout, said } = await adb('exit 1', ...args);

    expect(code).toBe(0);
    expect(stdout).toContain('pnpm phone screen-off [OPTIONS]');
    expect(stdout).toContain('pnpm phone pull NAME [LOCAL]');
    expect(said).toBeUndefined();
  },
);

test.each([[['screen-dim']], [['screen-off', 'now']], [['pull']], [['pull', 'a', 'b', 'c']]])(
  'refuses %j with the usage',
  async (args) => {
    const { code, stderr, said } = await adb('exit 1', ...args);

    expect(code).toBe(1);
    expect(stderr).toContain('pnpm phone screen-off [OPTIONS]');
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
