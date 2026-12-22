/**
 * `saved.mts`'s reads of the game's search panel and its input bar against captures of them on a Pixel 8 Pro, and of
 * the panel on a Pixel 4 XL, the `xl-` ones.
 */

import { Device } from '../../core/adb.mts';
import { decodePng, encodePng } from '../../core/png.mts';
import { ocr } from '../../core/ocr.mts';
import { useTestEngine } from '../../core/node/test-engine.mts';
import { barOf, fitName, panelOf, phoneFavourites, pieces } from './saved.mts';
import { readFileSync } from 'node:fs';
import { afterAll, expect, test } from 'vitest';

afterAll(useTestEngine());

const GAME = 'com.nianticlabs.pokemongo';

const fixture = (file: string) => readFileSync(new URL(`fixtures/${file}`, import.meta.url));

const panel = async (file: string) => {
  const image = decodePng(fixture(file));
  const found = panelOf(await ocr(image), image);

  return found && { ...found, tiles: found.tiles.map(([x, y]) => [Math.round(x), Math.round(y)]) };
};

const ROW = [157, 388, 619, 850];

test.each([
  ['compact-1.png', [[504, 632]]],
  [
    'compact-2.png',
    [
      [388, 632],
      [619, 632],
    ],
  ],
  ['compact-5.png', [...ROW.map((x) => [x, 632]), [157, 1016]]],
  ['compact-7.png', [...ROW.map((x) => [x, 632]), ...ROW.slice(0, 3).map((x) => [x, 1016])]],

  // The fifth favourite is named `Special`, as Send to phone names `Special moves`, the same word as a header.
  [
    'compact-11.png',
    [...ROW.map((x) => [x, 632]), ...ROW.map((x) => [x, 1016]), ...ROW.slice(0, 3).map((x) => [x, 1400])],
  ],
])("the compact view's favourites on %s, and none of Recommended's search tiles", async (file, tiles) => {
  const found = await panel(file);

  expect(found?.view).toBe('compact');
  expect(found?.overflows).toBe(false);
  expect(found?.tiles.map(([x, y]) => [x, y].map((n) => Math.round((n as number) / 4) * 4))).toEqual(
    tiles.map(([x, y]) => [x, y].map((n) => Math.round((n as number) / 4) * 4)),
  );
});

// `expanded-dimmed.png` is the game drawn 12% darker, as this phone sometimes draws it: the tiles at 44,125,130.
test.each(['expanded.png', 'expanded-dimmed.png'])(
  "the expanded view's recent searches, newest first, end at Special, on %s",
  async (file) => {
    const found = await panel(file);

    expect(found?.view).toBe('expanded');
    expect(found?.tiles).toHaveLength(4);
    expect(found?.tiles[0]?.[0]).toBeLessThan(200);
  },
);

const XL_ROW = [225, 555, 885, 1215];

// A Pixel 4 XL draws the teal at 77,140,147, and with no favourites puts the recent searches in their place. Its 19:9
// is the squattest screen the walk takes, and the game's 12 favourites still fit on it, two-line names and all.
test.each([
  ['xl-compact-0.png', []],
  ['xl-compact-1.png', [[720, 870]]],
  ['xl-compact-12.png', [870, 1420, 1968].flatMap((y) => XL_ROW.map((x) => [x, y]))],
])("the compact view's favourites on a Pixel 4 XL's %s", async (file, tiles) => {
  const found = await panel(file);

  expect(found?.view).toBe('compact');
  expect(found?.overflows).toBe(false);
  expect(found?.tiles.map(([x, y]) => [x, y].map((n) => Math.round((n as number) / 8) * 8))).toEqual(
    tiles.map(([x, y]) => [x, y].map((n) => Math.round((n as number) / 8) * 8)),
  );
});

test.each(['manage.png', 'menu.png', 'rename.png'])('no panel on %s', async (file) => {
  expect(await panel(file)).toBeNull();
});

test("the input bar's whole string, escapes undone, its OK and its top", () => {
  expect(barOf(fixture('focused.xml').toString(), GAME)).toEqual({
    text: 't07 & costume & !shiny & !lucky & !shadow & !purified & !legendary & !mythical',
    ok: [893, 1345],
    top: 1294,
  });
});

test('no input bar while the search box is not focused, the game showing nothing to the dump', () => {
  expect(barOf(fixture('unfocused.xml').toString(), GAME)).toBeNull();
});

test('a read refuses a phone of a shape it does not know before it taps anything', async () => {
  const sent: string[][] = [];
  const screen = encodePng({ width: 1080, height: 1920, data: new Uint8Array(1080 * 1920 * 4).fill(255) });

  const device = new Device({
    state: () => Promise.resolve('device'),
    shell: (args) => {
      sent.push([...args]);

      return Promise.resolve(new TextEncoder().encode(`mCurrentFocus=Window{81ff99a u0 ${GAME}/.Main}`));
    },
    screencap: () => Promise.resolve(screen),
  });

  await expect(phoneFavourites(device).read()).rejects.toThrow(/1080x1920 screen/);
  expect(sent.filter(([command]) => command === 'input')).toEqual([]);
});

test("a name is cut at the last word inside the game's 12 characters, and only cut mid-word where it must be", () => {
  expect(fitName('Legacy moves')).toBe('Legacy moves');
  expect(fitName('Safe to transfer')).toBe('Safe to');
  expect(fitName('Special moves')).toBe('Special');
  expect(fitName('Legacy moves too')).toBe('Legacy moves');
  expect(fitName('Unbreakablestring')).toBe('Unbreakables');
});

test('a search is cut so each piece ends on a word, and the pieces make the search again', () => {
  const apex = 'lugia,ho-oh & shadow,purified & research';

  expect(pieces(apex)).toEqual(['lugia', ',ho', '-oh', ' & shadow', ',purified', ' & research']);
  expect(pieces('!shiny & 4*')).toEqual(['!shiny', ' & 4', '*']);

  for (const text of [apex, '!shiny & 4*', '@1acid & !muk', '']) {
    expect(pieces(text).join('')).toBe(text);
  }
});
