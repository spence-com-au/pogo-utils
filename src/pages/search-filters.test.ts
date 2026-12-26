/**
 * Where a filter dragged by its grip lands in the Filters panel, from where the cards stood as the drag began: beside
 * the card the pointer is over or nearest, or in a column in the place of the nearest, and nowhere while that is its
 * own. A column slides apart to make room for it. And which filter the panel marks as the one in the box, and what the
 * dialog that saves one says of a name already taken.
 */

import { h } from 'preact';
import { expect, test } from 'vitest';

import { allFilters, type OwnFilter } from '../search/filters.js';
import { BUILT_IN_FILTERS } from '../search/terms.js';
import { emptyTree } from '../search/tree.js';
import { drawn, fill } from '../testing/drawn.js';
import { treeOf } from '../testing/search.js';
import { inUse, SavingDialog, slideFor, spotAt, type Filters, type Place } from './search-filters.js';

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

/** Two that search for the same and lay it out differently, one that only lays the finds out, and one in brackets. */
const OWN: OwnFilter[] = [
  { label: 'Shiny gifts', fragment: 'q=A1_Tshiny' },
  { label: 'Shiny by CP', fragment: 'q=A1_Tshiny&o=cp' },
  { label: 'By species', fragment: 'g=species' },
  { label: 'Lucky trades', fragment: 'q=A1_A1_Tlucky' },
];

/** The keys of the filters in use with `query` in the box, `own` being the reader's filters. */
const using = (query: string, pressed: string | null = null, own = OWN) =>
  inUse(query === '' ? emptyTree() : treeOf(query), allFilters(BUILT_IN_FILTERS, own), own, pressed);

test('the filter in use is the one whose search the box holds, until the search changes', () => {
  // A built-in goes in the box as its name, and one of the reader's as its search, tidied as the box tidies it.
  expect(using('filter(Nundo)', 'builtin:nundo')).toEqual(['builtin:nundo']);
  expect(using('filter(All Pokémon)', 'builtin:allpokemon')).toEqual(['builtin:allpokemon']);
  expect(using('lucky', 'own:luckytrades')).toEqual(['own:luckytrades']);
  expect(using('filter(By species)', 'own:byspecies')).toEqual(['own:byspecies']);

  expect(using('filter(Nundo) & shiny', 'builtin:nundo')).toEqual([]);
  expect(using('!lucky', 'own:luckytrades')).toEqual([]);
  expect(using('', 'own:byspecies')).toEqual([]);

  // However it got there, as by a link or typed over the one pressed.
  expect(using('lucky')).toEqual(['own:luckytrades']);
  expect(using('lucky', 'builtin:nundo')).toEqual(['own:luckytrades']);
});

test('of two filters with one search, the one pressed is the one in use, and both are where neither was', () => {
  expect(using('shiny', 'own:shinybycp')).toEqual(['own:shinybycp']);
  expect(using('shiny')).toEqual(['own:shinybycp', 'own:shinygifts']);
});

test('a built-in one of the reader’s filters shares a name with is in use where its own search is in the box', () => {
  const nundo: OwnFilter = { label: 'Nundo', fragment: 'q=A1_Tlucky' };

  expect(using('0attack & 0defense & 0hp', null, [nundo])).toEqual(['builtin:nundo']);
  expect(using('lucky', null, [nundo])).toEqual(['own:nundo']);
});

test('the saving dialog tells a screen reader that a name is taken, in a line it follows from the start', () => {
  const filters = { own: OWN, unsaved: false } as Filters;
  const dialog = drawn(h(SavingDialog, { dialogRef: { current: null }, filters, fragment: '', onSaved() {} }));
  const [name] = dialog.getElementsByTagName('input');
  const line = [...dialog.getElementsByTagName('p')].find((one) => one.getAttribute('role') === 'status');

  const said = (typed: string) => {
    fill(name as Element, typed);

    return line?.textContent;
  };

  expect(line?.textContent).toBe('');
  expect(line?.hasAttribute('hidden')).toBe(false);
  expect(said('Shiny gifts')).toBe('This replaces your filter with that name.');
  expect(said('Shiny gifts 2')).toBe('');
});
