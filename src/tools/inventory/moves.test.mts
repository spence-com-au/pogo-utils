/**
 * The stardust to power up read off the screen the scan scrolled down to for the moves: Necrozma's fusion panel pushes
 * `POWER UP` below the plain screen as well, which leaves `shadowOf` nothing to go on, so the scan reads its stardust
 * off the scrolled screen. Even the one that stopped above the moves shows the row, an ordinary 2,500 at level 20.
 */

import { readFileSync } from 'node:fs';
import { afterAll, expect, test } from 'vitest';
import { powerUpOn } from './detail.mts';
import { decodePng } from '../../core/png.mts';
import { useTestEngine } from '../../core/node/test-engine.mts';

afterAll(useTestEngine());

test("Necrozma's stardust to power up is read off the screen scrolled down for the moves", async () => {
  const image = decodePng(readFileSync(new URL('fixtures/moves/necrozma-cut-off.png', import.meta.url)));

  expect(await powerUpOn(image)).toBe(2500);
});
