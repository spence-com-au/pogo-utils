import { expect, test } from 'vitest';

import { updateSeconds } from './test-seconds.mts';

test('keeps an entry a run lands near', () => {
  expect(updateSeconds({ 'a.test.mts': 100 }, { 'a.test.mts': 120 })).toEqual({ 'a.test.mts': 100 });
  expect(updateSeconds({ 'a.test.mts': 4 }, { 'a.test.mts': 5.9 })).toEqual({ 'a.test.mts': 4 });
});

test('moves an entry halfway towards a run that strays from it', () => {
  expect(updateSeconds({ 'a.test.mts': 100 }, { 'a.test.mts': 140 })).toEqual({ 'a.test.mts': 120 });
  expect(updateSeconds({ 'a.test.mts': 100 }, { 'a.test.mts': 60 })).toEqual({ 'a.test.mts': 80 });
});

test('adds a file that has grown slow, and drops one that has got quick', () => {
  expect(updateSeconds({}, { 'a.test.mts': 22.4, 'b.test.mts': 2.4 })).toEqual({ 'a.test.mts': 22 });
  expect(updateSeconds({ 'a.test.mts': 4 }, { 'a.test.mts': 0.3 })).toEqual({});
});

test('drops a file the run did not report', () => {
  expect(updateSeconds({ 'a.test.mts': 50, 'b.test.mts': 40 }, { 'a.test.mts': 50 })).toEqual({ 'a.test.mts': 50 });
});

test('lists the slowest first', () => {
  const seconds = updateSeconds({}, { 'a.test.mts': 10, 'b.test.mts': 30, 'c.test.mts': 10 });

  expect(Object.keys(seconds)).toEqual(['b.test.mts', 'a.test.mts', 'c.test.mts']);
});
