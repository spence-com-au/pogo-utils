/**
 * The site's copies of the backgrounds' pictures, which `vend-game-master.mts` keeps in step with `pogo_assets` so the
 * Search page draws its own copy of a picture rather than fetching it from GitHub as it draws a card.
 */

import { said } from '../../errors.ts';
import { FETCH_BATCH } from '../../pokedex/icons.ts';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Kept beside the pictures: each one's name against the blob of upstream's file it is a copy of. The vend's checkout
 * has not pulled LFS, so it holds a pointer where each picture should be, and this is what says a picture is current
 * without downloading it again.
 */
export const PICTURE_INDEX = 'index.json';

/** The name git gives a file's bytes, which is what the listing of `pogo_assets` names each of its files by. */
export const blobOf = (bytes: Uint8Array): string =>
  createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

/** What a vend did: the pictures it downloaded, and the ones it removed as no longer wanted. */
export interface Vended {
  fetched: string[];
  removed: string[];
}

/**
 * Brings `dir` into step with `wanted`, each picture's name against upstream's blob for it. It removes every picture no
 * longer wanted, then downloads each one that is missing or whose blob has moved, `FETCH_BATCH` at a time, and asks a
 * second time for any the first pass could not have. A download is kept only where its bytes are the blob the listing
 * names, so neither an error page served with a 200 nor a file that moved since the listing was read is kept as the
 * picture. Throws where a picture still could not be had, once the index says what was done, so a second run asks
 * again for only those.
 */
export async function vendPictures(
  dir: string,
  wanted: ReadonlyMap<string, string>,
  download: (name: string) => Promise<Uint8Array>,
): Promise<Vended> {
  const indexed = join(dir, PICTURE_INDEX);
  const had = existsSync(indexed) ? (JSON.parse(readFileSync(indexed, 'utf8')) as Record<string, string>) : {};
  const index = new Map(Object.entries(had).filter(([name]) => wanted.has(name)));

  mkdirSync(dir, { recursive: true });

  // Removed before anything is written, so that a picture renamed by its letter case alone is not written and then
  // removed as the old one, where the file system holds the two names as one file.
  const removed = readdirSync(dir)
    .filter((file) => file.endsWith('.png') && !wanted.has(file.slice(0, -'.png'.length)))
    .sort();

  for (const file of removed) {
    rmSync(join(dir, file));
  }

  const fetched: string[] = [];
  let stale = [...wanted].filter(([name, blob]) => index.get(name) !== blob || !existsSync(join(dir, `${name}.png`)));
  let failed: string[] = [];

  for (const pass of ['first', 'second']) {
    failed = [];

    for (let at = 0; at < stale.length; at += FETCH_BATCH) {
      const batch = stale.slice(at, at + FETCH_BATCH).map(async ([name, blob]) => {
        try {
          const bytes = await download(name);
          const got = blobOf(bytes);

          if (got !== blob) {
            throw new Error(`its bytes are blob ${got}, where the listing names ${blob}`);
          }

          writeFileSync(join(dir, `${name}.png`), bytes);
          index.set(name, blob);
          fetched.push(name);
        } catch (error) {
          console.error(`  ${name}.png: ${said(error)}`);
          failed.push(name);
        }
      });

      await Promise.all(batch);
    }

    if (failed.length > 0 && pass === 'first') {
      console.error(`${failed.length} of ${stale.length} pictures could not be had; asking for them again`);
    }

    stale = stale.filter(([name]) => failed.includes(name));
  }

  // By code unit rather than locale, so the order is the same on every machine; no two names are the same.
  const sorted = [...index].sort(([a], [b]) => (a < b ? -1 : 1));

  writeFileSync(indexed, `${JSON.stringify(Object.fromEntries(sorted), null, 2)}\n`);

  if (failed.length > 0) {
    throw new Error(`${failed.length} of ${wanted.size} pictures could not be had: ${failed.sort().join(', ')}`);
  }

  return { fetched: fetched.sort(), removed: removed.map((file) => file.slice(0, -'.png'.length)) };
}
