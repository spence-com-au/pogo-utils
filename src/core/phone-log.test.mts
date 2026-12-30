import { afterEach, expect, onTestFinished, test, vi } from 'vitest';

import { messageOf } from '../errors.ts';
import { phoneEntries } from '../testing/phone-log.mts';
import type { Transport } from './adb.mts';
import {
  consoleLog,
  hideSerial,
  logged,
  loggedAs,
  loggedShell,
  phoneDebug,
  phoneFailed,
  phoneWarn,
  setPhoneLog,
  spawned,
  timed,
} from './phone-log.mts';

afterEach(() => vi.restoreAllMocks());

/** A transport answering every command with `secret`, as a `cat` of the export answers with the trainer's name. */
const answering = (secret: string): Transport => ({
  state: () => Promise.resolve('device'),
  shell: () => Promise.resolve(new TextEncoder().encode(secret)),
  screencap: () => Promise.resolve(new TextEncoder().encode(secret)),
});

test('nothing is written until an entry point says where to', () => {
  const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

  phoneDebug('shell', { command: 'getprop' });
  phoneFailed('connect', {}, new Error('gone'), false);

  expect(debug).not.toHaveBeenCalled();
  expect(warn).not.toHaveBeenCalled();
});

test('a command is logged with how long it took and how many bytes came, and never with what came', async () => {
  const entries = phoneEntries();
  const transport = logged(answering('TrainerName'));

  await transport.shell(['cat', "'/sdcard/PGSStats.json'"]);
  await transport.screencap();
  await transport.state();

  expect(entries).toStrictEqual([
    {
      level: 'debug',
      label: 'phone shell',
      fields: { command: "cat '/sdcard/PGSStats.json'", ms: expect.any(Number), bytes: 11 },
    },
    { level: 'debug', label: 'phone screencap', fields: { ms: expect.any(Number), bytes: 11 } },
  ]);
  expect(JSON.stringify(entries)).not.toContain('TrainerName');
});

test('a command longer than 200 characters is cut short, as clearing a text box sends hundreds of key codes', async () => {
  const entries = phoneEntries();
  const transport = logged(answering(''));

  await transport.shell(['input', 'keyevent', ...Array<string>(300).fill('67')]);

  expect(entries[0]?.fields.command).toBe(`input keyevent ${'67 '.repeat(61)}67…`);
  expect(String(entries[0]?.fields.command)).toHaveLength(201);
});

test('a command that fails is warned of with its error, and fails as it came', async () => {
  const entries = phoneEntries();
  const refused = new Error('cat exited 1: No such file');
  const failing: Pick<Transport, 'shell'> = { shell: () => Promise.reject(refused) };
  const transport = loggedShell(failing, 'held shell');

  await expect(transport.shell(['cat', 'gone'])).rejects.toBe(refused);
  expect(entries).toStrictEqual([
    {
      level: 'warn',
      label: 'phone held shell',
      fields: { command: 'cat gone', ms: expect.any(Number) },
      error: refused,
    },
  ]);
});

test('what is timed is measured as its answer says, and its time is whole milliseconds', async () => {
  const entries = phoneEntries();

  vi.spyOn(performance, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(1012.6);

  await expect(
    timed(
      'adb',
      { command: 'get-state' },
      () => Promise.resolve('device'),
      (state) => ({ state }),
    ),
  ).resolves.toBe('device');
  expect(entries).toStrictEqual([
    { level: 'debug', label: 'phone adb', fields: { command: 'get-state', ms: 13, state: 'device' } },
  ]);
});

test('a failure that was to be expected is news, with why, and any other is warned of', () => {
  const entries = phoneEntries();
  const gone = new Error('the device was unplugged');

  phoneFailed('connect', { event: 'close failed' }, gone, true);
  phoneFailed('connect', { event: 'close failed' }, gone, false);

  expect(entries).toStrictEqual([
    { level: 'debug', label: 'phone connect', fields: { event: 'close failed', why: 'the device was unplugged' } },
    { level: 'warn', label: 'phone connect', fields: { event: 'close failed' }, error: gone },
  ]);
});

test('a serial is hidden wherever an entry holds it, and the error thrown keeps it', () => {
  const entries = phoneEntries();
  const refused = new TypeError('no device MADEUPSERIAL');
  const error = new Error('the phone MADEUPSERIAL is gone', { cause: new Error('refused', { cause: refused }) });

  hideSerial('MADEUPSERIAL');
  phoneDebug('auto-hold', { event: 'gave up', why: 'the phone MADEUPSERIAL is gone', ms: 7 });
  phoneWarn('connect', { event: 'failed' }, error);
  phoneFailed('connect', { event: 'close failed' }, loggedAs(new Error('no'), error), true);
  phoneWarn('connect', { event: 'failed' }, 'MADEUPSERIAL is gone');

  expect(entries.map(({ fields }) => fields)).toStrictEqual([
    { event: 'gave up', why: 'the phone [serial] is gone', ms: 7 },
    { event: 'failed' },
    { event: 'close failed', why: 'the phone [serial] is gone' },
    { event: 'failed' },
  ]);
  expect(entries[3]?.error).toBe('[serial] is gone');

  // As the console prints it: each error's stack, down through the causes, one that holds no serial among them.
  const told = entries[1]?.error as Error;
  const causes = [told, told.cause as Error, (told.cause as Error).cause as Error];

  expect(causes.map(({ name, message }) => [name, message])).toStrictEqual([
    ['Error', 'the phone [serial] is gone'],
    ['Error', 'refused'],
    ['TypeError', 'no device [serial]'],
  ]);
  expect(causes.map(({ stack }) => stack)).toStrictEqual([
    error.stack?.replace('MADEUPSERIAL', '[serial]'),
    (error.cause as Error).stack,
    refused.stack?.replace('MADEUPSERIAL', '[serial]'),
  ]);
  expect(error.message).toBe('the phone MADEUPSERIAL is gone');
});

test('an error with no serial in it is told of as it is, and a cause that comes round again is told of once', () => {
  const entries = phoneEntries();
  const plain = new Error('the phone is in use', { cause: new Error('busy') });
  const round = new Error('the phone MADEUPSERIAL is gone');

  round.cause = new Error('unplugged', { cause: round });
  hideSerial('MADEUPSERIAL');
  hideSerial('');
  phoneWarn('connect', {}, plain);
  phoneWarn('connect', {}, round);

  expect(entries[0]?.error).toBe(plain);
  expect(messageOf(entries[1]?.error)).toBe('the phone [serial] is gone: unplugged');
});

test('a process is logged as it starts and once as it ends, with how long it ran and how', () => {
  const entries = phoneEntries();
  const ended = spawned('screenrecord --output-format=h264 -');

  ended({ exit: 0 });
  ended({ exit: 1 });

  expect(entries).toStrictEqual([
    {
      level: 'debug',
      label: 'phone spawn',
      fields: { command: 'screenrecord --output-format=h264 -', event: 'started' },
    },
    {
      level: 'debug',
      label: 'phone spawn',
      fields: { command: 'screenrecord --output-format=h264 -', event: 'ended', seconds: expect.any(Number), exit: 0 },
    },
  ]);
});

test('the console has an entry at debug and a failure at warn with its error, marked with where it came from', () => {
  const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const error = new Error('no answer after 30s');

  onTestFinished(() => setPhoneLog(undefined));

  setPhoneLog(consoleLog());
  phoneDebug('shell', { command: 'getprop', ms: 7, bytes: 34 });

  setPhoneLog(consoleLog('battle worker'));
  phoneFailed('shell', { command: 'getprop', ms: 30000 }, error, false);

  expect(debug).toHaveBeenCalledExactlyOnceWith('phone shell', { command: 'getprop', ms: 7, bytes: 34 });
  expect(warn).toHaveBeenCalledExactlyOnceWith('phone shell [battle worker]', { command: 'getprop', ms: 30000 }, error);
});
