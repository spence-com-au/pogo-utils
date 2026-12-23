/**
 * The commands `package.json` declares under `bin`, run as they are typed: `pnpm battle` and the rest are no scripts,
 * so pnpm runs the one of that name in `node_modules/.bin`. pnpm links no package's own `bin` there, which is why the
 * package depends on itself through `link:.`. The CLI suites run each script with `node`, so a `bin` path gone wrong,
 * the self-link dropped or a script without the `#!/usr/bin/env node` its launcher reads fails here alone. So does what
 * pnpm says for itself landing in the output a command is run for.
 */

import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { expect, onTestFinished, test } from 'vitest';

const ROOT = join(import.meta.dirname, '..');

const { bin, packageManager } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  bin: Record<string, string>;
  packageManager: string;
};

test.each(Object.keys(bin))('`pnpm %s help` prints its usage', async (name) => {
  const { stdout } = await promisify(execFile)('pnpm', [name, 'help'], { cwd: ROOT });

  expect(stdout).toMatch(new RegExp(`^ {2}pnpm ${name} `, 'm'));
});

/**
 * pnpm installs before it runs anything where `node_modules` is behind, as after a pull that changes a dependency, and
 * its log of that in stdout is saved ahead of the backup by `pnpm pgsdata to-dat … > PGSBackup.dat`. The package here
 * has yet to install the one dependency it names, a directory of its own, so the install reaches no network.
 */
test('an install pnpm runs first keeps its log out of what the command prints', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pogo-pnpm-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));

  mkdirSync(join(dir, 'local'));
  writeFileSync(join(dir, 'local', 'package.json'), JSON.stringify({ name: 'local', version: '1.0.0' }));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ packageManager, dependencies: { local: 'link:./local' } }));
  copyFileSync(join(ROOT, 'pnpm-workspace.yaml'), join(dir, 'pnpm-workspace.yaml'));

  // pnpm turns the install off for whatever it runs, this suite under `pnpm test` among it.
  const env = { ...process.env, pnpm_config_verify_deps_before_run: undefined };
  const { stdout } = await promisify(execFile)('pnpm', ['exec', 'node', '-p', '"ran"'], { cwd: dir, env });

  expect(existsSync(join(dir, 'node_modules', 'local')), 'pnpm installed nothing, so there was no log').toBe(true);
  expect(stdout).toBe('ran\n');
});
