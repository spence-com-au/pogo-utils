/**
 * The command that reads the window in front's views, run by a local `sh` standing in for the phone's shell, as
 * `screen-power.test.mts` runs its own: the dex it writes must be the committed one, and what it prints the answer.
 */

import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, onTestFinished, test } from 'vitest';

import { viewsOf } from './views.mts';

const DEX = readFileSync(new URL('views/Views.dex', import.meta.url));

test('writes the dex whole, runs it and answers with what it printed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'views-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));

  // `app_process` stands for a shell of its own printing its classpath and arguments, read once it is set.
  const shell = async (args: readonly string[]) => {
    const command = args
      .join(' ')
      .replaceAll('/data/local/tmp', dir)
      .replace('app_process', `sh -c 'echo "<node text=\\"$CLASSPATH $*\\">"' app_process`);

    return new TextEncoder().encode((await promisify(execFile)('sh', ['-c', command])).stdout);
  };

  const dex = join(dir, 'pogo-utils-views.dex');

  expect((await viewsOf({ shell }, DEX)).trim()).toBe(`<node text="${dex} / Views">`);
  expect(readFileSync(dex)).toStrictEqual(DEX);
});
