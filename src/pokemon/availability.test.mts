/**
 * Which Pokémon are released and have a shiny, as `availability.mts` reads it out of the two lists, and
 * `scripts/vend-availability.mts` driven as a subprocess, for the reason `src/event-scripts.test.mts` gives: it commits
 * what it writes to `master` unattended, so what it refuses to write is the behaviour that matters most.
 */

import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { expect, onTestFinished, test } from 'vitest';

import {
  availabilityOf,
  withdrawn,
  type Availability,
  type ChecklistShiny,
  type PvPokeEntry,
} from './availability.mts';
import POKEMON from './pokedex.ts';
import Pokemon from './pokemon.ts';
import { HISUI } from './regions.ts';
import { siteGameMaster } from '../testing/game-master.mts';

const ROOT = join(import.meta.dirname, '../..');
const FILE = 'src/pokemon/availability.json';

/** Every species and regional variant of the site's own dex, by name. */
const NAMES = Object.values(POKEMON).flatMap((species) => species.parts.map(({ pokemon }) => String(pokemon)));

const NOW = new Date('2027-01-05T00:00:00Z');

/** What is missing of species 1, which has a Hisuian variant, by what each list says of them. */
function missing({ pvpoke = [], checklist = [] }: { pvpoke?: PvPokeEntry[]; checklist?: ChecklistShiny[] }) {
  const { unreleased, shinyless } = availabilityOf(
    { MANAA: new Pokemon(1).addRegion(HISUI).as('MANAA') },
    {
      pvpoke,
      checklist,
      forms: [
        { form: null, costume: false, icon: 'pm1.icon.png' },
        { form: 'Hisuian', costume: false, icon: 'pm1.fHISUIAN.icon.png' },
        { form: 'Fall 2019', costume: true, icon: 'pm1.fFALL_2019.icon.png' },
        { form: 'Ordinary', costume: false, icon: null },
      ],
      costumeIcons: [],
    },
    NOW,
  );

  return { unreleased, shinyless };
}

const shiny = (aa_fn: string, released_date = '2020/01/01'): ChecklistShiny => ({ dex: 1, aa_fn, released_date });

test('a species and its regional variant are released apart from one another', () => {
  expect(missing({})).toEqual({ unreleased: ['MANAA', 'Hisuian MANAA'], shinyless: [] });

  expect(missing({ pvpoke: [{ dex: 1, released: true }] })).toEqual({
    unreleased: ['Hisuian MANAA'],
    shinyless: ['MANAA'],
  });

  expect(missing({ pvpoke: [{ dex: 1, released: true, tags: ['shadoweligible', 'hisuian'] }] })).toEqual({
    unreleased: ['MANAA'],
    shinyless: ['Hisuian MANAA'],
  });
});

test('a Pokémon with a shiny is released, whatever PvPoke says of it', () => {
  // As Ditto, which it counts as not released.
  expect(missing({ pvpoke: [{ dex: 1, released: false }], checklist: [shiny('pm1')] })).toEqual({
    unreleased: ['Hisuian MANAA'],
    shinyless: [],
  });

  expect(missing({ checklist: [shiny('pm1.fHISUIAN')] })).toEqual({ unreleased: ['MANAA'], shinyless: [] });
});

test('a shiny counts from its day, and not before', () => {
  const pvpoke = [{ dex: 1, released: true }];

  expect(missing({ pvpoke, checklist: [shiny('pm1', '2027/01/05')] }).shinyless).toEqual([]);
  expect(missing({ pvpoke, checklist: [shiny('pm1', '2027/01/06')] }).shinyless).toEqual(['MANAA']);

  // Spelt another way, a date to come is still one to come, and one that is no date is not a shiny.
  expect(missing({ pvpoke, checklist: [shiny('pm1', '2027-01-06')] }).shinyless).toEqual(['MANAA']);
  expect(missing({ pvpoke, checklist: [shiny('pm1', 'soon')] }).shinyless).toEqual(['MANAA']);
});

test('a shiny only a costume, a Mega or a G-Max has is not the species’', () => {
  const pvpoke = [{ dex: 1, released: true }];

  for (const picture of ['pm1.fFALL_2019', 'pm1.cJAN_2020_NOEVOLVE', 'pm1.fMEGA', 'pm1.fGIGANTAMAX']) {
    expect(missing({ pvpoke, checklist: [shiny(picture)] }).shinyless, picture).toEqual(['MANAA']);
  }
});

test('a costume has a shiny once the checklist has its picture as out, however that is capitalised', () => {
  const icons = ['pm1.fFALL_2019', 'pm1.cMay_2023', 'pm1.fA', 'pm1.fGOTOUR_2027_A'].map((name) => `${name}.icon.png`);
  const checklist = [
    shiny('pm1'),
    shiny('pm1.fFALL_2019'),
    shiny('pm1.cMAY_2023'),
    shiny('pm1.fGOTOUR_2027_A', '2027/02/19'),
  ];
  const lists = { pvpoke: [], checklist, forms: [], costumeIcons: icons.map((icon) => ({ icon })) };

  expect(availabilityOf({}, lists, NOW).shinylessCostumes).toEqual(['pm1.fA.icon.png', 'pm1.fGOTOUR_2027_A.icon.png']);
});

test('what a list takes back is a species gone from the game or a shiny gone from it, and nothing else', () => {
  const previous = { unreleased: ['OUT'], shinyless: ['PLAIN'] };

  // In the game with no shiny, then both out with one: what the game does.
  expect(withdrawn(previous, { unreleased: [], shinyless: ['OUT', 'PLAIN'] })).toEqual([]);
  expect(withdrawn(previous, { unreleased: [], shinyless: [] })).toEqual([]);

  expect(withdrawn(previous, { unreleased: ['OUT', 'PLAIN'], shinyless: [] })).toEqual(['PLAIN']);
  expect(withdrawn(previous, { unreleased: ['OUT'], shinyless: ['PLAIN', 'SHINY'] })).toEqual(['SHINY']);
});

test('every name in the site’s file is one the Pokédex or the game master answers to, and listed once', () => {
  // A constant renamed without the file would read as released with a shiny. `pnpm vend:availability` mends it. Read
  // off disk because `vitest.config.ts` hands an import of it the tests' copy.
  const site = JSON.parse(readFileSync(join(ROOT, FILE), 'utf8')) as Availability;
  const listed = [...site.unreleased, ...site.shinyless];

  expect(listed.filter((name) => !NAMES.includes(name))).toEqual([]);
  expect(new Set(listed).size).toBe(listed.length);

  const costumes = siteGameMaster().costumeIcons.map(({ icon }) => icon);

  expect(site.shinylessCostumes.filter((icon) => !costumes.includes(icon))).toEqual([]);
});

/**
 * The vend over `previous`, in a directory of its own, with every species released, one costume in the game master and
 * `checklist` its shinies.
 */
async function vend(previous: Availability, checklist: ChecklistShiny[]) {
  const cwd = mkdtempSync(join(tmpdir(), 'pogo-availability-'));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));

  for (const [path, contents] of [
    ['data/game-master.json', { forms: [], costumeIcons: [{ icon: 'pm1.fA.icon.png' }] }],
    [FILE, previous],
  ] as const) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), JSON.stringify(contents));
  }

  const pokemon = Object.values(POKEMON).flatMap(({ dex, parts }) =>
    parts.map(({ region }) => ({ dex, released: true, tags: region === null ? [] : [region.toLowerCase()] })),
  );
  const answer = `globalThis.fetch = async (url) =>
    new Response(String(url).includes('pvpoke') ? process.env.PVPOKE : process.env.CHECKLIST)`;

  const { code, stderr } = await promisify(execFile)(
    process.execPath,
    ['--import', `data:text/javascript,${encodeURIComponent(answer)}`, join(ROOT, 'scripts/vend-availability.mts')],
    { cwd, env: { ...process.env, PVPOKE: JSON.stringify({ pokemon }), CHECKLIST: JSON.stringify(checklist) } },
  ).then(
    (ran) => ({ code: 0, stderr: ran.stderr }),
    (error: { code: number; stderr: string }) => error,
  );

  return { code, stderr, written: JSON.parse(readFileSync(join(cwd, FILE), 'utf8')) as Availability };
}

test('the vend writes a debut and a new shiny', async () => {
  const others = NAMES.filter((name) => !['BULBASAUR', 'IVYSAUR'].includes(name));
  const previous = { unreleased: ['IVYSAUR'], shinyless: ['BULBASAUR', ...others], shinylessCostumes: [] };

  const { code, written } = await vend(previous, [shiny('pm1')]);

  expect(code).toBe(0);

  // A costume new to the game with no shiny takes none away.
  expect(written).toEqual({
    unreleased: [],
    shinyless: ['IVYSAUR', ...others],
    shinylessCostumes: ['pm1.fA.icon.png'],
  });
});

test('the vend refuses to take a shiny away, naming it and writing nothing', async () => {
  const previous = {
    unreleased: [],
    shinyless: NAMES.filter((name) => name !== 'BULBASAUR'),
    shinylessCostumes: [],
  };

  // What a checklist that came back empty looks like.
  const { code, stderr, written } = await vend(previous, []);

  expect(code).not.toBe(0);
  expect(stderr).toContain('no longer have BULBASAUR in the game');
  expect(written).toEqual(previous);
});
