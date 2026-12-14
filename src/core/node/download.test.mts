/**
 * Which downloads carry `GITHUB_TOKEN`, with `fetch` stubbed to record what it was sent: the host is the point, and no
 * local server can be `api.github.com`. When the cache answers from disk and when it downloads again or falls back on
 * the copy it has, and what `cachedAs` does with a copy that will not decode. And what `loadGameData` makes of a game
 * master the cache is seeded with, the week's grace reading each file without a word.
 */

import { existsSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { ICON_BASE, STILL_DIR, STILLS } from '../../pokedex/icons.ts';
import { DATA } from '../../testing/game-master.mts';
import { type GameData } from '../game-master.mts';
import { encodePng } from '../png.mts';
import {
  BACKGROUND_CACHE,
  backgroundEffectsOf,
  backgroundImagesOf,
  backgroundNamesOf,
  backgroundsOf,
  cached,
  cachedAs,
  cachedIcon,
  costumesOf,
  GAME_MASTER_CACHE,
  ICON_CACHE,
  loadGameData,
  UNNUMBERED_CARDS,
} from './download.mts';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** The `Authorization` header `cached` sent for `url`, or null for none. */
async function authorisation(url: string): Promise<string | null> {
  const fetch = vi.fn(async () => new Response('{}'));
  vi.stubGlobal('fetch', fetch);
  vi.spyOn(console, 'error').mockImplementation(() => {});

  await cached(mkdtempSync(join(tmpdir(), 'download-')), 'file', url, true);

  const [[, init]] = fetch.mock.calls as unknown as [[string, RequestInit]];

  return new Headers(init.headers).get('Authorization');
}

test('sends GITHUB_TOKEN to GitHub API', async () => {
  vi.stubEnv('GITHUB_TOKEN', 'secret');

  expect(await authorisation('https://api.github.com/repos/PokeMiners/pogo_assets/git/trees/master')).toBe(
    'Bearer secret',
  );
});

test('keeps GITHUB_TOKEN from every other host', async () => {
  vi.stubEnv('GITHUB_TOKEN', 'secret');

  expect(
    await authorisation('https://raw.githubusercontent.com/alexelgt/game_masters/master/GAME_MASTER.json'),
  ).toBeNull();
});

test('sends nothing without GITHUB_TOKEN', async () => {
  vi.stubEnv('GITHUB_TOKEN', '');

  expect(await authorisation('https://api.github.com/repos/PokeMiners/pogo_assets/git/trees/master')).toBeNull();
});

const FILE_URL = 'https://example.com/file';

const DAY = 24 * 60 * 60 * 1000;

/** A decode that refuses an error page, as the two downloads of JSON do. */
const json = (bytes: Buffer) => JSON.parse(String(bytes)) as unknown;

/** A directory of its own, so a test's files are the only ones in it. */
const scratch = () => mkdtempSync(join(tmpdir(), 'download-'));

/** `file` in `dir` holding `text`, as it would be where it was last written `days` ago. */
function aged(dir: string, file: string, text: string, days: number) {
  const path = join(dir, file);
  const when = new Date(Date.now() - days * DAY);

  writeFileSync(path, text);
  utimesSync(path, when, when);
}

/** `fetch` stubbed to answer with whatever `respond` makes, and what the cache says on stderr kept off the terminal. */
function network(respond: () => Promise<Response>) {
  const fetch = vi.fn(respond);

  vi.stubGlobal('fetch', fetch);

  return { fetch, error: vi.spyOn(console, 'error').mockImplementation(() => {}) };
}

/** Each way a download fails, and what the failure reads as: the network down, a refusal and a body cut off. */
const FAILURES: [string, () => Promise<Response>, string][] = [
  [
    'a network that is down',
    async () => {
      throw new TypeError('fetch failed');
    },
    'fetch failed',
  ],
  [
    'a status that is not OK',
    async () => new Response('', { status: 503, statusText: 'Service Unavailable' }),
    '503 Service Unavailable',
  ],

  // HTTP/2 sends no reason phrase, so the number is all there is, with no space trailing it.
  ['a status with no reason phrase', async () => new Response('', { status: 404 }), '404'],
  [
    'a body cut off part-way',
    async () =>
      new Response(
        new ReadableStream({
          start: (controller) => controller.error(new Error('terminated')),
        }),
      ),
    'terminated',
  ],
];

test('a copy under a week old answers from disk, and a refresh downloads it again regardless', async () => {
  const { fetch, error } = network(async () => new Response('new'));
  const dir = scratch();

  aged(dir, 'file', 'old', 6);

  expect(String(await cached(dir, 'file', FILE_URL, false))).toBe('old');
  expect(fetch).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();

  expect(String(await cached(dir, 'file', FILE_URL, true))).toBe('new');
  expect(fetch).toHaveBeenCalledOnce();
});

test('a copy over a week old is downloaded again, and written whole with nothing left beside it', async () => {
  const { fetch } = network(async () => new Response('new'));
  const dir = scratch();

  aged(dir, 'file', 'old', 8);

  expect(String(await cached(dir, 'file', FILE_URL, false))).toBe('new');
  expect(fetch).toHaveBeenCalledOnce();
  expect(readFileSync(join(dir, 'file'), 'utf8')).toBe('new');
  expect(readdirSync(dir)).toStrictEqual(['file']);
});

test('a directory that does not exist yet is made for the download', async () => {
  network(async () => new Response('new'));
  const dir = join(scratch(), 'not', 'yet');

  await cached(dir, 'file', FILE_URL, false);

  expect(readFileSync(join(dir, 'file'), 'utf8')).toBe('new');
});

test.each(FAILURES)('%s leaves the copy from before in use, and says so', async (_, respond) => {
  const { error } = network(respond);
  const dir = scratch();

  aged(dir, 'file', 'old', 8);

  expect(String(await cached(dir, 'file', FILE_URL, false))).toBe('old');
  expect(error).toHaveBeenCalledWith(expect.stringContaining(`${FILE_URL}: `));
  expect(error).toHaveBeenCalledWith(expect.stringContaining('using the copy from before'));
  expect(readFileSync(join(dir, 'file'), 'utf8')).toBe('old');
});

test.each(FAILURES)(
  '%s with no copy from before is refused by its URL, and writes nothing',
  async (_, respond, reason) => {
    network(respond);
    const dir = scratch();

    await expect(cached(dir, 'file', FILE_URL, false)).rejects.toThrow(new Error(`${FILE_URL}: ${reason}`));
    expect(readdirSync(dir)).toStrictEqual([]);
  },
);

test('a download that will not decode is refused by its URL and dropped, so the next run downloads again', async () => {
  const { fetch } = network(async () => new Response('<html>Service unavailable</html>'));
  const dir = scratch();

  await expect(cachedAs(dir, 'file', FILE_URL, false, json)).rejects.toThrow(`${FILE_URL}: Unexpected token`);
  expect(existsSync(join(dir, 'file'))).toBe(false);

  await expect(cachedAs(dir, 'file', FILE_URL, false, json)).rejects.toThrow(FILE_URL);
  expect(fetch).toHaveBeenCalledTimes(2);
});

test('a copy on disk that will not decode is dropped too, without a download', async () => {
  const { fetch } = network(async () => new Response('{}'));
  const dir = scratch();

  aged(dir, 'file', '<html>Service unavailable</html>', 1);

  await expect(cachedAs(dir, 'file', FILE_URL, false, json)).rejects.toThrow(`${FILE_URL}: `);
  expect(existsSync(join(dir, 'file'))).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

test('an icon is downloaded into the icons directory once, and read back from it', async () => {
  const image = { width: 1, height: 1, data: Uint8Array.of(255, 0, 0, 255) };
  const { fetch } = network(async () => new Response(encodePng(image)));
  const dir = scratch();
  const icon = cachedIcon(dir);

  expect(await icon('pm1.icon.png')).toMatchObject(image);
  expect(await icon('pm1.icon.png')).toMatchObject(image);
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith(`${ICON_BASE}pm1.icon.png`, expect.anything());
  expect(readdirSync(join(dir, 'icons'))).toStrictEqual(['pm1.icon.png']);
});

test('an icon that is not a PNG is refused by its URL and dropped', async () => {
  network(async () => new Response('<html>Not found</html>'));
  const dir = scratch();

  await expect(cachedIcon(dir)('pm1.icon.png')).rejects.toThrow(`${ICON_BASE}pm1.icon.png: `);
  expect(readdirSync(join(dir, 'icons'))).toStrictEqual([]);
});

/** The `playerLevel` template `loadGameData` requires, whose table runs from 0.1 up by 0.01 a level. */
const PLAYER_LEVEL = {
  templateId: 'PLAYER_LEVEL_SETTINGS',
  data: { playerLevel: { cpMultiplier: Array.from({ length: 100 }, (_, i) => 0.1 + i / 100) } },
};

interface Seed {
  /** The string table, as alternating names and texts. */
  strings?: string[];

  /** The artwork listing. */
  listing?: object;

  /** The listing of the backgrounds' pictures. */
  pictures?: object;
}

/**
 * What `loadGameData` makes of a game master of exactly `templates`, with the cache seeded so nothing is downloaded.
 */
async function load(templates: object[], { strings = [], listing = { tree: [] }, pictures = { tree: [] } }: Seed = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'download-'));

  writeFileSync(join(dir, GAME_MASTER_CACHE), JSON.stringify(templates));
  writeFileSync(join(dir, 'english.json'), JSON.stringify({ data: strings }));
  writeFileSync(join(dir, ICON_CACHE), JSON.stringify(listing));
  writeFileSync(join(dir, BACKGROUND_CACHE), JSON.stringify(pictures));

  return loadGameData(dir);
}

/** The forms `loadGameData` makes of a game master of `templates`, beside the tables it requires and nothing else. */
async function formsOf(templates: object[], seed?: Seed) {
  return (await load([PLAYER_LEVEL, ...templates], seed)).forms;
}

/**
 * Read from the installed protocol package, so a new version whose typings no longer give the `LocationCard` enum, or
 * give it renumbered, fails here in its Dependabot pull request rather than at the next vend.
 */
test('a background is special where its name says so, unless the game master states its kind', async () => {
  const card = (locationCard: string, cardType: string) => ({
    templateId: locationCard,
    data: { locationCardSettings: { locationCard, cardType } },
  });

  const named = (await load([PLAYER_LEVEL])).backgrounds;

  expect(Object.keys(named).length).toBeGreaterThan(400);
  expect(named[0]).toBeUndefined();
  expect(named[7]).toBe('location'); // LC_2023_BARCELONA_CITYSAFARI_001
  expect(named[108]).toBe('special'); // LC_SPECIALBACKGROUND_2025_SEASON19

  const stated = await load([
    PLAYER_LEVEL,
    card('LC_2023_BARCELONA_CITYSAFARI_001', 'SPECIAL_BACKGROUND'),
    card('LC_SPECIALBACKGROUND_2025_SEASON19', 'LOCATION_CARD'),
  ]);

  expect(stated.backgrounds[7]).toBe('special');
  expect(stated.backgrounds[108]).toBe('location');
});

/**
 * The two ways a new version of the package could stop giving the table: no `LocationCard` enum at all, or one whose
 * entries no longer read as `NAME = 1`. Either throws, rather than leaving every background's kind unknown.
 */
test('typings that give no card are refused, not read as an empty table', () => {
  const typings = (body: string) => `namespace Rpc {\n  enum LocationCard {\n${body}\n  }\n}`;

  expect(backgroundsOf(typings('    LOCATION_CARD_UNSET = 0,\n    LC_SPECIALBACKGROUND_X = 2'))[2]).toBe('special');
  expect(() => backgroundsOf('namespace Rpc {\n  enum LocationCardType {\n    UNSET = 0\n  }\n}')).toThrow(
    'no `LocationCard` enum',
  );
  expect(() => backgroundsOf(typings('    LOCATION_CARD_UNSET: 0,\n    LC_2023_X: 1'))).toThrow('names nothing');
  expect(() => backgroundsOf(typings('    LOCATION_CARD_UNSET = 0'))).toThrow('names nothing');
});

/**
 * Checked against the installed package, so a new version that numbers a card matched by hand fails here in its
 * Dependabot pull request: with the same number, the entry can go, and with another, the match was wrong.
 */
test('a card numbered by hand fills a gap the protocol package leaves, and the package wins once it fills it', async () => {
  const typings = readFileSync(createRequire(import.meta.url).resolve('@na-ji/pogo-protos/compiled.d.ts'), 'utf8');
  const enumerated = /\benum LocationCard \{([^}]*)\}/.exec(typings)?.[1] ?? '';

  for (const [name, number] of Object.entries(UNNUMBERED_CARDS)) {
    expect(enumerated, name).not.toMatch(new RegExp(`\\b${name} =`));
    expect(enumerated, name).not.toMatch(new RegExp(` = ${number}\\b`));
  }

  // The Día de Muertos 2026 card, as the game master states it, reaches the table under that number.
  const card = 'LC_SPECIALBACKGROUND_DIA_DE_LOS_MUERTOS_2026';
  const { backgrounds } = await load([
    PLAYER_LEVEL,
    { templateId: card, data: { locationCardSettings: { locationCard: card, cardType: 'SPECIAL_BACKGROUND' } } },
  ]);

  expect(backgrounds[340]).toBe('special');

  // A package that numbers the card, or gives its number to another, is read as it says.
  const own = (body: string) => backgroundsOf(`namespace Rpc {\n  enum LocationCard {\n${body}\n  }\n}`);

  expect(own(`    LOCATION_CARD_UNSET = 0,\n    ${card} = 500`)).toEqual({ 500: 'special' });
  expect(own('    LOCATION_CARD_UNSET = 0,\n    LC_2027_X = 340')).toEqual({ 340: 'location' });
});

/**
 * The cards a trainer's profile can show are the ones the game master crops to bleed, whatever their kind, as the
 * game's `profilebackground` found on 2026-12-10: every location card, whether or not marked `ELIGIBLE`, and GO Wild
 * Area 2026's special background, but not Team Instinct's. Read against the installed package's `LocationCard` enum, as
 * the kinds above are, so a card the game master gives but the enum does not name yet is left out rather than given a
 * number.
 */
test('a background the game master crops to bleed is one the profile can show, and the eligibility flag is not', async () => {
  const card = (locationCard: string, settings: { cardTreatment?: string; backgroundEligibilityStatus?: string }) => ({
    templateId: locationCard,
    data: { locationCardSettings: { locationCard, ...settings } },
  });

  const { profileBackgrounds } = await load([
    PLAYER_LEVEL,
    card('LC_2023_LASVEGAS_GOTOUR_001', { cardTreatment: 'CROP_BLEED' }),
    card('LC_2023_BARCELONA_CITYSAFARI_001', { cardTreatment: 'CROP_BLEED', backgroundEligibilityStatus: 'ELIGIBLE' }),
    card('LC_SPECIALBACKGROUND_TEAM_YELLOW', { cardTreatment: 'EXTENDED_HEIGHT' }),
    card('LC_SPECIALBACKGROUND_2025_SEASON19', { backgroundEligibilityStatus: 'ELIGIBLE' }),
    card('LC_SPECIALBACKGROUND_2026_GOWA', { cardTreatment: 'CROP_BLEED' }),
    card('LC_NOT_IN_THE_ENUM_YET', { cardTreatment: 'CROP_BLEED' }),
  ]);

  expect(profileBackgrounds).toEqual([1, 7, 420]);
});

test('a background is named off its card, its numbering, run-together words and initials read out', () => {
  const names = backgroundNamesOf(
    [
      'namespace Rpc {',
      '  enum LocationCard {',
      '    LOCATION_CARD_UNSET = 0,',
      '    LC_2023_NYC_GOFEST_001 = 1,',
      '    LC_2024_MLB_001 = 2,',
      '    LC_2024_MLB_008 = 3,',
      '    LC_SPECIALBACKGROUND_2025_SEASON19 = 4,',
      '    LC_SPECIAL_BACKGROUND_2024_GLOBAL_GOFEST_SUN_ULTRA_WORMHOLE_001 = 5,',
      '    LC_SPECIALBACKGROUND_KR2025_LOTTE_01 = 6,',
      '    LC_2026_LATW_HO_OH = 7,',
      '    LC_POKELID_MIE = 8,',
      '    LC_SPECIALBACKGROUND_S24_SEP_2026 = 9,',
      '    LC_SPECIALBACKGROUND_2025_S19 = 10,',
      '    LC_SPECIALBACKGROUND_CHA_2026 = 11,',
      '    LC_SPECIALBACKGROUND_2025_GLOBAL_GOFEST_DD_001 = 12',
      '  }',
      '}',
    ].join('\n'),
  );

  expect(names).toEqual({
    1: 'NYC GO Fest 2023',
    2: 'MLB 1 2024',
    3: 'MLB 8 2024',
    4: 'Season 19 2025',
    5: 'Global GO Fest Sun Ultra Wormhole 2024',
    6: 'KR Lotte 2025',
    7: 'LATW Ho-Oh 2026',
    8: 'Poké Lid Mie',
    9: 'Season 24 Sep 2026',
    11: 'World Championships 2026',
    12: 'Dark Skies',

    // Read off another card's name too, so given its number.
    10: 'Season 19 2025 (#10)',

    // `UNNUMBERED_CARDS`, filling the gap the package leaves.
    340: 'Día de los Muertos 2026',
  });
});

test('a background’s picture is the one its template names, and a card with no template has none', () => {
  const typings = [
    'namespace Rpc {',
    '  enum LocationCard {',
    '    LOCATION_CARD_UNSET = 0,',
    '    LC_2023_BARCELONA_CITYSAFARI_001 = 7,',
    '    LC_SPECIALBACKGROUND_2025_SEASON19 = 108,',
    '    LC_2024_MLB_001 = 29',
    '  }',
    '}',
  ].join('\n');

  const card = (locationCard: string, imageUrl?: string) => ({
    templateId: locationCard,
    data: { locationCardSettings: { locationCard, imageUrl } },
  });

  expect(
    backgroundImagesOf(typings, [
      card('LC_2023_BARCELONA_CITYSAFARI_001', 'lc_CitySafari2023_barcelona_2023'),
      card('LC_SPECIALBACKGROUND_2025_SEASON19'),
      card('LC_NOT_IN_THE_ENUM', 'lc_elsewhere'),
    ]),
  ).toEqual({ 7: 'lc_CitySafari2023_barcelona_2023' });

  // Spelt as the listing spells the file, where the game master's capitals differ, and as the game master spells a
  // picture the listing lacks.
  expect(
    backgroundImagesOf(
      typings,
      [
        card('LC_2023_BARCELONA_CITYSAFARI_001', 'lc_citysafari2023_barcelona_2023'),
        card('LC_2024_MLB_001', 'lc_MLB_missing'),
      ],
      new Set(['lc_CitySafari2023_barcelona_2023.png', 'lc_MLB_other.png']),
    ),
  ).toEqual({ 7: 'lc_CitySafari2023_barcelona_2023', 29: 'lc_MLB_missing' });
});

test("a background's effect is the game master's `vfxAddress`, where it names one", () => {
  const typings = [
    'namespace Rpc {',
    '  enum LocationCard {',
    '    LOCATION_CARD_UNSET = 0,',
    '    LC_2023_BARCELONA_CITYSAFARI_001 = 7,',
    '    LC_SPECIALBACKGROUND_2025_SEASON19 = 108,',
    '  }',
    '}',
  ].join('\n');

  expect(
    backgroundEffectsOf(typings, [
      {
        templateId: 'LC_SPECIALBACKGROUND_2025_SEASON19',
        data: {
          locationCardSettings: {
            locationCard: 'LC_SPECIALBACKGROUND_2025_SEASON19',
            imageUrl: 'sb_Season19_DelightfulDays',
            vfxAddress: 'bgfx_DelightfulDays',
          },
        },
      },
      {
        templateId: 'LC_2023_BARCELONA_CITYSAFARI_001',
        data: { locationCardSettings: { locationCard: 'LC_2023_BARCELONA_CITYSAFARI_001', imageUrl: 'lc_barcelona' } },
      },
    ]),
  ).toEqual({ 108: 'bgfx_DelightfulDays' });
});

test('a misspelt picture is spelt as its file once the game data is loaded', async () => {
  const card = {
    templateId: 'LC_2023_BARCELONA_CITYSAFARI_001',
    data: {
      locationCardSettings: {
        locationCard: 'LC_2023_BARCELONA_CITYSAFARI_001',
        imageUrl: 'lc_citysafari2023_barcelona_2023',
      },
    },
  };

  const { backgroundImages } = await load([PLAYER_LEVEL, card], {
    pictures: { tree: [{ path: 'lc_CitySafari2023_barcelona_2023.png' }] },
  });

  expect(backgroundImages[7]).toBe('lc_CitySafari2023_barcelona_2023');
});

test('every still is of an effect the game masters name, and every still in the directory is one of them', () => {
  const site = JSON.parse(readFileSync(new URL('../../../data/game-master.json', import.meta.url), 'utf8')) as GameData;
  const stills = new URL(`../../../${STILL_DIR}`, import.meta.url);

  for (const data of [site, DATA]) {
    const effects = new Set(Object.values(data.backgroundEffects));

    expect(Object.keys(STILLS).filter((effect) => !effects.has(effect))).toEqual([]);
  }

  expect(readdirSync(stills).toSorted()).toEqual(
    [...new Set(Object.values(STILLS))].map((name) => `${name}.webp`).toSorted(),
  );
});

test('the game masters the site and the tests ship give a picture only to a background they name', () => {
  const site = JSON.parse(readFileSync(new URL('../../../data/game-master.json', import.meta.url), 'utf8')) as GameData;

  for (const data of [site, DATA]) {
    expect(Object.keys(data.backgroundImages).length).toBeGreaterThan(250);
    expect(Object.keys(data.backgroundImages).filter((number) => !(number in data.backgroundNames))).toEqual([]);
    expect(Object.keys(data.backgroundEffects).length).toBeGreaterThan(50);
    expect(Object.keys(data.backgroundEffects).filter((number) => !(number in data.backgroundImages))).toEqual([]);
  }
});

test('the game masters the site and the tests ship name each background as the installed package does', () => {
  const site = JSON.parse(readFileSync(new URL('../../../data/game-master.json', import.meta.url), 'utf8')) as GameData;
  const installed = backgroundNamesOf(
    readFileSync(createRequire(import.meta.url).resolve('@na-ji/pogo-protos/compiled.d.ts'), 'utf8'),
  );

  expect(site.backgroundNames).toEqual(installed);
  expect(DATA.backgroundNames).toEqual(installed);
});

/**
 * Read from the installed protocol package, as the backgrounds are, so a new version that renumbers the `Costume` enum
 * fails here in its Dependabot pull request rather than at the next vend.
 */
test('a costume the export gives by number is named as its icon names it, and `_NOEVOLVE` says it cannot evolve', async () => {
  const { costumes } = await load([PLAYER_LEVEL]);

  expect(Object.keys(costumes).length).toBeGreaterThan(80);
  expect(costumes[0]).toBeUndefined();
  expect(costumes[1]).toEqual({ name: 'Holiday 2016', evolves: true });
  expect(costumes[7]).toEqual({ name: 'November 2018', evolves: true });
  expect(costumes[11]).toEqual({ name: 'Jan 2020', evolves: false });

  // The same costume able to evolve and not is two numbers of one name.
  expect(
    costumesOf(
      'namespace Rpc {\n  enum Costume {\n    UNSET = 0,\n    GOFEST_2021 = 1,\n    GOFEST_2021_NOEVOLVE = 2\n  }\n}',
    ),
  ).toEqual({ 1: { name: 'Gofest 2021', evolves: true }, 2: { name: 'Gofest 2021', evolves: false } });
  expect(() => costumesOf('namespace Rpc {\n  enum CostumeType {\n    UNSET = 0\n  }\n}')).toThrow('no `Costume` enum');
});

/**
 * The tables the site and the tests ship, held to the installed package as the test above holds the reader, so a new
 * version that renames or renumbers a costume fails here until the game master is vended again and the tests' copy
 * takes the new table. A number the package adds after the last vend is in neither yet and fails nothing, as the
 * snapshot reads a number it lacks as every costume the dex could be wearing.
 */
test('the game masters the site and the tests ship number each costume as the installed package does', async () => {
  const { costumes } = await load([PLAYER_LEVEL]);
  const site = JSON.parse(readFileSync(new URL('../../../data/game-master.json', import.meta.url), 'utf8')) as GameData;

  for (const [file, shipped] of [
    ['data/game-master.json', site.costumes],
    ['src/testing/game-master.json', DATA.costumes],
  ] as const) {
    const installed = Object.fromEntries(Object.keys(shipped).map((number) => [number, costumes[Number(number)]]));

    expect(Object.keys(shipped).length, file).toBeGreaterThan(80);
    expect(shipped, file).toEqual(installed);
  }
});

/**
 * A form too new for the names the dump was made with, as Zubat's Halloween 2026 costume arrived the week it did:
 * `form: 3362`, in its own template and in its species' form settings alike.
 */
test('a form that arrives as its number is named by its template, and is still a costume', async () => {
  const zubat = (templateId: string, form: string | number) => ({
    templateId,
    data: {
      pokemonSettings: {
        pokemonId: 'ZUBAT',
        form,
        type: 'POKEMON_TYPE_POISON',
        type2: 'POKEMON_TYPE_FLYING',
        stats: { baseAttack: 83, baseDefense: 73, baseStamina: 120 },
      },
    },
  });

  const forms = await formsOf([
    {
      templateId: 'FORMS_V0041_POKEMON_ZUBAT',
      data: {
        formSettings: { pokemon: 'ZUBAT', forms: [{ form: 'ZUBAT_NORMAL' }, { form: 3362, isCostume: true }] },
      },
    },
    zubat('V0041_POKEMON_ZUBAT_NORMAL', 'ZUBAT_NORMAL'),
    zubat('V0041_POKEMON_ZUBAT_HALLOWEEN_2026_01', 3362),
  ]);

  expect(forms.map(({ species: name, form, costume }) => ({ species: name, form, costume }))).toStrictEqual([
    { species: 'Zubat', form: null, costume: false },
    { species: 'Zubat', form: 'Halloween 2026 01', costume: true },
  ]);
});

/** Swim 2025 Psyduck, which the game finds under `costume` though the game master does not flag it. */
test('a form named for a year is a costume without the flag, and a regional form is not', async () => {
  const psyduck = (name: string) => ({
    templateId: `V0054_POKEMON_${name}`,
    data: {
      pokemonSettings: {
        pokemonId: 'PSYDUCK',
        form: name,
        type: 'POKEMON_TYPE_WATER',
        stats: { baseAttack: 122, baseDefense: 95, baseStamina: 137 },
      },
    },
  });

  const forms = await formsOf([
    {
      templateId: 'FORMS_V0054_POKEMON_PSYDUCK',
      data: {
        formSettings: {
          pokemon: 'PSYDUCK',
          forms: [{ form: 'PSYDUCK_NORMAL' }, { form: 'PSYDUCK_SWIM_2025' }, { form: 'PSYDUCK_ALOLA' }],
        },
      },
    },
    psyduck('PSYDUCK_NORMAL'),
    psyduck('PSYDUCK_SWIM_2025'),
    psyduck('PSYDUCK_ALOLA'),
  ]);

  expect(forms.map(({ form, costume }) => ({ form, costume }))).toStrictEqual([
    { form: null, costume: false },
    { form: 'Swim 2025', costume: true },
    { form: 'Alola', costume: false },
  ]);
});

/**
 * Black Kyurem's Freeze Shock is in no pool, only in the `moveReassignment` of Kyurem's change into it, and Origin
 * Forme Palkia's Spacial Rend not even there: the game master gives it the Altered Forme's pools, and no change into
 * it.
 */
test('a form holds the charged moves the change into it hands over', async () => {
  const move = (templateId: string) => ({ templateId, data: { moveSettings: {} } });
  const pokemon = (dex: string, form: string, settings: object) => ({
    templateId: `V${dex}_POKEMON_${form}`,
    data: {
      pokemonSettings: {
        pokemonId: form.replace(/_.*/, ''),
        form,
        type: 'POKEMON_TYPE_DRAGON',
        stats: {},
        ...settings,
      },
    },
  });

  const forms = await formsOf([
    move('V0058_MOVE_AQUA_TAIL'),
    move('V0374_MOVE_FUSION_BOLT'),
    move('V0388_MOVE_SPACIAL_REND'),
    move('V0466_MOVE_FREEZE_SHOCK'),
    pokemon('0484', 'PALKIA_NORMAL', { cinematicMoves: ['AQUA_TAIL'] }),
    pokemon('0484', 'PALKIA_ORIGIN', { cinematicMoves: ['AQUA_TAIL'] }),
    pokemon('0646', 'KYUREM_NORMAL', {
      formChange: [
        {
          availableForm: ['KYUREM_BLACK'],
          moveReassignment: { cinematicMoves: [{ existingMoves: ['GLACIATE'], replacementMoves: ['FREEZE_SHOCK'] }] },
        },
      ],
    }),
    pokemon('0646', 'KYUREM_BLACK', { cinematicMoves: ['FUSION_BOLT'] }),
  ]);

  expect(forms.map(({ form, moves }) => [form, moves.map((m) => m.name)])).toStrictEqual([
    [null, ['Aqua Tail']],
    ['Origin', ['Aqua Tail', 'Spacial Rend']],
    [null, []],
    ['Black', ['Fusion Bolt', 'Freeze Shock']],
  ]);
});

/** A Pokémon template of `templateId` with `settings` over the few a form needs. */
function species(templateId: string, settings: object) {
  return {
    templateId,
    data: {
      pokemonSettings: { pokemonId: 'FOO', form: 'FOO_NORMAL', type: 'POKEMON_TYPE_NORMAL', stats: {}, ...settings },
    },
  };
}

/**
 * A TM teaches a form what its `quickMoves` and `cinematicMoves` list, which is all the game's `@special` leaves out.
 * An Elite TM move, a move no TM teaches, a shadow's Frustration, a purified one's Return and what a change of form
 * hands over are special, unless the form's TMs teach it as well: Resolute Keldeo's change back hands over Sacred
 * Sword, which its TMs also teach.
 */
test('a move no TM teaches the form is marked special', async () => {
  const move = (templateId: string) => ({ templateId, data: { moveSettings: {} } });
  const forms = await formsOf([
    move('V0001_MOVE_QUICK_ATTACK_FAST'),
    move('V0002_MOVE_PRESENT_FAST'),
    move('V0003_MOVE_THUNDERBOLT'),
    move('V0004_MOVE_SURF'),
    move('V0005_MOVE_DRAGON_ASCENT'),
    move('V0006_MOVE_FRUSTRATION'),
    move('V0007_MOVE_RETURN'),
    move('V0008_MOVE_FREEZE_SHOCK'),
    species('V0001_POKEMON_FOO_NORMAL', {
      quickMoves: ['QUICK_ATTACK_FAST'],
      eliteQuickMove: ['PRESENT_FAST'],
      cinematicMoves: ['THUNDERBOLT'],
      eliteCinematicMove: ['SURF'],
      nonTmCinematicMoves: ['DRAGON_ASCENT'],
      shadow: { shadowChargeMove: 'FRUSTRATION', purifiedChargeMove: 'RETURN' },
    }),
    species('V0002_POKEMON_BAR_NORMAL', {
      pokemonId: 'BAR',
      form: 'BAR_NORMAL',
      formChange: [
        {
          availableForm: ['BAR_BLACK'],
          moveReassignment: { cinematicMoves: [{ replacementMoves: ['FREEZE_SHOCK', 'THUNDERBOLT'] }] },
        },
      ],
    }),
    species('V0002_POKEMON_BAR_BLACK', { pokemonId: 'BAR', form: 'BAR_BLACK', cinematicMoves: ['THUNDERBOLT'] }),
  ]);

  expect(forms.map(({ species: name, form, moves }) => [name, form, moves])).toStrictEqual([
    [
      'Foo',
      null,
      [
        { name: 'Quick Attack', fast: true },
        { name: 'Present', fast: true, special: true },
        { name: 'Thunderbolt', fast: false },
        { name: 'Surf', fast: false, special: true },
        { name: 'Dragon Ascent', fast: false, special: true },
        { name: 'Frustration', fast: false, special: true },
        { name: 'Return', fast: false, special: true },
      ],
    ],
    ['Bar', null, []],
    [
      'Bar',
      'Black',
      [
        { name: 'Thunderbolt', fast: false },
        { name: 'Freeze Shock', fast: false, special: true },
      ],
    ],
  ]);
});

/**
 * A move with an Adventure Effect has a `NON_COMBAT_` template beside its others, numbered as the move is, and a mega
 * move has one under its own id: Origin Forme Dialga's Roar of Time, and Mega Mewtwo Y's Future Sight+.
 */
test('the moves with an Adventure Effect are those with a non-combat template, a mega move’s included', async () => {
  const mega = 'TEMP_EVOLUTION_MEGA_Y_V0150_POKEMON_MEWTWO';
  const { adventure } = await load(
    [
      PLAYER_LEVEL,
      { templateId: 'V0058_MOVE_AQUA_TAIL', data: { moveSettings: {} } },
      { templateId: 'V0270_MOVE_FUTURESIGHT', data: { moveSettings: { vfxName: 'futuresight' } } },
      { templateId: 'V0394_MOVE_ROAR_OF_TIME', data: { moveSettings: {} } },
      { templateId: 'NON_COMBAT_V0394_MOVE_ROAR_OF_TIME', data: { nonCombatMoveSettings: {} } },
      {
        templateId: `COMBAT_VM_MOVE_${mega}`,
        data: { combatMove: { type: 'POKEMON_TYPE_PSYCHIC', vfxName: 'futuresight' } },
      },
      { templateId: `NON_COMBAT_VM_MOVE_${mega}`, data: { nonCombatMoveSettings: {} } },
    ],
    { strings: ['move_name_0270', 'Future Sight', 'move_name_0394', 'Roar of Time'] },
  );

  expect(adventure).toStrictEqual(['Roar of Time', 'Future Sight+']);
});

test('a half level holds the root mean square of the whole levels either side', async () => {
  const table = [0.1, 0.3, ...Array.from({ length: 49 }, () => 0.5)];
  const { cpm } = await load([{ templateId: 'PLAYER_LEVEL_SETTINGS', data: { playerLevel: { cpMultiplier: table } } }]);

  expect(cpm).toHaveLength(101);
  expect(cpm.slice(0, 3)).toStrictEqual([
    [1, 0.1],
    [1.5, Math.sqrt(0.05)],
    [2, 0.3],
  ]);
  expect(cpm.at(-1)).toStrictEqual([51, 0.5]);
});

test('a level without a multiplier is refused', async () => {
  await expect(
    load([{ templateId: 'PLAYER_LEVEL_SETTINGS', data: { playerLevel: { cpMultiplier: [0.1, 0.2] } } }]),
  ).rejects.toThrow('no CP multiplier for level 3');
});

test("the type chart reads the scalars in the order of the game's type enum", async () => {
  const scalars = Array.from({ length: 18 }, (_, i) => 1 + i / 10);
  const { effectiveness } = await load([
    PLAYER_LEVEL,
    { templateId: 'TYPE_FIRE', data: { typeEffective: { attackType: 'POKEMON_TYPE_FIRE', attackScalar: scalars } } },
    { templateId: 'TYPE_ICE', data: { typeEffective: { attackType: 'POKEMON_TYPE_ICE', attackScalar: [0.5] } } },
  ]);

  expect(effectiveness.Fire).toStrictEqual({
    Normal: scalars[0],
    Fighting: scalars[1],
    Flying: scalars[2],
    Poison: scalars[3],
    Ground: scalars[4],
    Rock: scalars[5],
    Bug: scalars[6],
    Ghost: scalars[7],
    Steel: scalars[8],
    Fire: scalars[9],
    Water: scalars[10],
    Grass: scalars[11],
    Electric: scalars[12],
    Psychic: scalars[13],
    Ice: scalars[14],
    Dragon: scalars[15],
    Dark: scalars[16],
    Fairy: scalars[17],
  });
  expect(effectiveness.Ice).toMatchObject({ Normal: 0.5, Fighting: 1, Fairy: 1 });
});

test('a combat move is read from the first template of its name, and its buffs only where it has some', async () => {
  const combat = (templateId: string, combatMove: object) => ({ templateId, data: { combatMove } });
  const data = await load(
    [
      PLAYER_LEVEL,
      combat('COMBAT_V0001_MOVE_HYDRO_PUMP', {
        type: 'POKEMON_TYPE_WATER',
        power: 90,
        energyDelta: -75,
        durationTurns: 2,
      }),
      combat('COMBAT_V0001_MOVE_HYDRO_PUMP_BLASTOISE', { type: 'POKEMON_TYPE_WATER', power: 130, durationTurns: 9 }),
      combat('COMBAT_V0002_MOVE_ICY_WIND', {
        type: 'POKEMON_TYPE_ICE',
        power: 60,
        buffs: { buffActivationChance: 1, targetAttackStatStageChange: -1 },
      }),
      combat('COMBAT_V0003_MOVE_SECRET_SWORD', { type: 'POKEMON_TYPE_FIGHTING', power: 85, buffs: {} }),
      combat('COMBAT_V0004_MOVE_TRANSFORM_FAST', { type: 'POKEMON_TYPE_NORMAL' }),
    ],
    { strings: ['move_name_0001', 'Hydro Pump', 'move_name_0003', 'Secret Sword'] },
  );

  expect(data.combat['Hydro Pump']).toStrictEqual({ type: 'Water', power: 90, energy: -75, turns: 3 });
  expect(data.combat['Icy Wind']).toStrictEqual({
    type: 'Ice',
    power: 60,
    energy: 0,
    turns: 1,
    buffs: { chance: 1, ownAttack: undefined, ownDefense: undefined, theirAttack: -1, theirDefense: undefined },
  });
  expect(data.combat['Secret Sword']).not.toHaveProperty('buffs');
  expect(data.combat.Transform).toStrictEqual({ type: 'Normal', power: 0, energy: 0, turns: 1 });
});

test('a move’s type is kept by its number, which moves of different types sharing a name do not share', async () => {
  const move = (templateId: string, pokemonType: string) => ({ templateId, data: { moveSettings: { pokemonType } } });
  const { moveNumbers, moveTypes } = await load(
    [
      PLAYER_LEVEL,
      move('V0292_MOVE_WEATHER_BALL_FIRE', 'POKEMON_TYPE_FIRE'),
      move('V0295_MOVE_WEATHER_BALL_WATER', 'POKEMON_TYPE_WATER'),
    ],
    { strings: ['move_name_0292', 'Weather Ball', 'move_name_0295', 'Weather Ball'] },
  );

  expect(moveNumbers).toStrictEqual({ 292: 'Weather Ball', 295: 'Weather Ball' });
  expect(moveTypes).toStrictEqual({ 292: 'Fire', 295: 'Water' });
});

/**
 * A Mega is no form of the game master's but an override on its species' ordinary form, which the bare template and the
 * `_NORMAL` one both carry, as a costume can, and its mega move is a `COMBAT_VM_MOVE_` template the string table names
 * nowhere: Mega Mewtwo Y's plays Future Sight's animation, `futuresight`.
 */
test("a Mega is built off its ordinary form's overrides, named and holding its mega move", async () => {
  const overrides = {
    tempEvoOverrides: [
      {
        tempEvoId: 'TEMP_EVOLUTION_MEGA_X',
        stats: { baseAttack: 399, baseDefense: 215, baseStamina: 228 },
        typeOverride1: 'POKEMON_TYPE_PSYCHIC',
        typeOverride2: 'POKEMON_TYPE_FIGHTING',
      },
      {
        tempEvoId: 'TEMP_EVOLUTION_MEGA_Y',
        stats: { baseAttack: 413, baseDefense: 223, baseStamina: 228 },
        typeOverride1: 'POKEMON_TYPE_PSYCHIC',
        specialMove: 'TEMP_EVOLUTION_MEGA_Y_V0150_POKEMON_MEWTWO',
      },
      {},
    ],
  };
  const mewtwo = (templateId: string, form?: string) =>
    species(templateId, {
      pokemonId: 'MEWTWO',
      form,
      type: 'POKEMON_TYPE_PSYCHIC',
      stats: { baseAttack: 300, baseDefense: 182, baseStamina: 214 },
      cinematicMoves: ['PSYCHIC'],
      ...overrides,
    });
  const data = await load(
    [
      PLAYER_LEVEL,
      { templateId: 'V0108_MOVE_PSYCHIC', data: { moveSettings: { vfxName: 'psychic' } } },
      { templateId: 'V0270_MOVE_FUTURESIGHT', data: { moveSettings: { vfxName: 'futuresight' } } },
      {
        templateId: 'COMBAT_VM_MOVE_TEMP_EVOLUTION_MEGA_Y_V0150_POKEMON_MEWTWO',
        data: { combatMove: { type: 'POKEMON_TYPE_PSYCHIC', power: 130, vfxName: 'futuresight', energyDelta: -80 } },
      },
      mewtwo('V0150_POKEMON_MEWTWO'),
      mewtwo('V0150_POKEMON_MEWTWO_NORMAL', 'MEWTWO_NORMAL'),
      mewtwo('V0150_POKEMON_MEWTWO_A', 'MEWTWO_A'),
    ],
    {
      strings: ['pokemon_name_0150_0002', 'Mega Mewtwo X', 'move_name_0270', 'Future Sight'],
      listing: { tree: [{ path: 'pm150.fMEGA_Y.icon.png' }, { path: 'pm150.fMEGA_Y.s.icon.png' }] },
    },
  );

  expect(
    data.megas.map(
      ({ species: name, types, attack, defense, stamina, icon, shiny, moves, tempEvolution, megaMove }) => ({
        species: name,
        types,
        stats: [attack, defense, stamina],
        icon,
        shiny,
        moves: moves.map((move) => move.name),
        tempEvolution,
        megaMove,
      }),
    ),
  ).toStrictEqual([
    {
      species: 'Mega Mewtwo X',
      types: ['Psychic', 'Fighting'],
      stats: [399, 215, 228],
      icon: null,
      shiny: null,
      moves: ['Psychic'],
      tempEvolution: 2,
      megaMove: undefined,
    },
    {
      species: 'Mega Mewtwo Y',
      types: ['Psychic'],
      stats: [413, 223, 228],
      icon: 'pm150.fMEGA_Y.icon.png',
      shiny: 'pm150.fMEGA_Y.s.icon.png',
      moves: ['Psychic', 'Future Sight+'],
      tempEvolution: 3,
      megaMove: 'Future Sight+',
    },
  ]);
  expect(data.combat['Future Sight+']).toStrictEqual({ type: 'Psychic', power: 130, energy: -80, turns: 1 });
  expect(data.moves).toContainEqual({ name: 'Future Sight+', fast: false });
  expect(data.forms.map((form) => form.species)).toStrictEqual(['Mewtwo', 'Mewtwo']);
  expect(data.species).toStrictEqual(['Mewtwo']);
});

test('a form carries its size bands and whether only a shadow has it', async () => {
  const bands = {
    xxsLowerBound: 1,
    xsLowerBound: 2,
    mLowerBound: 3,
    mUpperBound: 4,
    xlUpperBound: 5,
    xxlUpperBound: 6,
  };
  const forms = await formsOf([
    { templateId: 'EXTENDED_V0001_POKEMON_FOO_NORMAL', data: { pokemonExtendedSettings: { sizeSettings: bands } } },
    species('V0001_POKEMON_FOO_NORMAL', {}),
    species('V0002_POKEMON_BAR_NORMAL', { pokemonId: 'BAR', form: 'BAR_NORMAL' }),
    species('V0003_POKEMON_APEX_NORMAL', {
      pokemonId: 'APEX',
      form: 'APEX_NORMAL',
      shadow: { shadowChargeMove: 'AEROBLAST_PLUS' },
    }),
    species('V0004_POKEMON_RAIKOU_NORMAL', {
      pokemonId: 'RAIKOU',
      form: 'RAIKOU_NORMAL',
      shadow: { shadowChargeMove: 'FRUSTRATION' },
    }),
  ]);

  expect(forms.map(({ dex, heights, shadowOnly }) => ({ dex, heights, shadowOnly }))).toStrictEqual([
    { dex: 1, heights: [1, 2, 3, 4, 5, 6], shadowOnly: false },
    { dex: 2, heights: null, shadowOnly: false },
    { dex: 3, heights: null, shadowOnly: true },
    { dex: 4, heights: null, shadowOnly: false },
  ]);
});

/**
 * How far a buddy walks for each candy is the template's `kmBuddyDistance`, which `candykm` finds. A Mega's is its
 * ordinary form's, and a template that gives none leaves it null rather than a distance no species walks.
 */
test('a form and its Mega carry how far a buddy walks for a candy', async () => {
  const data = await load([
    PLAYER_LEVEL,
    species('V0001_POKEMON_FOO_NORMAL', {}),
    species('V0150_POKEMON_MEWTWO_NORMAL', {
      pokemonId: 'MEWTWO',
      form: 'MEWTWO_NORMAL',
      kmBuddyDistance: 20,
      tempEvoOverrides: [{ tempEvoId: 'TEMP_EVOLUTION_MEGA_Y', typeOverride1: 'POKEMON_TYPE_PSYCHIC' }],
    }),
  ]);

  expect(data.forms.map(({ species: name, candyKm }) => ({ species: name, candyKm }))).toStrictEqual([
    { species: 'Foo', candyKm: null },
    { species: 'Mewtwo', candyKm: 20 },
  ]);
  expect(data.megas.map(({ species: name, candyKm }) => ({ species: name, candyKm }))).toStrictEqual([
    { species: 'Mega Mewtwo Y', candyKm: 20 },
  ]);
});

/**
 * Eevee's eight branches, a trade evolution that is free after a trade, an item evolution that needs a King's Rock,
 * and a buddy-task evolution that carries a `questDisplay`. The family id is the game master's, and the test reads it
 * alongside each kind.
 */
test('a form carries its family and every evolution branch, each with what the game asks for it', async () => {
  const forms = await formsOf(
    [
      species('V0133_POKEMON_EEVEE_NORMAL', {
        pokemonId: 'EEVEE',
        form: 'EEVEE_NORMAL',
        familyId: 'FAMILY_EEVEE',
        evolutionBranch: [
          { evolution: 'VAPOREON', candyCost: 25 },
          { evolution: 'JOLTEON', candyCost: 25 },
          { evolution: 'FLAREON', candyCost: 25 },
          {
            evolution: 'ESPEON',
            candyCost: 25,
            kmBuddyDistanceRequirement: 10,
            mustBeBuddy: true,
            questDisplay: [{ questRequirementTemplateId: 'ESPEON_EVOLUTION_QUEST' }],
          },
          {
            evolution: 'UMBREON',
            candyCost: 25,
            kmBuddyDistanceRequirement: 10,
            mustBeBuddy: true,
            questDisplay: [{ questRequirementTemplateId: 'UMBREON_EVOLUTION_QUEST' }],
          },
          { evolution: 'LEAFEON', candyCost: 25 },
          { evolution: 'GLACEON', candyCost: 25 },
          {
            evolution: 'SYLVEON',
            candyCost: 25,
            questDisplay: [{ questRequirementTemplateId: 'SYLVEON_EVOLUTION_QUEST' }],
          },
        ],
      }),
      species('V0093_POKEMON_HAUNTER_NORMAL', {
        pokemonId: 'HAUNTER',
        form: 'HAUNTER_NORMAL',
        familyId: 'FAMILY_GASTLY',
        evolutionBranch: [{ evolution: 'GENGAR', candyCost: 100, noCandyCostViaTrade: true }],
      }),
      species('V0079_POKEMON_SLOWPOKE_NORMAL', {
        pokemonId: 'SLOWPOKE',
        form: 'SLOWPOKE_NORMAL',
        familyId: 'FAMILY_SLOWPOKE',
        evolutionBranch: [
          { evolution: 'SLOWBRO', candyCost: 50 },
          { evolution: 'SLOWKING', candyCost: 50, evolutionItemRequirement: 'ITEM_KINGS_ROCK' },
        ],
      }),
      species('V0150_POKEMON_MEWTWO', {
        pokemonId: 'MEWTWO',
        form: undefined,
        familyId: 'FAMILY_MEWTWO',
        evolutionBranch: [{ temporaryEvolution: 'TEMP_EVOLUTION_MEGA_Y', temporaryEvolutionEnergyCost: 7500 }],
      }),

      // The target species' display name comes from the string table keyed on its species template's dex, so each
      // has to be present for a branch above to resolve by name.
      species('V0094_POKEMON_GENGAR_NORMAL', { pokemonId: 'GENGAR', form: 'GENGAR_NORMAL', familyId: 'FAMILY_GASTLY' }),
      species('V0080_POKEMON_SLOWBRO_NORMAL', {
        pokemonId: 'SLOWBRO',
        form: 'SLOWBRO_NORMAL',
        familyId: 'FAMILY_SLOWPOKE',
      }),
      species('V0199_POKEMON_SLOWKING_NORMAL', {
        pokemonId: 'SLOWKING',
        form: 'SLOWKING_NORMAL',
        familyId: 'FAMILY_SLOWPOKE',
      }),
    ],
    {
      strings: [
        'pokemon_name_0133',
        'Eevee',
        'pokemon_name_0093',
        'Haunter',
        'pokemon_name_0094',
        'Gengar',
        'pokemon_name_0079',
        'Slowpoke',
        'pokemon_name_0080',
        'Slowbro',
        'pokemon_name_0199',
        'Slowking',
        'pokemon_name_0134',
        'Vaporeon',
        'pokemon_name_0135',
        'Jolteon',
        'pokemon_name_0136',
        'Flareon',
        'pokemon_name_0196',
        'Espeon',
        'pokemon_name_0197',
        'Umbreon',
        'pokemon_name_0470',
        'Leafeon',
        'pokemon_name_0471',
        'Glaceon',
        'pokemon_name_0700',
        'Sylveon',
        'pokemon_name_0150',
        'Mewtwo',
      ],
    },
  );

  const eevee = forms.find((f) => f.species === 'Eevee');
  expect(eevee?.family).toBe('FAMILY_EEVEE');
  expect(eevee?.evolutions.map((e) => e.species)).toStrictEqual([
    'Vaporeon',
    'Jolteon',
    'Flareon',
    'Espeon',
    'Umbreon',
    'Leafeon',
    'Glaceon',
    'Sylveon',
  ]);
  expect(eevee?.evolutions.find((e) => e.species === 'Espeon')).toStrictEqual({
    species: 'Espeon',
    item: false,
    trade: false,
    quest: true,
  });

  expect(forms.find((f) => f.species === 'Haunter')?.evolutions).toStrictEqual([
    { species: 'Gengar', item: false, trade: true, quest: false },
  ]);
  expect(forms.find((f) => f.species === 'Slowpoke')?.evolutions).toStrictEqual([
    { species: 'Slowbro', item: false, trade: false, quest: false },
    { species: 'Slowking', item: true, trade: false, quest: false },
  ]);

  // A `temporaryEvolution` branch is a Mega over the base form, which `tempEvoOverrides` already stores: this field
  // carries the game's evolutions and nothing else, so Mewtwo has none here even where the branch array holds one.
  expect(forms.find((f) => f.species === 'Mewtwo')?.evolutions).toStrictEqual([]);
});

/** Snorunt's two branches as the dump has them, and Togetic's flower crown, which it evolves in all the same. */
test('a branch carries the one gender it takes, and a form the `_NOEVOLVE` costumes it evolves in', async () => {
  const forms = await formsOf([
    species('V0361_POKEMON_SNORUNT_NORMAL', {
      pokemonId: 'SNORUNT',
      form: 'SNORUNT_NORMAL',
      evolutionBranch: [
        {
          evolution: 'FROSLASS',
          evolutionItemRequirement: 'ITEM_GEN4_EVOLUTION_STONE',
          candyCost: 100,
          genderRequirement: 'FEMALE',
        },
        { evolution: 'GLALIE', candyCost: 100 },
      ],
    }),
    species('V0176_POKEMON_TOGETIC_NORMAL', {
      pokemonId: 'TOGETIC',
      form: 'TOGETIC_NORMAL',
      evolutionBranch: [
        { evolution: 'TOGEKISS', evolutionItemRequirement: 'ITEM_GEN4_EVOLUTION_STONE', candyCost: 100 },
      ],
      allowNoevolveEvolution: ['APRIL_2020_NOEVOLVE'],
    }),
  ]);
  const snorunt = forms.find((f) => f.dex === 361);
  const togetic = forms.find((f) => f.dex === 176);

  expect(snorunt?.evolutions).toStrictEqual([
    { species: 'Froslass', item: true, trade: false, quest: false, gender: 'female' },
    { species: 'Glalie', item: false, trade: false, quest: false },
  ]);
  expect(snorunt?.allowNoEvolve).toBeUndefined();
  expect(togetic?.allowNoEvolve).toStrictEqual(['April 2020']);
});

/** Zygarde's ten percent form as the dump has it: Zygarde Cells, and no `candyCost` at all. */
test('a branch that costs no candy says so', async () => {
  const forms = await formsOf([
    species('V0718_POKEMON_ZYGARDE_TEN_PERCENT', {
      pokemonId: 'ZYGARDE',
      form: 'ZYGARDE_TEN_PERCENT',
      evolutionBranch: [
        {
          evolution: 'ZYGARDE',
          evolutionItemRequirement: 'ITEM_BEANS',
          form: 'ZYGARDE_FIFTY_PERCENT',
          evolutionItemRequirementCost: 50,
        },
      ],
    }),
  ]);

  expect(forms.find((f) => f.dex === 718)?.evolutions).toStrictEqual([
    { species: 'Zygarde', item: true, trade: false, quest: false, noCandy: true },
  ]);
});

/**
 * Minior's Meteor shell, which the change of form mid-battle on its bare template turns it into, and Cramorant's two,
 * which the dump lists under its own spelling, `AlternateForms`. The core the shell breaks open into, and every form no
 * change names, is not battle-only.
 */
test('a form is battle-only where a change of form mid-battle turns its species into it', async () => {
  const forms = await formsOf([
    species('V0774_POKEMON_MINIOR', { pokemonId: 'MINIOR', form: undefined, ibfc: { alternateForm: 'MINIOR_METEOR' } }),
    species('V0774_POKEMON_MINIOR_RED', { pokemonId: 'MINIOR', form: 'MINIOR_RED', ibfc: {} }),
    species('V0774_POKEMON_MINIOR_METEOR', { pokemonId: 'MINIOR', form: 'MINIOR_METEOR', ibfc: {} }),
    species('V0845_POKEMON_CRAMORANT', {
      pokemonId: 'CRAMORANT',
      form: undefined,
      ibfc: { defaultForm: 'CRAMORANT_NORMAL', AlternateForms: ['CRAMORANT_GULPING', 'CRAMORANT_GORGING'] },
    }),
    species('V0845_POKEMON_CRAMORANT_NORMAL', { pokemonId: 'CRAMORANT', form: 'CRAMORANT_NORMAL' }),
    species('V0845_POKEMON_CRAMORANT_GULPING', { pokemonId: 'CRAMORANT', form: 'CRAMORANT_GULPING' }),
    species('V0845_POKEMON_CRAMORANT_GORGING', { pokemonId: 'CRAMORANT', form: 'CRAMORANT_GORGING' }),
  ]);

  expect(forms.map((f) => [f.form, f.battleOnly ?? false])).toStrictEqual([
    ['Red', false],
    ['Meteor', true],
    [null, false],
    ['Gulping', true],
    ['Gorging', true],
  ]);
});

/**
 * Kyurem fuses with Zekrom into its Black form, which splits back into the two, and the dump names Zekrom on both
 * changes. Zekrom, whose template names no change at all, is not a form that fuses: the game's `fusion` leaves it out.
 */
test('a form fuses where a change of form names the species it fuses with or splits from', async () => {
  const change = (availableForm: string, formChangeType: string) => ({
    availableForm: [availableForm],
    componentPokemonSettings: { pokedexId: 'ZEKROM', formChangeType },
  });
  const forms = await formsOf([
    species('V0644_POKEMON_ZEKROM_NORMAL', { pokemonId: 'ZEKROM', form: 'ZEKROM_NORMAL' }),
    species('V0646_POKEMON_KYUREM_NORMAL', {
      pokemonId: 'KYUREM',
      form: 'KYUREM_NORMAL',
      formChange: [change('KYUREM_BLACK', 'FUSE')],
    }),
    species('V0646_POKEMON_KYUREM_BLACK', {
      pokemonId: 'KYUREM',
      form: 'KYUREM_BLACK',
      formChange: [change('KYUREM_NORMAL', 'UNFUSE')],
    }),
    species('V0718_POKEMON_ZYGARDE_COMPLETE', {
      pokemonId: 'ZYGARDE',
      form: 'ZYGARDE_COMPLETE',
      formChange: [{ availableForm: ['ZYGARDE_TEN_PERCENT'] }],
    }),
  ]);

  expect(forms.map((f) => [f.species, f.form, f.fusion ?? false])).toStrictEqual([
    ['Zekrom', null, false],
    ['Kyurem', null, true],
    ['Kyurem', 'Black', true],
    ['Zygarde', 'Complete', false],
  ]);
});

/** Porygon's and Omanyte's spawns as the dump splits them, on the `SPAWN_` templates beside their own. */
test('a form is genderless where its spawns are all genderless', async () => {
  const spawn = (templateId: string, gender: object) => ({ templateId, data: { genderSettings: { gender } } });
  const forms = await formsOf([
    spawn('SPAWN_V0137_POKEMON_PORYGON_NORMAL', { genderlessPercent: 1 }),
    species('V0137_POKEMON_PORYGON_NORMAL', { pokemonId: 'PORYGON', form: 'PORYGON_NORMAL' }),
    spawn('SPAWN_V0138_POKEMON_OMANYTE_NORMAL', { malePercent: 0.875, femalePercent: 0.125 }),
    species('V0138_POKEMON_OMANYTE_NORMAL', { pokemonId: 'OMANYTE', form: 'OMANYTE_NORMAL' }),
  ]);

  expect(forms.map((f) => [f.dex, f.genderless ?? false])).toStrictEqual([
    [137, true],
    [138, false],
  ]);
});

/**
 * Charizard's ordinary form and its Goggles 2026 one name Mega Charizard X and Y as the dump has them, its Copy 2019
 * one names neither, and Hisuian Zorua's one override names no Mega at all.
 */
test('a form carries the Megas its own overrides name, and only those', async () => {
  const megas = { tempEvoOverrides: [{ tempEvoId: 'TEMP_EVOLUTION_MEGA_X' }, { tempEvoId: 'TEMP_EVOLUTION_MEGA_Y' }] };
  const forms = await formsOf([
    species('V0006_POKEMON_CHARIZARD_NORMAL', { pokemonId: 'CHARIZARD', form: 'CHARIZARD_NORMAL', ...megas }),
    species('V0006_POKEMON_CHARIZARD_GOGGLES_2026', {
      pokemonId: 'CHARIZARD',
      form: 'CHARIZARD_GOGGLES_2026',
      ...megas,
    }),
    species('V0006_POKEMON_CHARIZARD_COPY_2019', { pokemonId: 'CHARIZARD', form: 'CHARIZARD_COPY_2019' }),
    species('V0570_POKEMON_ZORUA_HISUIAN', {
      pokemonId: 'ZORUA',
      form: 'ZORUA_HISUIAN',
      tempEvoOverrides: [{ raidBossDistanceOffset: 6 }],
    }),
  ]);

  expect(forms.map((f) => [f.species, f.form, f.tempEvolutions])).toStrictEqual([
    ['Charizard', null, [2, 3]],
    ['Charizard', 'Goggles 2026', [2, 3]],
    ['Charizard', 'Copy 2019', undefined],
    ['Zorua', 'Hisuian', undefined],
  ]);
});

test('a form takes the artwork the listing names: trimmed, in full or, for the ordinary form only, bare', async () => {
  const listing = {
    tree: [
      'pm1.fALOLA.icon.png',
      'pm2.fFOO_ALOLA.icon.png',
      'pm3.icon.png',
      'pm4.icon.png',
      'pm5.fNORMAL.icon.png',
      'pm5.icon.png',
    ].map((path) => ({ path })),
  };
  const form = (dex: number, name: string) => species(`V000${dex}_POKEMON_${name}`, { form: name });

  const forms = await formsOf(
    [
      form(1, 'FOO_ALOLA'),
      form(2, 'FOO_ALOLA'),
      form(3, 'FOO_NORMAL'),
      form(4, 'FOO_GALAR'),
      form(5, 'FOO_NORMAL'),
      species('V0006_POKEMON_FOO', { form: undefined }),
    ],
    { listing },
  );

  expect(forms.map(({ dex, icon }) => [dex, icon])).toStrictEqual([
    [1, 'pm1.fALOLA.icon.png'],
    [2, 'pm2.fFOO_ALOLA.icon.png'],
    [3, 'pm3.icon.png'],
    [4, null],
    [5, 'pm5.fNORMAL.icon.png'],
    [6, null],
  ]);
});

test('a truncated artwork listing narrows no form', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});

  const forms = await formsOf([species('V0001_POKEMON_FOO_NORMAL', {})], {
    listing: { tree: [{ path: 'pm1.fNORMAL.icon.png' }], truncated: true },
  });

  expect(forms.map(({ icon }) => icon)).toStrictEqual([null]);
  expect(error).toHaveBeenCalledWith(expect.stringContaining('the listing is truncated'));
});

test('a form takes the shiny the listing names beside its artwork, and none where it names none', async () => {
  const listing = {
    tree: ['pm1.fALOLA.icon.png', 'pm1.fALOLA.s.icon.png', 'pm2.fALOLA.icon.png', 'pm3.fALOLA.s.icon.png'].map(
      (path) => ({ path }),
    ),
  };
  const form = (dex: number) => species(`V000${dex}_POKEMON_FOO_ALOLA`, { form: 'FOO_ALOLA' });

  const forms = await formsOf([form(1), form(2), form(3), form(4)], { listing });

  // Dex 3 is listed with a shiny and no icon: the shiny follows from the form's own icon, not from the listing alone.
  expect(forms.map(({ dex, icon, shiny }) => [dex, icon, shiny])).toStrictEqual([
    [1, 'pm1.fALOLA.icon.png', 'pm1.fALOLA.s.icon.png'],
    [2, 'pm2.fALOLA.icon.png', null],
    [3, null, null],
    [4, null, null],
  ]);
});

/**
 * The `isCostume` forms that have artwork, beside the costumes only the artwork knows (`pm25.cHOLIDAY_2016.icon.png`).
 * A test that reads costumes off a vended game master is reading this function's output from whenever that was vended,
 * so it passes whatever this does now.
 */
test('a costume is a marked form with artwork or artwork alone, sorted by dex and then icon', async () => {
  const pikachu = (name: string) =>
    species(`V0025_POKEMON_PIKACHU_${name}`, { pokemonId: 'PIKACHU', form: `PIKACHU_${name}` });

  const listing = {
    tree: [
      // Out of order, and the marked form's costume is made before the artwork-only ones: only the sort orders them.
      'pm172.cWINTER_2020_NOEVOLVE.icon.png',
      'pm25.cHOLIDAY_2016.icon.png',
      'pm25.cHOLIDAY_2016.s.icon.png',
      'pm10.cFLOWER_CROWN.icon.png',
      'pm25.fGOFEST_2026_CAP_RED.icon.png',
      'pm25.fGOFEST_2026_CAP_RED.s.icon.png',
      'pm25.fNORMAL.icon.png',
    ].map((path) => ({ path })),
  };

  const { costumeIcons } = await load(
    [
      PLAYER_LEVEL,
      {
        templateId: 'FORMS_V0025_POKEMON_PIKACHU',
        data: {
          formSettings: {
            pokemon: 'PIKACHU',
            forms: [
              { form: 'PIKACHU_NORMAL' },
              { form: 'PIKACHU_GOFEST_2026_CAP_RED', isCostume: true },
              { form: 'PIKACHU_NO_ARTWORK', isCostume: true },
            ],
          },
        },
      },
      pikachu('NORMAL'),
      pikachu('GOFEST_2026_CAP_RED'),
      pikachu('NO_ARTWORK'),
    ],
    { listing },
  );

  expect(costumeIcons).toStrictEqual([
    { dex: 10, name: 'Flower Crown', icon: 'pm10.cFLOWER_CROWN.icon.png', shiny: null, evolves: true },
    {
      dex: 25,
      name: 'Holiday 2016',
      icon: 'pm25.cHOLIDAY_2016.icon.png',
      shiny: 'pm25.cHOLIDAY_2016.s.icon.png',
      evolves: true,
    },
    {
      dex: 25,
      name: 'Gofest 2026 Cap Red',
      icon: 'pm25.fGOFEST_2026_CAP_RED.icon.png',
      shiny: 'pm25.fGOFEST_2026_CAP_RED.s.icon.png',
      evolves: null,
    },
    { dex: 172, name: 'Winter 2020', icon: 'pm172.cWINTER_2020_NOEVOLVE.icon.png', shiny: null, evolves: false },
  ]);
});

test('a Gigantamax render is read off the listing alone, by dex number, with its shiny where it has one', async () => {
  const listing = {
    tree: [
      'pm6.fGIGANTAMAX.icon.png',
      'pm6.fGIGANTAMAX.s.icon.png',
      'pm849.fGIGANTAMAX.icon.png',
      'pm6.fGIGANTAMAX_EXTRA.icon.png',
      'pm25.fGIGANTAMAX.s.icon.png',
    ].map((path) => ({ path })),
  };

  const { gigantamaxIcons } = await load([PLAYER_LEVEL], { listing });

  expect(gigantamaxIcons).toStrictEqual({
    6: { icon: 'pm6.fGIGANTAMAX.icon.png', shiny: 'pm6.fGIGANTAMAX.s.icon.png' },
    849: { icon: 'pm849.fGIGANTAMAX.icon.png', shiny: null },
  });
});
