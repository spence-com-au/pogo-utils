/**
 * What Escape does to an open menu, and what closes a modal dialog: a click that begins and ends on its backdrop. The
 * menu is what `useDismiss` asks of its root, on a bare `EventTarget` for a document. The dialog's handlers are called
 * with what a browser gives them: a click that begins on one thing and ends on another lands on the dialog.
 */

import { afterEach, expect, test, vi } from 'vitest';

import { closeOnBackdrop, useDismiss } from './popover.js';

vi.mock('preact/hooks', () => ({ useEffect: (effect: () => void) => effect() }));

afterEach(() => {
  vi.unstubAllGlobals();
});

const button = { focus: () => Object.assign(document, { activeElement: button }) };
const inPanel = {};
const elsewhere = {};
const body = {};

/** Presses Escape with the focus on `focused` and a menu open, holding `button`, `inPanel` and the dialog `over` it. */
function escape(focused: object, { over = null as object | null, close = vi.fn() } = {}) {
  const menu = {
    contains: (node: object) => node === button || node === inPanel,
    querySelector: (selector: string) => ({ 'dialog[open]': over, '[aria-expanded]': button })[selector],
  };

  vi.stubGlobal('document', Object.assign(new EventTarget(), { body, activeElement: focused }));
  useDismiss(true, close, { current: menu as never });
  document.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));

  return { closed: close.mock.calls.length === 1, focused: document.activeElement as object };
}

test.each([
  ['in the panel goes to the button', inPanel, button],
  ['on the page, a control pressed in the panel having gone, goes to the button', body, button],
  ['outside the menu stays there', elsewhere, elsewhere],
])('Escape closes a menu, and the focus %s', (_name, before, after) => {
  const { closed, focused } = escape(before);

  expect(closed).toBe(true);
  expect(focused).toBe(after);
});

test('a menu that sends the focus elsewhere as it closes is left to', () => {
  const close = vi.fn(() => Object.assign(document, { activeElement: elsewhere }));

  expect(escape(inPanel, { close }).focused).toBe(elsewhere);
});

test('Escape in a dialog over a menu leaves the menu open and the focus where it is', () => {
  const { closed, focused } = escape(inPanel, { over: {} });

  expect(closed).toBe(false);
  expect(focused).toBe(inPanel);
});

const dialog = { getBoundingClientRect: () => ({ left: 100, right: 300, top: 100, bottom: 300 }), close: vi.fn() };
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
])('a dialog: %s', (_name, down, click, closed) => {
  dialog.close.mockClear();
  closeOnBackdrop.onPointerDown(down);
  closeOnBackdrop.onClick(click);

  expect(dialog.close).toHaveBeenCalledTimes(closed);
});
