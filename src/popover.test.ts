/**
 * What closes a modal dialog: a click that begins and ends on its backdrop. The handlers are called with the places a
 * browser gives, a click that ends on something else than it began on being the dialog's own.
 */

import { expect, test, vi } from 'vitest';

import { closeOnBackdrop } from './popover.js';

const close = vi.fn();
const dialog = { getBoundingClientRect: () => ({ left: 100, right: 300, top: 100, bottom: 300 }), close };
const child = {};
const OUTSIDE = [50, 200] as const;
const INSIDE = [200, 200] as const;

/** An event at `[x, y]` that landed on `target`, as the dialog hears it. */
const at = ([clientX, clientY]: readonly [number, number], target: object) =>
  ({ target, currentTarget: dialog, clientX, clientY }) as never;

test.each([
  ['a click on the backdrop closes it', at(OUTSIDE, dialog), at(OUTSIDE, dialog), 1],
  ['selecting text past the edge leaves it open', at(INSIDE, child), at(OUTSIDE, dialog), 0],
  ['a press on the backdrop let go inside leaves it open', at(OUTSIDE, dialog), at(INSIDE, dialog), 0],
  ['a click between its parts, or on its padding, leaves it open', at(INSIDE, dialog), at(INSIDE, dialog), 0],
  ['a key pressing a button in it, which clicks nowhere, leaves it open', at(OUTSIDE, dialog), at([0, 0], child), 0],
])('%s', (_name, down, click, closed) => {
  close.mockClear();
  closeOnBackdrop.onPointerDown(down);
  closeOnBackdrop.onClick(click);

  expect(close).toHaveBeenCalledTimes(closed);
});
