/**
 * `scripts/check-game-master.mts` driven as a subprocess, for the reason `src/event-scripts.test.mts` gives: its work
 * is at the top level, and its exit code is what fails the Vend workflow. Its one `fetch` is answered by a preload.
 */

import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from 'vitest';

const SCRIPT = join(import.meta.dirname, '../scripts/check-game-master.mts');

const FETCH_STUB = `data:text/javascript,${encodeURIComponent(
  'globalThis.fetch = async () => new Response(process.env.UPSTREAM)',
)}`;

/** The script's exit code and output with the game master last dumped `days` ago. */
function check(days: number) {
  const uploadTime = String(Date.now() - days * 24 * 60 * 60 * 1000);
  const env = { ...process.env, UPSTREAM: JSON.stringify({ batchId: '1798061602638', uploadTime }) };

  return promisify(execFile)(process.execPath, ['--import', FETCH_STUB, SCRIPT], { env, timeout: 20_000 }).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    (error: { code: number; stdout: string; stderr: string }) => error,
  );
}

test('a game master dumped within ten days passes, and says when', async () => {
  const { code, stdout, stderr } = await check(9);

  expect({ code, stderr }).toEqual({ code: 0, stderr: '' });
  expect(stdout).toMatch(/^The game master was last dumped at \S+Z, as batch 1798061602638\n$/);
});

test('one dumped longer ago fails on one line, with no stack trace', async () => {
  const { code, stdout, stderr } = await check(11);

  expect({ code, stdout }).toEqual({ code: 1, stdout: '' });
  expect(stderr).toMatch(/^The game master was last dumped at \S+Z, over 10 days ago, [^\n]+\n$/);
});
