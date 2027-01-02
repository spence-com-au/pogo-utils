/**
 * What PGSharp's nearby feed is told to look for. What `feedItems` answers lands straight in the PGSharp backup's
 * `personal.sections.pokemon`, so a field out of place here is a string PGSharp did not write and a species missing is
 * one it never alerts on.
 */

import { expect, test } from 'vitest';

import { BUILT_IN_NAMES, feedFilters, feedItems, isWritten, watchedBy } from './filters.js';
import type { Choices, OwnFilter } from './own-filters.js';
import { ENTRIES, type HuntId } from '../pokedex/entries.js';
import type { Marks } from '../pokedex/marks.js';
import type { Types } from '../pokedex/types.js';
import { allMarked, marksOf } from '../testing/marks.js';

/** The feed filters a backup carries for these marks, with every built-in one on unless `choices` says otherwise. */
const itemsFor = (marks: Marks, choices: Partial<Choices> = {}, types: Types = {}) =>
  feedItems(feedFilters(marks, { off: new Set(), own: [], ...choices }, types));

/** What a backup carries for one filter of the reader's own, or undefined where it is left out. */
const ownItem = (search: string, marks = marksOf(), rest: Partial<OwnFilter> = {}) =>
  itemsFor(marks, { own: [{ name: 'Mine', search, ...rest }] }).find(({ name }) => name === 'Mine');

/** The feed filters for a reader who has marked nothing and saved nothing, which is all four built in. */
const FILTERS = itemsFor(marksOf());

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
  const names = { shiny: 'Shiny Hunting', perfect: '100%', xxl: 'XXL', xxs: 'XXS' } satisfies Record<HuntId, string>;

  for (const [hunt, name] of Object.entries(names)) {
    const filters = itemsFor(marksOf({ [hunt]: ['25'] }));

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
  expect(itemsFor(allMarked('xxl')).map(({ name }) => name)).toEqual(['Shiny Hunting', '100%', 'XXS']);
  expect(itemsFor(allMarked('shiny', 'perfect', 'xxl', 'xxs'))).toEqual([]);
});

test('a filter switched off is left out of the backup, and still listed with what it watches', () => {
  const off = new Set(['xxl'] as const);
  const own = [{ name: 'Mine', search: 'g=1', off: true }];

  expect(itemsFor(marksOf(), { off, own }).map(({ name }) => name)).toEqual(['Shiny Hunting', '100%', 'XXS']);

  const listed = feedFilters(marksOf(), { off, own }, {});

  expect(listed.map(({ name }) => name)).toEqual([...BUILT_IN_NAMES, 'Mine']);
  expect(listed.filter((filter) => !isWritten(filter)).map(({ name }) => name)).toEqual(['XXL', 'Mine']);
  expect(listed.every(({ watches }) => watches.length > 0)).toBe(true);
});

test('a filter saved from a hunt’s tab takes that built-in filter’s settings, for what its search leaves missing', () => {
  for (const [mode, name] of [
    ['shiny', 'Shiny Hunting'],
    ['perfect', '100%'],
    ['xxl', 'XXL'],
    ['xxs', 'XXS'],
  ] as const) {
    const { pokemons, ...settings } = feed(name);

    expect(ownItem(`m=${mode}&g=1`), mode).toEqual({
      ...settings,
      name: 'Mine',
      pokemons: pokemons.filter((dex) => dex <= 151),
    });
  }
});

test('a species drops out of a filter of the reader’s own once it is marked', () => {
  expect(ownItem('m=xxl&q=pikachu')?.pokemons).toEqual([25]);
  expect(ownItem('m=xxl&q=pikachu', marksOf({ xxs: ['25'] }))?.pokemons).toEqual([25]);

  // The one species its search finds, so with that marked there is nothing left to write it for.
  expect(ownItem('m=xxl&q=pikachu', marksOf({ xxl: ['25'] }))).toBeUndefined();
});

test('a filter saved from a list of the missing watches Meltan, though its entry leaves the tile out', () => {
  for (const search of ['m=xxl&f=hunt-xxl', 'g=7&f=hunt-xxl']) {
    expect(watchedBy(search, marksOf(), {}).watches, search).toContain(808);
    expect(watchedBy(search, marksOf({ xxl: ['808'] }), {}).watches, search).not.toContain(808);
  }
});

test('a filter saved from the Pokémon tab watches every match the wild turns up, marked or not', () => {
  const everything = allMarked('shiny', 'perfect', 'xxl', 'xxs');
  const kanto = ownItem('g=1', everything);

  expect(kanto?.pokemons).toEqual(ENTRIES.filter(({ dex, spawns }) => dex <= 151 && spawns).map(({ dex }) => dex));
  expect(kanto?.pokemons).not.toContain(150);

  // At any size and IVs, so it takes nothing any hunt looks for.
  expect([kanto?.onlyShiny, kanto?.size, kanto?.minIV, kanto?.notif, kanto?.distance]).toEqual([
    false,
    0,
    0,
    false,
    80,
  ]);

  // A toggle for what is missing still reads the marks.
  expect(ownItem('g=1&f=hunt-xxl', marksOf({ xxl: ['25'] }))?.pokemons).not.toContain(25);
});

test('a filter saved from a search for a type watches the species of that type', () => {
  const own = [{ name: 'Mine', search: 'm=xxl&q=water' }];
  const marks = marksOf({ xxl: ['8'] });

  expect(itemsFor(marks, { own }, { 7: [['Water']], 8: [['Water']], 25: [['Electric']] }).at(-1)?.pokemons).toEqual([
    7,
  ]);
});

test('every filter writes the same fields in the same order, the reader’s own among them', () => {
  const fields = Object.keys(FILTERS[0] as object);

  for (const search of ['g=1', 'm=shiny&g=1', 'm=perfect&g=1', 'm=xxl&g=1', 'm=xxs&g=1']) {
    expect(Object.keys(ownItem(search) as object), search).toEqual(fields);
  }
});
