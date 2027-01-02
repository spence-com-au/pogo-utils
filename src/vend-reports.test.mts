/**
 * `scripts/vend-availability.mts` and `scripts/vend-meta.mts` driven as subprocesses, for the reason
 * `src/event-scripts.test.mts` gives. What they work out is pinned beside the modules that do; this pins what they say
 * of it, which is where a change `vend.yaml` pushes to `master` is read.
 */

import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { expect, onTestFinished, test } from 'vitest';

import { PVPOKE_GAME_MASTER } from './core/pvpoke.mts';
import { GAME_MASTER } from './generated.ts';
import { availabilityOf, CHECKLIST, type Availability } from './pokemon/availability.mts';
import POKEMON from './pokemon/pokedex.ts';

/** Answers each address with what `UPSTREAM` has for the last part of it. */
const ANSWER = `
  const answers = JSON.parse(process.env.UPSTREAM);

  globalThis.fetch = async (url) => Response.json(answers[url.split('/').at(-1)]);`;

const lastOf = (url: string) => url.split('/').at(-1) ?? '';

/** What the vend prints in a directory holding `files`, `upstream` answering its downloads, and how to read a file. */
async function vend(script: string, files: Record<string, unknown>, upstream: Record<string, unknown>) {
  const cwd = mkdtempSync(join(tmpdir(), 'pogo-vend-'));

  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));

  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(join(cwd, dirname(path)), { recursive: true });
    writeFileSync(join(cwd, path), JSON.stringify(contents));
  }

  const { stdout, stderr } = await promisify(execFile)(
    process.execPath,
    ['--import', `data:text/javascript,${encodeURIComponent(ANSWER)}`, join(import.meta.dirname, '../scripts', script)],
    { cwd, env: { ...process.env, UPSTREAM: JSON.stringify(upstream) } },
  );

  expect(stderr).toBe('');

  return { stdout, read: (path: string): unknown => JSON.parse(readFileSync(join(cwd, path), 'utf8')) };
}

test('the availability vend names each Pokémon that came into the game and each shiny that came out', async () => {
  const AVAILABILITY = 'src/pokemon/availability.json';
  const icons = ['pm25.cFALL_2026.icon.png', 'pm25.cFALL_2027.icon.png'];
  const costumeIcons = icons.map((icon) => ({ icon }));
  const none = { pvpoke: [], checklist: [], forms: [], costumeIcons };
  const before: Availability = {
    ...availabilityOf(POKEMON, none, new Date()),
    shinylessCostumes: ['pm25.cFALL_2026.icon.png'],
  };

  const { stdout, read } = await vend(
    'vend-availability.mts',
    { [GAME_MASTER]: { forms: [], costumeIcons }, [AVAILABILITY]: before },
    {
      [lastOf(PVPOKE_GAME_MASTER)]: { pokemon: [{ dex: 833, released: true }] },
      [lastOf(CHECKLIST)]: [
        { dex: 132, aa_fn: 'pm132', released_date: '2020/01/01' },
        { dex: 25, aa_fn: 'pm25.cFALL_2026', released_date: '2020/01/01' },
      ],
    },
  );

  const after = read(AVAILABILITY) as Availability;

  expect(stdout.split('\n')).toEqual([
    `${AVAILABILITY}: changed, ${after.unreleased.length} Pokémon not in the game, ${after.shinyless.length} in the ` +
      'game without a shiny and 1 costumes without a shiny',
    '  now in the game: DITTO',
    '  now in the game: CHEWTLE',
    '  shiny now out: DITTO',
    '  added costume without a shiny: pm25.cFALL_2027.icon.png',
    '  removed costume without a shiny: pm25.cFALL_2026.icon.png',
    '',
  ]);
});

test('the meta vend names each Pokémon that came into the top 50 and each that left it', async () => {
  const PVP_META = 'src/organise/pvp-meta.json';
  const species = Array.from({ length: 50 }, (_, index) => `Species ${index + 1}`);
  const stats = { attack: 1, defense: 1, stamina: 1, types: ['Ice'], form: null, costume: false };
  const forms = [...species, 'Dropped'].map((name, index) => ({ ...stats, dex: index + 1, species: name }));
  const entry = { types: ['ice', 'none'], baseStats: { atk: 1, def: 1, hp: 1 }, released: true };
  const rankings = forms.slice(0, 50).map(({ dex }) => ({ speciesId: dex === 1 ? '1_shadow' : `${dex}` }));
  const listings = forms.slice(1).map(({ dex }) => ({ dex, form: null, shadow: false }));

  const { stdout } = await vend(
    'vend-meta.mts',
    { [GAME_MASTER]: { forms, megas: [] }, [PVP_META]: listings },
    {
      [lastOf(PVPOKE_GAME_MASTER)]: {
        pokemon: rankings.map(({ speciesId }, index) => ({ ...entry, speciesId, dex: index + 1 })),
      },
      'rankings-1500.json': rankings,
      'rankings-2500.json': rankings,
      'rankings-10000.json': rankings,
    },
  );

  expect(stdout.split('\n')).toEqual([
    `${PVP_META}: changed, 50 Pokémon, 1 of them Shadows`,
    '  added Pokémon: Shadow Species 1',
    '  removed Pokémon: Dropped',
    '',
  ]);
});
