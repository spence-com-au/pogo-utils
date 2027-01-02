/**
 * The two event lists as the scripts that rewrite them read and write them: `scripts/vend-feed.mts` writes both and
 * `scripts/prune-events.mts` writes `data/events.json`. An `.mts` beside `event-feed.ts` because this reaches `node:fs`
 * and Prettier, and the browser loads `event-feed.ts`.
 */

import type { StampedEvent } from './event-feed.ts';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import prettier from 'prettier';

/** The list at `path`, or none where there is no file yet. */
export const readEvents = (path: string): StampedEvent[] =>
  existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : [];

/**
 * `list` as the text of `path`, through Prettier, because `prettier --check .` reads both files like any other, `data/`
 * being no part of `.prettierignore`. Formatted here rather than left to a formatter run so that a workflow commits
 * what it generated, and from the indented form so each entry keeps a line per field, as Prettier keeps an object it
 * finds already broken: what it changes is a short `renamedFrom`, which it puts on one line where `JSON.stringify`
 * would give each ID a line of its own.
 */
export async function eventsFor(path: string, list: readonly StampedEvent[]): Promise<string> {
  const options = await prettier.resolveConfig(path);

  return prettier.format(JSON.stringify(list, null, 2), { ...options, filepath: path });
}

/** Writes `list` to `path`, as `eventsFor` has it. */
export async function writeEvents(path: string, list: readonly StampedEvent[]) {
  writeFileSync(path, await eventsFor(path, list));
}
