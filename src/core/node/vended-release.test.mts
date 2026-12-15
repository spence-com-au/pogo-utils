import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { writeRelease } from './vended-release.mts';

const release = { version: 'r9', url: 'https://github.com/example/releases/tag/r9' };
const FIRST_SEEN = '2026-10-12T16:00:59.536Z';

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vended-release-'));
  file = join(dir, 'release.json');
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true });
});

test('a release the file already holds is written back unchanged, newline-terminated', () => {
  const text = `${JSON.stringify({ ...release, firstSeen: FIRST_SEEN }, null, 2)}\n`;

  writeFileSync(file, text);
  writeRelease(file, release, 'Coin Bag');
  expect(readFileSync(file, 'utf8')).toBe(text);
  expect(console.log).toHaveBeenCalledWith(`${file}: Coin Bag r9`);
});

test('a release the file does not hold is stamped with the clock', () => {
  writeFileSync(
    file,
    JSON.stringify({ version: 'r8', url: 'https://github.com/example/releases/tag/r8', firstSeen: FIRST_SEEN }),
  );
  writeRelease(file, release, 'Coin Bag');
  expect(JSON.parse(readFileSync(file, 'utf8')).firstSeen).not.toBe(FIRST_SEEN);
});
