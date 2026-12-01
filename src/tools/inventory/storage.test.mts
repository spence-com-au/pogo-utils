/**
 * Shape reads out of `storage.mts`: whether a dialog is open over the screen and whether a capture is a detail
 * screen, the map or storage. Driven over hand-built lines for the quick cases and real captures for the ones the
 * scrim reads.
 */

import { isDetail, parseDetail, readLines } from './detail.mts';
import { type GameData } from '../../core/game-master.mts';
import { decodePng, type Image } from '../../core/png.mts';
import { dialogOpen } from './storage.mts';
import { useTestEngine } from '../../core/node/test-engine.mts';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const DATA = JSON.parse(readFileSync(new URL('../../../data/game-master.json', import.meta.url), 'utf8')) as GameData;

const SCREEN: Image = { width: 100, height: 200, data: new Uint8Array(100 * 200 * 4) };

const capture = (file: string) => decodePng(readFileSync(new URL(`fixtures/${file}`, import.meta.url)));

test("a dialog's buttons and the power-up sheet's title are what tell it from the detail screen beneath it, but not in the sky", () => {
  const line = (text: string, top = 185) => ({ text, left: 0, top, width: 10, height: 10 });

  expect(dialogOpen([line('POWER UP: GEODUDE', 60), line('CANCEL')], SCREEN)).toBe(true);
  expect(dialogOpen([line('POWER UP: PERSIAN', 120)], SCREEN)).toBe(true);
  expect(dialogOpen([line('YES')], SCREEN)).toBe(true);
  expect(dialogOpen([line('YES', 20)], SCREEN)).toBe(false);
  expect(dialogOpen([line('POWER UP'), line('EVOLVE'), line('NEW ATTACK')], SCREEN)).toBe(false);
  expect(dialogOpen([line('© Power-Up Punch', 120)], SCREEN)).toBe(false);
});

/**
 * The dialog the game raised on its own over a Dynamax Sableye, whose `OK` is white on a pale green pill: OCR reads no
 * line for it at all, so the button cannot be what tells this one from the screen beneath it. Asked with no lines, so
 * the scrim alone answers.
 */
test("a dialog whose button does not read is told by the scrim it draws over the detail screen's panel", () => {
  expect(dialogOpen([], capture('dialog/sableye-mega-level.png'))).toBe(true);
});

/**
 * The screens the scrim must not be seen on: a detail screen scrolled down to its moves, whose panel runs the whole
 * height, and storage.
 */
test('a scrolled detail screen and storage read as having no dialog over them', () => {
  const open = ['moves/necrozma-cut-off.png', 'moves/rookidee-bounced.png', 'storage/grid.png'].filter((file) =>
    dialogOpen([], capture(file)),
  );

  expect(open).toStrictEqual([]);
});

/**
 * The two screen-shape reads the walk turns on, over real captures rather than hand-built lines: `isDetail`, which
 * closes a Pokémon the walk opened by mistake, and `dialogOpen`, which closes a sheet over one. The demo phone's
 * `deoxys-attack.png` is a detail screen with nothing over it; the map and a storage grid are neither. Read whatever
 * `INVENTORY_OCR` asks for, since the page must read each the same under both engines.
 */
test('isDetail and dialogOpen read a detail screen, the map and storage for what they are', async () => {
  const finished = useTestEngine();

  const shape = async (file: string) => {
    const image = capture(file);
    const lines = await readLines(image);

    return { detail: isDetail(await parseDetail(lines, DATA, image)), dialog: dialogOpen(lines, image) };
  };

  try {
    expect(await shape('deoxys-attack.png')).toStrictEqual({ detail: true, dialog: false });
    expect((await shape('overworld.png')).detail).toBe(false);
    expect((await shape('storage/grid.png')).detail).toBe(false);
  } finally {
    await finished();
  }
});
