/**
 * The config `pnpm inventory dex` reads, on the phone `test-pokedex.mts` models: which `--user` wins over a `--config`
 * file's. `--out` and `--keep-screens` ride on the first walk in `phone-dex-walk.test.mts` instead, so the suite pays
 * for that walk once.
 */

import { harness, SLOW } from './node/test-phone.mts';
import { KANTO_ICONS, Pokedex } from './node/test-pokedex.mts';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

const SPECIES = ['Bulbasaur', 'Ivysaur', 'Venusaur'];

describe('dex', () => {
  /**
   * A `--config` file that names user 10, over a phone with the game in front for user 0. `--user 0` wins over the
   * file's, so the game is found in front and nothing is launched; without it the file's user is the one asked for,
   * and the game is launched for it, which this phone does not model and so fails at.
   */
  test('lays `--user` over the user a `--config` file names', { timeout: SLOW }, async (context) => {
    const config = (cwd: string) =>
      writeFileSync(
        join(cwd, 'config.json'),
        JSON.stringify({ user: 10, waits: { launch: 0, tap: 0, swipe: 0, scroll: 0, menu: 0, search: 0 } }),
      );

    const flagged = new Pokedex();
    const first = await harness(context, flagged, SPECIES, KANTO_ICONS);

    config(first.cwd);

    const { stderr } = await first.inventory('dex', '--from', '4', '--to', '10', '--user', '0');

    expect(stderr).toContain('Pokémon GO is already in front');
    expect(flagged.calls.filter((call) => call.startsWith('shell am start'))).toStrictEqual([]);

    const bare = new Pokedex();
    const second = await harness(context, bare, SPECIES, KANTO_ICONS);

    config(second.cwd);

    const { code, stderr: asked } = await second.inventory('dex', '--from', '4', '--to', '10');

    expect(code).toBe(1);
    expect(asked).toContain('Launching Pokémon GO for Android user 10');
    expect(bare.calls.filter((call) => call.startsWith('shell am start --user 10'))).toHaveLength(1);
  });
});
