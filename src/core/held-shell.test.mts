/**
 * The held shell's failure paths against a fake `Pipe` and fake timers, which a real `adb shell` cannot be made to take
 * on demand: a command going unanswered, and the connection failing under a command being written. And how it reads
 * the marker line out of whatever chunks the shell's output arrives in, which a real shell delivers whole.
 */

import { afterEach, beforeEach, expect, test, vi, type Mocked } from 'vitest';
import { phoneEntries } from '../testing/phone-log.mts';
import { holdShell, type HeldShell, type Pipe } from './held-shell.mts';

const pipe = (): Mocked<Pipe> => ({
  write: vi.fn(),
  end: vi.fn(),
  kill: vi.fn(),
});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test('a command unanswered for 30s fails, kills the shell and fails every one after it', async () => {
  const fake = pipe();
  const held = holdShell(fake, 'adb shell');
  const stuck = expect(held.shell(['echo', 'one'])).rejects.toThrow(
    /^adb shell echo one: no answer after 30s; is the phone still connected\?$/,
  );

  await vi.advanceTimersByTimeAsync(29_999);
  expect(fake.kill, 'not before the timeout').not.toHaveBeenCalled();
  expect(held.open()).toBe(true);

  await vi.advanceTimersByTimeAsync(1);
  await stuck;
  expect(fake.kill).toHaveBeenCalledOnce();
  expect(held.open(), 'before the shell has even exited').toBe(false);
  await expect(held.shell(['echo', 'two'])).rejects.toThrow(/no answer after 30s/);
});

test('the connection failing fails the command under way and every one after it', async () => {
  const held = holdShell(pipe(), 'adb shell');
  const under = expect(held.shell(['echo', 'one'])).rejects.toThrow(/^adb shell echo one: write EPIPE$/);

  await vi.advanceTimersByTimeAsync(0);
  held.fail(new Error('write EPIPE'));
  await under;
  await expect(held.shell(['echo', 'two'])).rejects.toThrow(/write EPIPE/);
});

test('takes no command once closed', async () => {
  const held = holdShell(pipe(), 'adb shell');

  held.close();
  expect(held.open()).toBe(false);
  await expect(held.shell(['echo', 'one'])).rejects.toThrow(/^adb shell echo one: adb shell closed$/);
});

const encoder = new TextEncoder();

/** The marker the shell was told to print, read from the last command written to `fake`. */
const markerOf = (fake: Mocked<Pipe>): string => {
  const written = String(fake.write.mock.calls.at(-1)?.[0]);

  return /(__held_shell_\w+__)/.exec(written)?.[1] ?? '';
};

/** Runs `echo` on a fresh held shell and returns it with what it must be fed to answer. */
const started = async (): Promise<{ held: HeldShell; marker: string; settled: () => string }> => {
  const fake = pipe();
  const held = holdShell(fake, 'adb shell');
  let state = 'pending';

  held
    .shell(['echo'])
    .then((out) => (state = `resolved ${JSON.stringify([...out])}`))
    .catch((error: Error) => (state = `rejected ${error.message}`));

  await vi.advanceTimersByTimeAsync(0);

  return { held, marker: markerOf(fake), settled: () => state };
};

/** Feeds `bytes` to the shell one at a time, as the slowest carrier might. */
const trickle = (held: HeldShell, bytes: Uint8Array) => {
  for (const byte of bytes) {
    held.output(Uint8Array.of(byte));
  }
};

test('an answer fed a byte at a time, the marker split across every chunk, resolves with its output', async () => {
  const { held, marker, settled } = await started();

  trickle(held, encoder.encode(`hello\n${marker} 0\n`));
  await vi.advanceTimersByTimeAsync(0);
  expect(settled()).toBe(`resolved ${JSON.stringify([...encoder.encode('hello')])}`);
});

test('a marker line still incomplete leaves the command waiting until its newline arrives', async () => {
  const { held, marker, settled } = await started();

  held.output(encoder.encode(`out\n${marker} 0`));
  await vi.advanceTimersByTimeAsync(0);
  expect(settled(), 'no newline after the status yet').toBe('pending');

  held.output(encoder.encode('\n'));
  await vi.advanceTimersByTimeAsync(0);
  expect(settled()).toBe(`resolved ${JSON.stringify([...encoder.encode('out')])}`);
});

test('binary output with bytes that nearly spell the marker comes back whole', async () => {
  const { held, marker, settled } = await started();
  const binary = Uint8Array.of(0x00, 0xff, 0x0a, ...encoder.encode(marker.slice(0, -2)), 0x0a, 0x0a, 0x80);

  trickle(held, Uint8Array.of(...binary, ...encoder.encode(`\n${marker} 0\n`)));
  await vi.advanceTimersByTimeAsync(0);
  expect(settled()).toBe(`resolved ${JSON.stringify([...binary])}`);
});

test('a non-zero status rejects with what the command wrote, or with the status where it wrote nothing', async () => {
  const wrote = await started();

  trickle(wrote.held, encoder.encode(`no such file\n\n${wrote.marker} 1\n`));
  await vi.advanceTimersByTimeAsync(0);
  expect(wrote.settled()).toBe('rejected adb shell echo: no such file');

  const silent = await started();

  trickle(silent.held, encoder.encode(`\n${silent.marker} 3\n`));
  await vi.advanceTimersByTimeAsync(0);
  expect(silent.settled()).toBe('rejected adb shell echo: exited 3');
});

test("bytes after a command's marker line are kept for the next command", async () => {
  const fake = pipe();
  const held = holdShell(fake, 'adb shell');
  const first = held.shell(['echo', 'one']);

  await vi.advanceTimersByTimeAsync(0);

  const marker = markerOf(fake);
  const second = held.shell(['echo', 'two']);

  held.output(encoder.encode(`one\n${marker} 0\ntw`));
  await expect(first).resolves.toEqual(encoder.encode('one'));
  await vi.advanceTimersByTimeAsync(0);
  held.output(encoder.encode(`o\n${marker} 0\n`));
  await expect(second).resolves.toEqual(encoder.encode('two'));
});

test('each command is logged and an unlogged one only counted, how many it ran told once as it closes', async () => {
  const entries = phoneEntries();
  const fake = pipe();
  const held = holdShell(fake, 'adb shell');
  const dumped = held.shell(['uiautomator', 'dump']);

  await vi.advanceTimersByTimeAsync(0);

  const marker = markerOf(fake);

  held.output(encoder.encode(`<hierarchy/>\n${marker} 0\n`));
  await dumped;

  const tapped = held.unlogged(['echo', 'tap']);

  await vi.advanceTimersByTimeAsync(0);
  held.output(encoder.encode(`\n${marker} 0\n`));
  await tapped;
  held.close();
  held.exited('');

  expect(entries).toStrictEqual([
    {
      level: 'debug',
      label: 'phone held shell',
      fields: { command: 'uiautomator dump', ms: expect.any(Number), bytes: 12 },
    },
    {
      level: 'debug',
      label: 'phone held shell',
      fields: { event: 'ended', commands: 2, unlogged: 1, seconds: expect.any(Number) },
    },
  ]);
  expect(JSON.stringify(entries), 'what the command answered').not.toContain('hierarchy');
});

test('a command that fails is warned of by how it exited, without what it printed, which it still fails with', async () => {
  const entries = phoneEntries();
  const fake = pipe();
  const held = holdShell(fake, 'adb shell');
  const failed = expect(held.shell(['cat', 'export.json'])).rejects.toThrow(
    /^adb shell cat export.json: \{"trainer":"TrainerName"\}$/,
  );

  await vi.advanceTimersByTimeAsync(0);
  held.output(encoder.encode(`{"trainer":"TrainerName"}\n${markerOf(fake)} 1\n`));
  await failed;

  expect(entries).toStrictEqual([
    {
      level: 'warn',
      label: 'phone held shell',
      fields: { command: 'cat export.json', ms: expect.any(Number) },
      error: new Error('adb shell cat export.json: exited 1'),
    },
  ]);
});

test('a shell that ends unasked is warned of once, with why', () => {
  const entries = phoneEntries();
  const held = holdShell(pipe(), 'adb shell');

  held.exited('error: device offline');
  held.fail(new Error('write EPIPE'));

  expect(entries).toStrictEqual([
    {
      level: 'warn',
      label: 'phone held shell',
      fields: { event: 'ended', commands: 0, unlogged: 0, seconds: expect.any(Number) },
      error: new Error('adb shell exited: error: device offline; is the phone still connected?'),
    },
  ]);
});
