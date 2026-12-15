/**
 * What PGSharp's nearby feed is told to look for. `filters.ts`'s default export lands straight in the PGSharp backup's
 * `personal.sections.pokemon`, and `entries.test.ts` cross-checks each hunt against the filter named for it — so a
 * drift in this list moves both a feed filter PGSharp will carry and a test here that expects it.
 *
 * The species lists fail the same way round — a feed filter naming a species the wild never turns up is a feed filter
 * that will never alert, indistinguishable from one simply waiting. So these weigh every feed filter rather than
 * sampling.
 */

import { expect, test } from 'vitest';

import FILTERS from './filters.js';
import SHINY_POKEMON from '../filters/shiny.js';
import type Pokemon from '../pokemon/pokemon.js';

/**
 * One feed filter by the name PGSharp shows it under. It throws rather than narrowing: a feed filter gone is a
 * precondition.
 */
function feed(name: string) {
  const found = FILTERS.find((filter) => filter.name === name);

  if (!found) {
    throw new Error(`\`filters.js\` writes no filter named ${name}`);
  }

  return found;
}

/**
 * Every entry of one feed filter keyed by the dex number PGSharp stores it as, which is the only key the PGSharp backup
 * carries.
 */
const byDex = (pokemons: readonly Pokemon[]) => new Map(pokemons.map((pokemon) => [Number(pokemon), pokemon]));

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
  // filters set it true, and had it been declared only there it would have appended itself past `size` in half the
  // file. Which shiny feed filters are written moves with the hunt list, so this reads them by name rather than
  // counting them.
  expect(Object.keys(hundred).indexOf('onlyShiny')).toBe(16);
  expect(feed('Shiny Hunting').onlyShiny).toBe(true);
  expect(
    FILTERS.filter((filter) => filter.onlyShiny !== filter.name.includes('Shiny Hunting')).map((filter) => filter.name),
  ).toEqual([]);
});

test('each filter carries the values that tell it from the others, which is what a feed filter alerts on', () => {
  // The key order above would survive a swapped `size`, which would build a backup whose XXL feed filter alerts on
  // XXS. A filter whose hunt list has shrunk to nothing is left out of the file, so this reads what is written by name.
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
  ).toEqual(
    Object.fromEntries(
      Object.entries(distinguishing).filter(([name]) => FILTERS.some((filter) => filter.name === name)),
    ),
  );
});

test('no filter names something the nearby feed could never show, and none of them is empty', () => {
  // The nearby feed reports wild spawns, so a species not in the game or one the wild never turns up is a line PGSharp
  // cannot alert on. Weighed over every entry of every filter, since one such species is one quiet row rather than a
  // failure.
  const impossible = FILTERS.flatMap((filter) =>
    filter.pokemons.filter((pokemon) => !pokemon.released || !pokemon.spawns).map((pokemon) => String(pokemon)),
  );

  expect(impossible).toEqual([]);

  // A feed filter whose every species was dropped is the worst of them: a feed filter watching for nothing, written
  // into a PGSharp backup that loads cleanly and alerts never. `filters.js` leaves such a filter out rather than
  // writing it, so this holds however far the hunt lists shrink — and there is no count here that would not move with
  // them.
  expect(FILTERS.filter((filter) => filter.pokemons.length === 0).map((filter) => filter.name)).toEqual([]);
});

test('a dex number is named once however many of its forms a list asks for', () => {
  // A form is a Pokemon of its own carrying its species' dex number, and that number is all PGSharp stores. Unown is
  // the extreme: the shiny list names its letters one by one and every one of them is 201, so a list written for a
  // reader is a list with one number repeated for the device.
  const unown = [...SHINY_POKEMON].filter((pokemon) => Number(pokemon) === 201);

  expect(unown.length).toBeGreaterThan(1);
  expect(feed('Shiny Hunting').pokemons.filter((pokemon) => Number(pokemon) === 201)).toHaveLength(1);

  // And no filter repeats any number, which is the whole of what the collapse is for.
  const repeated = FILTERS.flatMap((filter) =>
    filter.pokemons.length === byDex(filter.pokemons).size ? [] : [filter.name],
  );

  expect(repeated).toEqual([]);
});
