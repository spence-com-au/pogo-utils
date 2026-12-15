/**
 * The matrices in `.github/workflows/` against what they stand for.
 *
 * `lint.yaml` runs `pnpm lint:<check>` for each check it names, read against `package.json`'s `lint:*` scripts: a
 * `lint:*` script added without its matrix entry runs locally and never in CI, which nothing else reports — a check
 * missing from the matrix is not a failure but a check that never runs. The two readings are independent on purpose, as
 * in `build.test.mts`: the matrix comes out of the workflow's text and the checks out of `package.json`'s keys.
 *
 * `test.yaml` runs the suite in shards under the CLI's Tesseract, which are held to cover it between them: a shard left
 * out of the matrix drops its files without failing anything. The WebAssembly build the pages read with runs only the
 * tests `INVENTORY_OCR` changes, those `vitest related` finds importing `test-engine.mts`, which holds only while that
 * is the one module reading it. That leg is the one a drop would quietly stop covering, since the CLI is the default a
 * bare run takes, so it is held here too.
 *
 * `vend.yaml` and `prune.yaml` name files by hand: the `paths:` that trigger them, the `files:` each leg of `vend.yaml`
 * commits and the `file_pattern` `prune.yaml` commits. A name left behind by a rename merges clean and fails only on a
 * scheduled run, where `git add` refuses a path that matches nothing, so each is held to match a tracked file. Each
 * leg's `vend:` value is held to a `vend:*` script for the same reason. The other way round, a file the `vend:*` or
 * `prune:*` scripts come to load without its `paths:` entry changes what they write without running them, leaving the
 * change to the next scheduled run, so every file they load is held to match a trigger.
 */

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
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

/**
 * The `ocr` engine and the `pnpm` command of each entry in `test.yaml`'s matrix, which it lists under `include` rather
 * than as a plain list so one entry can set `ocr` where the default leaves it the CLI's Tesseract.
 */
function legs(): { ocr?: string; test?: string }[] {
  const workflow = '.github/workflows/test.yaml';
  const block = /^ +matrix:\n +include:\n([\s\S]*?)\n {4}\w/m.exec(read(workflow))?.[1];

  expect(block, `\`include\` matrix in ${workflow}`).toBeDefined();

  return (block ?? '')
    .split(/^ +- /m)
    .slice(1)
    .map((entry) => ({
      ocr: /^ +ocr: '([\w-]+)'$/m.exec(entry)?.[1],
      test: /^ +test: '(.*)'$/m.exec(entry)?.[1],
    }));
}

/** The `i/n` of each `--shard` `test.yaml` runs. */
const shards = () => [...read('.github/workflows/test.yaml').matchAll(/--shard=(\d+\/\d+)/g)].map(([, shard]) => shard);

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

/** The pathspecs a workflow commits, each `files:` or `file_pattern:` line holding several, separated by spaces. */
const committed = (workflow: string) =>
  [...read(workflow).matchAll(/^ +(?:files|file_pattern): '([^$']+)'$/gm)].flatMap(([, line = '']) => line.split(' '));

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

test('`test.yaml` runs the tests that follow `INVENTORY_OCR` under the WebAssembly engine the pages read with', () => {
  expect(legs().filter(({ ocr }) => ocr === 'wasm')).toStrictEqual([
    { ocr: 'wasm', test: 'exec vitest related --run src/core/node/test-engine.mts' },
  ]);
});

test('`test.yaml` hands each leg its `ocr` as `INVENTORY_OCR`', () => {
  expect(read('.github/workflows/test.yaml')).toMatch(/^ +env:\n +INVENTORY_OCR: '\$\{\{ matrix\.ocr \}\}'$/m);
});

test('`test.yaml` runs every shard of the suite', () => {
  const ran = shards();

  expect(ran).toStrictEqual(ran.map((_, at) => `${at + 1}/${ran.length}`));
  expect(ran.length).toBeGreaterThan(0);
});

test('`test-engine.mts` is the one module reading `INVENTORY_OCR`', () => {
  const reading = (readdirSync(join(ROOT, 'src'), { recursive: true }) as string[])
    .filter((path) => /\.m?tsx?$/.test(path))
    .filter((path) => /env(?:\.|\[')INVENTORY_OCR/.test(read(join('src', path))));

  expect(reading).toStrictEqual([join('core', 'node', 'test-engine.mts')]);
});

test.each(['vend', 'prune'])('`%s.yaml` names only paths that match a tracked file', (name) => {
  const workflow = `.github/workflows/${name}.yaml`;
  const specs = [...triggers(workflow), ...committed(workflow)];

  expect(specs.length).toBeGreaterThan(0);
  expect(untracked(specs)).toStrictEqual([]);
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
