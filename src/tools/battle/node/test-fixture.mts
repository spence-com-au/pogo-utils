/**
 * A committed battle capture, decoded. Kept apart from `test-fixtures.mts`, which decodes every icon and loads the game
 * master as it is imported, so a test that needs only a capture neither pays for that nor reruns under `--changed`
 * whenever `party.mts` or `typing.mts` changes.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../../../core/png.mts';

/** `fixtures/<name>.png`, decoded. */
export const fixture = (name: string) =>
  decodePng(readFileSync(fileURLToPath(new URL(`../fixtures/${name}.png`, import.meta.url))));
