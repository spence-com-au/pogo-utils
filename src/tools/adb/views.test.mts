/**
 * The commands that read the window in front's views and write to its text box, run by a local `sh` standing in for the
 * phone's shell, as `screen-power.test.mts` runs its own: the dex it writes must be the committed one, what it prints
 * the answer, and the text it is given whole.
 */

import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, onTestFinished, test } from 'vitest';

import { viewsOf, writeText } from './views.mts';

const DEX = readFileSync(new URL('views/Views.dex', import.meta.url));

/** A `sh` standing in for the phone's shell, and where on it the dex goes. */
function phone() {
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

  return { shell, dex: join(dir, 'pogo-utils-views.dex') };
}

test('writes the dex whole, runs it and answers with what it printed', async () => {
  const { shell, dex } = phone();

  expect((await viewsOf({ shell }, DEX)).trim()).toBe(`<node text="${dex} / Views">`);
  expect(readFileSync(dex)).toStrictEqual(DEX);
});

test('text for the box reaches the dex whole, whatever the shell would have made of it', async () => {
  const { shell } = phone();
  const text = 'flabébé\'s %s; $(reboot) `id` "🎃" & Nidoran♀';
  let ran = '';

  await writeText(
    {
      shell: async (args) => {
        const out = await shell(args);
        ran = new TextDecoder().decode(out);

        return out;
      },
    },
    DEX,
    text,
  );

  const [, argument = ''] = /Views (\S+)">/.exec(ran) ?? [];

  expect(Buffer.from(argument, 'base64').toString()).toBe(text);
});
