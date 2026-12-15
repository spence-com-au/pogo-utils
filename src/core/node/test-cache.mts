import { BACKGROUND_CACHE, GAME_MASTER_CACHE, ICON_CACHE, STRINGS_CACHE } from './download.mts';
import { encodePng } from '../png.mts';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface Seed {
  /** The string table, as alternating names and texts. */
  strings?: readonly string[];

  /** The artwork listing. */
  listing?: object;

  /** The listing of the backgrounds' pictures. */
  pictures?: object;
}

/**
 * Writes into `cache` each file `loadGameData` reads, the game master as `templates` and the rest empty unless `seed`
 * says otherwise, so that it downloads none of them. One place for the tests to seed a cache, so a file the reader
 * comes to ask for is added to every seeded cache at once.
 */
export function seedCache(
  cache: string,
  templates: readonly unknown[],
  { strings = [], listing = { tree: [] }, pictures = { tree: [] } }: Seed = {},
): void {
  mkdirSync(cache, { recursive: true });
  writeFileSync(join(cache, GAME_MASTER_CACHE), JSON.stringify(templates));
  writeFileSync(join(cache, STRINGS_CACHE), JSON.stringify({ data: strings }));
  writeFileSync(join(cache, ICON_CACHE), JSON.stringify(listing));
  writeFileSync(join(cache, BACKGROUND_CACHE), JSON.stringify(pictures));
}

/**
 * A working directory holding the cache `pnpm inventory` and `pnpm battle` would otherwise download, so a run of either
 * reaches no network. Their `CACHE` is resolved against the working directory, which is why this works at all: the
 * directory a subprocess runs in decides where its cache is, so no flag or stub is needed to move it.
 *
 * All four files are load-bearing, measured rather than reasoned about — seeded with the game master alone, a `pnpm
 * inventory dex` run prints three `Downloading` lines. Only its *contents* matter: `loadGameData` throws without a CP
 * multiplier for every level, where an empty icon index and string table it takes in its stride. That emptiness is
 * what lets a run's stderr be asserted — no form means no icon to fetch, so an empty stderr is exactly the claim that
 * the seeded cache was read rather than merely present.
 *
 * `extra` is appended to those templates for the tests that need a form to exist, and defaults to none so every other
 * caller keeps that emptiness. `icons` names what the index holds and writes each file beside it: the index is what
 * carries a name onto a form, deciding whether a family counts as drawn, and the files are what keep a drawn one off
 * the network. Their contents are arbitrary but they have to decode, an icon that does not being reported.
 */
export function reads(extra: readonly unknown[] = [], icons: readonly string[] = []): string {
  const dir = mkdtempSync(join(tmpdir(), 'cli-cache-'));
  const cache = join(dir, '.cache', 'inventory');
  const levels = Array.from({ length: 100 }, (_, i) => 0.1 + i / 100);

  seedCache(
    cache,
    [{ templateId: 'PLAYER_LEVEL_SETTINGS', data: { playerLevel: { cpMultiplier: levels } } }, ...extra],
    {
      listing: { tree: icons.map((path) => ({ path })) },
    },
  );

  if (icons.length > 0) {
    mkdirSync(join(cache, 'icons'), { recursive: true });

    for (const [at, name] of icons.entries()) {
      const pixel = Uint8Array.of(at % 2 === 0 ? 255 : 0, 0, at % 2 === 0 ? 0 : 255, 255);

      writeFileSync(join(cache, 'icons', name), encodePng({ width: 1, height: 1, data: pixel }));
    }
  }

  return dir;
}
