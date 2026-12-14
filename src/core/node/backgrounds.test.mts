/**
 * What a vend of the pictures downloads, keeps and removes, against a made-up upstream with `download` stubbed to
 * record what it was asked for. And whether the vended pictures are the ones the vended game master names.
 */

import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, test, vi } from 'vitest';
import { type GameData } from '../game-master.mts';
import { GAME_MASTER, PICTURES } from '../../generated.ts';
import { blobOf, PICTURE_INDEX, vendPictures } from './backgrounds.mts';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const dirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();

  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true });
  }
});

/** An empty directory to vend into, removed after the test. */
function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pictures-'));

  dirs.push(dir);

  return dir;
}

const bytes = (text: string) => new TextEncoder().encode(text);

/**
 * Upstream as `files` has it, each picture's name against its bytes: what `vendPictures` is handed as wanted, and a
 * `download` that answers from it and records each name it is asked for.
 */
function upstream(files: Record<string, string>) {
  const asked: string[] = [];
  const wanted = new Map(Object.entries(files).map(([name, text]) => [name, blobOf(bytes(text))]));
  const download = vi.fn(async (name: string) => {
    asked.push(name);

    const text = files[name];

    if (text === undefined) {
      throw new Error('404');
    }

    return bytes(text);
  });

  return { asked, wanted, download };
}

const indexOf = (dir: string): unknown => JSON.parse(readFileSync(join(dir, PICTURE_INDEX), 'utf8'));
const pictureIn = (dir: string, name: string) => readFileSync(join(dir, `${name}.png`), 'utf8');

test('a blob is named as git names it, which is how the listing of `pogo_assets` names a file', () => {
  expect(blobOf(bytes(''))).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');
  expect(blobOf(bytes('hello\n'))).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
});

test('downloads every picture into an empty directory, and indexes each by its blob in order', async () => {
  const dir = scratch();
  const { asked, wanted, download } = upstream({ lc_b: 'B', lc_a: 'A', lc_C: 'C' });

  expect(await vendPictures(dir, wanted, download)).toEqual({ fetched: ['lc_C', 'lc_a', 'lc_b'], removed: [] });
  expect(asked.sort()).toEqual(['lc_C', 'lc_a', 'lc_b']);
  expect(pictureIn(dir, 'lc_a')).toBe('A');

  // By code unit, so a capital sorts ahead of every small letter wherever the vend runs.
  expect(Object.keys(indexOf(dir) as object)).toEqual(['lc_C', 'lc_a', 'lc_b']);
  expect(indexOf(dir)).toMatchObject({ lc_a: blobOf(bytes('A')) });
});

test('downloads nothing again while no blob has moved, though the files are only LFS pointers', async () => {
  const dir = scratch();
  const first = upstream({ lc_a: 'A', lc_b: 'B' });

  await vendPictures(dir, first.wanted, first.download);

  // What a checkout that has not pulled LFS holds in place of each picture.
  writeFileSync(join(dir, 'lc_a.png'), 'version https://git-lfs.github.com/spec/v1\n');

  const again = upstream({ lc_a: 'A', lc_b: 'B' });

  expect(await vendPictures(dir, again.wanted, again.download)).toEqual({ fetched: [], removed: [] });
  expect(again.asked).toEqual([]);
});

test('downloads again a picture whose blob moved or whose file is missing, and removes one no longer wanted', async () => {
  const dir = scratch();
  const first = upstream({ lc_a: 'A', lc_b: 'B', lc_c: 'C', lc_gone: 'G' });

  await vendPictures(dir, first.wanted, first.download);
  rmSync(join(dir, 'lc_c.png'));

  // A picture nothing indexes is removed as well, so the directory holds what the index says and no more.
  writeFileSync(join(dir, 'lc_stray.png'), 'S');

  const next = upstream({ lc_a: 'A', lc_b: 'B moved', lc_c: 'C' });

  expect(await vendPictures(dir, next.wanted, next.download)).toEqual({
    fetched: ['lc_b', 'lc_c'],
    removed: ['lc_gone', 'lc_stray'],
  });
  expect(pictureIn(dir, 'lc_b')).toBe('B moved');
  expect(readdirSync(dir).sort()).toEqual([PICTURE_INDEX, 'lc_a.png', 'lc_b.png', 'lc_c.png']);
  expect(Object.keys(indexOf(dir) as object)).toEqual(['lc_a', 'lc_b', 'lc_c']);
});

test('asks a second time for a picture the first pass could not have', async () => {
  const dir = scratch();
  const { asked, wanted, download } = upstream({ lc_a: 'A', lc_b: 'B' });

  vi.spyOn(console, 'error').mockImplementation(() => {});
  download.mockRejectedValueOnce(new Error('ETIMEDOUT'));

  expect((await vendPictures(dir, wanted, download)).fetched).toEqual(['lc_a', 'lc_b']);
  expect(download).toHaveBeenCalledTimes(3);
  expect(asked).toEqual(['lc_b', 'lc_a']);
});

test('refuses bytes that are not the blob the listing names, keeping the copy it had and indexing the rest', async () => {
  const dir = scratch();
  const first = upstream({ lc_a: 'A', lc_b: 'B' });

  await vendPictures(dir, first.wanted, first.download);

  // The listing names a new `lc_a` and `lc_c`, but the server answers each with something else, twice.
  const next = upstream({ lc_a: 'error page', lc_b: 'B', lc_c: 'error page' });
  const wanted = new Map([...next.wanted, ['lc_a', blobOf(bytes('A moved'))], ['lc_c', blobOf(bytes('C'))]]);
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});

  await expect(vendPictures(dir, wanted, next.download)).rejects.toThrow(
    '2 of 3 pictures could not be had: lc_a, lc_c',
  );
  expect(error).toHaveBeenCalledWith(
    `  lc_a.png: its bytes are blob ${blobOf(bytes('error page'))}, where the listing names ${blobOf(bytes('A moved'))}`,
  );
  expect(pictureIn(dir, 'lc_a')).toBe('A');
  expect(existsSync(join(dir, 'lc_c.png'))).toBe(false);
  expect(indexOf(dir)).toEqual({ lc_a: blobOf(bytes('A')), lc_b: blobOf(bytes('B')) });
});

test('the vended pictures are each a picture the vended game master names, and the index names every one', () => {
  const dir = join(ROOT, PICTURES);
  const data = JSON.parse(readFileSync(join(ROOT, GAME_MASTER), 'utf8')) as GameData;
  const named = new Set(Object.values(data.backgroundImages));
  const index = Object.keys(indexOf(dir) as object);
  const files = readdirSync(dir).filter((file) => file !== PICTURE_INDEX);

  // No count is pinned, since a re-vend moves it: the game master names a new picture before `pogo_assets` holds it.
  expect(files.map((file) => file.replace(/[.]png$/, '')).sort()).toEqual([...index].sort());
  expect(index.filter((name) => !named.has(name))).toEqual([]);
});
