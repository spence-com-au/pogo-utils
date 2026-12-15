/**
 * `scripts/build-dex.mts` driven as a subprocess, as far as it goes without a JDK or the network: what it is given is
 * read before D8 is fetched or `javac` run. Building the dex itself is `pnpm lint:dex`'s to check, in CI.
 */

import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, test } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../../../scripts/build-dex.mts', import.meta.url));

// Refused in a line rather than thrown by `parseArgs` as a stack trace.
test.each([
  [['--chek'], "Unknown option '--chek'"],
  [['--check=yes'], "Option '--check' does not take an argument"],
  [['ScreenPower.java'], "Unexpected argument 'ScreenPower.java'. This command does not take positional arguments"],
])('refuses %j in a line', async (args, refusal) => {
  const { code, stderr } = await promisify(execFile)(process.execPath, [SCRIPT, ...args]).then(
    (output) => ({ code: 0, ...output }),
    (error: { code: number; stderr: string }) => error,
  );

  expect(code).toBe(1);
  expect(stderr).toBe(`${refusal}\n`);
});
