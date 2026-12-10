/**
 * The files `pnpm inventory dex` writes and the config it reads, on the phone `test-pokedex.mts` models: where `--out`
 * puts the record, what `--keep-screens` saves, and which `--user` wins over a `--config` file's.
 */

import { harness, SLOW } from './node/test-phone.mts';
import { ENTRIES, FIRST_THREE, KANTO_ICONS, Pokedex } from './node/test-pokedex.mts';
import { decodePng } from '../../core/png.mts';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

const SPECIES = ['Bulbasaur', 'Ivysaur', 'Venusaur'];

describe('dex', () => {
  /**
   * The record goes where `--out` says and not to `pokedex.jsonl`, and every screen read is saved to `--keep-screens`,
   * a directory the walk makes itself. Walked once for both, a walk of three entries being the slow part of either.
   */
  test(
    'writes the record to `--out` and the screens it read to `--keep-screens`',
    { timeout: SLOW },
    async (context) => {
      // A fourth entry that would not read, which a walk to #3 has no reason to swipe to.
      const phone = new Pokedex([...ENTRIES, ['menu']]);
      const { cwd, inventory } = await harness(context, phone, SPECIES, KANTO_ICONS);
      const { stderr } = await inventory(
        'dex',
        '--from',
        '1',
        '--to',
        '3',
        '--out',
        'record.jsonl',
        '--keep-screens',
        'shots/here',
      );

      expect(stderr).toContain('Wrote 3 species to record.jsonl');
      expect(existsSync(join(cwd, 'pokedex.jsonl')), 'the default file was written as well').toBe(false);
      expect(
        readFileSync(join(cwd, 'record.jsonl'), 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line) as unknown),
      ).toStrictEqual(FIRST_THREE);

      const screens = readdirSync(join(cwd, 'shots/here'));

      expect(screens.length, 'no screen was kept').toBeGreaterThan(0);
      expect(screens.every((name) => name.endsWith('.png'))).toBe(true);

      for (const name of screens) {
        const { width, height } = decodePng(new Uint8Array(readFileSync(join(cwd, 'shots/here', name))));

        expect({ name, width: width > 0, height: height > 0 }).toStrictEqual({ name, width: true, height: true });
      }
    },
  );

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
