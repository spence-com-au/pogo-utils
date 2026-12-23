/**
 * The commands `package.json` declares under `bin`, run as they are typed: `pnpm battle` and the rest are no scripts,
 * so pnpm runs the one of that name in `node_modules/.bin`. pnpm links no package's own `bin` there, which is why the
 * package depends on itself through `link:.`. The CLI suites run each script with `node`, so a `bin` path gone wrong,
 * the self-link dropped or a script without the `#!/usr/bin/env node` its launcher reads fails here alone. So does what
 * pnpm itself writes where only the command's output should be.
 */

import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

// A project that `pnpm-workspace.yaml` sets up as it does this one, its install not yet made, which pnpm makes before
// the command as it does one a pull has left out of date. What it depends on is a directory beside it, so nothing is
// downloaded.
test('a command that pnpm installs before running has standard output to itself', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'pogo-bin-'));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));

  const stale = { name: 'stale', private: true, packageManager, scripts: { say: 'echo said' } };

  mkdirSync(join(cwd, 'beside'));
  writeFileSync(join(cwd, 'beside', 'package.json'), JSON.stringify({ name: 'beside', version: '1.0.0' }));
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ ...stale, dependencies: { beside: 'link:beside' } }));
  copyFileSync(join(ROOT, 'pnpm-workspace.yaml'), join(cwd, 'pnpm-workspace.yaml'));

  // The lockfile alone, which pnpm refuses to install without in CI.
  await promisify(execFile)('pnpm', ['install', '--lockfile-only'], { cwd });

  // pnpm turns its check of the install off for what it runs, this test among it.
  const env = { ...process.env, pnpm_config_verify_deps_before_run: 'install' };
  const { stdout, stderr } = await promisify(execFile)('pnpm', ['say'], { cwd, env });

  expect(stdout).toBe('said\n');
  expect(stderr, 'pnpm installed nothing, so this says nothing of where it tells of it').toContain('+ beside');
});
