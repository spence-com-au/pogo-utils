import { expect, test } from 'vitest';

import { fieldsOf } from './protobuf.mts';

const read = (...bytes: number[]) => [...fieldsOf(Uint8Array.from(bytes))].map(([number, value]) => [number, ...value]);

test('each string or message comes with its number, in order, and every other kind of value is stepped over', () => {
  const uint = [0x08, 0xac, 0x02];
  const fixed64 = [0x11, 1, 2, 3, 4, 5, 6, 7, 8];
  const fixed32 = [0x1d, 1, 2, 3, 4];

  expect(read(...uint, 0x22, 2, 7, 8, ...fixed64, 0x2a, 0, ...fixed32, 0x22, 1, 9)).toEqual([[4, 7, 8], [5], [4, 9]]);
  expect(read()).toEqual([]);

  // -1 as an `int64`, the longest a number is written, and field 2047, whose tag takes two bytes.
  expect(read(0x08, ...Array<number>(9).fill(0xff), 0x01, 0xfa, 0x7f, 1, 9)).toEqual([[2047, 9]]);
});

test('a length of more than a byte is read whole', () => {
  const long = Array<number>(300).fill(1);

  expect(read(0x0a, 0xac, 0x02, ...long)).toEqual([[1, ...long]]);
});

test.each([
  ['a string shorter than its length', [0x0a, 3, 1, 2]],
  ['a length longer than any message', [0x0a, ...Array<number>(9).fill(0xff), 0x01]],
  ['a tag with no value', [0x0a]],
  ['a number that stops partway', [0x08, 0x80]],
  ['a number that never ends', [0x08, ...Array<number>(20).fill(0xff)]],
  ['a fixed value cut short', [0x11, 1, 2]],
  ['a value written in no known way', [0x0f, 1]],
])('%s throws rather than answers half a message', (_, bytes) => {
  expect(() => read(...bytes)).toThrow(RangeError);
});
