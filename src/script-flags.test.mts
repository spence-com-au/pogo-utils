/**
 * The scripts that do one thing and take next to no flags, held to refusing what they do not take before they do it, so
 * that `pnpm prune:events --dry-run` does not prune. Driven as subprocesses for the reason `src/event-scripts.test.mts`
 * gives, in an empty directory with a `fetch` that fails, so that one which began its work first would fail on that
 * instead. Every script with a `--help`, these and those that take commands, is held to answering `-h` as well, and the
 * vends to saying on one line that a site could not be reached.
 */

import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

  return script && /^(check:|prune:|serve$|vend:|lint:xml$)/.test(name) ? [[name, join(ROOT, script)] as const] : [];
});

/** Off the usage in each script's own header, so that a script added later is held to it as well. */
const HELPED = readdirSync(join(ROOT, 'scripts'))
  .filter((name) => name.endsWith('.mts'))
  .filter((name) => usageOf(pathToFileURL(join(ROOT, 'scripts', name)).href).includes('`--help`'));

const NO_NETWORK = `data:text/javascript,globalThis.fetch = async () => { throw new Error('fetched') }`;

/** The script's exit code and output with `preload` run ahead of it. */
const run = (cwd: string, preload: string, script: string, ...args: string[]) =>
  promisify(execFile)(process.execPath, ['--import', preload, script, ...args], { cwd, timeout: 20_000 }).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    (error: { code: number; stdout: string; stderr: string }) => error,
  );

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

    const [refused, stray, helped] = await Promise.all([
      run(cwd, NO_NETWORK, script, '--dry-run'),
      run(cwd, NO_NETWORK, script, 'now'),
      run(cwd, NO_NETWORK, script, '--help'),
    ]);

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

/** Fails as Node's own `fetch` does where a host's name cannot be looked up. */
const UNREACHABLE = `data:text/javascript,${encodeURIComponent(`
  globalThis.fetch = async (url) => {
    throw new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND ' + new URL(url).hostname) });
  };
`)}`;

test.each(SCRIPTS.filter(([name]) => name.startsWith('vend:')))(
  '`pnpm %s` names the address it could not reach, with no stack trace, and writes nothing',
  async (_, script) => {
    const cwd = mkdtempSync(join(tmpdir(), 'pogo-vend-'));
    onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));

    // What two of them read ahead of the network: the events vend lists the GPX files Git tracks, and the silhouettes
    // vend takes the icons to ask for from the game master.
    execFileSync('git', ['init', '--quiet'], { cwd });
    mkdirSync(join(cwd, 'data'));

    const gameMaster = join(cwd, 'data/game-master.json');
    const forms = [{ species: 'Bulbasaur', icon: 'pm1.icon.png' }];
    const contents = JSON.stringify({ species: ['Bulbasaur'], forms, megas: [] });

    writeFileSync(gameMaster, contents);

    const { code, stderr } = await run(cwd, UNREACHABLE, script);

    expect(code).toBe(1);
    expect(stderr).toMatch(/^ *(https:\/\/([^/]+)\S+): fetch failed: getaddrinfo ENOTFOUND \2(;.*)?$/m);
    expect(stderr).not.toMatch(/^ +at |^Node\.js v/m);
    expect(readdirSync(cwd).sort()).toEqual(['.git', 'data']);
    expect(readdirSync(join(cwd, 'data'))).toEqual(['game-master.json']);
    expect(readFileSync(gameMaster, 'utf8')).toBe(contents);
  },
);

test.each(HELPED)('`%s -h` prints the usage, which names it, as `--help` does', async (name) => {
  const script = join(ROOT, 'scripts', name);
  const help = (flag: string) => promisify(execFile)(process.execPath, [script, flag], { timeout: 20_000 });
  const [short, long] = await Promise.all([help('-h'), help('--help')]);

  expect(short).toStrictEqual(long);
  expect(short.stdout).toMatch(/^Usage[^]*`-h`/);
});
