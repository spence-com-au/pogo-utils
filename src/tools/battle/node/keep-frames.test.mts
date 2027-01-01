import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import * as fflate from 'fflate';
import { afterEach, expect, test, vi } from 'vitest';
import { decodePng } from '../../../core/png.mts';
import { keepFrames } from './keep-frames.mts';

// Spied on, which an ES module's exports cannot be as they are: `encodePng` deflates with it.
vi.mock('fflate', { spy: true });

const frame = { width: 2, height: 2, data: new Uint8Array(2 * 2 * 4).map((_, i) => i) };

const made: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(fflate.zlibSync).mockClear();

  for (const dir of made.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A `keepFrames` into a directory of its own, removed after the test, started at 1s on a clock reading 15s. */
function keeper() {
  const root = mkdtempSync(join(tmpdir(), 'keep-frames-'));
  made.push(root);

  const dir = join(root, 'frames');
  const told = vi.spyOn(console, 'error').mockImplementation(() => undefined);

  return { dir, told, ...keepFrames(dir, 1000, () => 15000) };
}

/** What `flush` says of a write that failed, `ENOENT` being what one into a removed directory fails with. */
const stopped = (dir: string, name: string) =>
  `stopped keeping frames in ${dir}: a write failed 14.0s in: ENOENT: no such file or directory, open '${join(dir, name)}'`;

test('names a frame by when it was seen and says how many it kept once, however often it is flushed', () => {
  const { dir, told, keep, flush } = keeper();

  keep(frame, 13437, 'shield');
  keep(frame, 14000, 'faint');
  flush();
  flush();

  expect(readdirSync(dir).sort()).toEqual(['0012.437s-shield.png', '0013.000s-faint.png']);
  expect(told.mock.calls).toEqual([[`kept 2 frames around faints and shield prompts in ${dir}`]]);
});

/**
 * Deflated where the battle is read, a 360x802 frame took 28ms, and a second's worth of them held its turns up to 0.6s:
 * live, a switch prompt coming up among them went untapped.
 */
test('writes each frame without deflating it on the thread the battle is read on', async () => {
  const { dir, keep } = keeper();

  keep(frame, 2000, 'shield');
  keep(frame, 3000, 'faint');

  await vi.waitFor(() => {
    expect(readdirSync(dir).sort()).toEqual(['0001.000s-shield.png', '0002.000s-faint.png']);
  });

  expect(fflate.zlibSync).not.toHaveBeenCalled();
  expect([...decodePng(readFileSync(join(dir, '0002.000s-faint.png'))).data]).toEqual([...frame.data]);
});

test('stops keeping frames at a write that fails, throwing nothing from the event loop and saying so once', async () => {
  const { dir, told, keep, last, flush } = keeper();

  keep(frame, 2000, 'shield');
  await vi.waitFor(() => expect(readdirSync(dir)).toHaveLength(1));
  rmSync(dir, { recursive: true });
  keep(frame, 3000, 'faint');
  keep(frame, 4000, 'faint');

  // Longer than the two take to deflate one after the other: a throw from there fails the run as uncaught.
  await setTimeout(100);

  // With `dir` back, only the stop keeps a later frame out, and says nothing of it.
  mkdirSync(dir);
  last([frame]);

  expect(readdirSync(dir)).toEqual([]);

  flush();
  flush();

  expect(told.mock.calls).toEqual([
    [`kept 1 frames around faints and shield prompts in ${dir}`],
    [stopped(dir, '0002.000s-faint.png')],
  ]);
});

test('throws nothing from a flush that writes what is still queued into a directory that is gone', () => {
  const { dir, told, keep, last, flush } = keeper();

  keep(frame, 2000, 'shield');
  rmSync(dir, { recursive: true });

  expect(() => flush()).not.toThrow();

  last([frame]);

  expect(told.mock.calls).toEqual([[stopped(dir, '0001.000s-shield.png')]]);
});

test('names the frames a run was lost with in the order they were seen, and says how many it kept', () => {
  const { dir, told, last } = keeper();

  last([frame, frame, frame]);

  expect(readdirSync(dir).sort()).toEqual(['00.png', '01.png', '02.png']);
  expect(told.mock.calls).toEqual([[`kept the last 3 frames in ${dir}`]]);
});

test('says nothing of the frames a run was lost with where a write failed, and leaves it to flush', () => {
  const { dir, told, last, flush } = keeper();

  rmSync(dir, { recursive: true });
  last([frame, frame]);

  expect(told).not.toHaveBeenCalled();

  flush();

  expect(told.mock.calls).toEqual([[stopped(dir, '00.png')]]);
});
