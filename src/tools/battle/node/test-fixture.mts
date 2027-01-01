/**
 * A committed battle capture, decoded. Kept apart from `test-fixtures.mts`, which decodes every icon and loads the game
 * master as it is imported, so a test that needs only a capture neither pays for that nor reruns under `--changed`
 * whenever `silhouettes.mts` or `typing.mts` changes.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodePng, type Image } from '../../../core/png.mts';

/** `fixtures/<name>.png`, decoded. */
export const fixture = (name: string) =>
  decodePng(readFileSync(fileURLToPath(new URL(`../fixtures/${name}.png`, import.meta.url))));

/**
 * `image` with what a battle pins to the top, down to the button to flee, drawn `rows` of 360 lower, as a Pixel 8 Pro
 * drew it by 8 on 2026-12-30 and a Pixel 11 Pro XL by 21 on 2026-12-31.
 */
export function lowered(image: Image, rows: number): Image {
  const line = image.width * 4;
  const data = image.data.slice();

  data.copyWithin(Math.round((rows / 360) * image.width) * line, 0, Math.round(0.4 * image.width) * line);

  return { ...image, data };
}
