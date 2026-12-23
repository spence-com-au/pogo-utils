/**
 * The ink a type badge writes its name in, which has to read on the type's own colour: the game's palette runs from
 * Dragon's deep blue to Electric's pale yellow, and white on the light half of it is under 2:1.
 */

import { expect, test } from 'vitest';

import { contrast } from '../testing/contrast.mts';
import { inkOn, TYPE_PAINT } from './types.js';

test('every type writes its name in an ink that reads at 4.5:1 on its colour', () => {
  for (const [type, { colour }] of Object.entries(TYPE_PAINT)) {
    const ink = inkOn(type);

    expect(contrast(ink, colour), type).toBeGreaterThanOrEqual(4.5);
  }

  // The two ends of the palette, so a rule answering one ink for every type cannot pass.
  expect(inkOn('Electric')).toBe('#000000');
  expect(inkOn('Dragon')).toBe('#ffffff');
});
