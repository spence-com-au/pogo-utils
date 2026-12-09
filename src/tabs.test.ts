/**
 * Where the arrow keys take a row of tabs. The repository has no DOM environment, so the step is tested as the pure
 * function it is, and the focus the component moves by hand is left to the browser.
 */

import { expect, test } from 'vitest';

import { stepped, type Tab } from './tabs.js';

const tab = (id: string): Tab<string> => ({ id, label: id });

const TWO = [tab('a'), tab('b')];
const THREE = [tab('a'), tab('b'), tab('c')];

test('steps right and left, wrapping off either end', () => {
  expect(THREE.map(({ id }) => stepped(THREE, id, 'ArrowRight'))).toEqual(['b', 'c', 'a']);
  expect(THREE.map(({ id }) => stepped(THREE, id, 'ArrowLeft'))).toEqual(['c', 'a', 'b']);
});

test('moves off the focused tab with two panes, where one step either way is the same index', () => {
  // `at + 1` and `at - 1` agree here, so a step that counted from the wrong tab would select the one already focused.
  expect(stepped(TWO, 'a', 'ArrowRight')).toBe('b');
  expect(stepped(TWO, 'a', 'ArrowLeft')).toBe('b');
  expect(stepped(TWO, 'b', 'ArrowRight')).toBe('a');
  expect(stepped(TWO, 'b', 'ArrowLeft')).toBe('a');
});

test('leaves every other key alone, Home and End included', () => {
  for (const key of ['Home', 'End', 'ArrowUp', 'ArrowDown', 'Tab', 'Enter', ' ', 'a']) {
    expect(stepped(THREE, 'b', key)).toBeUndefined();
  }
});
