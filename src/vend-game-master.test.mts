/**
 * `scripts/vend-game-master.mts` driven as a subprocess, for the reason `src/event-scripts.test.mts` gives: it commits
 * what it writes to `master` unattended, so what it refuses to write is the behaviour that matters most. A preload
 * answers its downloads, and those of the `vend-silhouettes.mts` it runs, from files made up here, so nothing leaves
 * the machine.
 */

import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { expect, onTestFinished, test } from 'vitest';

import { BACKGROUND_CACHE, GAME_MASTER_CACHE, ICON_CACHE, STRINGS_CACHE } from './core/node/download.mts';
import { reads } from './core/node/test-cache.mts';
import type { GameData } from './core/game-master.mts';
import { GAME_MASTER, GAME_MASTER_VERSION, PICTURES, SILHOUETTES } from './generated.ts';
import { BACKGROUND_DIR, ICON_DIR } from './pokemon/pogo-assets.ts';

/** Answers a download with the file `UPSTREAM` has for the last part of its address, and any other with a 404. */
const ANSWER = `
  import { readFileSync } from 'node:fs';

  const files = JSON.parse(process.env.UPSTREAM);

  globalThis.fetch = async (url) => {
    const file = files[decodeURIComponent(url.split('/').at(-1))];

    return file === undefined ? new Response('', { status: 404 }) : new Response(readFileSync(file));
  };`;

const VEND = join(import.meta.dirname, '../scripts/vend-game-master.mts');

/** One species of each class, which the vend refuses to go without. */
const SPECIES = [
  { dex: '0150', pokemonId: 'MEWTWO', pokemonClass: 'POKEMON_CLASS_LEGENDARY' },
  { dex: '0151', pokemonId: 'MEW', pokemonClass: 'POKEMON_CLASS_MYTHIC' },
  { dex: '0793', pokemonId: 'NIHILEGO', pokemonClass: 'POKEMON_CLASS_ULTRA_BEAST' },
];

/** The icon of each with its name, as the silhouettes list them. */
const ICONS = { 'pm150.icon.png': 'Mewtwo', 'pm151.icon.png': 'Mew', 'pm793.icon.png': 'Nihilego' };

/** Too short to be an outline, so that a silhouette holding it is one the vend left alone. */
const MADE_UP = 'AAAA';

/** The file of silhouettes for `icons`. */
const outlines = (icons: object) =>
  JSON.stringify(Object.fromEntries(Object.entries(icons).map(([icon, species]) => [icon, [species, MADE_UP]])));

/** A background's picture, and the blob that `pogo_assets` and the site both hold it as, so it is not downloaded. */
const PICTURE = 'lc_citysafari2023_barcelona_2023';
const BLOB = 'a blob';

const BACKGROUND = {
  locationCard: 'LC_2023_BARCELONA_CITYSAFARI_001',
  imageUrl: PICTURE,
  cardTreatment: 'CROP_BLEED',
};

interface Upstream {
  species?: typeof SPECIES;
  background?: typeof BACKGROUND;

  /** The names of the pictures `pogo_assets` lists. */
  pictures?: string[];

  /** The directory whose listing cannot be read. */
  unlisted?: string;
}

/** Every file in `dir` and below, by its path, with what it holds. */
const filesIn = (dir: string) =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((path) => statSync(join(dir, path)).isFile())
      .map((path) => [path, readFileSync(join(dir, path), 'utf8')]),
  );

/** The vend in a directory of its own, with each file it writes there from before, and the files it holds after. */
async function vend(
  { species = SPECIES, background = BACKGROUND, pictures = [PICTURE], unlisted }: Upstream = {},
  silhouettes = outlines(ICONS),
  gameMaster = '"before"',
) {
  const cwd = mkdtempSync(join(tmpdir(), 'pogo-game-master-'));

  // The downloads as a seeded cache has them, which is where the vend is answered from.
  const upstream = reads(
    [
      ...species.map(({ dex, ...settings }) => ({
        templateId: `V${dex}_POKEMON_${settings.pokemonId}`,
        data: { pokemonSettings: { ...settings, type: 'POKEMON_TYPE_PSYCHIC', stats: {} } },
      })),
      { templateId: BACKGROUND.locationCard, data: { locationCardSettings: background } },
    ],
    Object.keys(ICONS),
  );

  onTestFinished(() => [cwd, upstream].forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  const before = {
    [GAME_MASTER]: gameMaster,
    [GAME_MASTER_VERSION]: '"before"',
    [SILHOUETTES]: silhouettes,
    [join(PICTURES, 'index.json')]: JSON.stringify({ [PICTURE]: BLOB }),
    [join(PICTURES, `${PICTURE}.png`)]: 'before',
    'src/pokemon/classes.json': '"before"',
    'src/pokemon/evolutions.json': '"before"',
    'src/pokemon/lines.json': '"before"',
  };

  for (const [path, contents] of Object.entries(before)) {
    mkdirSync(join(cwd, dirname(path)), { recursive: true });
    writeFileSync(join(cwd, path), contents);
  }

  const cache = join(upstream, '.cache/inventory');
  const tree = pictures.map((picture) => ({ path: `${picture}.png`, type: 'blob', sha: BLOB }));

  writeFileSync(join(cache, BACKGROUND_CACHE), JSON.stringify({ tree }));
  writeFileSync(join(cache, 'timestamp.json'), '{"batchId":"1798061602638","uploadTime":"1798061602638"}');

  const answers: [name: string, file: string][] = [
    ['timestamp.json', 'timestamp.json'],
    ['GAME_MASTER.json', GAME_MASTER_CACHE],
    ['i18n_english.json', STRINGS_CACHE],
    [`master:${ICON_DIR}`, ICON_CACHE],
    [`master:${BACKGROUND_DIR}`, BACKGROUND_CACHE],
    ...Object.keys(ICONS).map((icon): [string, string] => [icon, join('icons', icon)]),
  ];

  const answered = answers
    .filter(([name]) => name !== `master:${unlisted}`)
    .map(([name, file]) => [name, join(cache, file)]);

  const { code, stdout, stderr } = await promisify(execFile)(
    process.execPath,
    ['--import', `data:text/javascript,${encodeURIComponent(ANSWER)}`, VEND],
    { cwd, env: { ...process.env, UPSTREAM: JSON.stringify(Object.fromEntries(answered)) } },
  ).then(
    (ran) => ({ code: 0, ...ran }),
    (error: { code: number; stdout: string; stderr: string }) => error,
  );

  return { code, stdout, stderr, before, after: filesIn(cwd) };
}

test.each<[string, Upstream, string]>([
  ['no listing of the icons', { unlisted: ICON_DIR }, 'the icon index could not be read, so no form has an icon'],
  [
    'no listing of the pictures',
    { unlisted: BACKGROUND_DIR },
    `the listing of ${BACKGROUND_DIR} could not be read, so no picture is spelt as its file is`,
  ],
  [
    'no background for the profile',
    { background: { ...BACKGROUND, cardTreatment: 'EXTENDED_HEIGHT' } },
    'the game master gives no background `cardTreatment: CROP_BLEED`',
  ],
  ['no species of a class', { species: SPECIES.slice(0, 2) }, 'the game master gives no species the class ultraBeast'],
  [
    'no picture of a background',
    { pictures: ['lc_under_another_name'] },
    `no background the game master names is in the listing of ${BACKGROUND_DIR}`,
  ],
])('the vend refuses a download with %s, and writes nothing', async (_, upstream, message) => {
  const { code, stderr, before, after } = await vend(upstream);

  expect(code).not.toBe(0);
  expect(stderr).toContain(message);
  expect(after).toEqual(before);
});

test('the vend makes the silhouettes again once the form icons are not the ones they are of', async () => {
  const { code, stdout, stderr, after } = await vend(
    {},
    outlines({ 'pm150.icon.png': 'Mewtwo', 'pm151.icon.png': 'Mew' }),
  );

  expect(code, stderr).toBe(0);
  expect(stdout).toContain('  added silhouette: Nihilego (pm793.icon.png)\n');

  // Told of as one, where a line for each would be 1,400 of them.
  expect(stderr).toContain('Downloading up to 3 form icons\n');
  expect(stderr).not.toContain('pm150.icon.png');

  const made = Object.entries(JSON.parse(after[SILHOUETTES] ?? '') as Record<string, [string, string]>);

  expect(Object.fromEntries(made.map(([icon, [species]]) => [icon, species]))).toEqual(ICONS);
  expect(made.map(([, [, cells]]) => cells)).not.toContain(MADE_UP);
});

test('the vend leaves the silhouettes alone while the form icons are the ones they are of', async () => {
  const { code, stderr, before, after } = await vend();

  expect(code, stderr).toBe(0);
  expect(after[SILHOUETTES]).toBe(before[SILHOUETTES]);

  // And got as far as writing the rest.
  expect(JSON.parse(after['src/pokemon/classes.json'] ?? '')).toEqual({
    legendary: [150],
    mythical: [151],
    ultraBeast: [793],
  });
});

test('the vend says what each file holds, and what moved in the game master', async () => {
  const held = (await vend()).after[GAME_MASTER] ?? '';
  const again = await vend({}, outlines(ICONS), held);

  expect(again.code, again.stderr).toBe(0);
  expect(again.stdout).toMatch(/^data\/game-master\.json: unchanged, 3 forms over 3 species, .*\n(?! )/);
  expect(again.stdout).toContain(
    'data/game-master-version.json: changed, batch 1798061602638, dumped 2026-12-23T21:33:22.638Z\n',
  );
  expect(again.stdout).toContain('data/backgrounds/: unchanged, 1 pictures\n');

  const older = JSON.parse(held) as GameData;
  const moved = older.forms.map((form) => (form.species === 'Mewtwo' ? { ...form, candyKm: 3 } : form));
  const { code, stdout, stderr } = await vend(
    {},
    outlines(ICONS),
    JSON.stringify({ ...older, forms: moved.filter(({ species }) => species !== 'Mew'), cpm: [] }),
  );

  expect(code, stderr).toBe(0);
  expect(stdout.split('\ndata/')[0]?.split('\n').slice(1)).toEqual([
    '  added form: Mew',
    `  changed form: Mewtwo, candyKm 3 → ${older.forms[0]?.candyKm ?? 'none'}`,
    '  changed field: cpm',
  ]);
});
