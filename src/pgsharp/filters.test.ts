/**
 * What PGSharp's nearby feed is told to look for. What `feedFilters` answers lands straight in the PGSharp backup's
 * `personal.sections.pokemon`, so a field out of place here is a string PGSharp did not write and a species missing is
 * one it never alerts on.
 */

import { expect, test } from 'vitest';

import { feedFilters } from './filters.js';
import type { Marks } from '../pokedex/marks.js';
import { allMarked, marksOf } from '../testing/marks.js';

/** The feed filters for a reader who has marked nothing, which is all four. */
const FILTERS = feedFilters(marksOf());

/**
 * One feed filter by the name PGSharp shows it under. It throws rather than narrowing: a feed filter gone is a
 * precondition.
 */
function feed(name: string, filters = FILTERS) {
  const found = filters.find((filter) => filter.name === name);

  if (!found) {
    throw new Error(`\`filters.js\` writes no filter named ${name}`);
  }

  return found;
}

test('every filter writes the same fields in the same order, which is the order PGSharp wrote them in', () => {
  // One order for all of them, because each is re-emitted as a single JSON string and `JSON.stringify` follows
  // insertion order. A field appended rather than overridden would move nothing visible on the page and hand the device
  // a string it did not write — so this is the assertion the spreads in that module exist to satisfy.
  const fields = [
    'attrMode',
    'checkAll',
    'distance',
    'form',
    'gender',
    'level',
    'lvmax',
    'maxatk',
    'maxdef',
    'maxIV',
    'maxsta',
    'minatk',
    'mindef',
    'minIV',
    'minsta',
    'notif',
    'onlyShiny',
    'priority',
    'size',
    'name',
    'pokemons',
  ];

  expect(FILTERS.map((filter) => Object.keys(filter))).toEqual(FILTERS.map(() => fields));
});

test("an override sets a field's value without moving it, which is why the base declares all of them", () => {
  const hundred = feed('100%');

  // `100%` overrides four of the base's fields, and each has to stay where the base put it. Reading the index off the
  // object rather than off the list above is what makes this about position rather than about the literal.
  expect(Object.keys(hundred).indexOf('distance')).toBe(2);
  expect([hundred.distance, hundred.minIV, hundred.notif, hundred.priority]).toEqual([10, 100, true, 0]);

  // `onlyShiny` is the field that proves the rule, declared false in the base for no reason but this: the shiny feed
  // filter sets it true, and had it been declared only there it would have appended itself past `size`.
  expect(Object.keys(hundred).indexOf('onlyShiny')).toBe(16);
  expect(feed('Shiny Hunting').onlyShiny).toBe(true);
});

test('each filter carries the values that tell it from the others, which is what a feed filter alerts on', () => {
  // The key order above would survive a swapped `size`, which would build a backup whose XXL feed filter alerts on XXS.
  const distinguishing = {
    'Shiny Hunting': { distance: 80, notif: false, onlyShiny: true, priority: 1, size: 0 },
    '100%': { distance: 10, notif: true, onlyShiny: false, priority: 0, size: 0 },
    'XXL': { distance: 80, notif: false, onlyShiny: false, priority: 1, size: 5 },
    'XXS': { distance: 80, notif: false, onlyShiny: false, priority: 1, size: 1 },
  };

  expect(
    Object.fromEntries(
      FILTERS.map(({ name, distance, notif, onlyShiny, priority, size }) => [
        name,
        { distance, notif, onlyShiny, priority, size },
      ]),
    ),
  ).toEqual(distinguishing);
});

test('each filter watches for what its own hunt is missing', () => {
  // A species marked in one hunt and not the others, which is what a filter handed another hunt's marks would show.
  const names = { shiny: 'Shiny Hunting', perfect: '100%', xxl: 'XXL', xxs: 'XXS' } satisfies Record<
    keyof Marks,
    string
  >;

  for (const [hunt, name] of Object.entries(names)) {
    const filters = feedFilters(marksOf({ [hunt]: ['25'] }));

    expect(
      filters.filter(({ pokemons }) => !pokemons.includes(25)).map((filter) => filter.name),
      hunt,
    ).toEqual([name]);
  }
});

test('no filter names something the nearby feed could never show, or names a species twice', () => {
  // Mewtwo is only ever a raid and Unown is 28 forms of the one number PGSharp stores.
  for (const { name, pokemons } of FILTERS) {
    expect(pokemons, name).not.toContain(150);
    expect(
      pokemons.filter((dex) => dex === 201),
      name,
    ).toEqual([201]);
    expect(new Set(pokemons).size, name).toBe(pokemons.length);
  }
});

test('a filter with nothing left to watch is left out rather than written empty', () => {
  // It would load cleanly and alert never, which on the device reads as a feed filter still waiting.
  expect(feedFilters(allMarked('xxl')).map(({ name }) => name)).toEqual(['Shiny Hunting', '100%', 'XXS']);
  expect(feedFilters(allMarked('shiny', 'perfect', 'xxl', 'xxs'))).toEqual([]);
});
