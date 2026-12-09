/**
 * `dialogOpen` out of `storage.mts` and `toFront`'s launch logic: whether a dialog is open over the screen, and the
 * launch that brings the right copy of the game forward. Driven over hand-built lines for the quick dialog cases, real
 * captures for the ones the scrim reads, and a fake `Transport` that answers `dumpsys window` and `dumpsys package`
 * for the launch tests.
 */

import { Device, type Transport } from '../../core/adb.mts';
import { DEFAULTS, type Config } from './config.mts';
import { readLines } from './detail.mts';
import { decodePng, type Image } from '../../core/png.mts';
import { dialogOpen, toFront } from './storage.mts';
import { useTestEngine } from '../../core/node/test-engine.mts';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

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
 * `dialogOpen` over real captures rather than hand-built lines. `deoxys-attack.png` is a detail screen with nothing
 * over it; the map and a storage grid are neither; `dialog/persian-power-up.png` is the #967 power-up sheet, which
 * `POWER_UP_TITLE` spots under both engines when its CANCEL does not read. Read whatever `INVENTORY_OCR` asks for,
 * since `pokedex-walk.mts` must read each the same under both.
 */
test('dialogOpen reads a detail screen, the map, storage and a power-up sheet for what they are', async () => {
  const finished = useTestEngine();

  const shape = async (file: string) => {
    const image = capture(file);
    const lines = await readLines(image);

    return dialogOpen(lines, image);
  };

  try {
    expect(await shape('deoxys-attack.png')).toBe(false);
    expect(await shape('overworld.png')).toBe(false);
    expect(await shape('storage/grid.png')).toBe(false);
    expect(await shape('dialog/persian-power-up.png')).toBe(true);
  } finally {
    await finished();
  }
});

/** `DEFAULTS.waits` with nothing waited for, there being no animation here to let settle. */
const WAITS: Config['waits'] = { launch: 0, tap: 0, swipe: 0, scroll: 0, menu: 0, search: 0 };

/**
 * A phone that records every shell command and answers `dumpsys window displays` with `focus` as Android user `user`
 * in front, and `dumpsys package` with the package installed for each of `installs` in the form a Pixel 4 XL on
 * Android 13 writes it, with a user it was uninstalled for alongside so that the field is what is read.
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
  DEFAULTS.package,
];

const config = (over: Partial<Pick<Config, 'package' | 'user'>> = {}): Pick<Config, 'package' | 'user' | 'waits'> => ({
  package: DEFAULTS.package,
  waits: WAITS,
  ...over,
});

test('a game already in front is said to be, with only the focus read and no launch', async () => {
  const { sent, device } = phone(DEFAULTS.package);
  const said: string[] = [];

  await toFront(device, config(), (message) => said.push(message));

  expect(said).toStrictEqual(['Pokémon GO is already in front']);
  expect(sent).toStrictEqual([['dumpsys', 'window', 'displays']]);
});

test("a work profile's game in front is taken as the user to keep, with no install query and no launch", async () => {
  const { sent, device } = phone(DEFAULTS.package, { user: 10, installs: [0, 10] });
  const said: string[] = [];

  await toFront(device, config(), (message) => said.push(message));

  expect(said).toStrictEqual(['Pokémon GO is already in front']);
  expect(sent).toStrictEqual([['dumpsys', 'window', 'displays']]);
});

test('a game not in front is launched for the one user it is installed for, and the launch said', async () => {
  const { sent, device } = phone('NotificationShade');
  const said: string[] = [];

  await toFront(device, config(), (message) => said.push(message));

  expect(said).toStrictEqual(['Launching Pokémon GO']);
  expect(sent).toStrictEqual([['dumpsys', 'window', 'displays'], ['dumpsys', 'package', DEFAULTS.package], LAUNCH(0)]);
});

test('a game installed only in a work profile is launched there', async () => {
  const { sent, device } = phone('NotificationShade', { installs: [10] });
  const said: string[] = [];

  await toFront(device, config(), (message) => said.push(message));

  expect(said).toStrictEqual(['Launching Pokémon GO for Android user 10']);
  expect(sent[2]).toStrictEqual(LAUNCH(10));
});

/** #594: `monkey` launched user 0's copy, signed in to another trainer than the work profile's the scan was run for. */
test('a game installed in two profiles with neither in front is refused rather than guessed at', async () => {
  const { sent, device } = phone('NotificationShade', { installs: [0, 10] });

  await expect(toFront(device, config(), () => {})).rejects.toThrow('installed for Android users 0 and 10');
  expect(sent).toStrictEqual([
    ['dumpsys', 'window', 'displays'],
    ['dumpsys', 'package', DEFAULTS.package],
  ]);
});

test("the user named is launched, even over the other profile's copy in front", async () => {
  const { sent, device } = phone(DEFAULTS.package, { user: 0, installs: [0, 10] });
  const said: string[] = [];

  await toFront(device, config({ user: 10 }), (message) => said.push(message));

  expect(said).toStrictEqual(['Launching Pokémon GO for Android user 10']);
  expect(sent).toStrictEqual([['dumpsys', 'window', 'displays'], LAUNCH(10)]);
});

test('a game not installed at all is said to be, rather than launched', async () => {
  const { device } = phone('NotificationShade', { installs: [] });

  await expect(toFront(device, config(), () => {})).rejects.toThrow(
    `${DEFAULTS.package} is not installed on the phone`,
  );
});

test('a package that is not an Android package name never reaches the shell', async () => {
  const { sent, device } = phone('NotificationShade');

  await expect(toFront(device, config({ package: 'x; reboot' }), () => {})).rejects.toThrow(
    'only an Android package name',
  );
  expect(sent).toStrictEqual([['dumpsys', 'window', 'displays']]);
});

test('nor does it reach the shell through a launch for a user that was named', async () => {
  const { sent, device } = phone('NotificationShade');

  await expect(toFront(device, config({ package: 'x; reboot', user: 10 }), () => {})).rejects.toThrow(
    'only an Android package name',
  );
  expect(sent).toStrictEqual([['dumpsys', 'window', 'displays']]);
});
