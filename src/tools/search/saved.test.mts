/**
 * `saved.mts`'s reads of the game's search panel against captures of it on a Pixel 8 Pro, and `sendSearches` against a
 * game held in memory, which is all the demo phone is too.
 */

import { decodePng } from '../../core/png.mts';
import { ocr } from '../../core/ocr.mts';
import { useTestEngine } from '../../core/node/test-engine.mts';
import { barOf, panelOf, sendSearches, type Favourites } from './saved.mts';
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
])("the compact view's favourites on %s, and none of Recommended's search tiles", async (file, tiles) => {
  const found = await panel(file);

  expect(found?.view).toBe('compact');
  expect(found?.overflows).toBe(false);
  expect(found?.tiles.map(([x, y]) => [x, y].map((n) => Math.round((n as number) / 4) * 4))).toEqual(
    tiles.map(([x, y]) => [x, y].map((n) => Math.round((n as number) / 4) * 4)),
  );
});

test("the expanded view's recent searches, newest first, end at Special", async () => {
  const found = await panel('expanded.png');

  expect(found?.view).toBe('expanded');
  expect(found?.tiles).toHaveLength(4);
  expect(found?.tiles[0]?.[0]).toBeLessThan(200);
});

test.each(['manage.png', 'menu.png', 'rename.png'])('no panel on %s', async (file) => {
  expect(await panel(file)).toBeNull();
});

test("the input bar's whole string, escapes undone, and its OK", () => {
  expect(barOf(fixture('focused.xml').toString(), GAME)).toEqual({
    text: 't07 & costume & !shiny & !lucky & !shadow & !purified & !legendary & !mythical',
    ok: [893, 1345],
  });
});

test('no input bar while the search box is not focused, the game showing nothing to the dump', () => {
  expect(barOf(fixture('unfocused.xml').toString(), GAME)).toBeNull();
});

/** A game holding `held`, which records what it is asked to save. */
function game(held: string[]): Favourites & { saved: [string, string | null][] } {
  const saved: [string, string | null][] = [];

  return {
    saved,
    read: () => Promise.resolve([...held]),
    save: (query, name) => {
      saved.push([query, name]);
      held.push(query);

      return Promise.resolve();
    },
  };
}

const same = (query: string) => query.replaceAll(' ', '');

test('only what the game does not hold is saved, compared as `same` writes it, and a second send adds nothing', async () => {
  const held = ['shiny&4*'];
  const phone = game(held);
  const searches = [
    { query: 'shiny & 4*', name: 'Shiny hundos' },
    { query: 'xxl', name: null },
    { query: 'xx l', name: 'Big again' },
  ];

  expect(await sendSearches(phone, searches, { same })).toEqual({ added: 1, already: 2, cancelled: false });
  expect(phone.saved).toEqual([['xxl', null]]);
  expect(await sendSearches(phone, searches, { same })).toEqual({ added: 0, already: 3, cancelled: false });
});

test('a cancel pressed during a save lets that save finish and starts no other', async () => {
  const controller = new AbortController();
  const held = game([]);
  const phone = {
    ...held,
    save: async (query: string, name: string | null) => {
      controller.abort();
      await held.save(query, name);
    },
  };

  const searches = ['a', 'b', 'c'].map((query) => ({ query, name: null }));
  const sent = await sendSearches(phone, searches, { same, signal: controller.signal });

  expect(sent).toEqual({ added: 1, already: 0, cancelled: true });
  expect(held.saved).toEqual([['a', null]]);
});
