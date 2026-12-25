/**
 * `pnpm inventory scan` driven as a subprocess through `test-phone.mts`, against a phone that is the export alone.
 * `cli.test.mts` reaches the rest of the script, the refusals that come before any phone is opened, and this reaches
 * the row a scan writes off the export it pulls; the `phone-dex-*.test.mts` reach the walk a dex makes.
 *
 * The phone is `Phone`, which answers only what a scan reads: the export through `content`, `find`, `stat` and `cat`,
 * and refuses anything else.
 */

import { harness, SLOW } from './node/test-phone.mts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

/** What a scan sees of the phone: the few `adb` calls it makes, over the export the test hands it. */
class Phone {
  /** Every call the script made, as `adb` was given it. */
  readonly calls: string[] = [];

  /** What `shell cat` answers with: PGSharp's export. */
  export: Uint8Array = new Uint8Array();

  /** What `adb` is answered with: a status, and its stdout where that is 0 and its stderr where not. */
  answer(args: readonly string[]): { status: number; out: Uint8Array } {
    const text = (out: string) => ({ status: 0, out: new TextEncoder().encode(out) });
    const [command, ...rest] = args;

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

    return { status: 1, out: new TextEncoder().encode(`the phone does not know \`adb ${args.join(' ')}\`\n`) };
  }
}

/** The rows a scan wrote to `file`, one JSON object to a line. */
const rowsIn = (cwd: string, file = 'inventory.jsonl') =>
  readFileSync(join(cwd, file), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);

/**
 * One Elgyem and an egg, written with bare strings for the 64-bit ids so the parse keeps them exact. The moves
 * are left at 0: the seeded game master numbers its moves from 1000, so a real move number would not resolve
 * here, and `snapshot.test.mts` holds the number-to-name mapping against the whole game master instead.
 */
const EXPORT = new TextEncoder().encode(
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
          pokemonBadge: 0,
          alignment: 0,
          breadModeEnum: 0,
          megaEvolutionLevel: null,
          currentTempEvolution: 0,
          temporaryEvolutionFinishMs: 0,
          locationCard: null,
        },
        creationTimeMs: 1700000000000,
        pokeball: 1,
        tradedTimeMs: 0,
        hatchedFromEgg: false,
        caughtInParty: false,
        deployedFortId: '',
        isActivelyTraining: false,
        markedRemoteTradable: false,
        breadMoves: [],
      },
      { id: '5550000000000000002', isEgg: true, pokemonDisplay: null },
    ],
  }),
);

describe.concurrent('scan', () => {
  test(
    "reads PGSharp's export off the phone and writes a row for each stored Pokémon",
    { timeout: SLOW },
    async (context) => {
      const phone = new Phone();

      phone.export = EXPORT;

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
        level: 20,
        iv: { attack: 11, defense: 13, stamina: 8 },
        weight: 7.6,
        height: 0.46,
        tags: ['Keepers'],
        raw: { pokemonId: 605, id: '5550000000000000001' },
      });

      // It reads the export off the phone, and neither looks at the screen nor touches it.
      expect(phone.calls.filter((call) => call === 'shell screencap' || call.startsWith('shell input'))).toStrictEqual(
        [],
      );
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

  /** The one place `scan` and `dex` differ in where they write: `--out` names the file, and the default is not left. */
  test('writes to the file `--out` names rather than `inventory.jsonl`', { timeout: SLOW }, async (context) => {
    const phone = new Phone();
    phone.export = EXPORT;

    const { cwd, inventory } = await harness(context, phone, ['Elgyem']);
    const { code, stderr } = await inventory('scan', '--out', 'box.jsonl');

    expect(code, stderr).toBe(0);
    expect(stderr).toContain('Wrote 1 Pokémon to box.jsonl');
    expect(rowsIn(cwd, 'box.jsonl')).toMatchObject([{ species: 'Elgyem', dex: 605 }]);
    expect(existsSync(join(cwd, 'inventory.jsonl')), 'the default file was written as well').toBe(false);
  });

  /**
   * An export the phone has but that does not parse, which `scan` leaves to the parse rather than the read: it fails
   * naming the file and what is wrong with it, not that there is none to read or that the export is off, and writes
   * nothing.
   */
  test.for([
    // In the brackets is V8's own `SyntaxError`, `Unexpected end of JSON input` on this Node, held loosely since its
    // wording is V8's.
    [
      'is cut short',
      '{"pokemons": [',
      /^PGSStats\.json: not JSON \(.+\); try again once PGSharp has finished writing it$/m,
    ],
    [
      'is not the shape the export has',
      '{"pokemons": "none"}',
      'PGSStats.json: $.pokemons: expected array, got string',
    ],
  ] as const)('fails on an export that %s, writing nothing', { timeout: SLOW }, async ([, text, said], context) => {
    const phone = new Phone();
    phone.export = new TextEncoder().encode(text);

    const { cwd, inventory } = await harness(context, phone, ['Elgyem']);
    const { code, stderr } = await inventory('scan');

    expect(code).toBe(1);
    expect(stderr).toMatch(said);
    expect(stderr).not.toContain('could not read the export');
    expect(stderr).not.toContain('found no PGSStats.json');
    expect(existsSync(join(cwd, 'inventory.jsonl')), 'a file was written for an export that did not parse').toBe(false);
  });
});
