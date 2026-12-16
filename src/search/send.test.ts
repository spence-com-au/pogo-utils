import { expect, test } from 'vitest';

import { outgoing, same } from './send.js';
import { toFragment, emptyState } from './query.js';
import { read } from './parse.js';
import { BUILT_IN_FILTERS } from './terms.js';
import { ownKey, type OwnFilter } from './filters.js';

const own = (label: string, typed: string, hidden?: true): OwnFilter => {
  const { tree } = read(typed);

  if (tree === null) {
    throw new Error(`${typed} reads as nothing`);
  }

  return { label, fragment: toFragment({ ...emptyState(), tree }), ...(hidden && { hidden }) };
};

test('every shown filter is sent as Copy writes it, named as the panel names it', () => {
  const { searches, skipped } = outgoing([own('Big ones', 'xxl&shiny')], []);

  expect(searches).toContainEqual({ query: 'xxl & shiny', name: 'Big ones' });
  expect(searches).toContainEqual({ query: 'lugia,ho-oh & shadow,purified & research', name: 'Apex' });
  expect(searches).toHaveLength(BUILT_IN_FILTERS.length + 1 - skipped);
});

test('a hidden filter is not sent, built-in or the reader’s own', () => {
  const { searches } = outgoing(
    [own('Gone', 'xxs', true)],
    BUILT_IN_FILTERS.map(({ id }) => id),
  );

  expect(searches).toEqual([]);
});

test('a filter Copy cannot copy, or adb cannot type, is skipped, and a name adb cannot type is left off', () => {
  const { searches, skipped } = outgoing(
    [own('Local', 'iv(44-)'), own('Fairy babies', 'flabébé'), own('Nidoran ♀', 'shiny')],
    BUILT_IN_FILTERS.map(({ id }) => id),
  );

  expect(skipped).toBe(2);
  expect(searches).toEqual([{ query: 'shiny', name: null }]);
});

test('filters are sent in the order the panel draws them, so the game lists them that way too', () => {
  const others = BUILT_IN_FILTERS.map(({ id }) => id).filter((id) => id !== 'nundo');
  const { searches } = outgoing([own('Big ones', 'xxl')], others, [ownKey('Big ones')]);

  expect(searches.map(({ name }) => name)).toEqual(['Big ones', 'Nundo']);
});

test('a search the game holds is compared as Copy would write it', () => {
  expect(same('xxl&shiny')).toBe(same('xxl & shiny'));
  expect(same('  not a (search  ')).toBe('not a (search');
});
