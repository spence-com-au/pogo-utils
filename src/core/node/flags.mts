/** The flags of a script that does one thing and has no commands to read, and how it reports a failure. */

import { said } from '../../errors.ts';
import { refuse, usageOf } from './usage.mts';
import { parseArgs } from 'node:util';

/**
 * Which of `flags`, none of them taking a value, the script at `url` was given, for a script that takes nothing else:
 * anything more is refused, the reason under the script's usage, and `--help` or `-h` prints the usage and ends it.
 * Called ahead of all the script does, so that a `--dry-run` it does not have changes nothing.
 */
export function flagsOf(url: string, flags: readonly string[] = []): ReadonlySet<string> {
  const usage = usageOf(url);
  const options = {
    ...Object.fromEntries(flags.map((flag) => [flag, { type: 'boolean' as const }])),
    help: { type: 'boolean' as const, short: 'h' },
  };
  let given: ReadonlySet<string>;

  try {
    given = new Set(Object.keys(parseArgs({ options }).values));
  } catch (error) {
    return refuse(usage, said(error));
  }

  if (given.has('help')) {
    console.log(usage);
    process.exit(0);
  }

  return given;
}

/**
 * Has whatever the script throws from here on end it with its message on stderr and exit code 1, rather than with
 * Node's report of an uncaught error. For a script that does its work at the top level, with no function to put a `try`
 * around.
 */
export function reportFailure(): void {
  process.on('uncaughtException', (error) => {
    console.error(said(error));
    process.exit(1);
  });
}
