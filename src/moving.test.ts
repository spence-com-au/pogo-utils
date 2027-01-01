/**
 * Where a card dragged by its grip lands, from where the cards stood as the drag began: beside the card the pointer is
 * over or nearest, or in a column in the place of the nearest, and nowhere while that is its own. A column slides apart
 * to make room for it. And the order of a list once one of its items has moved, and when a drag scrolls the list.
 */

import { expect, test } from 'vitest';

import { movedTo, scrollFor, slideFor, spotAt, type Place } from './moving.js';

/**
 * Two rows of cards with 8 pixels between them: Apex and Nundo above, and Tradeable below, wider than Apex and
 * narrower than the two together.
 */
const PLACES: Place[] = [
  { key: 'apex', left: 0, right: 100, top: 0, bottom: 40 },
  { key: 'nundo', left: 108, right: 200, top: 0, bottom: 40 },
  { key: 'tradeable', left: 0, right: 150, top: 48, bottom: 88 },
];

test('a press let go where it began lands nowhere, though another card is nearer the grip than its own middle', () => {
  expect(spotAt(PLACES, 'tradeable', 6, 52)).toBeNull();
  expect(spotAt(PLACES, 'apex', 6, 20)).toBeNull();
});

test('a card lands before or after the one the pointer is over, by the side of its middle the pointer is on', () => {
  expect(spotAt(PLACES, 'apex', 120, 20)).toEqual({ key: 'nundo', after: false });
  expect(spotAt(PLACES, 'apex', 190, 20)).toEqual({ key: 'nundo', after: true });
  expect(spotAt(PLACES, 'nundo', 140, 60)).toEqual({ key: 'tradeable', after: true });
});

test('a pointer between the cards or off them lands beside the nearest', () => {
  // Past the end of the second row, nearer Tradeable than Nundo above it.
  expect(spotAt(PLACES, 'apex', 170, 80)).toEqual({ key: 'tradeable', after: true });

  // Far above the panel, over Apex's left half.
  expect(spotAt(PLACES, 'nundo', 20, -500)).toEqual({ key: 'apex', after: false });
});

/** The same three a card to a row, as on a phone, where each is only as wide as its text. */
const COLUMN: Place[] = [
  { key: 'apex', left: 0, right: 100, top: 0, bottom: 40 },
  { key: 'nundo', left: 0, right: 92, top: 48, bottom: 88 },
  { key: 'tradeable', left: 0, right: 150, top: 96, bottom: 136 },
];

test('in a column a card takes the place of the one whose middle is nearer the pointer than its own', () => {
  // Apex's middle is 20 down and Nundo's 68, so Apex stays put until the pointer is past 44.
  expect(spotAt(COLUMN, 'apex', 6, 40)).toBeNull();
  expect(spotAt(COLUMN, 'apex', 6, 50)).toEqual({ key: 'nundo', after: true });
  expect(spotAt(COLUMN, 'apex', 6, 200)).toEqual({ key: 'tradeable', after: true });

  // Upwards it goes before the card it takes the place of, however far across the pointer is.
  expect(spotAt(COLUMN, 'tradeable', 6, 60)).toEqual({ key: 'nundo', after: false });
  expect(spotAt(COLUMN, 'tradeable', 300, -500)).toEqual({ key: 'apex', after: false });
});

test('in a column a pointer over its own card lands nowhere, though the middle of a shorter one is nearer', () => {
  // Legacy moves is 80 tall under Apex's 40, so the top of its grip, 2 into it, is 38 from its own middle and only 30
  // from Apex's. Out of it, in the gap above, Apex's is the nearer middle.
  const places: Place[] = [
    { key: 'apex', left: 0, right: 100, top: 0, bottom: 40 },
    { key: 'legacymoves', left: 0, right: 150, top: 48, bottom: 128 },
  ];

  expect(spotAt(places, 'legacymoves', 6, 50)).toBeNull();
  expect(spotAt(places, 'legacymoves', 6, 46)).toEqual({ key: 'apex', after: false });
});

test('the rest of a column slide by the lifted card and the gap after it, and the rest of rows stay put', () => {
  expect(slideFor(COLUMN, 'tradeable')).toBe(48);
  expect(slideFor(PLACES, 'tradeable')).toBe(0);
  expect(slideFor(COLUMN.slice(0, 1), 'apex')).toBe(0);
});

test('there is nowhere to land among no cards', () => {
  expect(spotAt([], 'apex', 0, 0)).toBeNull();
});

/** `abcd` with `key` moved beside `target`. */
const beside = (key: string, target: string, after: boolean) =>
  movedTo(['a', 'b', 'c', 'd'], (one) => one, key, { key: target, after }).join('');

test('an item moves just before another or just after it, and the rest keep their order', () => {
  expect(beside('a', 'c', false)).toBe('bacd');
  expect(beside('d', 'a', true)).toBe('adbc');

  // To the end, past the last, and to the start, before the first.
  expect(beside('a', 'd', true)).toBe('bcda');
  expect(beside('d', 'a', false)).toBe('dabc');
});

test('an item moved beside itself or beside one not there, or that is not there, leaves the order as it is', () => {
  expect(beside('b', 'b', true)).toBe('abcd');
  expect(beside('b', 'z', true)).toBe('abcd');
  expect(beside('z', 'b', true)).toBe('abcd');
});

test('a card held at the top or the foot of the view scrolls a list that goes on past it', () => {
  const view = { top: 100, bottom: 900 };
  const long = { top: -500, bottom: 2000 };

  expect(scrollFor(500, 500, view, long)).toBe(0);
  expect(scrollFor(890, 500, view, long)).toBe(1);
  expect(scrollFor(110, 500, view, long)).toBe(-1);

  // Off the view altogether, as a mouse can go.
  expect(scrollFor(1200, 500, view, long)).toBe(1);

  // An end of the list in view has nowhere further to land.
  expect(scrollFor(890, 500, view, { top: -500, bottom: 700 })).toBe(0);
  expect(scrollFor(110, 500, view, { top: 300, bottom: 2000 })).toBe(0);
});

test('a card lifted at an edge scrolls nothing until it is dragged further that way', () => {
  const view = { top: 0, bottom: 900 };
  const long = { top: -500, bottom: 2000 };

  expect(scrollFor(880, 880, view, long)).toBe(0);
  expect(scrollFor(870, 880, view, long)).toBe(0);
  expect(scrollFor(885, 880, view, long)).toBe(1);
  expect(scrollFor(20, 20, view, long)).toBe(0);
  expect(scrollFor(10, 20, view, long)).toBe(-1);
});
