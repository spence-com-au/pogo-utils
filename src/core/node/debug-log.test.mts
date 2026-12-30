import { afterEach, expect, test, vi } from 'vitest';

import { stderrLog } from './debug-log.mts';

afterEach(() => vi.restoreAllMocks());

test('an entry is one line after how long the command has run, the object as Node prints it', () => {
  const lines: string[] = [];

  vi.spyOn(performance, 'now').mockReturnValue(12_345.6);
  stderrLog((line) => lines.push(line)).debug('phone shell', { command: 'wm size', ms: 38, bytes: 31 });

  expect(lines).toStrictEqual(["+12.346s phone shell { command: 'wm size', ms: 38, bytes: 31 }\n"]);
});

test('a failure is marked and ends with why, cause and all, and no stack', () => {
  const lines: string[] = [];
  const error = new Error('adb shell cat gone: exited 1', { cause: new Error('No such file or directory') });

  vi.spyOn(performance, 'now').mockReturnValue(500);
  stderrLog((line) => lines.push(line)).warn('phone shell', { command: 'cat gone', ms: 4 }, error);

  expect(lines).toStrictEqual([
    "+0.500s warn phone shell { command: 'cat gone', ms: 4 } adb shell cat gone: exited 1: No such file or directory\n",
  ]);
});
