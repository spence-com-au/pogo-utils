/**
 * `pnpm inventory scan` driven as a subprocess through `test-phone.mts`, against a phone that is recordings.
 * `cli.test.mts` reaches the rest of the script, the refusals that come before any phone is opened, and this reaches
 * the row a scan writes off the export it pulls; the `phone-dex-*.test.mts` reach the walk a dex makes.
 *
 * The phone is `Phone`, which answers only what a scan reads: the export through `content`, `find`, `stat` and `cat`,
 * the window focus through `dumpsys window`, and the storage grid for anything else that screengrabs.
 */

import { direction, harness, recording, SLOW } from './node/test-phone.mts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

/** The storage grid every screenshot answers with: a scan reads the export off the phone and walks nothing. */
const GRID = 'storage/grid.png';

/** What a scan sees of the phone: the few `adb` calls it makes, over the export the test hands it. */
class Phone {
  /** Every call the script made but a screenshot, as `adb` was given it. */
  readonly calls: string[] = [];

  /** What `shell cat` answers with: PGSharp's export, which the scan reads instead of walking the screen. */
  export: Uint8Array = new Uint8Array();

  /** The swipes made, as which way each went. */
  get swipes() {
    return this.calls
      .filter((call) => call.startsWith('shell input swipe '))
      .map((call) => direction(call.split(' ').slice(3).map(Number)));
  }

  /** What `adb` is answered with: a status, and its stdout where that is 0 and its stderr where not. */
  answer(args: readonly string[]): { status: number; out: Uint8Array } {
    const text = (out: string) => ({ status: 0, out: new TextEncoder().encode(out) });
    const [command, ...rest] = args;

    if (command === 'exec-out') {
      return { status: 0, out: recording(GRID) };
    }

    this.calls.push(args.join(' '));

    if (command === 'get-state') {
      return text('device\n');
    }

    // Where `Device.locate` looks for the export: MediaStore knows of it where PGSharp writes it unless told otherwise,
    // and neither it nor `find` of one the phone does not have.
    if (command === 'shell' && rest[0] === 'content') {
      return text(this.export.length > 0 ? 'Row: 0 _data=/storage/emulated/0/Download/PGSharp/PGSStats.json\n' : '');
    }

    if (command === 'shell' && rest[0] === 'find') {
      return text('');
    }

    if (command === 'shell' && rest[0] === 'stat') {
      return text(this.export.length > 0 ? '1795785573 /storage/emulated/0/Download/PGSharp/PGSStats.json\n' : '');
    }

    if (command === 'shell' && rest[0] === 'cat') {
      // `adb shell cat` carries its exit status back on shell protocol 2, as the real one does: 0 with the file, 1 with
      // `cat`'s own message for a file the phone does not have.
      return this.export.length > 0
        ? { status: 0, out: this.export }
        : { status: 1, out: new TextEncoder().encode(`cat: ${rest[1]}: No such file or directory\n`) };
    }

    if (command === 'shell' && rest[0] === 'dumpsys' && rest[1] === 'window') {
      return text('mCurrentFocus=Window{1 u0 com.nianticlabs.pokemongo/.Main}\n');
    }

    if (command === 'shell' && rest[0] === 'input') {
      return text('');
    }

    return { status: 1, out: new TextEncoder().encode(`the phone does not know \`adb ${args.join(' ')}\`\n`) };
  }
}

/** The rows a scan wrote, one JSON object to a line. */
const rowsIn = (cwd: string) =>
  readFileSync(join(cwd, 'inventory.jsonl'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);

describe.concurrent('scan', () => {
  test(
    "reads PGSharp's export off the phone and writes a row for each stored Pokémon",
    { timeout: SLOW },
    async (context) => {
      const phone = new Phone();

      // One Elgyem and an egg, written with bare strings for the 64-bit ids so the parse keeps them exact. The moves are
      // left at 0: the seeded game master numbers its moves from 1000, so a real move number would not resolve here, and
      // `snapshot.test.mts` holds the number-to-name mapping against the whole game master instead.
      phone.export = new TextEncoder().encode(
        JSON.stringify({
          tags: [{ id: '111', name: 'Keepers' }],
          pokemons: [
            {
              id: '5550000000000000001',
              pokemonId: 605,
              nickname: '',
              cp: 295,
              cpMultiplier: 0.5974,
              additionalCpMultiplier: 0,
              individualAttack: 11,
              individualDefense: 13,
              individualStamina: 8,
              maxStamina: 57,
              move1: 0,
              move2: 0,
              move3: 0,
              weightKg: 7.6,
              heightM: 0.46,
              size: 3,
              favorite: false,
              isLucky: false,
              isEgg: false,
              pokemonTagIds: ['111'],
              pokemonDisplay: {
                form: 0,
                formName: 'ElgyemNormal',
                costume: 0,
                gender: 1,
                shiny: false,
                alignment: 0,
                breadModeEnum: 0,
              },
            },
            { id: '5550000000000000002', isEgg: true, pokemonDisplay: null },
          ],
        }),
      );

      const { cwd, inventory } = await harness(context, phone, ['Elgyem']);
      const { code, stderr } = await inventory('scan');

      expect(code, stderr).toBe(0);
      expect(stderr).toContain('Wrote 1 Pokémon to inventory.jsonl');

      const rows = rowsIn(cwd);

      // The egg is left out, the one Pokémon comes over with its fields resolved against the game master the run
      // loaded, and the raw game IDs are kept beside it.
      expect(rows.length).toBe(1);
      expect(rows[0]).toMatchObject({
        index: 1,
        species: 'Elgyem',
        dex: 605,
        cp: 295,
        levels: [20],
        iv: { attack: 11, defense: 13, stamina: 8 },
        weight: 7.6,
        height: 0.46,
        tags: ['Keepers'],
        raw: { pokemonId: 605, id: '5550000000000000001' },
      });

      // It reads the export off the phone and walks nothing.
      expect(phone.swipes).toStrictEqual([]);
    },
  );

  test('fails naming the export where the phone does not have it', async (context) => {
    // The export left unset, so neither MediaStore nor `find` knows of one.
    const phone = new Phone();
    const { inventory } = await harness(context, phone, []);
    const { code, stderr } = await inventory('scan');

    expect(code).toBe(1);
    expect(stderr).toContain('found no PGSStats.json on the phone');
    expect(stderr).toContain("switch PGSharp's inventory export on");
  });
});
