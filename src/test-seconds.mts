/**
 * How a CI run's timings move `data/test-seconds.json`, the seconds `vitest.config.mjs` shares the test files out among
 * the shards by. One run is noisy — the same file in the same shard took 111s in one run and 157s in the next — so an
 * entry moves only when a run strays well past that, and then only halfway, which keeps a run that was merely slow from
 * committing every time it happens.
 */

/** Seconds a test file took, by its path from the repository root. */
export type Seconds = Record<string, number>;

/** An entry under this many seconds is left out, a file with none counting as the 0.3s most of them take. */
export const FLOOR = 3;

/** How far a run may stray from an entry, as a share of it, before the entry moves: a run varies by a quarter or so. */
const SLACK = 0.25;

/** The least a run must stray by to move an entry, so a file of a few seconds does not flap on a second's noise. */
const LEAST = 2;

/**
 * The entries `measured`, a run of the whole suite, makes of `stored`. A file the run did not report is gone, renamed
 * or deleted, so it drops out. The result runs slowest first, as the file is read.
 */
export function updateSeconds(stored: Seconds, measured: Seconds): Seconds {
  const entries = Object.entries(measured).flatMap(([file, now]): [string, number][] => {
    const was = stored[file] ?? 0;
    const strayed = Math.abs(now - was) > Math.max(LEAST, was * SLACK);
    const seconds = Math.round(!strayed ? was : was === 0 ? now : (was + now) / 2);

    return seconds >= FLOOR ? [[file, seconds]] : [];
  });

  return Object.fromEntries(entries.sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0)));
}
