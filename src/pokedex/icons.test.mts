/**
 * Which picture a species gets, and the table that decides it.
 *
 * Both halves fail by showing a reader the wrong thing rather than by failing to render: a URL built the wrong way
 * 404s and leaves a card with no picture, and a table missing a row leaves one card deriving a name `pogo_assets` does
 * not hold. Neither stops the page.
 *
 * `build:sprites` is run for real rather than its rule re-implemented here, which is the only way the fixture's shape
 * is actually read.
 */

import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { afterAll, beforeAll, expect, test } from 'vitest';

import { backgroundArt, FOUND, spriteOf, STILL_DIR, STILLS, type Icons } from './icons.js';
import { GAME_MASTER, PICTURES, POKEMON_ICONS, FORM_TYPES } from '../generated.js';
import { ICON_BASE, ordinaryIcon } from '../pokemon/pogo-assets.js';
import { DATA, GAME_MASTER_FIXTURE, siteGameMaster } from '../testing/game-master.mts';
import { TYPE_COLOURS, type Types } from './types.js';

const run = promisify(execFile);

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

const PIXELS = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';

test('a species with nothing said about it draws the icon its dex number derives', () => {
  expect(spriteOf(25, false, {})).toBe(`${ICON_BASE}pm25.icon.png`);

  // The shiny is `.s` ahead of the suffix rather than appended, which would ask for `pm25.icon.png.s.png`.
  expect(spriteOf(25, true, {})).toBe(`${ICON_BASE}pm25.s.icon.png`);
});

test('a named icon is used in place of the derived one, and its shiny is named from it', () => {
  const icons: Icons = { 201: 'pm201.fUNOWN_A.icon.png' };

  expect(spriteOf(201, false, icons)).toBe(`${ICON_BASE}pm201.fUNOWN_A.icon.png`);

  // The insertion has to survive a form suffix: Unown's shiny is `pm201.fUNOWN_A.s.icon.png`, so a rule that put `.s`
  // after the dex number instead would 404 on every species the table names.
  expect(spriteOf(201, true, icons)).toBe(`${ICON_BASE}pm201.fUNOWN_A.s.icon.png`);
});

test('a species the game has no artwork for falls back to a pixel sprite', () => {
  const icons: Icons = { 1025: null };

  expect(spriteOf(1025, false, icons)).toBe(`${PIXELS}/1025.png`);

  // The shiny set is a path segment before the number, so a URL built by appending to the name would 404 on every
  // shiny card while the ordinary ones carried on loading.
  expect(spriteOf(1025, true, icons)).toBe(`${PIXELS}/shiny/1025.png`);
});

/**
 * `build:sprites` run once for the two tests that read what it writes: one run writes both tables, and each run is a
 * Node process parsing the whole game master. Its log is kept for the report the icons test reads. Given the minute a
 * test has rather than a hook's ten seconds, which a loaded runner parsing the game master can run past.
 */
let stderr = '';

/**
 * Where `build:sprites` runs: a tree whose `src` is this one's and whose game master is the tests' copy, the script
 * reading both and writing its tables relative to the directory it runs in. So the counts below hold however far
 * `data/game-master.json` has followed upstream, and the run leaves the tables the build wrote alone.
 */
const TREE = mkdtempSync(join(tmpdir(), 'build-sprites-'));

beforeAll(async () => {
  symlinkSync(join(ROOT, 'src'), join(TREE, 'src'));
  mkdirSync(join(TREE, dirname(GAME_MASTER)));
  symlinkSync(fileURLToPath(GAME_MASTER_FIXTURE), join(TREE, GAME_MASTER));
  ({ stderr } = await run('node', [join(ROOT, 'scripts/build-sprites.mts')], { cwd: TREE }));
}, 60_000);

afterAll(() => rmSync(TREE, { recursive: true }));

test('`build:sprites` names every species whose icon the dex number cannot derive', () => {
  const icons: Icons = JSON.parse(readFileSync(join(TREE, POKEMON_ICONS), 'utf8'));
  const rows = Object.entries(icons);

  /*
   * The species that declare their forms over more than one `addForms`, held here and not only printed. For these the
   * order in `pokedex.ts` is the only thing saying which form stands for the species — a second call scopes a trailing
   * modifier and claims nothing about display order — so an eighteenth is a species whose leading group is suddenly
   * load-bearing and which nobody has checked. That is the case this list exists to stop passing quietly; all but 479,
   * 648, 800 and 999 are also pinned below to the form the game shows.
   */
  expect(stderr).toContain(
    '17 species split their forms over several calls — 327, 479, 550, 555, 648, 666, 669, 670, 671, 676, 681, 746, ' +
      '774, 778, 800, 931, 999',
  );

  /*
   * The counts the game master decides, pinned for the reason its own are in `game-master.test.mts`: a species
   * released upstream changes which of these three a dex number falls in, which refreshing the tests' copy then shows.
   * 964 of the 1025 draw the game's own render, 50 of them under a name only this table holds.
   */
  expect(rows).toHaveLength(111);
  expect(rows.filter(([, icon]) => icon === null)).toHaveLength(61);

  // A row is worth its place only where it differs from the derivation, which is what keeps this a table of exceptions
  // rather than a copy of the dex.
  expect(rows.filter(([dex, icon]) => icon === ordinaryIcon(Number(dex)))).toEqual([]);

  // Every name belongs to the species it is filed under. A table keyed one row out would still parse, still have the
  // right length, and give most of the dex somebody else's picture.
  expect(rows.filter(([dex, icon]) => icon !== null && !icon.startsWith(`pm${dex}.`))).toEqual([]);

  /*
   * Basculegion has no form in `game-master.json` at all, so the loop that writes this has to run over the dex rather
   * than over the species that file holds. Reading it there put `pm902.icon.png` on the card — a name `pogo_assets`
   * does not hold either, so it 404d and the card showed no picture instead of falling back.
   */
  expect(icons).toHaveProperty('902', null);

  /*
   * The form-only species, whose icon is the one `pokedex.ts` declares first. Every one of these is a species the
   * fixture lists its forms for alphabetically, so taking the first would name a form the game does not show for the
   * species — Mimikyu with its disguise already broken, the white Galarian Darmanitan for the plain Unovan one,
   * Aegislash drawn in its blade stance. Each is spelled out because the alphabetical pick is green against a count.
   */
  expect(icons).toMatchObject({
    201: 'pm201.fUNOWN_A.icon.png',
    412: 'pm412.fBURMY_PLANT.icon.png',
    422: 'pm422.fWEST_SEA.icon.png',
    550: 'pm550.fRED_STRIPED.icon.png',
    555: 'pm555.fSTANDARD.icon.png',
    666: 'pm666.fICY_SNOW.icon.png',
    676: 'pm676.fNATURAL.icon.png',
    681: 'pm681.fSHIELD.icon.png',
    745: 'pm745.fMIDDAY.icon.png',
    746: 'pm746.fSOLO.icon.png',
    774: 'pm774.fMETEOR.icon.png',
    778: 'pm778.fDISGUISED.icon.png',
    854: 'pm854.fPHONY.icon.png',
    876: 'pm876.fMALE.icon.png',
    888: 'pm888.fHERO.icon.png',
    925: 'pm925.fFAMILY_OF_THREE.icon.png',
    982: 'pm982.fTWO.icon.png',
    1012: 'pm1012.fCOUNTERFEIT.icon.png',
  });

  // Spinda is the one species the declared form cannot name, its patterns being numbered, so it does take the first.
  expect(icons).toHaveProperty('327', 'pm327.f00.icon.png');

  /*
   * Four of the species the report above names as splitting their forms, pinned to the form the game shows. In all four
   * an `isRegional()` sits between the two `addForms` calls, and the second call exists so that the marker stops at the
   * forms declared before it: it says nothing about display order, so the leading group has to be the one the game
   * shows, and pinning the wrong form here would let a wrong leading group pass.
   */
  expect(icons).toMatchObject({
    669: 'pm669.fRED.icon.png',
    670: 'pm670.fRED.icon.png',
    671: 'pm671.fRED.icon.png',
    931: 'pm931.fGREEN.icon.png',
  });

  // And the ordinary case is absent, so the derivation above is what those cards actually use.
  expect(Object.keys(icons)).not.toContain('25');

  // Scatterbug and Spewpa have no form with artwork of its own, all 20 patterns being named, but the species' bare
  // render exists, so they derive it rather than fall back to a pixel sprite.
  expect(Object.keys(icons)).not.toContain('664');
  expect(Object.keys(icons)).not.toContain('665');
});

/**
 * The types written beside the icons, the first of which colour each entry. Those are read off the same form as the
 * picture, so a species whose ordinary form and regional one differ is drawn in the colour of the one shown.
 */
test('`build:sprites` writes the types of every species the game master holds, from the form its picture is', () => {
  const types: Types = JSON.parse(readFileSync(join(TREE, FORM_TYPES), 'utf8'));

  // Every type named is one the page has a colour for, or that entry would be drawn in the page's fallback colour.
  expect([...new Set(Object.values(types).flat(2))].sort()).toEqual(Object.keys(TYPE_COLOURS).sort());

  expect(types).toMatchObject({
    1: [['Grass', 'Poison']],
    25: [['Electric']],

    // The plain Unovan Darmanitan rather than the Galarian one, whose ice would tint the fire species. Zen Mode's types
    // are for a battle alone.
    555: [['Fire'], ['Ice']],

    // A dual type comes through in its order, which is what the band blends from and the badges read in.
    681: [['Steel', 'Ghost']],

    // Neither has artwork, and both have an ordinary form that the game master lists after others of another type. None
    // of the others is in the game.
    773: [['Normal']],
    898: [['Psychic', 'Grass']],
  });

  // Basculegion has no form in the game master, so no types either; the entry is simply drawn without them.
  expect(types).not.toHaveProperty('902');
});

test("a background draws its effect's still, else its picture, unless the picture is black without its effect", () => {
  // A still is the effect's, whatever picture it plays over, and resolved against the page as the picture is.
  expect(backgroundArt('sb_GoTour2026_mega', 'bgfx_Mega')).toBe(`${STILL_DIR}sb-go-tour-2026-mega.webp`);
  expect(backgroundArt('sb_GoTour2026_mega', 'bgfx_MegaPlus')).toBe(`${STILL_DIR}sb-go-tour-2026-mega.webp`);
  expect(backgroundArt('sb_PTR_001', 'bgfx_Duolingo')).toBe(`${STILL_DIR}sb-duolingo-2026.webp`);
  expect(backgroundArt('sb_GoTour2025_black', 'bgfx_10thAnniGlobe')).toBe(`${STILL_DIR}sb-10th-anniversary-globe.webp`);
  expect(backgroundArt('sb_black', 'bgfx_Diwali_2026')).toBe(`${STILL_DIR}sb-festival-of-lights-2026.webp`);

  // The site's copy of the picture where the effect has no still, or there is no effect, its name encoded as a path
  // segment.
  expect(backgroundArt('sb_Season19_DelightfulDays', 'bgfx_DelightfulDays')).toBe(
    `${PICTURES}sb_Season19_DelightfulDays.png`,
  );
  expect(backgroundArt('lc_CitySafari2025_amsterdam', null)).toBe(`${PICTURES}lc_CitySafari2025_amsterdam.png`);
  expect(backgroundArt('a b', null)).toBe(`${PICTURES}a%20b.png`);

  // The one the site found elsewhere where `pogo_assets` lacks the picture.
  expect(backgroundArt('lc_2026_jp_blue', null)).toBe(`${STILL_DIR}lc-japan-blue-2026.webp`);

  // Nothing where the picture is black without the effect the site has no still of, or there is no picture.
  expect(backgroundArt('sb_GoTour2025_black', 'bgfx_Black')).toBeNull();
  expect(backgroundArt(null, null)).toBeNull();
  expect(backgroundArt(null, 'bgfx_Gold')).toBe(`${STILL_DIR}sb-go-tour-2026-gold.webp`);
});

test('every still and found picture is one the game masters name, and the directory holds those alone', () => {
  for (const data of [siteGameMaster(), DATA]) {
    const effects = new Set(Object.values(data.backgroundEffects));
    const pictures = new Set(Object.values(data.backgroundImages));

    expect(Object.keys(STILLS).filter((effect) => !effects.has(effect))).toEqual([]);
    expect(Object.keys(FOUND).filter((picture) => !pictures.has(picture))).toEqual([]);
  }

  expect(readdirSync(join(ROOT, STILL_DIR)).toSorted()).toEqual(
    [...new Set([...Object.values(STILLS), ...Object.values(FOUND)])].map((name) => `${name}.webp`).toSorted(),
  );
});
