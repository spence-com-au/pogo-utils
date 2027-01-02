import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { redirectOf, writeRelease } from './vended-release.mts';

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
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true });
});

test('a release the file already holds is written back unchanged, newline-terminated', () => {
  const text = `${JSON.stringify({ ...release, firstSeen: FIRST_SEEN }, null, 2)}\n`;

  writeFileSync(file, text);
  writeRelease(file, release, 'Coin Bag');
  expect(readFileSync(file, 'utf8')).toBe(text);
  expect(console.log).toHaveBeenCalledWith(`${file}: unchanged, Coin Bag r9`);
});

test('a release the file does not hold is stamped with the clock, and told of beside the one before it', () => {
  writeFileSync(
    file,
    JSON.stringify({ version: 'r8', url: 'https://github.com/example/releases/tag/r8', firstSeen: FIRST_SEEN }),
  );
  writeRelease(file, release, 'Coin Bag');
  expect(JSON.parse(readFileSync(file, 'utf8')).firstSeen).not.toBe(FIRST_SEEN);
  expect(console.log).toHaveBeenCalledWith(`${file}: changed, Coin Bag r8 → r9\n  ${release.url}`);
});

test('a redirect is answered with where it goes, made absolute against the URL asked', async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 302, headers: { location: '/download64' } }));

  vi.stubGlobal('fetch', fetch);
  await expect(redirectOf('https://www.pgsharp.com/download')).resolves.toBe('https://www.pgsharp.com/download64');
  expect(fetch).toHaveBeenCalledWith('https://www.pgsharp.com/download', { redirect: 'manual' });
});

test('a site that cannot be reached is named with why', async () => {
  const cause = new Error('getaddrinfo ENOTFOUND example.com');

  vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('fetch failed', { cause })));
  await expect(redirectOf('https://example.com/latest')).rejects.toThrow(
    /^https:\/\/example\.com\/latest: fetch failed: getaddrinfo ENOTFOUND example\.com$/,
  );
});

test('a response that is not a redirect names its status', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 200, statusText: 'OK' }));
  await expect(redirectOf('https://example.com/latest')).rejects.toThrow(
    /^https:\/\/example\.com\/latest: 200 OK, not a redirect$/,
  );
});

test('a redirect without a `Location` is not one', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 302 }));
  await expect(redirectOf('https://example.com/latest')).rejects.toThrow(
    /^https:\/\/example\.com\/latest: 302, not a redirect$/,
  );
});
