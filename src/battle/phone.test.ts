/**
 * The page's `Phone` over a stand-in for the phone reached over WebUSB, with `FakeDecoder` in place of WebCodecs: what
 * it writes to the shell it holds, what it records the screen with, and what it answers the battle loop.
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Process } from '../core/browser/webusb.js';
import { fixture } from '../testing/fixture.mts';
import { create, report, write } from '../core/touchscreen.mts';
import { answeringShell, stream } from './demo.js';
import { heldShell } from '../core/browser/held-shell.js';
import { battlePhone } from './phone.js';
import { FakeChunk, FakeDecoder, fakeConnection } from './test-phone.js';

const H264 = fixture(new URL('../tools/battle/fixtures/charge.h264', import.meta.url));

beforeEach(() => {
  FakeDecoder.made = [];
  FakeDecoder.failing = false;
  vi.stubGlobal('VideoDecoder', FakeDecoder);
  vi.stubGlobal('EncodedVideoChunk', FakeChunk);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A shell process for `heldShell`, its streams as given: `answeringShell`'s, where one is left out. */
function shellWith(streams: Partial<Pick<Process, 'stdin' | 'stdout' | 'stderr'>>): Process {
  return { ...answeringShell(), ...streams };
}

test('holds one shell, its stderr sent to stdout, and writes each command and its marker in one write', async () => {
  const phone = fakeConnection('pixel', H264);
  const held = await heldShell(phone.connection);

  expect(new TextDecoder().decode(await held.shell(['dumpsys', 'input']))).toContain('pogo-utils touch');
  await held.shell(['echo', 'two']);

  expect(phone.spawned).toEqual(['sh']);
  expect(phone.commands).toEqual(['dumpsys input', 'echo two']);
  expect(phone.writes[0]).toBe('exec 2>&1\n');
  expect(phone.writes.slice(1)).toEqual([
    expect.stringMatching(/^dumpsys input\ns=\$\?; echo "\n\S+ \$s"\n$/),
    expect.stringMatching(/^echo two\ns=\$\?; echo "\n\S+ \$s"\n$/),
  ]);

  held.close();
  await expect(held.shell(['echo', 'after'])).rejects.toThrow(/^shell echo after: shell closed$/);
  expect(phone.killed).toEqual(['sh']);
});

test('fails every command once the shell is gone, as when the phone is unplugged', async () => {
  const phone = fakeConnection('pixel', H264);
  const held = await heldShell(phone.connection);

  // Its stdout ending unasked for, which is what the page hears of an unplugged phone's shell.
  phone.processes[0]?.kill();

  await expect(held.shell(['echo', 'into nothing'])).rejects.toThrow(/exited; is the phone still connected\?/);
  await expect(held.shell(['echo', 'nor this'])).rejects.toThrow(/is the phone still connected\?/);
});

test('fails every command, naming why, once its stdout errors, as on an unplug', async () => {
  const stdout = new ReadableStream<Uint8Array>({ start: (controller) => controller.error(new Error('usb gone')) });
  const held = await heldShell({ spawn: () => Promise.resolve(shellWith({ stdout })) });

  await expect(held.ended).resolves.toBe('usb gone');
  await expect(held.shell(['echo', 'into nothing'])).rejects.toThrow(/usb gone; is the phone still connected\?/);
});

test('fails every command, naming why, once a write to the shell fails', async () => {
  const stdin = new WritableStream<Uint8Array>({ write: () => Promise.reject(new Error('transfer failed')) });
  const held = await heldShell({ spawn: () => Promise.resolve(shellWith({ stdin })) });

  await expect(held.shell(['echo', 'into nothing'])).rejects.toThrow(/transfer failed; is the phone still connected\?/);
});

test('says what the shell wrote to stderr before its stdout ended', async () => {
  const stderr = stream();
  const stdout = stream();
  const held = await heldShell({
    spawn: () => Promise.resolve(shellWith({ stdout: stdout.readable, stderr: stderr.readable })),
  });

  stderr.send(new TextEncoder().encode('sh: killed\n'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  stdout.end();

  await expect(held.ended).resolves.toBe('sh: killed');
  await expect(held.shell(['echo', 'into nothing'])).rejects.toThrow(
    /exited: sh: killed; is the phone still connected\?/,
  );
});

test('lets go of what it started when its setup fails, as a screenshot that cannot be taken does', async () => {
  const phone = fakeConnection('pixel', H264);
  const transport = { ...phone.connection.transport, screencap: () => Promise.reject(new Error('screencap failed')) };

  await expect(battlePhone({ ...phone.connection, transport })).rejects.toThrow('screencap failed');
  await vi.waitFor(() => expect(phone.killed).toEqual(['sh']));
});

test('fails with why the shell ended, where it said, once the phone stops answering', async () => {
  const phone = fakeConnection('pixel', H264);
  const stderr = stream();

  const connection = {
    ...phone.connection,
    spawn: async (command: readonly string[]) => {
      const process = await phone.connection.spawn(command);
      return command[0] === 'sh' ? { ...process, stderr: stderr.readable } : process;
    },
  };

  const battle = await battlePhone(connection);

  try {
    stderr.send(new TextEncoder().encode('sh: killed\n'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    phone.processes[0]?.kill();

    await expect(battle.failed).resolves.toEqual(
      new Error("the phone's shell ended: sh: killed; is the phone still connected?"),
    );
  } finally {
    battle.close();
  }
});

test('makes the touchscreen through the held shell, taps through it, and answers frames once they come', async () => {
  const phone = fakeConnection('pixel', H264);
  const battle = await battlePhone(phone.connection);

  try {
    // The stream's shape out of a screenshot shaped as a Pixel 4 XL's screen, as `pnpm battle` takes it.
    expect(phone.spawned).toEqual([
      'sh',
      'screenrecord --output-format=h264 --size=360x760 --bit-rate=2000000 --time-limit=180 -',
    ]);
    expect(phone.commands).toEqual(['command exec 3<>/dev/uhid 4<>/dev/uhid', write(create()), 'dumpsys input']);
    expect(battle.frame()).toMatchObject({ width: 360, height: 760 });
    expect((await battle.screenshot()).width).toBe(144);

    phone.commands.length = 0;
    await battle.tap([0.1, 0.2]);
    expect(phone.commands).toEqual([`${write(report(true, [0.1, 0.2]))}; ${write(report(false, [0.1, 0.2]))}`]);

    // A hold lets go only once its screenshot is taken, and a search types through the same shell.
    phone.commands.length = 0;
    expect((await battle.hold([0.3, 0.4])).width).toBe(144);
    await battle.search('pikachu');
    expect(phone.commands).toEqual([
      write(report(true, [0.3, 0.4])),
      write(report(false, [0.3, 0.4])),
      `input keyevent 123 ${Array<string>(300).fill('67').join(' ')}`,
      "input text 'pikachu'",
      'input keyevent 66',
    ]);
  } finally {
    battle.close();
  }

  await vi.waitFor(() => expect(new Set(phone.killed)).toEqual(new Set(['screenrecord', 'sh'])));
});
