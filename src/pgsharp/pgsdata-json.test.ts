import { expect, test } from 'vitest';

import { JavaSer, type JavaValue } from '../java-serialization.js';
import { CONTROL_RESETS } from './controls.js';
import { datToJson, jsonToDat } from './pgsdata-json.js';
import { buildBackup } from './pgsdata.js';

const { box, dumps, loads } = JavaSer;

test('a backup the site builds comes back byte for byte', () => {
  const { bytes } = buildBackup(
    {
      points: [{ name: '🇦🇺 Melbourne Zoo', lat: -37.7841, lng: 144.9512 }],
      routes: [{ name: '🇧🇷 São Paulo', points: [[-23.55, -46.63, 65536]] }],
      hidden: 0,
    },
    new Set(Object.keys(CONTROL_RESETS)),
  );

  expect(jsonToDat(datToJson(bytes))).toEqual(bytes);
});

test('each Java value has its own spelling, in the order the map holds them', () => {
  const root = new Map<JavaValue, JavaValue>([
    ['z', null],
    ['text', '[{"tz":"Australia\\/Melbourne"}]'],
    ['float', box('F', 0.1)],
    ['int', box('I', 5)],
    ['long', box('J', 2n ** 53n + 1n)],
    ['bool', box('Z', true)],
    ['a', new Map([['__proto__', 'a key like any other']])],
  ]);

  expect(datToJson(dumps(root))).toBe(`{
  "z": null,
  "text": "[{\\"tz\\":\\"Australia\\\\/Melbourne\\"}]",
  "float": 0.1,
  "int": {
    "I": 5
  },
  "long": {
    "J": "9007199254740993"
  },
  "bool": true,
  "a": {
    "__proto__": "a key like any other"
  }
}
`);
});

// Zero, the first integer past which a float skips some, both ends of the range and one that needs all nine digits.
test.each([0, 2 ** 24, 2 ** -149, (2 - 2 ** -23) * 2 ** 127, 8589973504])('the Float %d comes back as itself', (n) => {
  const bytes = dumps(box('F', n));

  expect(jsonToDat(datToJson(bytes))).toEqual(bytes);
});

test('values are shared as `valueOf` shares them, so back-references come back as they were', () => {
  const shared = [box('Z', true), box('I', 127), box('J', -128n)];
  const apart = () => [box('I', 128), box('J', -129n), box('F', 1)];
  const values = [...shared, ...apart(), ...shared, ...apart()];
  const bytes = dumps(new Map(values.map((value, index) => [`k${index}`, value])));

  expect(jsonToDat(datToJson(bytes))).toEqual(bytes);
});

test.each<[string, JavaValue, RegExp]>([
  ['a key that is not a string', new Map([[null, 'x']]), /not a string/],
  ['a key an object would reorder', new Map([['7', 'x']]), /"7" in its place/],
  ['a map that would read back as an Integer', new Map([['I', box('F', 5)]]), /read back as a number/],
  ['NaN', box('F', NaN), /the Float NaN/],
  ['negative zero', box('F', -0), /the Float -0/],
])('to JSON, refuses %s', (_, value, message) => {
  expect(() => datToJson(dumps(value))).toThrow(message);
});

test.each([
  ['[1]', /JSON array/],
  ['{"7": "x"}', /"7" in its place/],
  ['{"I": 1.5}', /not an Integer or a Long/],
  ['{"I": 2147483648}', /not an Integer or a Long/],
  ['{"J": 5}', /not an Integer or a Long/],
  ['{"J": "9223372036854775808"}', /not an Integer or a Long/],
  ['1e39', /does not fit a Float/],
])('from JSON, refuses %s', (json, message) => {
  expect(() => jsonToDat(json)).toThrow(message);
});

test('a Long reaches both ends of its range', () => {
  expect(loads(jsonToDat('{"J": "9223372036854775807"}'))).toEqual(box('J', 2n ** 63n - 1n));
  expect(loads(jsonToDat('{"J": "-9223372036854775808"}'))).toEqual(box('J', -(2n ** 63n)));
});
