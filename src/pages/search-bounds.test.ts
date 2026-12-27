/** When a span pill opened to two ends shuts again, as the focus leaves it. */

import { h, render } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { RANGES_BY_ID, type Range } from '../search/terms.js';
import { drawn, send } from '../testing/drawn.js';
import { useSpanBounds } from './search-bounds.js';
import { AGAIN } from './search-typeahead.js';

/** The page under the pill, every part of which is a button by the box that a taller or shorter one moves. */
class Page extends EventTarget {
  hasFocus = () => true;
  closest = () => this;
}

let page: Page;

beforeEach(() => {
  page = new Page();
  vi.stubGlobal('document', page);
  vi.stubGlobal('Element', Page);
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});

/** The pill of one buddy level, opened to two ends by Tab from its first, and whether it still is. */
function opened() {
  const Pill = () => useSpanBounds().renderBounds(() => {}, [0], RANGES_BY_ID.get('buddylevel') as Range, 5, 5);
  const root = drawn(h(Pill, null));
  const span = () => root.getElementsByTagName('span')[0] as Element;
  const first = {};

  const move = (type: string, relatedTarget: object | null) =>
    send(span(), {
      type,
      target: { closest: () => first },
      relatedTarget,
      currentTarget: { firstElementChild: first, contains: () => false },
    });

  const isOpen = () => {
    render(h(Pill, null), root);

    return span().getAttribute('class') === 'bounds';
  };

  expect(isOpen()).toBe(false);
  move('focusin', first);
  expect(isOpen()).toBe(true);

  return { isOpen, leave: () => move('focusout', null) };
}

const point = (type: string, buttons: number) => page.dispatchEvent(Object.assign(new Event(type), { buttons }));

test('a pill opened to two ends keeps both until the press that left it has clicked, and any second one', () => {
  const { isOpen, leave } = opened();

  point('pointerdown', 1);
  leave();
  vi.advanceTimersByTime(700);
  expect(isOpen()).toBe(true);

  point('pointerup', 0);
  vi.advanceTimersByTime(AGAIN - 50);
  expect(isOpen()).toBe(true);
  vi.advanceTimersByTime(100);
  expect(isOpen()).toBe(false);
});

test('a pill opened to two ends shuts at once as the keyboard leaves it', () => {
  const { isOpen, leave } = opened();

  leave();
  vi.advanceTimersByTime(1);
  expect(isOpen()).toBe(false);
});
