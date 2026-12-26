/**
 * That the `qa-testing` skill's made-up exports are still read or refused as they are named to be, that its search
 * under Node still finds what the site's does, that it still sees a name out of an export in a text and that its sweep
 * keeps what the other agents found when it loses one. Without this a renamed module or a new field in the export would
 * show only as a round of testing that cannot start.
 *
 * The scripts run under Node as a tester's do, since vitest resolves a module by rules of its own. The half that drives
 * a browser is left to the skill's `prepare.mts`, which proves it against the build under test.
 */

import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
      import { DATA, judged, site, world } from '${SCRIPTS}modules.mts';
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

test('names each form as an export does', async () => {
  const misread = await tester(`
    const { rows } = world(SETS['every-form']());

    log(DATA.forms.filter(({ costume, form }, at) => !costume && rows[at].form !== form));
  `);

  expect(misread).toEqual([]);
});

test('finds under Node what the Search page finds, and says what it cannot check', async () => {
  const found = await tester(`
    // The shiny was caught on New Year's Day where the harness opens a page, and on the last of the old year in UTC.
    const newYear = Date.UTC(2025, 11, 31, 20);
    const two = world(written({ pokemons: [mon(), mon({ creationTimeMs: newYear }, { shiny: true })] }));

    log(
      ['pikachu', 'shiny', 'shiny & !shiny', 'filter(Tradeable)', '', '| sort by cp', 'caught(2026)', 'evolve'].map(
        (asked) => {
          const { matches, unchecked } = judged(two, asked);

          return matches?.length ?? unchecked;
        },
      ),
    );
  `);

  expect(found).toEqual([2, 1, 0, 2, 2, 2, 1, ['evolve']]);
  await expect(tester(`judged(world(written({})), 'fire & (')`)).rejects.toThrow('missing at the end');
});

test('finds what tells an account apart, however a text writes it, and says where without repeating it', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'pogo-qa-'));

  onTestFinished(() => rmSync(folder, { recursive: true }));

  const path = (name: string) => join(folder, name);
  const mine = (await tester(`
    log(written({
      items: [{ itemName: 'Potion' }],
      pokemons: [
        mon({
          id: 98765432109876543n,
          nickname: 'Zanzibart',
          capturedS2CellId: -8765432109876543210n,
          deployedGymLatDegree: -12.345678,
          pokemonTagIds: [55555555555555555n],
          tradingOriginalOwnerHash: -87654321,
        }),
        mon({ nickname: 'Pikachu' }),
        mon({ nickname: 'Big_Nose 3_1' }),
      ],
    }));
  `)) as string;

  writeFileSync(path('export.json'), mine);
  writeFileSync(path('clean.md'), 'Zanzibarters aside, a Pikachu (`PikachuNormal`) with CP 500 and a Potion.');
  writeFileSync(
    path('leaky.md'),
    [
      'One Pokémon, counted twice.',
      'It is "Zanzibart", 98765432109876543.',
      'Search for zanzibart, or open https://spence.com.au/pogo-utils/#/search?s=1.',
      'Open https://spence.com.au/pogo-utils/#/search?q=A2_Nmr%2520mime_NZanzibart.',
      'Open https://spence.com.au/pogo-utils/#/search?q=A2_Tshiny_Xnickname.%2541%2520zanzibart.',
      'Open https://spence.com.au/pogo-utils/#/search?q=A1_NBig%255FNose%25203%255F1.',
      'mon({ id: 98_765_432_109_876_543n })',
      'JSON.parse(text).pokemons[0].id is 98765432109876540.',
      'Caught in the cell 8765432109876543210, and in a gym at -12.345678.',
      String.raw`{ "stdout": "One of them\nZanzibart\n" }`,
      'It wears the tag 55555555555555555 and came from -87654321.',
    ].join('\n'),
  );

  const look = (name: string, held = 'export.json') =>
    promisify(execFile)(process.execPath, [fileURLToPath(new URL('leaks.mts', SCRIPTS)), path(held), path(name)]);

  await expect(look('clean.md')).resolves.toMatchObject({ stdout: expect.stringContaining('looked in 1 file') });
  await expect(look('export.json', 'leaky.md')).rejects.toMatchObject({ stderr: expect.stringContaining('no export') });

  const { code, stdout } = (await look('leaky.md').catch((error: unknown) => error)) as {
    code?: number;
    stdout: string;
  };

  const found = [...stdout.matchAll(/leaky\.md:(\d+) holds a (\w+) of/g)].map(([, line, field]) => `${field} ${line}`);

  expect(found.sort()).toEqual([
    'capturedS2CellId 9',
    'deployedGymLatDegree 9',
    'id 2',
    'id 7',
    'id 8',
    'nickname 10',
    'nickname 2',
    'nickname 3',
    'nickname 4',
    'nickname 5',
    'nickname 6',
    'pokemonTagIds 11',
    'tradingOriginalOwnerHash 11',
  ]);
  expect(stdout).not.toMatch(/zanzibart|big_nose/i);
  expect(code).toBe(1);
});

test('gives each finding the verdict on it, and loses no more than one area with one agent', async () => {
  const script = readFileSync(new URL('sweep.js', SCRIPTS), 'utf8').replace('export const', 'const');

  const swept = await tester(`
    const sweep = async (args, agent, log, parallel, phase) => { ${script} };

    // A tester may number its findings, or name its area, in a way of its own.
    const found = (...titles) => ({ area: 'mine', findings: titles.map((title) => ({ title, number: 9 })) });

    const answers = {
      'test:map': found('one', 'two'),
      'verify:map': { verdicts: [{ number: 2, verdict: 'refuted' }, { number: 1, verdict: 'confirmed' }] },
      'test:judge': found('three'),
      'verify:judge': null,
      'test:events': null,
      'test:performance': found(),
    };

    // An agent that dies answers null, and one that cannot be sent throws, as the one for "search" does here.
    const agent = async (_, { label }) => {
      if (!(label in answers)) {
        throw new Error('no budget left');
      }

      return answers[label];
    };

    const areas = await sweep(
      { checkout: '/checkout', areas: ['map', 'performance', 'judge', 'events', 'search'] },
      agent,
      () => undefined,
      (tasks) => Promise.all(tasks.map((task) => task())),
      () => undefined,
    );

    log(
      Object.fromEntries(
        areas.map(({ area, failed, findings }) => [
          area,
          failed ? 'failed' : findings.map(({ title, verdict }) => title + ' ' + verdict.verdict),
        ]),
      ),
    );
  `);

  expect(swept).toEqual({
    map: ['one confirmed', 'two refuted'],
    judge: ['three unproven'],
    events: 'failed',
    search: 'failed',
    performance: [],
  });
});
