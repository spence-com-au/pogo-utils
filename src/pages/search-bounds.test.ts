/**
 * When a range pill opened to two ends shuts again, as the focus leaves it, and what the reader types, steps and picks
 * in its boxes makes of the search.
 */

import { h, render } from 'preact';
import { useState } from 'preact/hooks';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { AGAIN } from '../press.js';
import { RANGES_BY_ID, type Range } from '../search/terms.js';
import { arranged, type Group, type Leaf, type Node } from '../search/tree.js';
import { drawn, fill, send } from '../testing/drawn.js';
import { treeOf } from '../testing/search.js';
import { useSpanBounds } from './search-bounds.js';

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

/** The pill of a search for one range, its two ends with the dash between them, and the search as it is edited. */
function pillOf(query: string) {
  let search = '';

  const Pill = () => {
    const [tree, setTree] = useState<Node>(() => treeOf(query));
    const { renderBounds } = useSpanBounds();
    const { id, from, to } = (tree as Group).parts[0] as Extract<Leaf, { kind: 'range' }>;

    search = arranged(tree);

    return renderBounds(
      (change) => setTree((was) => change(was as Group)),
      [0],
      RANGES_BY_ID.get(id) as Range,
      from,
      to,
    );
  };

  const root = drawn(h(Pill, null));
  const span = () => root.getElementsByTagName('span')[0] as Element;
  const first = { focus() {} };

  return {
    first,
    parts: () => [...span().childNodes] as [Element, Element, Element],
    search: () => search,

    /** The focus moved into the second end, or out of the pill. */
    move: (type: string, relatedTarget: object | null) =>
      send(span(), {
        type,
        target: { closest: () => first },
        relatedTarget,
        currentTarget: { firstElementChild: first, contains: () => false },
      }),

    isOpen() {
      render(h(Pill, null), root);

      return span().getAttribute('class') === 'bounds';
    },
  };
}

/** The pill of one buddy level, opened to two ends by Tab from its first, and whether it still is. */
function opened() {
  const { first, move, isOpen } = pillOf('buddy5');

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

test('anything but a digit typed or pasted in a box is dropped, and the caret stays where it was', () => {
  const { parts, search } = pillOf('cp500-');

  // `1,` pasted in front of the 500.
  const box = {
    value: '1,500',
    selectionStart: 2,
    setSelectionRange(start: number) {
      this.selectionStart = start;
    },
  };

  send(parts()[0], { type: 'input', currentTarget: box });
  expect(box).toMatchObject({ value: '1500', selectionStart: 1 });
  expect(search()).toBe('cp1500-');
});

test('the up and down arrow keys step the number in a box, and stop at the ends of its range', () => {
  const { parts, search } = pillOf('maxmove2-');

  /** What the box shows once `key` is pressed in it. */
  const step = (key: string) => {
    send(parts()[0], { type: 'keydown', key, preventDefault() {} });

    return parts()[0].getAttribute('value');
  };

  // A Max Attack is from level 1 to 3.
  expect(['ArrowUp', 'ArrowUp'].map(step)).toEqual(['3', '3']);
  expect(search()).toBe('maxmove3-');
  expect(['ArrowDown', 'ArrowDown', 'ArrowDown'].map(step)).toEqual(['2', '1', '1']);
  expect(search()).toBe('maxmove1-');
});

test('a named level picked at one end moves the other only where it is past it, or where the pill shows one', () => {
  /** The search once a level is picked at the first end or, `last`, the second. */
  const picked = (query: string, level: string, last = false) => {
    const { parts, search } = pillOf(query);

    send(parts()[last ? 2 : 0], { type: 'change', currentTarget: { value: level } });

    return search();
  };

  expect([picked('buddy2-4', '3'), picked('buddy2-4', '5')]).toEqual(['buddy3-4', 'buddy5']);
  expect([picked('buddy2-4', '3', true), picked('buddy2-4', '1', true)]).toEqual(['buddy2-3', 'buddy1']);
  expect(picked('buddy4', '2')).toBe('buddy2');
});

test('the dash of a pill that shows one number opens its second end, to type another in', () => {
  const { parts, search, move, isOpen } = pillOf('year2020');
  const preventDefault = vi.fn();
  const second = { focus: () => move('focusin', null) };

  expect(isOpen()).toBe(false);
  send(parts()[1], { type: 'mousedown', preventDefault, currentTarget: { nextElementSibling: second } });
  expect(isOpen()).toBe(true);

  // Left to the browser, the press would take the focus back out.
  expect(preventDefault).toHaveBeenCalled();

  fill(parts()[2], '2022');
  expect(search()).toBe('year2020-2022');
});
