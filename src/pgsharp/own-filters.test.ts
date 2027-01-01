/**
 * What the reader's switches and filters do between the press and the backup: what is kept, under which name, and what
 * a load trusts of storage anything can write to.
 */

import { beforeEach, expect, test } from 'vitest';

import {
  CHOICE_KEYS,
  deleteFilter,
  describe,
  loadChoices,
  restoreFilters,
  saveFilter,
  searchOf,
  toggleBuiltIn,
} from './own-filters.js';
import { emptyState, fromFragment } from '../pokedex/state.js';
import { installFakeStorage, type FakeStorage } from '../testing/storage.js';

let storage: FakeStorage;

beforeEach(() => {
  storage = installFakeStorage();
});

const KANTO = { name: 'Kanto giants', search: 'm=xxl&g=1' };
const JOHTO = { name: 'Johto', search: 'g=2' };

const names = () => loadChoices().own.map(({ name }) => name);

test('a new browser has every built-in filter on and none of its own', () => {
  expect(loadChoices()).toEqual({ off: new Set(), own: [] });
});

test('a built-in filter switched off stays off until it is switched on again', () => {
  expect(toggleBuiltIn('xxs')).toBe(true);
  expect(loadChoices().off).toEqual(new Set(['xxs']));

  toggleBuiltIn('xxs');
  expect(loadChoices().off).toEqual(new Set());
});

test('saving under a name already taken replaces that filter where it stands, however the name is written', () => {
  saveFilter(KANTO);
  saveFilter(JOHTO);
  saveFilter({ name: ' kanto GIANTS ', search: 'm=xxs&g=1' });

  expect(loadChoices().own).toEqual([{ name: ' kanto GIANTS ', search: 'm=xxs&g=1' }, JOHTO]);
});

test('renaming keeps a filter in its place, and takes the place of another already called that', () => {
  saveFilter(KANTO);
  saveFilter(JOHTO);
  saveFilter({ ...KANTO, name: 'Giants' }, KANTO.name);
  expect(names()).toEqual(['Giants', 'Johto']);

  saveFilter({ ...KANTO, name: 'JOHTO' }, 'Giants');
  expect(loadChoices().own).toEqual([{ ...KANTO, name: 'JOHTO' }]);

  // The one in the way ahead of the one renamed, which moves what `was` stands at.
  saveFilter(KANTO);
  saveFilter({ ...KANTO, name: 'Johto' }, KANTO.name);
  expect(loadChoices().own).toEqual([{ ...KANTO, name: 'Johto' }]);
});

test('deleting takes one filter away and leaves the rest, and restoring puts it back in its place', () => {
  saveFilter(KANTO);
  saveFilter(JOHTO);

  const { own } = loadChoices();

  deleteFilter(KANTO.name);
  expect(loadChoices().own).toEqual([JOHTO]);

  restoreFilters(own);
  expect(loadChoices().own).toEqual([KANTO, JOHTO]);
});

test('a refused write is answered as one, and changes nothing', () => {
  saveFilter(KANTO);
  storage.refusesWrites = true;

  expect([saveFilter(JOHTO), deleteFilter(KANTO.name), toggleBuiltIn('xxl')]).toEqual([false, false, false]);
  expect(loadChoices()).toEqual({ off: new Set(), own: [KANTO] });
});

test('what storage holds that is not a hunt or a filter is dropped', () => {
  const [off, own] = CHOICE_KEYS as [string, string];

  storage.setItem(off, JSON.stringify(['xxl', 'pokemon', 7, null]));
  storage.setItem(own, JSON.stringify([KANTO, null, 'Kanto', { name: 'No search' }, { ...JOHTO, off: 'yes' }]));

  expect(loadChoices()).toEqual({ off: new Set(['xxl']), own: [KANTO] });
});

test('a filter keeps the mode and the search, and not what was open over them', () => {
  const state = fromFragment('m=xxl&q=pika&g=1&a=in&f=regional.hunt-shiny&n=25');

  expect(searchOf(state)).toBe('m=xxl&q=pika&g=1&a=in&f=regional.hunt-shiny');
  expect(searchOf({ ...state, open: null, pgsharp: true })).toBe(searchOf(state));
});

test('a filter is offered under what its search says', () => {
  const said = (fragment: string) => describe(fromFragment(fragment));

  expect(said('m=xxl&g=1')).toBe('XXL · Kanto');
  expect(said('m=lucky')).toBe('Lucky');
  expect(said('g=8')).toBe('Galar & Hisui');
  expect(said('m=shiny&q=+pika+&a=in&f=hunt-xxl.wild')).toBe(
    'Shiny · pika · In Pokémon GO · Spawns in the wild · Missing XXL',
  );
  expect(describe(emptyState())).toBe('');
});
