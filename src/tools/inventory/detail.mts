/**
 * What a walk tells a detail screen by from the lines OCR read off it. Nothing reads the screen's fields any more — the
 * scan reads them off the export — so all that is asked of it is whether it is one.
 */

import { ocr, type Line } from '../../core/ocr.mts';
import { crop, type Image } from '../../core/png.mts';

/** `97 / 97 HP` or `HP 97/97`. */
const HP = /(?:hp\s*)?(\d{1,4})\s*\/\s*(\d{1,4})(?:\s*hp)?/i;

/** Whether a screen is a detail screen, by the HP line the map and storage do not draw. */
export const isDetail = (lines: readonly Line[]) => lines.some((l) => /hp/i.test(l.text) && HP.test(l.text));

/** How far down a screen `readLines` reads it a second time inverted, as a fraction of its height. */
export const SKY = 1 / 5;

/** Everything OCR read off an image: the whole of it, then the top fifth again inverted, where the CP is white. */
export async function readLines(image: Image): Promise<Line[]> {
  const top = Math.round(image.height * SKY);
  const [all, sky] = await Promise.all([ocr(image), ocr(crop(image, 0, 0, image.width, top, true))]);

  return [...all, ...sky].sort((a, b) => a.top - b.top || a.left - b.left);
}

/**
 * The small `CP` beside the number as OCR reads it, often with a stray letter after it (`cPe518`), as `GP`, or as `ce`,
 * so each half of the label is a pair of letters rather than one.
 *
 * A number may carry one space, as the WebAssembly Tesseract reads `cP48 7`, and a `/`, which the CLI reads the large
 * font's thin 7 as: `cp/56` for a 756.
 */
export const CP_LABEL = /\b[cg][pe]\s?[a-z]?\s?([\d/]{2,5}(?: \d{1,3})?)(?![\w/])/;
