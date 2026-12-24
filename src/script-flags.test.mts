/**
 * The scripts that do one thing and take next to no flags, held to refusing what they do not take before they do it, so
 * that `pnpm prune:events --dry-run` does not prune. Driven as subprocesses for the reason `src/event-scripts.test.mts`
 * gives, in an empty directory with a `fetch` that fails, so that one which began its work first would fail on that
 * instead. Every script with a `--help`, these and those that take commands, is held to answering `-h` as well.
 */

import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { expect, onTestFinished, test } from 'vitest';
import { usageOf } from './core/node/usage.mts';

const ROOT = join(import.meta.dirname, '..');

const { scripts } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };

/** Off `package.json`, so that a vend added later is held to it as well. */
const SCRIPTS = Object.entries(scripts).flatMap(([name, command]) => {
  const [, script] = /^node (scripts\/[a-z-]+\.mts)$/.exec(command) ?? [];

  return script && /^(prune:|serve$|vend:|lint:xml$)/.test(name) ? [[name, join(ROOT, script)] as const] : [];
});

/** Off the usage in each script's own header, so that a script added later is held to it as well. */
const HELPED = readdirSync(join(ROOT, 'scripts'))
  .filter((name) => name.endsWith('.mts'))
  .filter((name) => usageOf(pathToFileURL(join(ROOT, 'scripts', name)).href).includes('`--help`'));

const NO_NETWORK = `data:text/javascript,globalThis.fetch = async () => { throw new Error('fetched') }`;

test('the scripts are found', () => {
  expect(SCRIPTS.map(([name]) => name)).toEqual(expect.arrayContaining(['lint:xml', 'prune:events', 'serve']));
  expect(SCRIPTS.filter(([name]) => name.startsWith('vend:')).length).toBeGreaterThan(1);
  expect(HELPED).toEqual(expect.arrayContaining(['battle.mts', 'serve.mts', 'shot.mts', 'watch-livepokemap.mts']));
});

test.each(SCRIPTS)(
  '`pnpm %s` refuses a flag it does not take, and helps, having done nothing',
  async (name, script) => {
    const cwd = mkdtempSync(join(tmpdir(), 'pogo-flags-'));
    onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));

    const run = (arg: string) =>
      promisify(execFile)(process.execPath, ['--import', NO_NETWORK, script, arg], { cwd, timeout: 20_000 }).then(
        ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
        (error: { code: number; stdout: string; stderr: string }) => error,
      );
    const [refused, stray, helped] = await Promise.all([run('--dry-run'), run('now'), run('--help')]);

    expect(refused).toMatchObject({ code: 1, stdout: '' });
    expect(refused.stderr).toMatch(/^Usage[^]*\n\nUnknown option '--dry-run'\n$/);
    expect(stray).toMatchObject({ code: 1, stdout: '' });
    expect(stray.stderr).toMatch(/^Usage[^]*\n\nUnexpected argument 'now'[^\n]*\n$/);
    expect(helped).toMatchObject({ code: 0, stderr: '' });
    expect(helped.stdout).toMatch(/^Usage/);
    expect(helped.stdout).toContain(`  pnpm ${name}\n`);
    expect(readdirSync(cwd)).toEqual([]);
  },
);

test.each(HELPED)('`%s -h` prints the usage, which names it, as `--help` does', async (name) => {
  const script = join(ROOT, 'scripts', name);
  const run = (flag: string) => promisify(execFile)(process.execPath, [script, flag], { timeout: 20_000 });
  const [short, long] = await Promise.all([run('-h'), run('--help')]);

  expect(short).toStrictEqual(long);
  expect(short.stdout).toMatch(/^Usage[^]*`-h`/);
});
