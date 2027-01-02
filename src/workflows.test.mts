/**
 * The matrices in `.github/workflows/` against what they stand for.
 *
 * `lint.yaml` runs `pnpm lint:<check>` for each check it names, read against `package.json`'s `lint:*` scripts: a
 * `lint:*` script added without its matrix entry runs locally and never in CI, which nothing else reports — a check
 * missing from the matrix is not a failure but a check that never runs. The two readings are independent on purpose, as
 * in `build.test.mts`: the matrix comes out of the workflow's text and the checks out of `package.json`'s keys.
 *
 * `test.yaml` runs the suite in as many shards as its matrix lists, which are held to count up from 1: one skipped
 * drops its files without failing anything.
 *
 * `vend.yaml` and `prune.yaml` name files by hand: the `paths:` that trigger them, the `files:` each leg of `vend.yaml`
 * commits and the `file_pattern` `prune.yaml` commits. A name left behind by a rename merges clean and fails only on a
 * scheduled run, where `git add` refuses a path that matches nothing, so each is held to match a tracked file. Each
 * leg's `vend:` value is held to a `vend:*` script for the same reason. The other way round, a file the `vend:*` or
 * `prune:*` scripts come to load without its `paths:` entry changes what they write without running them, leaving the
 * change to the next scheduled run, so every file they load is held to match a trigger.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

import { expect, test } from 'vitest';

const ROOT = join(import.meta.dirname, '..');

const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

/** The entries of the `matrix` key a workflow names, in the order it lists them. */
function matrix(workflow: string, key: string): string[] {
  const block = new RegExp(`^ +matrix:\\n +${key}:\\n((?: +- '[\\w-]+'\\n)+)`, 'm').exec(read(workflow))?.[1];

  expect(block, `\`${key}\` matrix in ${workflow}`).toBeDefined();

  return [...(block ?? '').matchAll(/'([\w-]+)'/g)].map(([, name = '']) => name);
}

/** The `<prefix>:<name>` scripts `package.json` defines, less the `:fix` variants, which rewrite rather than check. */
const scriptsOf = (prefix: string) =>
  Object.keys(scripts)
    .map((script) => new RegExp(`^${prefix}:([\\w-]+)$`).exec(script)?.[1])
    .filter((name) => name !== undefined && name !== 'fix');

/** The pathspecs of `.github/workflows/<workflow>`'s `push` trigger, which Git matches the way `git add` does. */
const triggers = (workflow: string) => {
  const block = /^ +paths:\n((?: +- '.+'\n)+)/m.exec(read(workflow))?.[1];

  expect(block, `\`paths\` in ${workflow}`).toBeDefined();

  return [...(block ?? '').matchAll(/'(.+)'/g)].map(([, path = '']) => path);
};

/** The pathspecs a workflow commits, one list for each `files:` or `file_pattern:`, quoted or folded with `>-`. */
const committed = (workflow: string) =>
  [...read(workflow).matchAll(/^( +)(?:files|file_pattern): (?:'([^$']+)'|>-((?:\n\1 +.+)+))$/gm)].map(
    ([, , quoted, folded = '']) => (quoted ?? folded.trim()).split(/\s+/),
  );

/** The pathspecs among `specs` that match no tracked file. */
const untracked = (specs: string[]) =>
  specs.filter((spec) => execFileSync('git', ['ls-files', '--', spec], { cwd: ROOT, encoding: 'utf8' }) === '');

/** The files `package.json`'s `<prefix>:*` scripts run, each of which is `node <file>`. */
const entriesOf = (prefix: string) =>
  Object.entries(scripts)
    .filter(([script]) => script.startsWith(`${prefix}:`))
    .map(([, command]) => command.replace(/^node /, ''));

/**
 * The files `entries` load as they run, following every relative `import` and `export … from` but an `import type`,
 * which loads nothing.
 */
function loaded(entries: string[]): string[] {
  const seen = new Set<string>();

  const visit = (path: string) => {
    if (seen.has(path)) {
      return;
    }

    seen.add(path);

    for (const [, from, dynamic] of read(path).matchAll(
      /^(?:import(?!\s+type\s)|export)\s[^;]*?\sfrom\s+'(\.{1,2}\/[^']+)'|\bimport\('(\.{1,2}\/[^']+)'\)/gm,
    )) {
      visit(posix.join(posix.dirname(path), from ?? dynamic ?? ''));
    }
  };

  entries.forEach(visit);

  return [...seen];
}

test('`lint.yaml` runs every `lint:*` check `package.json` defines', () => {
  expect(new Set(matrix('.github/workflows/lint.yaml', 'check'))).toStrictEqual(new Set(scriptsOf('lint')));
});

test('`test.yaml` runs every shard of the suite', () => {
  const ran = matrix('.github/workflows/test.yaml', 'shard');

  expect(ran).toStrictEqual(ran.map((_, at) => `${at + 1}`));
});

test.each(['vend', 'prune'])('`%s.yaml` names only paths that match a tracked file', (name) => {
  const workflow = `.github/workflows/${name}.yaml`;
  const files = committed(workflow);

  // Each leg of `vend.yaml`'s matrix names its script under `vend:`, and `prune.yaml` has the one job.
  const legs = read(workflow).match(/^ +vend: /gm)?.length ?? 1;

  expect(files, `what each leg of ${workflow} commits`).toHaveLength(legs);
  expect(untracked([...triggers(workflow), ...files.flat()])).toStrictEqual([]);
});

test.each(['vend', 'prune'])('`%s.yaml` runs when a file its scripts load changes', (name) => {
  const workflow = `.github/workflows/${name}.yaml`;
  const covered = execFileSync('git', ['ls-files', '--', ...triggers(workflow)], { cwd: ROOT, encoding: 'utf8' });
  const entries = entriesOf(name);

  expect(entries.length).toBeGreaterThan(0);
  expect(loaded(entries).filter((path) => !covered.split('\n').includes(path))).toStrictEqual([]);
});

test('`vend.yaml` runs only `vend:*` scripts `package.json` defines', () => {
  const vended = [...read('.github/workflows/vend.yaml').matchAll(/^ +vend: '([\w-]+)'$/gm)].map(
    ([, name = '']) => name,
  );

  expect(vended.length).toBeGreaterThan(0);
  expect(vended.filter((name) => !scriptsOf('vend').includes(name))).toStrictEqual([]);
});
