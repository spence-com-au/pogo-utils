/**
 * When `pnpm shot` calls the build out of date: a source changed since names itself, and one no page is built from says
 * nothing.
 */

import { newerThanBuild } from './stale.mts';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

/** A checkout holding each of `files`, each last changed that many seconds into 1970. */
function checkout(files: Record<string, number>): string {
  const root = mkdtempSync(join(tmpdir(), 'stale-'));

  onTestFinished(() => rmSync(root, { recursive: true, force: true }));

  for (const [file, seconds] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), '');
    utimesSync(join(root, file), seconds, seconds);
  }

  return root;
}

test('a build newer than every source is up to date', () => {
  const root = checkout({ 'index.html': 1, 'src/main.tsx': 2, 'data/events.json': 3, 'dist/index.html': 4 });

  expect(newerThanBuild(root)).toBeUndefined();
});

test.each(['index.html', 'src/theme.css', 'src/pages/search.tsx', 'src/tools/battle/run.mts', 'data/events.json'])(
  '%s changed since the build is named',
  (file) => {
    expect(newerThanBuild(checkout({ 'src/main.tsx': 1, 'dist/index.html': 2, [file]: 3 }))).toBe(join(file));
  },
);

test('the last of several changed is the one named', () => {
  const root = checkout({ 'dist/index.html': 1, 'src/main.tsx': 2, 'src/search.css': 4, 'src/theme.css': 3 });

  expect(newerThanBuild(root)).toBe(join('src/search.css'));
});

test.each([
  'src/pages/search.test.ts',
  'src/testing/storage.ts',
  'src/battle/test-phone.ts',
  'src/core/node/download.mts',
  'src/tools/shot/plan.mts',
  'src/tools/watch/ntfy.mts',
  'README.md',
])('%s is on no page, so says nothing', (file) => {
  expect(newerThanBuild(checkout({ 'src/main.tsx': 1, 'dist/index.html': 2, [file]: 3 }))).toBeUndefined();
});

test('a build that is missing is left for the server to refuse', () => {
  expect(newerThanBuild(checkout({ 'src/main.tsx': 1 }))).toBeUndefined();
});
