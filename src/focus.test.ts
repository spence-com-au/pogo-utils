/** A greyed button does nothing when pressed. */

import { expect, test, vi } from 'vitest';

import { greyed } from './focus.js';

test('a greyed button says so and does nothing, and any other is pressed', () => {
  const pressed = vi.fn();

  expect(greyed(true, pressed)).toEqual({ 'aria-disabled': true, 'onClick': undefined });
  greyed(false, pressed).onClick?.();
  expect(pressed).toHaveBeenCalledOnce();
});
