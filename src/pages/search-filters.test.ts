/**
 * Where a filter dragged by its grip lands in the Filters panel, from where the cards stood as the drag began: beside
 * the card the pointer is over or nearest, and nowhere while that is its own.
 */

import { expect, test } from 'vitest';

import { spotAt, type Place } from './search-filters.js';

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

test('there is nowhere to land among no cards', () => {
  expect(spotAt([], 'apex', 0, 0)).toBeNull();
});
