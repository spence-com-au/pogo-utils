/**
 * That the `qa-testing` skill's made-up exports are still read or refused as they are named to be, that its search
 * under Node still finds what the site's does and that it still sees a name out of an export in a text. Without this a
 * renamed module or a new field in the export would show only as a round of testing that cannot start.
 *
 * The scripts run under Node as a tester's do, since vitest resolves a module by rules of its own. The half that drives
 * a browser is left to the skill's `prepare.mts`, which proves it against the build under test.
 */

import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, onTestFinished, test } from 'vitest';

const SCRIPTS = new URL('../.claude/skills/qa-testing/scripts/', import.meta.url).href;

/** What `script` logs as JSON, run as a module with the skill's own scripts imported ahead of it. */
async function tester(script: string): Promise<unknown> {
  const { stdout } = await promisify(execFile)(process.execPath, [
    '--input-type=module',
    '--eval',
    `
      import { judged, site, world } from '${SCRIPTS}modules.mts';
      import { mon, REFUSED, SETS, written } from '${SCRIPTS}exports.mts';

      const log = (value) => console.log(JSON.stringify(value));

      ${script}
    `,
  ]);

  return JSON.parse(stdout);
}

test('reads every made-up export but the ones named as refused', async () => {
  const read = await tester(`
    const { parseSnapshot } = await site('tools/inventory/snapshot.mts');
    const reads = (make) => { try { parseSnapshot(make()); return true; } catch { return false; } };

    log({ sets: Object.values(SETS).map(reads), refused: Object.values(REFUSED).map(reads) });
  `);

  expect(read).toEqual({ sets: expect.not.arrayContaining([false]), refused: expect.not.arrayContaining([true]) });
});

test('finds under Node what the Search page finds', async () => {
  const found = await tester(`
    const two = world(written({ pokemons: [mon(), mon({}, { shiny: true })] }));

    log(
      ['pikachu', 'shiny', 'shiny & !shiny', 'filter(Tradeable)', '', '| sort by cp'].map(
        (asked) => judged(two, asked).matches.length,
      ),
    );
  `);

  expect(found).toEqual([2, 1, 0, 2, 2, 2]);
});

test('finds a name or an id out of the export in a text, and says where without repeating it', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'pogo-qa-'));

  onTestFinished(() => rmSync(folder, { recursive: true }));

  const path = (name: string) => join(folder, name);
  const mine = (await tester(
    `log(written({ pokemons: [mon({ id: 98765432109876543n, nickname: 'Zanzibart' })] }))`,
  )) as string;

  writeFileSync(path('export.json'), mine);
  writeFileSync(path('clean.md'), 'Zanzibarters aside, a Pikachu with CP 500.');
  writeFileSync(path('leaky.md'), 'One Pokémon, counted twice.\nIt is "Zanzibart", 98765432109876543.');

  const look = (name: string) =>
    promisify(execFile)(process.execPath, [
      fileURLToPath(new URL('leaks.mts', SCRIPTS)),
      path('export.json'),
      path(name),
    ]);

  await expect(look('clean.md')).resolves.toMatchObject({ stdout: expect.stringContaining('looked in 1 file') });

  const { stdout } = (await look('leaky.md').catch((error: unknown) => error)) as { stdout: string };

  expect(stdout).toContain('leaky.md:2 holds a id of 17 characters');
  expect(stdout).toContain('leaky.md:2 holds a nickname of 9 characters');
  expect(stdout).not.toContain('Zanzibart');
});
