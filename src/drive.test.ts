/** Signing in to Google for a copy in Drive, and what is said where that or Drive fails. */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { PATIENCE_MS } from './core/fetch-ok.mts';
import { installFakeGoogle, type FakeGoogle } from './testing/google.js';

const NOT_LOADED = 'the Google sign-in did not load. A content blocker or your connection may be stopping it';

let google: FakeGoogle;

/** The module as a page just opened has it, with no script loaded and nobody signed in. */
let drive: typeof import('./drive.js');

beforeEach(async () => {
  vi.resetModules();
  google = installFakeGoogle();
  drive = await import('./drive.js');
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('a copy saved is the copy found and read, and one saved after it takes its place', async () => {
  expect(await drive.findCopy()).toBeNull();
  expect(await drive.saveCopy('first')).toBeNull();

  const first = await drive.findCopy();

  expect(first).toEqual({ id: 'copy-1', saved: new Date('2099-11-23T09:00:00Z') });
  expect(await drive.saveCopy('second')).toEqual(first);
  expect([...google.copies.values()].map(({ text }) => text)).toEqual(['second']);

  const second = await drive.findCopy();

  expect(second && (await drive.readCopy(second))).toBe('second');
});

test('of two copies, the newest is the one found', async () => {
  google.save('older');
  google.save('newer');

  expect((await drive.findCopy())?.id).toBe('copy-2');
});

test('one sign-in lasts until its hour is nearly up', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2099-11-23T09:00:00Z') });
  await drive.findCopy();
  vi.setSystemTime(new Date('2099-11-23T09:58:00Z'));
  await drive.saveCopy('kept');
  expect(google.signIns).toBe(1);

  vi.setSystemTime(new Date('2099-11-23T09:59:00Z'));
  await drive.findCopy();
  expect(google).toMatchObject({ signIns: 2, scripts: 1 });
});

test('access taken back is asked for again by the next press', async () => {
  await drive.findCopy();
  google.revoke();

  await expect(drive.findCopy()).rejects.toThrow('the Google sign-in ran out, so try again');
  expect(await drive.findCopy()).toBeNull();
  expect(google.signIns).toBe(2);
});

test.each([
  ['is refused', false, true, NOT_LOADED],
  ['is empty', 'empty', true, NOT_LOADED],
  ['has no connection to load over', false, false, 'check your connection and try again'],
] as const)('a script that %s is asked for again', async (_, loads, onLine, said) => {
  vi.stubGlobal('navigator', { onLine });
  google.loads = loads;
  await expect(drive.findCopy()).rejects.toThrow(said);

  google.loads = true;
  expect(await drive.findCopy()).toBeNull();
  expect(google.scripts).toBe(2);
});

test('a script that never arrives is given up and asked for again, and one that has arrived is kept', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

  const load = vi.spyOn(google, 'load').mockReturnValue();
  const given = expect(drive.findCopy()).rejects.toThrow('check your connection and try again');

  await vi.advanceTimersByTimeAsync(PATIENCE_MS);
  await given;

  const [late] = load.mock.calls[0] ?? [];

  load.mockRestore();
  expect(await drive.findCopy()).toBeNull();
  expect(google.scripts).toBe(1);

  // A browser can still say that the first one failed or loaded, long after it was given up.
  late?.onerror?.();
  vi.stubGlobal('google', undefined);
  late?.onload?.();
  await vi.advanceTimersByTimeAsync(PATIENCE_MS);
  await drive.loadSignIn();
  expect(google.scripts).toBe(1);
});

test.each([
  ['a window the reader closes', { window: 'popup_closed' }, 'the Google sign-in was not finished'],
  ['a reader who does not allow it', { answer: 'access_denied' }, 'the Google sign-in was not finished'],
  ['a window the browser blocks', { window: 'popup_failed_to_open' }, 'allow pop-ups for this site and try again'],
] as const)('a sign-in that fails on %s says so, and the next press tries again', async (_, refuses, said) => {
  google.refuses = refuses;
  await expect(drive.findCopy()).rejects.toThrow(said);

  google.refuses = null;
  expect(await drive.findCopy()).toBeNull();
});

test.each([
  [
    'in its own words',
    { status: 403, body: '{"error":{"message":"The user\'s Drive storage quota has been exceeded."}}' },
    "The user's Drive storage quota has been exceeded.",
  ],
  ['by its status where it gives none', { status: 502, body: '<html>' }, '502'],
])('a refusal of Drive’s is told %s', async (_, refusal, said) => {
  google.refusal = refusal;

  await expect(drive.findCopy()).rejects.toThrow(said);
});

test('a Drive that never answers is given up', async () => {
  const timeout = AbortSignal.timeout.bind(AbortSignal);

  // A second passes as a millisecond.
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => timeout(ms / 1000));
  vi.stubGlobal(
    'fetch',
    (_url: string, { signal }: RequestInit) =>
      new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason))),
  );

  await expect(drive.findCopy()).rejects.toThrow('check your connection and try again');
  expect(AbortSignal.timeout).toHaveBeenCalledWith(PATIENCE_MS);
});
