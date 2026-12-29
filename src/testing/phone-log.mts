/**
 * The phone log's entries, kept for a test to read, and written nowhere again once the test is over.
 */

import { onTestFinished } from 'vitest';

import { setPhoneLog, type Fields } from '../core/phone-log.mts';

export interface Entry {
  level: 'debug' | 'warn';
  label: string;
  fields: Fields;

  /** What a failure failed with. */
  error?: unknown;
}

/** Every entry written from now until the test ends, in order. */
export function phoneEntries(): Entry[] {
  const entries: Entry[] = [];

  setPhoneLog({
    debug: (label, fields) => entries.push({ level: 'debug', label, fields }),
    warn: (label, fields, error) => entries.push({ level: 'warn', label, fields, error }),
  });
  onTestFinished(() => setPhoneLog(undefined));

  return entries;
}
