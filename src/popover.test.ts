/**
 * What closes an open menu, and what closes a modal dialog: a click that begins and ends on its backdrop. The menu is
 * what `useDismiss` asks of its root, on bare `EventTarget`s for a document and a window. The dialog's handlers are
 * called with what a browser gives them: a click that begins on one thing and ends on another lands on the dialog.
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { awaitNewPress, closeOnBackdrop, useDismiss } from './popover.js';

vi.mock('preact/hooks', () => ({ useEffect: (effect: () => void) => effect() }));

afterEach(() => {
  vi.unstubAllGlobals();
});

const button = { focus: () => Object.assign(document, { activeElement: button }) };
const inPanel = {};
const elsewhere = { contains: () => false };
const around = { contains: () => true };
const body = {};

/** A page with the dialog `over` in front of a menu, what an event is `on`, and what an element does as it hears it. */
interface Page {
  over: object | null;
  on?: object;
  heard?: () => void;
}

/** Puts the address at a history entry, one the page `opened` over itself or not. */
function enter(hash: string, opened = false) {
  vi.stubGlobal('location', { hash });
  vi.stubGlobal('history', { state: opened ? { opened } : null });
}

/** Goes to an entry by Back or Forward. */
function go(hash: string, opened = false) {
  enter(hash, opened);
  window.dispatchEvent(new Event('hashchange'));
}

beforeEach(() => enter('#/search'));

/** Opens a menu holding `button` and `inPanel`, the focus on `focused` and the dialog `page.over` in front of it. */
function open(focused: object, page: Page, close = vi.fn()) {
  const menu = { contains: (node: object) => node === button || node === inPanel, querySelector: () => button };
  const querySelector = () => page.over;

  // An event passes the document on its way down to an element and again on its way back up.
  const down = new EventTarget();
  const up = new EventTarget();

  const addEventListener = (type: string, listener: () => void, options?: { capture: boolean }) =>
    (options?.capture ? down : up).addEventListener(type, listener);

  const dispatchEvent = (event: Event) => {
    Object.defineProperty(event, 'target', { value: page.on ?? elsewhere });
    down.dispatchEvent(event);
    page.heard?.();
    up.dispatchEvent(event);
  };

  vi.stubGlobal('Node', Object);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', { body, activeElement: focused, querySelector, addEventListener, dispatchEvent });
  useDismiss(true, close, { current: menu as never });

  return { closed: () => close.mock.calls.length > 0, focused: () => document.activeElement as object };
}

const press = (key: string) => document.dispatchEvent(Object.assign(new Event('keydown'), { key }));

/** Presses Escape with the focus on `focused` and a menu open, the dialog `over` in front of it. */
function escape(focused: object, { over = null as object | null, close = vi.fn() } = {}) {
  const menu = open(focused, { over }, close);

  press('Escape');

  return { closed: menu.closed(), focused: menu.focused() };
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

test.each([
  ['Escape', () => press('Escape')],
  ['a press on ✕', () => document.dispatchEvent(new Event('pointerdown'))],
])('a menu opened behind a dialog is still open once %s has closed the dialog', (_name, shut) => {
  const page: Page = { over: {} };
  const menu = open(elsewhere, page);

  shut();
  page.over = null;
  document.dispatchEvent(new Event('focusin'));
  expect(menu.closed()).toBe(false);

  // With the dialog gone, tabbing on from the page closes the menu again.
  press('Tab');
  document.dispatchEvent(new Event('focusin'));
  expect(menu.closed()).toBe(true);
});

test.each(['Escape', 'Enter'])('a dialog that closes itself on %s leaves the menu behind it open', (key) => {
  const page: Page = {
    over: {},
    heard() {
      page.over = null;
    },
  };

  const menu = open(elsewhere, page);

  press(key);
  document.dispatchEvent(new Event('focusin'));
  expect(menu.closed()).toBe(false);
});

test.each(['pointerdown', 'focusin'])('a `%s` outside a menu with no dialog open closes it', (type) => {
  const menu = open(inPanel, { over: null });

  document.dispatchEvent(new Event(type));
  expect(menu.closed()).toBe(true);
});

test('words pressed in a menu leave it open, though the focus goes to what is around it, where a press closes it', () => {
  const menu = open(body, { over: null, on: around });

  document.dispatchEvent(new Event('focusin'));
  expect(menu.closed()).toBe(false);

  document.dispatchEvent(new Event('pointerdown'));
  expect(menu.closed()).toBe(true);
});

test.each([
  ['another page', '#/events'],
  ['an earlier search', '#/search?q=shiny'],
])('going back to %s closes a menu, and the focus in it goes to the button', (_name, hash) => {
  const menu = open(inPanel, { over: null });

  go(hash);
  expect(menu.closed()).toBe(true);
  expect(menu.focused()).toBe(button);
});

test('going back from a species leaves the menu behind it open, and going back again closes it', () => {
  enter('#/pokedex?n=6', true);

  const menu = open(elsewhere, { over: {} });

  go('#/pokedex');
  expect(menu.closed()).toBe(false);

  go('#/events');
  expect(menu.closed()).toBe(true);
});

const dialog = {
  getBoundingClientRect: () => ({ left: 100, right: 300, top: 100, bottom: 300 }),
  dispatchEvent: vi.fn<(event: Event) => boolean>(() => true),
  close: vi.fn(),
};
const child = {};
const OUTSIDE = [50, 200] as const;
const INSIDE = [200, 200] as const;

/** An event at `[x, y]` that landed on `target`, as the dialog hears it, the `detail`th press of a run of them. */
const at = ([clientX, clientY]: readonly [number, number], target: object, detail = 1) => ({
  target,
  currentTarget: dialog,
  clientX,
  clientY,
  detail,
  preventDefault: vi.fn(),
  stopPropagation: vi.fn(),
});

/** A click that begins at `down` and ends at `up`, and whether what is under it in the dialog hears of it. */
function clickAt(down: ReturnType<typeof at>, up = down) {
  closeOnBackdrop.onPointerDown(down as never);
  closeOnBackdrop.onClickCapture(up as never);

  if (up.stopPropagation.mock.calls.length > 0) {
    return false;
  }

  closeOnBackdrop.onClick(up as never);

  return true;
}

const showDialog = () => closeOnBackdrop.onBeforeToggle({ newState: 'open' } as never);

beforeEach(() => {
  dialog.close.mockClear();
});

test.each([
  ['a click on the backdrop closes it', at(OUTSIDE, dialog), at(OUTSIDE, dialog), 1],
  ['selecting text past the edge leaves it open', at(INSIDE, child), at(OUTSIDE, dialog), 0],
  ['a press on the backdrop let go inside leaves it open', at(OUTSIDE, dialog), at(INSIDE, dialog), 0],
  ['a click between its parts, or on its padding, leaves it open', at(INSIDE, dialog), at(INSIDE, dialog), 0],
  ['a key pressing a button in it, which clicks nowhere, leaves it open', at(OUTSIDE, dialog), at([0, 0], child, 0), 0],
])('a dialog: %s', (_name, down, up, closed) => {
  showDialog();
  clickAt(down, up);

  expect(dialog.close).toHaveBeenCalledTimes(closed);
});

test('a dialog that refuses to close, as one may on Escape, stays open at a click on the backdrop', () => {
  dialog.dispatchEvent.mockReturnValueOnce(false);
  showDialog();
  clickAt(at(OUTSIDE, dialog));

  expect(dialog.dispatchEvent).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'cancel', cancelable: true }));
  expect(dialog.close).not.toHaveBeenCalled();

  // The second press of a double click is no answer to what it stayed open to say.
  clickAt(at(OUTSIDE, dialog, 2));
  expect(dialog.close).not.toHaveBeenCalled();

  clickAt(at(OUTSIDE, dialog));
  expect(dialog.close).toHaveBeenCalledOnce();
});

test('the second press of the double click that opened a dialog does nothing in it, on its backdrop or on a button', () => {
  showDialog();
  expect(clickAt(at(OUTSIDE, dialog, 2))).toBe(false);
  expect(clickAt(at(INSIDE, child, 2))).toBe(false);
  expect(dialog.close).not.toHaveBeenCalled();

  // A press of its own counts, and so does each after it, as on an arrow pressed fast.
  expect(clickAt(at(INSIDE, child))).toBe(true);
  expect(clickAt(at(INSIDE, child, 2))).toBe(true);

  // Opened again, it starts over, as it does after a press that puts something else under the pointer.
  for (const startOver of [showDialog, awaitNewPress]) {
    startOver();
    expect(clickAt(at(INSIDE, child, 2))).toBe(false);
    expect(clickAt(at(INSIDE, child))).toBe(true);
  }
});
