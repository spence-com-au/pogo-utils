/** The flags of a script that does one thing and has no commands to read. */

import { said } from '../../errors.ts';
import { usageOf } from './usage.mts';
import { parseArgs } from 'node:util';

/**
 * Which of `flags`, none of them taking a value, the script at `url` was given, for a script that takes nothing else:
 * anything more is refused, the reason under the script's usage, and `--help` prints the usage and ends it. Called
 * ahead of all the script does, so that a `--dry-run` it does not have changes nothing.
 */
export function flagsOf(url: string, flags: readonly string[] = []): ReadonlySet<string> {
  const usage = usageOf(url);
  const options = Object.fromEntries([...flags, 'help'].map((flag) => [flag, { type: 'boolean' as const }]));
  let given: ReadonlySet<string>;

  try {
    given = new Set(Object.keys(parseArgs({ options }).values));
  } catch (error) {
    console.error(`${usage}\n\n${said(error)}`);
    process.exit(1);
  }

  if (given.has('help')) {
    console.log(usage);
    process.exit(0);
  }

  return given;
}
