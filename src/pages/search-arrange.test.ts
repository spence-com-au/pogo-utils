/**
 * The Group button and the sort in the card that holds the search on Search: that a press beside an open list goes no
 * further than shutting it, where the list is, which fields each heading of the Group list is over, and what a grip and
 * a second press on a sort's ✕ do.
 */

import { Element as XmlElement } from '@xmldom/xmldom';
import { h, render, type ComponentChild } from 'preact';
import { useState } from 'preact/hooks';
import { afterEach, expect, test, vi } from 'vitest';

import { GROUP_FIELDS, type SortKey } from '../search/view.js';
import { drawn, press, send } from '../testing/drawn.js';
import { crossesOf, pressCross, windowHeld } from '../testing/presses.js';
import { keys } from '../testing/search.js';
import { Grouping, Sorting } from './search-arrange.js';

// What else shuts a list listens to more of a page than `drawn` has.
vi.mock('../popover.js', async (original) => ({
  ...(await original<typeof import('../popover.js')>()),
  useDismiss() {},
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

/** `controls` in a card at the top of a window 390 wide and 600 high, in a row that starts 20 in and 100 down. */
function inCard(controls: ComponentChild) {
  const page = new EventTarget();

  // 60 in and 10 down the row, and 30 high.
  const button = { left: 80, bottom: 140 };

  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('innerHeight', 600);
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
  Object.assign(XmlElement.prototype, {
    getBoundingClientRect: () => button,
    offsetParent: { getBoundingClientRect: () => ({ left: 20, top: 100 }) },
  });

  return { root: drawn(controls), button, page };
}

test.each([
  ['Group', () => h(Grouping, { view: { group: [], sort: [] }, onGroup() {} })],
  ['+', () => h(Sorting, { sort: [], orders: () => true, onSort() {} })],
])('the list %s opens has a layer behind it, which a press shuts it on', (name, controls) => {
  const { root } = inCard(controls());
  const list = root.getElementsByTagName('fieldset')[0] as Element;
  const behind = () => list.previousSibling as Element;
  const opens = [...root.getElementsByTagName('button')].find(({ textContent }) => textContent === name) as Element;

  expect(list.hasAttribute('hidden')).toBe(true);
  expect(behind()).toBe(opens);

  press(opens);
  expect(list.hasAttribute('hidden')).toBe(false);
  expect(behind().getAttribute('class')).toBe('menu-behind');

  press(behind());
  expect(list.hasAttribute('hidden')).toBe(true);
  expect(behind()).toBe(opens);
});

test('a list hangs under its button, with what is left of the window, and stays there unless the width changes', () => {
  const group = () => h(Grouping, { view: { group: [], sort: [] }, onGroup() {} });
  const { root, button, page } = inCard(group());
  const list = root.getElementsByTagName('fieldset')[0] as Element;
  const place: Record<string, string> = {};

  Object.assign(list, { style: { setProperty: (name: string, value: string) => void (place[name] = value) } });
  press(root.getElementsByTagName('button')[0] as Element);
  expect(place).toEqual({ '--left': '60px', '--top': '40px', '--room': '460px' });

  // What is ticked can move the button to the next line.
  Object.assign(button, { left: 20, bottom: 180 });
  render(group(), root);
  page.dispatchEvent(new Event('resize'));
  render(group(), root);
  expect(place).toMatchObject({ '--left': '60px', '--top': '40px' });

  vi.stubGlobal('innerWidth', 844);
  page.dispatchEvent(new Event('resize'));
  render(group(), root);
  expect(place).toEqual({ '--left': '0px', '--top': '80px', '--room': '420px' });
});

test('each heading of the Group list names the fields under it, and no field is out of its order', () => {
  const { root } = inCard(h(Grouping, { view: { group: [], sort: [] }, onGroup() {} }));
  const texts = (within: Element, tag: string) => [...within.getElementsByTagName(tag)].map((one) => one.textContent);
  const groups = [...root.getElementsByTagName('div')].filter((one) => one.getAttribute('role') === 'group');

  const headings = groups.map((one) => {
    const titled = one.firstChild as Element;

    expect(one.getAttribute('aria-labelledby')).toBe(titled.getAttribute('id'));

    return [titled.textContent, texts(one, 'label')];
  });

  expect(headings).toEqual([
    ['Pokémon', ['Family', 'Species', 'Form', 'Region', 'Costume']],
    ['Traits', ['Shiny', 'Gender', 'Size', 'Shadow or purified', 'Dynamax or Gigantamax', 'Lucky', 'Stars']],
    ['Caught', ['Year caught', 'Background', 'Country']],
  ]);

  // The list is the order a card reads its words in, as `Pikachu · Party Hat`.
  expect(texts(root, 'label')).toEqual(['(Nothing)', ...GROUP_FIELDS.map(({ label }) => label)]);
});

test('a sort key is moved by the arrow keys on its grip and runs as it did, and none goes after Recent', () => {
  // No card is one here, so the grip's focus, which the page puts back after a move, is not here to test.
  vi.stubGlobal('HTMLElement', EventTarget);

  let sort = keys('number,-cp,shiny,recent');

  const Sorted = () => {
    const [now, setSort] = useState<readonly SortKey[]>(sort);

    sort = [...now];

    return h(Sorting, { sort: now, orders: () => true, onSort: setSort });
  };

  const page = drawn(h(Sorted, null));
  const grips = () => [...page.getElementsByTagName('button')].filter((one) => one.getAttribute('class') === 'grip');
  const said = () => [...page.getElementsByTagName('p')].at(-1)?.textContent;

  /** Presses `key` on the grip of the sort key called `label`, answering whether the browser is left to scroll. */
  function step(label: string, key: string) {
    let left = true;

    send(grips().find((one) => one.getAttribute('aria-label') === `Move ${label}`) as Element, {
      type: 'keydown',
      key,
      preventDefault() {
        left = false;
      },
    });

    return left;
  }

  // Recent stays last, so it has no grip.
  expect(grips().map((one) => one.getAttribute('aria-label'))).toEqual(['Move Pokédex', 'Move CP', 'Move Shiny']);

  expect(step('CP', 'ArrowLeft')).toBe(false);
  expect(sort).toEqual(keys('-cp,number,shiny,recent'));
  expect(said()).toBe('CP moved to 1 of 4.');

  step('CP', 'End');
  expect(sort).toEqual(keys('number,shiny,-cp,recent'));
  expect(said()).toBe('CP moved to 3 of 4.');

  // There is nowhere further to go, before Recent or before the first.
  step('CP', 'ArrowRight');
  step('Pokédex', 'ArrowUp');
  expect(sort).toEqual(keys('number,shiny,-cp,recent'));

  // Any other key is the browser's.
  expect(step('CP', 'Tab')).toBe(true);
});

test.each(['recent', '-recent', 'cp', 'cp,recent'])('a sort of %s has nothing to move, so it has no grip', (sort) => {
  const page = drawn(h(Sorting, { sort: keys(sort), orders: () => true, onSort() {} }));

  expect([...page.getElementsByTagName('button')].map((one) => one.getAttribute('class'))).not.toContain('grip');
});

test('a ✕ on a sort pressed again in the same place takes out the next, and turns none round after the last', () => {
  const pressed = windowHeld();

  function Sorted() {
    const [sort, setSort] = useState<readonly SortKey[]>([
      { by: 'cp', reversed: false },
      { by: 'name', reversed: false },
      { by: 'hp', reversed: false },
    ]);

    return h(Sorting, { sort, orders: () => true, onSort: setSort });
  }

  const page = drawn(h(Sorted, null));
  const crosses = crossesOf(() => page);
  const orders = () => crosses().map((cross) => cross.getAttribute('aria-label'));

  expect(orders()).toEqual(['Remove CP', 'Remove Name', 'Remove HP']);
  pressCross(crosses()[1] as Element, 100, 200);
  expect(orders()).toEqual(['Remove CP', 'Remove HP']);
  expect(pressed(104, 210)).toBe(false);
  expect(orders()).toEqual(['Remove CP']);

  // The page's own press of that ✕ was made nowhere, so one in the window's corner is not taken for a second of it.
  expect(pressed(10, 10)).toBe(true);

  // Nothing has moved up into its place.
  expect(pressed(100, 200)).toBe(false);
  expect(orders()).toEqual(['Remove CP']);
});
