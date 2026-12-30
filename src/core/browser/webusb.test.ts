/**
 * How the page reads a command's exit status off a phone too old for the shell protocol, which carries none: `legacy`
 * has the phone print it after the output, and `statusCut` takes it back off. Tested on bytes alone, a phone being the
 * one thing this suite cannot plug in — and, for when `connect` and `reconnect` reach a phone at all, on a browser's
 * USB and a device stood in for, Tango's side of the connection being no claim of this module's.
 */

import { afterEach, expect, test, vi, type Mock } from 'vitest';

import { AdbDaemonWebUsbDevice } from '@yume-chan/adb-daemon-webusb';
import { AutoHold } from '../../auto-hold.js';
import { PhoneStore } from '../../phone-store.js';
import { phoneEntries } from '../../testing/phone-log.mts';
import { answered, connect, reconnect, release, statusCut, within } from './webusb.js';

const mocks = vi.hoisted(() => ({
  authenticate: vi.fn(),
  usb: { requestDevice: vi.fn(), getDevices: vi.fn() },

  // What `adb.subprocess` is, set by each test: a phone with no shell protocol has `shellProtocol` undefined.
  subprocess: {} as {
    shellProtocol?: { spawnWait: Mock; spawn: Mock };
    noneProtocol: { spawnWait: Mock };
  },
  close: vi.fn(),
  disconnected: new Promise<void>(() => undefined),
}));

vi.mock('@yume-chan/adb', () => ({
  Adb: class {
    subprocess = mocks.subprocess;
    close = mocks.close;
    disconnected = mocks.disconnected;
  },
  AdbDaemonTransport: { authenticate: mocks.authenticate },
}));
vi.mock('@yume-chan/adb-daemon-webusb', () => ({
  AdbDaemonWebUsbDevice: { DeviceBusyError: class extends Error {} },
  AdbDaemonWebUsbDeviceManager: { BROWSER: mocks.usb },
}));

afterEach(() => {
  vi.resetAllMocks();
  mocks.disconnected = new Promise(() => undefined);
});

const bytes = (...parts: (string | number[])[]) =>
  Uint8Array.from(parts.flatMap((part) => (typeof part === 'string' ? [...new TextEncoder().encode(part)] : part)));

test('a zero status is cut off and the output answered whole, binary and all', () => {
  // A PNG's signature and a stray newline in the middle of what the command wrote, neither of which is the marker.
  const output = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0x0a, 0x00];

  expect(statusCut(bytes(output, '\npogo-utils-exit:0'), ['screencap', '-p'])).toStrictEqual(Uint8Array.from(output));
});

test('a status other than zero fails the command, naming it and the status', () => {
  expect(() => statusCut(bytes('half a png', '\npogo-utils-exit:1'), ['screencap', '-p'])).toThrow(
    /^screencap -p exited 1$/,
  );
});

test('output with no status after it fails rather than passing for a success', () => {
  expect(() => statusCut(bytes('cut off'), ['screencap', '-p'])).toThrow(/exited without saying how/);

  // The marker made it but the digits after it did not, which would otherwise read as `Number('')`: a clean 0.
  expect(() => statusCut(bytes('half a png', '\npogo-utils-exit:'), ['screencap', '-p'])).toThrow(
    /exited without saying how/,
  );
});

test('the last marker is the one read, where the output itself holds the same text', () => {
  expect(new TextDecoder().decode(statusCut(bytes('\npogo-utils-exit:1', '\npogo-utils-exit:0'), ['cat']))).toBe(
    '\npogo-utils-exit:1',
  );
});

test('a connection let go of is closed both ways, though one way fails', async () => {
  const connection = {
    readable: { cancel: vi.fn(() => Promise.resolve()) },
    writable: { close: vi.fn(() => Promise.reject(new TypeError('the stream is errored'))) },
  };

  await expect(release(connection)).resolves.toBeUndefined();
  expect(connection.writable.close).toHaveBeenCalledOnce();
  expect(connection.readable.cancel).toHaveBeenCalledOnce();
});

test('a command the phone never answers fails after 30s, naming it, and a prompt answer clears the timer', async () => {
  vi.useFakeTimers();

  try {
    const stuck = expect(within(['screencap', '-p'], new Promise(() => undefined))).rejects.toThrow(
      /^screencap -p: no answer after 30s; is the phone still connected\?$/,
    );

    await vi.advanceTimersByTimeAsync(30_000);
    await stuck;

    await expect(within(['true'], Promise.resolve(bytes('ok')))).resolves.toStrictEqual(bytes('ok'));
    expect(vi.getTimerCount(), 'no timer left behind').toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test('a command that exits non-zero fails with its status and stderr, and one that exits zero answers its stdout', () => {
  const result = (exitCode: number) => ({ stdout: bytes('out'), stderr: bytes('nope\n'), exitCode });

  expect(answered(['ls'], result(0))).toStrictEqual(bytes('out'));
  expect(() => answered(['ls', '/x'], result(2))).toThrow(/^ls \/x exited 2: nope$/);
});

/** A WebUSB device as the page is handed it, `claimed` saying whether this context holds an interface of it already. */
function device(serial: string, claimed = false) {
  return {
    serial,
    name: 'Pixel 8',
    raw: { configuration: { interfaces: [{ claimed: false }, { claimed }] }, close: vi.fn(() => Promise.resolve()) },
    connect: vi.fn(async () => ({})),
  };
}

test('a chooser dismissed answers null, having connected to nothing', async () => {
  mocks.usb.requestDevice.mockResolvedValue(undefined);

  await expect(connect()).resolves.toBeNull();
  expect(mocks.authenticate).not.toHaveBeenCalled();
});

test('a phone this context already holds answers null rather than being connected to a second time', async () => {
  const held = device('HELD', true);

  mocks.usb.requestDevice.mockResolvedValue(held);

  await expect(connect()).resolves.toBeNull();
  expect(held.connect).not.toHaveBeenCalled();
  expect(mocks.authenticate).not.toHaveBeenCalled();
});

test('a phone picked that nothing holds is connected to, and answered with its name and serial', async () => {
  const picked = device('ABC123');

  mocks.usb.requestDevice.mockResolvedValue(picked);
  mocks.authenticate.mockResolvedValue({});

  await expect(connect()).resolves.toMatchObject({ name: 'Pixel 8', serial: 'ABC123' });
  expect(picked.connect).toHaveBeenCalledOnce();
});

test('a phone not among those the site was granted fails, naming its serial, and none is connected to', async () => {
  const granted = [device('ONE'), device('TWO')];

  mocks.usb.getDevices.mockResolvedValue(granted);

  await expect(reconnect('GONE')).rejects.toThrow(/^the phone GONE is unplugged, or this site has lost access to it$/);

  for (const one of granted) {
    expect(one.connect).not.toHaveBeenCalled();
  }
});

test('a phone is reconnected to by its serial, without the chooser, though others were granted too', async () => {
  const [one, two] = [device('ONE'), device('TWO')];

  mocks.usb.getDevices.mockResolvedValue([one, two]);
  mocks.authenticate.mockResolvedValue({});

  await expect(reconnect('TWO')).resolves.toMatchObject({ serial: 'TWO' });
  expect(two.connect).toHaveBeenCalledOnce();
  expect(one.connect).not.toHaveBeenCalled();
  expect(mocks.usb.requestDevice).not.toHaveBeenCalled();
});

/** A phone connected to and authenticated, with `subprocess` as its `adb.subprocess`. */
async function phone(subprocess: typeof mocks.subprocess) {
  mocks.subprocess = subprocess;
  mocks.usb.requestDevice.mockResolvedValue(device('ABC123'));
  mocks.authenticate.mockResolvedValue({});

  const connected = await connect();

  if (connected === null) {
    throw new Error('the phone was not connected to');
  }

  return connected;
}

test('a phone in use fails saying so in full, keeping what Tango threw as the cause', async () => {
  const busy = new AdbDaemonWebUsbDevice.DeviceBusyError();
  const picked = device('ABC123');

  picked.connect.mockRejectedValue(busy);
  mocks.usb.requestDevice.mockResolvedValue(picked);

  await expect(connect()).rejects.toThrow(/^the phone is in use, most likely by an adb server/);
  await expect(connect()).rejects.toMatchObject({ cause: busy });
  expect(mocks.authenticate).not.toHaveBeenCalled();
});

test('any other failure to connect is thrown as it came', async () => {
  const failed = new Error('the interface is gone');
  const picked = device('ABC123');

  picked.connect.mockRejectedValue(failed);
  mocks.usb.requestDevice.mockResolvedValue(picked);

  await expect(connect()).rejects.toBe(failed);
});

test('a phone that refuses the key lets go of its connection, so the interface is not left claimed', async () => {
  const refused = new Error('the user rejected the key');
  const connection = {
    readable: { cancel: vi.fn(() => Promise.resolve()) },
    writable: { close: vi.fn(() => Promise.resolve()) },
  };
  const picked = device('ABC123');

  picked.connect.mockResolvedValue(connection);
  mocks.usb.requestDevice.mockResolvedValue(picked);
  mocks.authenticate.mockRejectedValue(refused);

  await expect(connect()).rejects.toBe(refused);
  expect(connection.writable.close).toHaveBeenCalledOnce();
  expect(connection.readable.cancel).toHaveBeenCalledOnce();
});

test('a phone left unanswered is closed after 60s, failing the connect, and an answer clears the timer', async () => {
  vi.useFakeTimers();

  try {
    const aborted = new Error('the transfer was cancelled');
    const connection = {
      readable: { cancel: vi.fn(() => Promise.resolve()) },
      writable: { close: vi.fn(() => Promise.resolve()) },
    };
    const picked = device('ABC123');

    picked.connect.mockResolvedValue(connection);
    mocks.usb.requestDevice.mockResolvedValue(picked);

    // Tango's wait ends only as the device is closed under it, which aborts its transfers.
    mocks.authenticate.mockImplementation(
      () =>
        new Promise((_, reject) => {
          picked.raw.close.mockImplementation(() => {
            reject(aborted);
            return Promise.resolve();
          });
        }),
    );

    const stuck = expect(connect()).rejects.toMatchObject({
      message: 'no answer from the phone after 60s: allow USB debugging on it, then connect again',
      cause: aborted,
    });

    await vi.advanceTimersByTimeAsync(60_000);
    await stuck;
    expect(connection.writable.close).toHaveBeenCalledOnce();

    mocks.authenticate.mockResolvedValue({});
    await expect(connect()).resolves.toMatchObject({ serial: 'ABC123' });
    expect(vi.getTimerCount(), 'no timer left behind').toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test.for(['closed', 'unplugged'])('closing a phone answers only once its connection is over, %s', async (ended) => {
  let end = () => {};

  mocks.close.mockResolvedValue(undefined);
  mocks.disconnected = new Promise((resolve, reject) => {
    end = ended === 'closed' ? resolve : () => reject(new Error('the phone was unplugged'));
  });

  const { close } = await phone({ noneProtocol: { spawnWait: vi.fn() } });
  const closed = vi.fn();
  const closing = close().then(closed);

  await new Promise((resolve) => setTimeout(resolve));
  expect(mocks.close).toHaveBeenCalledOnce();
  expect(closed, 'while the device is still closing').not.toHaveBeenCalled();

  end();
  await closing;
  expect(closed).toHaveBeenCalledOnce();
});

test('a phone with no shell protocol runs a command through the old one, its status printed and cut back off', async () => {
  const spawnWait = vi.fn();
  const { transport } = await phone({ noneProtocol: { spawnWait } });

  spawnWait.mockResolvedValueOnce(bytes('out', '\npogo-utils-exit:0'));
  await expect(transport.shell(['ls', '/sdcard'])).resolves.toStrictEqual(bytes('out'));
  expect(spawnWait).toHaveBeenCalledWith("ls /sdcard 2>/dev/null; printf '\\npogo-utils-exit:%d' $?");

  spawnWait.mockResolvedValueOnce(bytes('', '\npogo-utils-exit:3'));
  await expect(transport.shell(['false'])).rejects.toThrow(/^false exited 3$/);
});

test('a phone with the shell protocol runs a command through it, and screencap asks for a PNG', async () => {
  const spawnWait = vi.fn();
  const none = vi.fn();
  const { transport } = await phone({
    shellProtocol: { spawnWait, spawn: vi.fn() },
    noneProtocol: { spawnWait: none },
  });

  spawnWait.mockResolvedValue({ stdout: bytes('png'), stderr: bytes(''), exitCode: 0 });
  await expect(transport.screencap()).resolves.toStrictEqual(bytes('png'));
  expect(spawnWait).toHaveBeenCalledWith(['screencap', '-p']);

  spawnWait.mockResolvedValue({ stdout: bytes(''), stderr: bytes('nope\n'), exitCode: 1 });
  await expect(transport.shell(['ls'])).rejects.toThrow(/^ls exited 1: nope$/);
  expect(none).not.toHaveBeenCalled();
});

test('a command and a process still starting fail as the connection closes, as does a command after it', async () => {
  const never = () => new Promise<never>(() => undefined);
  let unplug = () => {};

  mocks.disconnected = new Promise((_, reject) => (unplug = () => reject(new Error('the phone was unplugged'))));

  const { transport, spawn } = await phone({
    shellProtocol: { spawnWait: vi.fn(never), spawn: vi.fn(never) },
    noneProtocol: { spawnWait: vi.fn() },
  });
  const closed = 'the connection to the phone closed; is it still plugged in?';
  const reading = expect(transport.screencap()).rejects.toThrow(closed);
  const starting = expect(spawn(['sh'])).rejects.toThrow(closed);

  unplug();
  await reading;
  await starting;
  await expect(transport.shell(['settings', 'get'])).rejects.toThrow(closed);
});

test('spawning on a phone with no shell protocol fails, saying it needs Android 7', async () => {
  const { spawn } = await phone({ noneProtocol: { spawnWait: vi.fn() } });

  await expect(spawn(['screenrecord', '-'])).rejects.toThrow(/needs Android 7 or later$/);
});

test('a spawned process hands over its streams, and killing it swallows a failure to', async () => {
  const process = {
    stdin: new WritableStream(),
    stdout: new ReadableStream(),
    stderr: new ReadableStream(),
    kill: vi.fn(() => Promise.reject(new Error('already gone'))),
    exited: new Promise<number>(() => undefined),
  };
  const spawn = vi.fn(() => Promise.resolve(process));
  const phoneWith = await phone({ shellProtocol: { spawnWait: vi.fn(), spawn }, noneProtocol: { spawnWait: vi.fn() } });

  const started = await phoneWith.spawn(['screenrecord', '-']);

  expect(spawn).toHaveBeenCalledWith(['screenrecord', '-']);
  expect(started).toMatchObject({ stdin: process.stdin, stdout: process.stdout, stderr: process.stderr });

  started.kill();
  await Promise.resolve();
  expect(process.kill).toHaveBeenCalledOnce();
});

/** The entries `entries` holds, each without its error, for a test that reads them in order. */
const plain = (entries: ReturnType<typeof phoneEntries>) =>
  entries.map(({ level, label, fields }) => ({ level, label, fields }));

test('a connect is logged as it starts, as it waits on the phone and once connected, then each command after', async () => {
  const entries = phoneEntries();
  const spawnWait = vi.fn(() => Promise.resolve({ stdout: bytes('TrainerName'), stderr: bytes(''), exitCode: 0 }));
  const { transport } = await phone({
    shellProtocol: { spawnWait, spawn: vi.fn() },
    noneProtocol: { spawnWait: vi.fn() },
  });

  await transport.shell(['cat', "'/sdcard/PGSStats.json'"]);
  await transport.screencap();

  expect(plain(entries)).toStrictEqual([
    { level: 'debug', label: 'phone connect', fields: { phone: 'Pixel 8', event: 'connecting' } },
    { level: 'debug', label: 'phone connect', fields: { phone: 'Pixel 8', event: 'authenticating' } },
    {
      level: 'debug',
      label: 'phone connect',
      fields: { phone: 'Pixel 8', event: 'connected', ms: expect.any(Number) },
    },
    {
      level: 'debug',
      label: 'phone shell',
      fields: { command: "cat '/sdcard/PGSStats.json'", ms: expect.any(Number), bytes: 11 },
    },
    { level: 'debug', label: 'phone screencap', fields: { ms: expect.any(Number), bytes: 11 } },
  ]);
  expect(JSON.stringify(entries), 'what the phone answered, or its serial').not.toMatch(/TrainerName|ABC123/);
});

test('a phone gone as it is opened is named by its serial, but not in the phone log, by auto-hold either', async () => {
  const entries = phoneEntries();
  const failed = vi.fn();

  // Gone between the browser listing it for auto-hold and Tango looking for it.
  mocks.usb.getDevices.mockResolvedValue([]);
  await new AutoHold({
    usb: { getDevices: () => Promise.resolve([{ serialNumber: 'MADEUPSERIAL' } as USBDevice]) },
    store: new PhoneStore(),
    take: (serial) =>
      reconnect(serial).catch((thrown: Error) => {
        failed(thrown.message);
        throw thrown;
      }),
    held: () => Promise.resolve(),
  }).run();

  expect(failed).toHaveBeenCalledWith('the phone MADEUPSERIAL is unplugged, or this site has lost access to it');
  expect(plain(entries)).toStrictEqual([
    { level: 'debug', label: 'phone auto-hold', fields: { event: 'opening', phone: '' } },
    { level: 'warn', label: 'phone connect', fields: { event: 'not found' } },
    {
      level: 'debug',
      label: 'phone auto-hold',
      fields: { event: 'gave up', why: 'the phone [serial] is unplugged, or this site has lost access to it' },
    },
  ]);

  const { error } = entries[1] ?? {};

  expect(error).toMatchObject({ message: 'the phone [serial] is unplugged, or this site has lost access to it' });
  expect((error as Error).stack, 'which the console prints').not.toContain('MADEUPSERIAL');
});

test('a phone that gives no product name is called an Android phone, not by its serial', async () => {
  const entries = phoneEntries();
  const nameless = { ...device('ABC123'), name: '' };

  mocks.usb.requestDevice.mockResolvedValue(nameless);
  mocks.authenticate.mockResolvedValue({});

  await expect(connect()).resolves.toMatchObject({ name: 'Android phone', serial: 'ABC123' });
  expect(JSON.stringify(entries), 'the serial').not.toContain('ABC123');
});

test('a chooser dismissed and a phone held already are news, and a phone in use a failure', async () => {
  const entries = phoneEntries();
  const busy = device('BUSY');

  busy.connect.mockRejectedValue(new AdbDaemonWebUsbDevice.DeviceBusyError());
  mocks.usb.requestDevice
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce(device('HELD', true))
    .mockResolvedValueOnce(busy);

  await connect();
  await connect();
  await expect(connect()).rejects.toThrow(/in use/);

  expect(plain(entries)).toStrictEqual([
    { level: 'debug', label: 'phone connect', fields: { event: 'chooser dismissed' } },
    { level: 'debug', label: 'phone connect', fields: { phone: 'Pixel 8', event: 'already held here' } },
    { level: 'debug', label: 'phone connect', fields: { phone: 'Pixel 8', event: 'connecting' } },
    { level: 'warn', label: 'phone connect', fields: { phone: 'Pixel 8', event: 'failed', ms: expect.any(Number) } },
  ]);
  expect(entries.at(-1)?.error).toMatchObject({ message: expect.stringMatching(/^the phone is in use/) });
});

test('an unplug is news, and so is closing the phone failing after it, where before it is a failure', async () => {
  const entries = phoneEntries();
  let unplug = () => {};
  const refused = new Error('the device is gone');

  mocks.close.mockRejectedValue(refused);
  mocks.disconnected = new Promise((_, reject) => (unplug = () => reject(new Error('the phone was unplugged'))));

  const { close } = await phone({ noneProtocol: { spawnWait: vi.fn() } });

  await expect(close()).rejects.toBe(refused);
  unplug();
  await new Promise((resolve) => setTimeout(resolve));
  await expect(close()).rejects.toBe(refused);

  expect(plain(entries).slice(3)).toStrictEqual([
    { level: 'debug', label: 'phone connect', fields: { phone: 'Pixel 8', event: 'closing' } },
    { level: 'warn', label: 'phone connect', fields: { phone: 'Pixel 8', event: 'close failed' } },
    {
      level: 'debug',
      label: 'phone connect',
      fields: { phone: 'Pixel 8', event: 'unplugged', why: 'the phone was unplugged' },
    },
    { level: 'debug', label: 'phone connect', fields: { phone: 'Pixel 8', event: 'closing' } },
    {
      level: 'debug',
      label: 'phone connect',
      fields: { phone: 'Pixel 8', event: 'close failed', why: 'the device is gone' },
    },
  ]);
});

test('a process is logged as it starts and as it exits, and failing to kill it is news only once it has', async () => {
  const entries = phoneEntries();
  let exit: (code: number) => void = () => {};
  const gone = new Error('already gone');
  const process = (exited: Promise<number>) => ({
    stdin: new WritableStream(),
    stdout: new ReadableStream(),
    stderr: new ReadableStream(),
    kill: vi.fn(() => Promise.reject(gone)),
    exited,
  });
  const spawn = vi
    .fn()
    .mockResolvedValueOnce(process(new Promise((resolve) => (exit = resolve))))
    .mockResolvedValueOnce(process(new Promise(() => undefined)));
  const phoneWith = await phone({ shellProtocol: { spawnWait: vi.fn(), spawn }, noneProtocol: { spawnWait: vi.fn() } });
  const recording = await phoneWith.spawn(['screenrecord', '-']);
  const shell = await phoneWith.spawn(['sh']);

  exit(0);
  await new Promise((resolve) => setTimeout(resolve));
  recording.kill();
  shell.kill();
  await new Promise((resolve) => setTimeout(resolve));

  expect(plain(entries).slice(3)).toStrictEqual([
    { level: 'debug', label: 'phone spawn', fields: { command: 'screenrecord -', event: 'started' } },
    { level: 'debug', label: 'phone spawn', fields: { command: 'sh', event: 'started' } },
    {
      level: 'debug',
      label: 'phone spawn',
      fields: { command: 'screenrecord -', event: 'ended', seconds: expect.any(Number), exit: 0 },
    },
    {
      level: 'debug',
      label: 'phone spawn',
      fields: { command: 'screenrecord -', event: 'kill failed', why: 'already gone' },
    },
    { level: 'warn', label: 'phone spawn', fields: { command: 'sh', event: 'kill failed' } },
  ]);
});
