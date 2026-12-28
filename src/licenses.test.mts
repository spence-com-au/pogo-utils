/** Which packages `licenses.txt` covers, and that one with no license to publish fails the build. */

import { VENDORED } from './artifact.mts';
import { licensesOf, packageOf, packagesInside } from './licenses.mts';
import { TESSERACT_VENDOR } from './generated.ts';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, expect, test } from 'vitest';

const made: string[] = [];

afterEach(() => {
  for (const dir of made.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A `node_modules` holding `files`, by path, removed after the test. */
function installed(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'licenses-'));
  made.push(root);

  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(root, 'node_modules', path)), { recursive: true });
    writeFileSync(join(root, 'node_modules', path), contents);
  }

  return join(root, 'node_modules');
}

const manifest = (name: string) => JSON.stringify({ name, version: '1.0.0' });

test('a file belongs to the innermost package around it, and one of the site’s own to none', () => {
  expect(packageOf('node_modules/.pnpm/a@1/node_modules/a/dist/a.js')).toBe('node_modules/.pnpm/a@1/node_modules/a');
  expect(packageOf('node_modules/@scope/b/index.js')).toBe('node_modules/@scope/b');
  expect(packageOf('src/main.tsx')).toBeUndefined();
});

test('each package is listed once by name, whatever its license file is called, and the site’s own files not at all', () => {
  const at = installed({
    'b/package.json': manifest('b'),
    'b/license': 'License of b\n',
    '@scope/a/package.json': manifest('@scope/a'),
    '@scope/a/LICENCE.md': 'License of a\n',
    '@scope/a/NOTICE': 'Notice of a\n',
  });

  expect(licensesOf(['src/main.tsx', `${at}/b/one.js`, `${at}/b/two.js`, `${at}/@scope/a/index.js`])).toBe(
    '@scope/a 1.0.0\n==============\n\nLicense of a\n\nNotice of a\n\n\nb 1.0.0\n=======\n\nLicense of b\n',
  );
});

test('a package with no license fails rather than going out without one', () => {
  const at = installed({ 'a/package.json': manifest('a'), 'a/README.md': 'MIT' });

  expect(() => licensesOf([`${at}/a/index.js`])).toThrow('The site ships a, and');
});

test('the packages inside tesseract.js’s worker are read off its source map', () => {
  const worker = VENDORED[`${TESSERACT_VENDOR}worker.min.js`] ?? '';

  expect([...new Set(packagesInside(worker).map((dir) => basename(dir)))].sort()).toEqual([
    'bmp-js',
    'idb-keyval',
    'is-url',
    'regenerator-runtime',
    'wasm-feature-detect',
    'zlibjs',
  ]);
});
