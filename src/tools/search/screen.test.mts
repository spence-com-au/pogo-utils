/**
 * The way from the map to the main menu: whether a dialog is open over the screen, the step `towardsMenu` takes from
 * what is up, and the launch that brings the right copy of the game forward. Driven over hand-built lines for the quick
 * dialog cases, real captures for the ones a reader answers, and a fake `Transport` that answers `dumpsys window` and
 * `dumpsys package` for the launch tests.
 */

import { Device, GAME_PACKAGE, type Transport } from '../../core/adb.mts';
import { useWasmEngine } from '../../core/node/test-wasm.mts';
import { ocr } from '../../core/ocr.mts';
import { decodePng, type Image } from '../../core/png.mts';
import { dialogOpen, toFront, towardsMenu } from './screen.mts';
import { readFileSync } from 'node:fs';
import { afterAll, expect, test } from 'vitest';

afterAll(useWasmEngine());

const SCREEN: Image = { width: 100, height: 200, data: new Uint8Array(100 * 200 * 4) };

const fixture = (file: string) => readFileSync(new URL(`fixtures/${file}`, import.meta.url));

const capture = (file: string) => decodePng(fixture(file));

test("a dialog's buttons and the power-up title tell it from the detail screen beneath it", () => {
  const line = (text: string, top = 185) => ({ text, left: 0, top, width: 10, height: 10 });

  expect(dialogOpen([line('POWER UP: GEODUDE', 60), line('CANCEL')], SCREEN)).toBe(true);
  expect(dialogOpen([line('POWER UP: PERSIAN', 120)], SCREEN)).toBe(true);
  expect(dialogOpen([line('YES')], SCREEN)).toBe(true);
  expect(dialogOpen([line('POWER UP'), line('EVOLVE'), line('NEW ATTACK')], SCREEN)).toBe(false);
  expect(dialogOpen([line('© Power-Up Punch', 120)], SCREEN)).toBe(false);
});

/**
 * The dialog the game raised on its own over a Dynamax Sableye, whose `OK` is white on a pale green pill: OCR reads no
 * line for it at all, so the button cannot be what tells this one from the screen beneath it. Asked with no lines, so
 * the scrim alone answers.
 */
test("a dialog whose button does not read is told by the scrim it draws over the detail screen's panel", () => {
  expect(dialogOpen([], capture('dialog-mega-level.png'))).toBe(true);
});

/**
 * The screens the scrim must not be seen on: a detail screen scrolled down to its moves, whose panel runs the whole
 * height, and storage.
 */
test('a scrolled detail screen and storage read as having no dialog over them', () => {
  const open = ['moves-necrozma.png', 'moves-rookidee.png', 'storage.png'].filter((file) =>
    dialogOpen([], capture(file)),
  );

  expect(open).toStrictEqual([]);
});

/**
 * `dialogOpen` over real captures rather than hand-built lines. `deoxys-attack.png` is a detail screen with nothing
 * over it; the map and a storage grid are neither; `dialog-power-up.png` is the #967 power-up sheet, which
 * `POWER_UP_TITLE` spots where its CANCEL does not read.
 */
test.concurrent.each([
  ['a detail screen', 'deoxys-attack.png', false],
  ['the map', 'overworld.png', false],
  ['storage', 'storage.png', false],
  ['a power-up sheet', 'dialog-power-up.png', true],
])('dialogOpen reads %s for what it is', async (_, file, open) => {
  const image = capture(file);

  expect(dialogOpen(await ocr(image), image)).toBe(open);
});

const MAP = '../../battle/fixtures/menu-map.png';

/**
 * The step `towardsMenu` takes from a Pixel 4 XL showing `from`, whose screenshots from then on are of `then`, the last
 * again once they run out: where it tapped, as fractions of the screen, how often it pressed Back and what it said.
 */
async function step(from: string, then: readonly string[] = []) {
  const image = capture(from);
  const shots = [...then];
  const did = { taps: [] as number[][], backs: 0, said: [] as string[] };

  const device = new Device({
    state: () => Promise.resolve('device'),
    shell: () => Promise.reject(new Error('towardsMenu moves by what it is handed')),
    screencap: () => Promise.resolve(fixture((shots.length > 1 ? shots.shift() : shots[0]) ?? expect.unreachable())),
  });

  const stepped = towardsMenu(device, image, await ocr(image), {
    tap: async ([x, y]) => void did.taps.push([x / image.width, y / image.height]),
    back: async () => void did.backs++,
    say: (message) => did.said.push(message),
  });

  return { did, stepped };
}

/** Where the Poké Ball that opens the main menu is on a Pixel 4 XL's map. */
const BALL = [0.5, expect.closeTo(0.91, 2)];

/** Each takes the main menu's tap and does nothing with it (#1046), so its LATER is tapped instead. */
test.concurrent.each([
  ['popup-challenge.png', 0.78],
  ['popup-encounter.png', 0.71],
])('the pop-up over the map on %s is put off with its LATER', async (file, down) => {
  const { did, stepped } = await step(file);

  await stepped;
  expect(did).toEqual({
    taps: [[expect.closeTo(0.5, 1), expect.closeTo(down, 1)]],
    backs: 0,
    said: ['a pop-up was over the map; putting it off with its LATER'],
  });
});

test.concurrent('a dialog over the map is closed with Back, untapped', async () => {
  const { did, stepped } = await step('dialog-power-up.png');

  await stepped;
  expect(did).toEqual({ taps: [], backs: 1, said: ['a dialog was open; closing it with Back'] });
});

/** #1886: the first screenshot after the tap caught the menu opening, reading as neither the menu nor the map. */
test.concurrent('a menu caught opening is waited for rather than taken for something else', async () => {
  const { did, stepped } = await step(MAP, ['dialog-power-up.png', 'xl-menu.png']);

  await stepped;
  expect(did).toEqual({ taps: [BALL], backs: 0, said: [] });
});

/** #1058: the button is still drawn where it was, so the walk looks again and taps it again. */
test.concurrent('a tap the phone dropped, leaving the map as it was, is no failure', async () => {
  const { did, stepped } = await step(MAP, [MAP]);

  await stepped;
  expect(did).toEqual({
    taps: [BALL],
    backs: 0,
    said: ['the main menu did not open, the map left as it was; tapping it again'],
  });
});

/** A dialog stands in for the stop a walking avatar carried under the button, a screen nothing here knows to tap. */
test.concurrent('a tap that opened something else stops the walk', async () => {
  const { did, stepped } = await step(MAP, ['dialog-power-up.png']);

  await expect(stepped).rejects.toThrow('the main menu did not open. Leave Pokémon GO on the map and send again.');
  expect(did).toEqual({ taps: [BALL], backs: 0, said: [] });
});

/**
 * A phone that records every shell command and answers `dumpsys window displays` with `focus` as Android user `user` in
 * front, and `dumpsys package` with the package installed for each of `installs` in the form a Pixel 4 XL on Android 13
 * writes it, with a user it was uninstalled for alongside so that the field is what is read.
 */
function phone(focus: string, { user = 0, installs = [0] }: { user?: number; installs?: readonly number[] } = {}) {
  const sent: string[][] = [];
  const transport: Transport = {
    state: () => Promise.resolve('device'),
    shell: (args) => {
      sent.push([...args]);

      if (args[0] === 'dumpsys' && args[1] === 'package') {
        const line = (u: number, installed: boolean) =>
          `    User ${u}: ceDataInode=8192 installed=${installed} hidden=false suspended=false stopped=false`;

        return Promise.resolve(
          new TextEncoder().encode(
            [
              `Packages:`,
              `  Package [${args[2]}] (5a1b2c3):`,
              ...installs.map((u) => line(u, true)),
              line(11, false),
            ].join('\n'),
          ),
        );
      }

      return Promise.resolve(new TextEncoder().encode(`mCurrentFocus=Window{81ff99a u${user} ${focus}/.Main}`));
    },
    screencap: () => Promise.reject(new Error('toFront takes no screenshot')),
  };

  return { sent, device: new Device(transport) };
}

/** What `launch` sends to start the game for Android user `user`. */
const LAUNCH = (user: number) => [
  'am',
  'start',
  '--user',
  String(user),
  '-a',
  'android.intent.action.MAIN',
  '-c',
  'android.intent.category.LAUNCHER',
  '-f',
  '0x10200000',
  GAME_PACKAGE,
];

/** `toFront` on `device`, waiting for nothing, there being no animation here to let settle. */
async function fronted(device: Device): Promise<string[]> {
  const said: string[] = [];

  await toFront(device, (message) => said.push(message), 0);

  return said;
}

test('a game already in front is said to be, with only the focus read and no launch', async () => {
  const { sent, device } = phone(GAME_PACKAGE);

  expect(await fronted(device)).toStrictEqual(['Pokémon GO is already in front']);
  expect(sent).toStrictEqual([['dumpsys', 'window', 'displays']]);
});

test("a work profile's game in front is taken as the user to keep, with no install query and no launch", async () => {
  const { sent, device } = phone(GAME_PACKAGE, { user: 10, installs: [0, 10] });

  expect(await fronted(device)).toStrictEqual(['Pokémon GO is already in front']);
  expect(sent).toStrictEqual([['dumpsys', 'window', 'displays']]);
});

test('a game not in front is launched for the one user it is installed for, and the launch said', async () => {
  const { sent, device } = phone('NotificationShade');

  expect(await fronted(device)).toStrictEqual(['Launching Pokémon GO']);
  expect(sent).toStrictEqual([['dumpsys', 'window', 'displays'], ['dumpsys', 'package', GAME_PACKAGE], LAUNCH(0)]);
});

test('a game installed only in a work profile is launched there', async () => {
  const { sent, device } = phone('NotificationShade', { installs: [10] });

  expect(await fronted(device)).toStrictEqual(['Launching Pokémon GO for Android user 10']);
  expect(sent[2]).toStrictEqual(LAUNCH(10));
});

/** #594: `monkey` launched user 0's copy, signed in to another trainer than the work profile's. */
test('a game installed in two profiles with neither in front is refused rather than guessed at', async () => {
  const { sent, device } = phone('NotificationShade', { installs: [0, 10] });

  await expect(fronted(device)).rejects.toThrow('installed for Android users 0 and 10');
  expect(sent).toStrictEqual([
    ['dumpsys', 'window', 'displays'],
    ['dumpsys', 'package', GAME_PACKAGE],
  ]);
});

test('a game not installed at all is said to be, rather than launched', async () => {
  const { device } = phone('NotificationShade', { installs: [] });

  await expect(fronted(device)).rejects.toThrow(`${GAME_PACKAGE} is not installed on the phone`);
});
