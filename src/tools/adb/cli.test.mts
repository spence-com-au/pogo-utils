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

test.each([[[]], [['help']], [['--help']], [['screen-off', '--help']], [['about', '--help']]])(
  '%j prints the usage',
  async (args) => {
    const { code, stdout, said } = await adb('exit 1', ...args);

    expect(code).toBe(0);
    expect(stdout).toContain('pnpm phone screen-off [OPTIONS]');
    expect(stdout).toContain('pnpm phone about [OPTIONS]');
    expect(said).toBeUndefined();
  },
);

test.each([[['screen-dim']], [['screen-off', 'now']]])('refuses %j with the usage', async (args) => {
  const { code, stderr, said } = await adb('exit 1', ...args);

  expect(code).toBe(1);
  expect(stderr).toContain('pnpm phone screen-off [OPTIONS]');
  expect(said).toBeUndefined();
});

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
