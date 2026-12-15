/**
 * `scripts/build-dex.mts` driven as a subprocess, as far as it goes without a JDK or the network: what it is given is
 * read before D8 is fetched, and D8's download, its one network call, is answered by a preloaded `fetch`. Building
 * the dex itself, which needs the real D8 and a JDK, is `pnpm lint:dex`'s to check, in CI.
 *
 * Each run starts in an empty directory of its own, because the D8 cache is relative to the one a script runs in: a
 * run that found D8 already there would not download it, and one that downloaded it would leave a copy behind.
 */

import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, expect, test } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../../../scripts/build-dex.mts', import.meta.url));

const D8 = 'https://maven.google.com/com/android/tools/r8/8.13.25/r8-8.13.25.jar';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

/** The script run with `args`, `fetch` answering as `answer` has it, where one is given. */
async function run(args: string[], answer?: string) {
  const cwd = mkdtempSync(join(tmpdir(), 'build-dex-test-'));
  const stub = answer === undefined ? [] : ['--import', `data:text/javascript,${encodeURIComponent(answer)}`];

  directories.push(cwd);

  return promisify(execFile)(process.execPath, [...stub, SCRIPT, ...args], { cwd }).then(
    (output) => ({ code: 0, ...output }),
    (error: { code: number; stderr: string }) => error,
  );
}

// Refused in a line rather than thrown by `parseArgs` as a stack trace.
test.each([
  [['--chek'], "Unknown option '--chek'"],
  [['--check=yes'], "Option '--check' does not take an argument"],
  [['ScreenPower.java'], "Unexpected argument 'ScreenPower.java'. This command does not take positional arguments"],
])('refuses %j in a line', async (args, refusal) => {
  const { code, stderr } = await run(args);

  expect(code).toBe(1);
  expect(stderr).toBe(`${refusal}\n`);
});

// Said in a line under the `Downloading` one rather than thrown as a stack trace with its causes.
test.each([
  ['a download that fails', "globalThis.fetch = async () => { throw new TypeError('fetch failed') }", 'fetch failed'],
  ['a download that is not D8', "globalThis.fetch = async () => new Response('not a jar')", 'not D8 8.13.25'],
])('says %s in a line', async (_, answer, reason) => {
  const { code, stderr } = await run(['--check'], answer);

  expect(code).toBe(1);
  expect(stderr).toBe(`Downloading ${D8}\n${D8}: ${reason}\n`);
});
