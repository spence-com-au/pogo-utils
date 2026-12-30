/**
 * The phone log written to stderr, for a command line run with `--debug`. One line an entry, after how long the command
 * has been running, as a terminal keeps no time of its own for a line: `+12.345s phone shell { command: 'wm size', ms:
 * 38, bytes: 31 }`, the object as Node prints one, on the one line. A failure is marked `warn` and ends with why, cause
 * and all, its stack left out.
 */

import { messageOf } from '../../errors.ts';
import type { Fields, PhoneLog } from '../phone-log.mts';
import { inspect } from 'node:util';

/** One entry as a line: `performance.now()` counts from the process's start, which is the command's. */
function line(label: string, fields: Fields, failed?: { error: unknown }): string {
  const at = `+${(performance.now() / 1000).toFixed(3)}s`;
  const object = inspect(fields, { breakLength: Infinity });

  return failed ? `${at} warn ${label} ${object} ${messageOf(failed.error)}\n` : `${at} ${label} ${object}\n`;
}

/** Entries to stderr, or to `write` in a test. */
export function stderrLog(write: (text: string) => void = (text) => void process.stderr.write(text)): PhoneLog {
  return {
    debug: (label, fields) => write(line(label, fields)),
    warn: (label, fields, error) => write(line(label, fields, { error })),
  };
}
