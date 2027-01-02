/**
 * `scripts/check-assets.mts` driven as a subprocess, for the reason `src/event-scripts.test.mts` gives: its work is at
 * the top level, and its exit code is what fails the Vend workflow. Its one `fetch` is answered by a preload, and it
 * reads a game master made up here, so no vend of the site's own can fail these.
 */

import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { expect, onTestFinished, test } from 'vitest';

import type { GameData } from './core/game-master.mts';
import { GAME_MASTER, PICTURES } from './generated.ts';
import { backgroundArt } from './pokedex/icons.ts';
import type { ChecklistShiny } from './pokemon/availability.mts';
import { ordinaryIcon } from './pokemon/pogo-assets.ts';
import { SPECIES } from './pokemon/species.ts';

const SCRIPT = join(import.meta.dirname, '../scripts/check-assets.mts');

const FETCH_STUB = `data:text/javascript,${encodeURIComponent(
  'globalThis.fetch = async () => new Response(process.env.CHECKLIST)',
)}`;

const shiny = (aa_fn: string, released_date = '2020/01/01'): ChecklistShiny => ({ dex: 1, aa_fn, released_date });

const form = (dex: number, name: string | null, icon: string | null) =>
  ({ dex, form: name, costume: false, icon, shiny: null }) as GameData['forms'][number];

/** The picture of every species but those in `without`, which are left to their forms. */
const speciesIcons = (...without: number[]) =>
  Object.fromEntries(SPECIES.filter(({ dex }) => !without.includes(dex)).map(({ dex }) => [dex, ordinaryIcon(dex)]));

/** The script's exit code and output over a game master with a picture of everything but what `data` says. */
function check(data: Partial<GameData>, checklist: ChecklistShiny[] = [], pictures: (string | null)[] = []) {
  const cwd = mkdtempSync(join(tmpdir(), 'pogo-assets-'));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));

  const files: Record<string, string> = {
    [GAME_MASTER]: JSON.stringify({
      forms: [],
      megas: [],
      costumeIcons: [],
      gigantamaxIcons: {},
      femaleIcons: {},
      speciesIcons: speciesIcons(),
      backgroundImages: {},
      backgroundEffects: {},
      backgroundNames: {},
      ...data,
    }),
    ...Object.fromEntries(pictures.map((picture) => [picture, ''])),
  };

  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), contents);
  }

  return promisify(execFile)(process.execPath, ['--import', FETCH_STUB, SCRIPT], {
    cwd,
    env: { ...process.env, CHECKLIST: JSON.stringify(checklist) },
  }).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, missing: [], stderr }),
    (error: { code: number; stdout: string; stderr: string }) => ({
      code: error.code,
      stdout: error.stdout,
      missing: [...error.stderr.matchAll(/^ {2}(.+)$/gm)].map(([, one]) => one),
      stderr: error.stderr,
    }),
  );
}

test('a shiny that is out has a picture, whichever table holds it, and one still to come needs none', async () => {
  const art = (icon: string | null) => ({ icon, shiny: icon?.replace('.icon', '.s.icon') ?? null });

  const data = {
    megas: [{ ...form(3, null, null), ...art('pm3.fMEGA.icon.png') }, form(36, null, null)],
    costumeIcons: [{ dex: 133, name: 'May 2023', evolves: true, ...art('pm133.cMay_2023.icon.png') }],
    gigantamaxIcons: { 6: art('pm6.fGIGANTAMAX.icon.png') },
    femaleIcons: { 'pm202.icon.png': art('pm202.g2.icon.png') },
  } as unknown as Partial<GameData>;

  const drawn = ['pm1', 'pm3.fMEGA', 'pm133.cMAY_2023', 'pm6.fGIGANTAMAX', 'pm202.g2'].map((name) => shiny(name));
  const toCome = shiny('pm478.fMEGA', '9999/01/09');

  expect(await check(data, [...drawn, toCome])).toEqual({
    code: 0,
    stdout: 'The 5 shinies out and all else in the game have a picture\n',
    missing: [],
    stderr: '',
  });

  const { code, stdout, missing } = await check(data, [...drawn, toCome, shiny('pm36.fMEGA', '2026/11/28')]);

  expect({ code, stdout, missing }).toEqual({
    code: 1,
    stdout: '',
    missing: ['pm36.fMEGA.s.icon.png, out since 2026/11/28'],
  });
});

test('a form in the game has a picture, by the Pokédex’s own forms, and one that is not needs none', async () => {
  const { missing } = await check({
    speciesIcons: speciesIcons(19, 243, 555, 774),
    forms: [
      // Alolan Rattata has none of its own.
      form(19, null, 'pm19.icon.png'),
      form(19, 'Alola', null),

      // The Pokédex keeps no form apart for Raikou's, so the plain one's picture is enough.
      form(243, null, 'pm243.icon.png'),
      form(243, 'S', null),

      // Neither Zen Mode is out.
      form(555, 'Standard', 'pm555.fSTANDARD.icon.png'),
      form(555, 'Zen', null),
      form(555, 'Galarian Standard', 'pm555.fGALARIAN_STANDARD.icon.png'),

      // Minior's Core Form is its colours, which the Pokédex cannot place.
      form(774, 'Blue', 'pm774.fBLUE.icon.png'),
      form(774, 'Meteor', 'pm774.fMETEOR.icon.png'),
    ],
  });

  expect(missing).toEqual(['Alolan Rattata, in the game']);
});

test('a background has a picture of its own or a still, but for the ones drawn as nothing', async () => {
  const backgrounds: [image: string, effect?: string][] = [
    ['lc_kept'],
    ['lc_lost'],
    ['sb_still', 'bgfx_Mega'],
    ['sb_black'],

    // The game's own name for a picture that `RENAMED_PICTURES` finds, vended once `pogo_assets` no longer has it.
    ['lc_wcs2024'],
  ];

  const numbered = <T,>(values: T[]) => Object.fromEntries(values.map((value, at) => [at + 1, value]));

  const { missing } = await check(
    {
      backgroundImages: numbered(backgrounds.map(([image]) => image)),
      backgroundEffects: numbered(backgrounds.map(([, effect]) => effect as string)),
      backgroundNames: numbered(backgrounds.map(([image]) => `Card ${image}`)),
    },
    [],
    [backgroundArt('lc_kept', null), backgroundArt('sb_still', 'bgfx_Mega')],
  );

  expect(missing).toEqual([
    `${PICTURES}lc_lost.png, the background Card lc_lost`,
    `${PICTURES}lc_wcs2024.png, the background Card lc_wcs2024`,
  ]);
});
