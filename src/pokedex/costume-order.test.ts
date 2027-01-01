/**
 * The reader's order for a form's costumes: where one it does not have goes, and what is read back of what was kept.
 */

import { beforeEach, expect, test } from 'vitest';

import { COSTUME_ORDER_KEY, inReadersOrder, loadCostumeOrder, storeCostumeOrder } from './costume-order.js';
import { installFakeStorage, type FakeStorage } from '../testing/storage.js';

let storage: FakeStorage;

beforeEach(() => {
  storage = installFakeStorage();
});

test('the costumes are as worked out until the reader has an order, and then in that', () => {
  expect(inReadersOrder(['a', 'b', 'c'], [])).toEqual(['a', 'b', 'c']);
  expect(inReadersOrder(['a', 'b', 'c'], ['c', 'a', 'b'])).toEqual(['c', 'a', 'b']);
});

test('a costume registered since goes after every one ahead of it, at the end of its own kind', () => {
  const order = ['b', 'a', 'form/y', 'form/x'];

  expect(inReadersOrder(['a', 'b', 'c', 'form/x', 'form/y'], order)).toEqual(['b', 'a', 'c', 'form/y', 'form/x']);
  expect(inReadersOrder(['a', 'b', 'form/x', 'form/y', 'form/z'], order)).toEqual([...order, 'form/z']);

  // Worked out to be ahead of them all.
  expect(inReadersOrder(['new', 'a', 'b', 'form/x', 'form/y'], order)).toEqual(['new', ...order]);
});

test('a costume the export no longer has keeps its place', () => {
  expect(inReadersOrder(['a', 'c'], ['c', 'b', 'a'])).toEqual(['c', 'b', 'a']);
});

test('each form has an order of its own, which an empty one takes off', () => {
  expect(storeCostumeOrder('25', ['b', 'a'])).toBe(true);
  expect(storeCostumeOrder('710/LARGE_SIZE', ['d', 'c'])).toBe(true);
  expect(loadCostumeOrder('25')).toEqual(['b', 'a']);

  storeCostumeOrder('25', []);
  expect(loadCostumeOrder('25')).toEqual([]);
  expect(loadCostumeOrder('710/LARGE_SIZE')).toEqual(['d', 'c']);
  expect(loadCostumeOrder('1')).toEqual([]);

  storage.refusesWrites = true;
  expect(storeCostumeOrder('25', ['b', 'a'])).toBe(false);
});

test.each(['null', '[["a"]', '"a"', '{"25":"a"}', '{"25":[1]}'])('%s in storage is no order', (stored) => {
  storage.setItem(COSTUME_ORDER_KEY, stored);
  expect(loadCostumeOrder('25')).toEqual([]);
});
