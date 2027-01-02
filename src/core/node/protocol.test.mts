/**
 * What the protocol's typings say of the backgrounds, read off typings written out here for what each test is about and
 * off the installed package's own, which a new version of the package that renames a card fails in its Dependabot pull
 * request. The readers that need the game master as well are tested through `loadGameData` in `download.test.mts`.
 */

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from 'vitest';
import { DATA, siteGameMaster } from '../../testing/game-master.mts';
import { backgroundEffectsOf, backgroundImagesOf, backgroundNamesOf, backgroundsOf } from './protocol.mts';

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

test('a background is named off its card, its numbering, run-together words and initials read out', () => {
  const names = backgroundNamesOf(
    [
      'namespace Rpc {',
      '  enum LocationCard {',
      '    LOCATION_CARD_UNSET = 0,',
      '    LC_2023_NYC_GOFEST_001 = 1,',
      '    LC_2026_LATAM_001 = 2,',
      '    LC_2024_MLB_015 = 3,',
      '    LC_SPECIALBACKGROUND_2025_SEASON21 = 4,',
      '    LC_SPECIAL_BACKGROUND_2024_GLOBAL_GOFEST_SUN_ULTRA_WORMHOLE_001 = 5,',
      '    LC_SPECIALBACKGROUND_KR2025_LOTTE_01 = 6,',
      '    LC_2026_LATW_HO_OH = 7,',
      '    LC_POKELID_MIE = 8,',
      '    LC_SPECIALBACKGROUND_S24_SEP_2026 = 9,',
      '    LC_SPECIALBACKGROUND_2025_S21 = 10,',
      '    LC_SPECIALBACKGROUND_CHA_2026 = 11,',
      '    LC_SPECIALBACKGROUND_2025_GLOBAL_GOFEST_DD_001 = 12,',
      '    LC_SPECIALBACKGROUND_2025_S18 = 13,',
      '    LC_SPECIALBACKGROUND_2025_SEASON18 = 14,',
      '    LC_TOKMUN_STAMP_02 = 15,',
      '    LC_JAPAN_STAMP_RALLY_1 = 16,',
      '    LC_JAPAN_STAMP_RALLY_18 = 17,',
      '    LC_JAPAN_STAMP_RALLY_19 = 18,',
      '    LC_EMEA_MUSEUM_05 = 19,',
      '    LC_2026_LATAM_002 = 20,',
      '    LC_2024_MLB_004 = 21,',
      '    LC_2026_MLB_TBRAYS = 22,',
      '    LC_2025_NFL_001 = 23,',
      '    LC_2025_NFL_002 = 24,',
      '    LC_SPECIALBACKGROUND_EXTRA_2025_02 = 25,',
      '    LC_2026_TAIPEI_FLOWER_FESTIVAL = 26',
      '  }',
      '}',
    ].join('\n'),
  );

  expect(names).toEqual({
    1: 'NYC GO Fest 2023',
    2: 'LATAM 1 2026',
    3: 'MLB 15 2024',
    4: 'Season 21 2025',
    5: 'Global GO Fest Sun Ultra Wormhole 2024',
    6: 'South Korea Lotte Giants 2025',
    7: 'LATW Ho-Oh 2026',
    8: 'Poké Lid Mie',
    11: 'Pokémon Champions 2026',
    20: 'LATAM 2 2026',
    22: 'MLB Tampa Bay Rays 2026',
    26: 'Taipei Flower Festival 2026',

    // `CARD_NAMES`, where the card says too little.
    9: 'Pokémon Horizons 2026',
    12: 'Global GO Fest Dark Skies 2025',
    15: 'Koto Tokyo Stamp Rally',
    16: 'Sapporo Pokémon Center Stamp Rally',
    17: 'Pokémon GO Lab Stamp Rally',
    19: 'Museu de les Ciències València ESA',
    21: 'MLB Tampa Bay Rays 2025',
    23: 'NFL Arizona Cardinals 2025',
    24: 'NFL Arizona Cardinals 2026',
    25: 'Taipei Floral Picnic 2026',

    // The one card of its series with no picture to take a place from, so left with its number.
    18: 'Japan Stamp Rally 19',

    // A season with its title, the second card to read it taking its number.
    13: 'Season 18 Might and Mastery 2025',
    14: 'Season 18 Might and Mastery 2025 (#14)',

    // Read off another card's name too, so given its number.
    10: 'Season 21 2025 (#10)',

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

test('the 2024 World Championships’ picture is found under the fuller name its file has', () => {
  const typings = 'namespace Rpc {\n  enum LocationCard {\n    LC_2024_HONOLULU_WORLD_CHAMPIONSHIPS_001 = 28\n  }\n}';
  const locationCard = 'LC_2024_HONOLULU_WORLD_CHAMPIONSHIPS_001';
  const card = { templateId: locationCard, data: { locationCardSettings: { locationCard, imageUrl: 'lc_wcs2024' } } };

  const files = new Set(['lc_Wcs2024_honolulu.png', 'lc_Wcs2025_anaheim.png']);

  expect(backgroundImagesOf(typings, [card], files)).toEqual({ 28: 'lc_Wcs2024_honolulu' });
  expect(backgroundImagesOf(typings, [card])).toEqual({ 28: 'lc_wcs2024' });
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

test('the game masters the site and the tests ship name each background as the installed package does', () => {
  const site = siteGameMaster();
  const installed = backgroundNamesOf(
    readFileSync(createRequire(import.meta.url).resolve('@na-ji/pogo-protos/compiled.d.ts'), 'utf8'),
  );

  expect(site.backgroundNames).toEqual(installed);
  expect(DATA.backgroundNames).toEqual(installed);
});
