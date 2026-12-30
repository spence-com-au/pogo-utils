/** The words this public repository must not hold, and where it holds one, which `pnpm lint:words` fails on. */

import { execFileSync } from 'node:child_process';
import { hash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Each barred word as the start of its hash, since spelling one out here would put it in the repository. No more than
 * the start, because a whole hash is matched by one word alone, which trying every short word soon finds, where this
 * much of one is matched by many. Few enough of the repository's own words are among those for the check to be of use:
 * it holds some 35,000, and a word has one chance in 16 million of matching a given entry.
 *
 * To bar another, add what this prints, and leave the word itself out of the commit message and the pull request:
 *
 * ```sh
 * printf %s "$WORD" | tr A-Z a-z | sha256sum | cut -c1-6
 * ```
 */
const BARRED: ReadonlySet<string> = new Set(['897176', '2014e6']);

/** What `BARRED` holds for `word`, the same however it is capitalised. */
export const hashOf = (word: string) => hash('sha256', word.toLowerCase()).slice(0, 6);

/**
 * Each line of the repository at `cwd` that holds a barred word, as `path:line`. It names the line and not the word,
 * since CI's log is as public as the repository.
 *
 * `git grep` lists the text files, leaving out the ignored and the binary, with those not yet added among them so that
 * a word is found before it is committed. An escaped line break ends a word, or the `n` of a `\n` would join the word
 * after it.
 */
export function barredLines(cwd: string, barred = BARRED): string[] {
  const listed = execFileSync('git', ['grep', '--untracked', '-Ilz', '-e', ''], { cwd, encoding: 'utf8' });
  const holdsOne = (line: string) =>
    line
      .replace(/\\[nrt]/g, ' ')
      .match(/[a-z0-9]+/gi)
      ?.some((word) => barred.has(hashOf(word)));

  return listed
    .split('\0')
    .filter(Boolean)
    .flatMap((path) =>
      readFileSync(join(cwd, path), 'utf8')
        .split('\n')
        .flatMap((line, at) => (holdsOne(line) ? [`${path}:${at + 1}`] : [])),
    );
}
