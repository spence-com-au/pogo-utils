/**
 * The two event lists as the scripts that rewrite them read and write them: `scripts/vend-feed.mts` writes both and
 * `scripts/prune-events.mts` writes `data/events.json`. An `.mts` beside `event-feed.ts` because this reaches `node:fs`
 * and Prettier, and the browser loads `event-feed.ts`.
 */

import { jsonFor } from './core/node/vended-file.mts';
import type { StampedEvent } from './event-feed.ts';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

/** The list at `path`, or none where there is no file yet. */
export const readEvents = (path: string): StampedEvent[] =>
  existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : [];

/**
 * `list` as the text of `path`, from the indented form so each entry keeps a line per field. What Prettier changes of
 * that is a short `renamedFrom`, which it puts on one line where `JSON.stringify` would give each ID a line of its own.
 */
export const eventsFor = (path: string, list: readonly StampedEvent[]): Promise<string> => jsonFor(path, list, 2);

/** Writes `list` to `path`, as `eventsFor` has it. */
export async function writeEvents(path: string, list: readonly StampedEvent[]) {
  writeFileSync(path, await eventsFor(path, list));
}
