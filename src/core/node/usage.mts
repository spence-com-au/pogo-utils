/**
 * The synopsis a command prints for `help`, read out of its own header comment so the two cannot drift apart.
 */

import { readFileSync } from 'node:fs';

/**
 * The block from `Usage` to the end of the header comment of the module at `url`, with each line's ` * ` dropped. Pass
 * the command's own `import.meta.url`. Empty rather than `undefined` where the header no longer matches.
 */
export function usageOf(url: string): string {
  return (
    readFileSync(new URL(url), 'utf8')
      .match(/Usage[^]*?(?=\n \*\/)/)?.[0]
      .replace(/^ \* ?/gm, '') ?? ''
  );
}
