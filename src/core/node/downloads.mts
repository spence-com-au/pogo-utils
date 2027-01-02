/**
 * Many small downloads told of as one, for the icons a battle reads the screen against and `vend-silhouettes.mts`
 * outlines: 1,399 of the forms and 18 of the types, each of which `cachedAs` would give a line of its own, and with no
 * network a second to say so.
 */

import { cachedAs, type Telling } from './download.mts';
import type { Download } from '../fetch-ok.mts';

/** Where progress is told, which is stderr but in a test. */
export type Output = Pick<NodeJS.WriteStream, 'isTTY' | 'write'>;

const COUNT = new Intl.NumberFormat('en-AU');

/**
 * What `read` answers, handed a `Download` that keeps what it fetches in `dir` for a week as `cachedAs` does. Says that
 * it is downloading them, `total` files called `what`, once the first has to be, so a run with them all to hand says
 * nothing; and on a terminal how many it has been through, in place, those to hand among them. Where any could not be
 * downloaded and were read from the copies from before, says how many at the end, and why the first of them could not.
 */
export async function together<T>(
  { dir, what, total, out = process.stderr }: { dir: string; what: string; total: number; out?: Output },
  read: (download: Download) => Promise<T>,
): Promise<T> {
  let through = 0;
  let started = false;
  let stale = 0;
  let why = '';

  // The cursor is left at the line's start, so that anything else written meanwhile, such as an icon that could not be
  // had, goes over the count rather than after it, and the next count goes on the line below.
  const draw = (end: '\r' | '\n') => {
    if (started && out.isTTY) {
      out.write(`\x1b[KDownloading ${what}: ${COUNT.format(through)} of ${COUNT.format(total)}${end}`);
    }
  };

  const telling: Telling = {
    downloading: () => {
      if (!started && !out.isTTY) {
        out.write(`Downloading up to ${COUNT.format(total)} ${what}\n`);
      }

      started = true;
    },
    stale: (_, reason) => {
      why ||= reason;
      stale++;
    },
  };

  try {
    return await read((file, url, decode) =>
      cachedAs(dir, file, url, decode, telling).finally(() => {
        through++;
        draw('\r');
      }),
    );
  } finally {
    draw('\n');

    if (stale > 0) {
      out.write(`  ${COUNT.format(stale)} of them: ${why}; using the copies from before\n`);
    }
  }
}
