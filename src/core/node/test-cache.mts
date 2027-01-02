import { blobOf } from './backgrounds.mts';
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

/** The two templates `loadGameData` requires for what powering up costs, as the game has them but for the prices. */
const POWER_UPS = [
  {
    templateId: 'POKEMON_UPGRADE_SETTINGS',
    data: {
      pokemonUpgrades: {
        stardustCost: Array.from({ length: 49 }, () => 100),
        candyCost: Array.from({ length: 49 }, (_, index) => (index < 39 ? 1 : 0)),
        xlCandyCost: Array.from({ length: 10 }, () => 10),
        xlCandyMinPokemonLevel: 40,
        shadowStardustMultiplier: 1.2,
        shadowCandyMultiplier: 1.2,
        purifiedStardustMultiplier: 0.9,
        purifiedCandyMultiplier: 0.9,
      },
    },
  },
  { templateId: 'LUCKY_POKEMON_SETTINGS', data: { luckyPokemonSettings: { powerUpStardustDiscountPercent: 0.5 } } },
];

/**
 * Writes into `cache` each file `loadGameData` reads, the game master as `POWER_UPS` and `templates` and the rest empty
 * unless `seed` says otherwise, so that it downloads none of them. One place for the tests to seed a cache, so a file
 * the reader comes to ask for is added to every seeded cache at once.
 */
export function seedCache(
  cache: string,
  templates: readonly unknown[],
  { strings = [], listing = { tree: [] }, pictures = { tree: [] } }: Seed = {},
): void {
  mkdirSync(cache, { recursive: true });
  writeFileSync(join(cache, GAME_MASTER_CACHE), JSON.stringify([...POWER_UPS, ...templates]));
  writeFileSync(join(cache, STRINGS_CACHE), JSON.stringify({ data: strings }));
  writeFileSync(join(cache, ICON_CACHE), JSON.stringify(listing));
  writeFileSync(join(cache, BACKGROUND_CACHE), JSON.stringify(pictures));
}

/**
 * A working directory holding the cache `pnpm battle` would otherwise download, so a run of it reaches no network. Its
 * `CACHE` is resolved against the working directory, which is why this works at all: the directory a subprocess runs in
 * decides where its cache is, so no flag or stub is needed to move it.
 *
 * All four files are load-bearing, one left out being one `loadGameData` downloads. Only the game master's *contents*
 * matter: `loadGameData` throws without a CP multiplier and a cost to power up for every level, where an empty icon
 * index and string table it takes in its stride.
 *
 * `forms` is appended to those templates. `icons` names what the index holds and writes each file beside it: the index
 * is what carries a name onto a form, deciding whether a family counts as drawn, and the files are what keep a drawn
 * one off the network. Their contents are arbitrary but they have to decode, an icon that does not being reported.
 */
export function reads(forms: readonly unknown[], icons: readonly string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'cli-cache-'));
  const cache = join(dir, '.cache', 'inventory');
  const levels = Array.from({ length: 100 }, (_, i) => 0.1 + i / 100);

  const files = icons.map((path, at) => {
    const pixel = Uint8Array.of(at % 2 === 0 ? 255 : 0, 0, at % 2 === 0 ? 0 : 255, 255);

    return { path, bytes: encodePng({ width: 1, height: 1, data: pixel }) };
  });

  seedCache(
    cache,
    [{ templateId: 'PLAYER_LEVEL_SETTINGS', data: { playerLevel: { cpMultiplier: levels } } }, ...forms],
    {
      listing: { tree: files.map(({ path, bytes }) => ({ path, type: 'blob', sha: blobOf(bytes) })) },
    },
  );

  if (files.length > 0) {
    mkdirSync(join(cache, 'icons'), { recursive: true });

    for (const { path, bytes } of files) {
      writeFileSync(join(cache, 'icons', path), bytes);
    }
  }

  return dir;
}
