/**
 * Where `keepFocus` puts the focus as the button that has it goes away, on a stand-in for a page: its items, listed in
 * the page's order. A greyed button does nothing when pressed.
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { greyed, keepFocus } from './focus.js';

/** An item on the page, being the button itself or, with `button`, holding one. */
class Item {
  hidden = false;
  readonly button: Item | null;

  constructor(button: Item | null = null) {
    this.button = button;
  }

  contains(node: unknown) {
    return node === this || (node !== null && node === this.button);
  }

  checkVisibility() {
    return !this.hidden;
  }

  querySelector() {
    return this.button;
  }

  matches(selector: string) {
    return selector === ':focus-visible' && ringed && document.activeElement === (this as unknown);
  }

  focus() {
    Object.assign(document, { activeElement: this });
  }
}

const body = new Item();

/** The items on the page, in its order, and whether the one with the focus shows it. */
let page: Item[];
let ringed: boolean;
let keys: EventTarget;

beforeEach(() => {
  vi.useFakeTimers();
  ringed = true;
  keys = new EventTarget();
  vi.stubGlobal('addEventListener', keys.addEventListener.bind(keys));
  vi.stubGlobal('removeEventListener', keys.removeEventListener.bind(keys));
  vi.stubGlobal('document', { body, activeElement: body, querySelectorAll: () => page });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Presses `button` with the page's items being `before`, which leaves `after`, and answers what has the focus then. */
function press(button: Item, before: Item[], after: Item[], within?: string) {
  page = before;
  button.focus();
  keepFocus('.item', within);
  page = after;

  if (!after.some((item) => item.contains(button))) {
    Object.assign(document, { activeElement: body });
  }

  vi.runAllTimers();

  return document.activeElement as unknown;
}

const [toggle, first, second, third] = [new Item(), new Item(), new Item(), new Item()] as const;

test.each([
  ['the next button of a list', first, [toggle, second, third], second],
  ['the one before it where it was the last', third, [toggle, first, second], second],
  ['the button ahead of the list once that is empty', first, [toggle], toggle],
])('the focus goes to %s', (_name, pressed, after, focused) => {
  expect(press(pressed, [toggle, first, second, third], after)).toBe(focused);
});

test('it goes to a button in the item that is left, or to an item that holds none', () => {
  const [mark, link] = [new Item(), new Item()];
  const card = new Item(mark);

  expect(press(mark, [toggle, card], [toggle, new Item(link)], '.link')).toBe(link);
  expect(press(link, [toggle, new Item(link)], [toggle], '.link')).toBe(toggle);
});

test('it goes from a button that is hidden, and skips an item that is', () => {
  const gone = new Item();
  const folded = Object.assign(new Item(), { hidden: true });

  page = [toggle, gone, folded, third];
  gone.focus();
  keepFocus('.item');
  gone.hidden = true;
  vi.runAllTimers();

  expect(document.activeElement).toBe(third);
});

test('it stays where it is on a button still there, and where the reader has gone since', () => {
  expect(press(first, [first, second], [first, second])).toBe(first);

  page = [first, second];
  first.focus();
  keepFocus('.item');
  page = [second];
  toggle.focus();
  vi.runAllTimers();

  expect(document.activeElement).toBe(toggle);
});

test('a press with a mouse or a finger leaves it on the page', () => {
  ringed = false;

  expect(press(first, [first, second], [second])).toBe(body);
});

test('Enter held down does not press what the focus goes to until it is let go', () => {
  const key = (type: string, repeat: boolean) => {
    const event = Object.assign(new Event(type, { cancelable: true }), { key: 'Enter', repeat });

    keys.dispatchEvent(event);

    return event.defaultPrevented;
  };

  press(first, [first, second], [second]);

  expect(key('keydown', true)).toBe(true);
  key('keyup', false);
  expect(key('keydown', false)).toBe(false);
  expect(key('keydown', true)).toBe(false);
});

test('a greyed button says so and does nothing, and any other is pressed', () => {
  const pressed = vi.fn();

  expect(greyed(true, pressed)).toEqual({ 'aria-disabled': true, 'onClick': undefined });
  greyed(false, pressed).onClick?.();
  expect(pressed).toHaveBeenCalledOnce();
});
