import { expect, test } from 'vitest';

import { howLong, outgoing, same, sendSearches } from './send.js';
import type { Favourites } from '../tools/search/saved.mts';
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
  const searching = BUILT_IN_FILTERS.filter(({ query }) => query !== '');

  expect(searches).toContainEqual({ query: 'xxl & shiny', name: 'Big ones' });
  expect(searches).toContainEqual({ query: 'lugia,ho-oh & shadow,purified & research', name: 'Apex' });
  expect(searches).toHaveLength(searching.length + 1 - skipped);
});

const everyBuiltIn = BUILT_IN_FILTERS.map(({ id }) => id);

test('a filter that searches for nothing is left out, and not counted as one the game cannot take', () => {
  const layout: OwnFilter = { label: 'By species', fragment: toFragment({ ...emptyState(), group: ['species'] }) };
  const { searches, skipped } = outgoing([layout], everyBuiltIn);

  expect({ searches, skipped }).toEqual({ searches: [], skipped: 0 });

  // Nor is one whose search expands to nothing, as a reference to All Pokémon does.
  expect(outgoing([own('Everything', 'filter(All Pokémon)')], everyBuiltIn)).toEqual({ searches: [], skipped: 0 });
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

  // A view tail is the Search box's alone: in the game it is a name search, so the two are different searches.
  expect(same('pikachu | sort by cp')).not.toBe(same('pikachu'));
});

/** A game holding `held`, which records what it is asked to save. */
function game(held: string[]): Favourites & { saved: [string, string | null][] } {
  const saved: [string, string | null][] = [];

  return {
    saved,
    read: () => Promise.resolve([...held]),
    save: (query, name) => {
      saved.push([query, name]);
      held.push(query);

      return Promise.resolve();
    },
  };
}

test('only what the game does not hold is saved, compared as Copy would write it, and a second send adds nothing', async () => {
  const held = ['shiny&4*'];
  const phone = game(held);
  const searches = [
    { query: 'shiny & 4*', name: 'Shiny hundos' },
    { query: 'xxl', name: null },
    { query: 'xxl ', name: 'Big again' },
  ];

  expect(await sendSearches(phone, searches)).toEqual({ added: 1, already: 2, cancelled: false });
  expect(phone.saved).toEqual([['xxl', null]]);
  expect(await sendSearches(phone, searches)).toEqual({ added: 0, already: 3, cancelled: false });
});

test('a cancel pressed during a save lets that save finish and starts no other', async () => {
  const controller = new AbortController();
  const held = game([]);
  const phone = {
    ...held,
    save: async (query: string, name: string | null) => {
      controller.abort();
      await held.save(query, name);
    },
  };

  const searches = ['a', 'b', 'c'].map((query) => ({ query, name: null }));
  const sent = await sendSearches(phone, searches, { signal: controller.signal });

  expect(sent).toEqual({ added: 1, already: 0, cancelled: true });
  expect(held.saved).toEqual([['a', null]]);
});

test('a cancel pressed while the favourites are read sends nothing and says it was cancelled', async () => {
  const controller = new AbortController();
  const held = game([]);
  const phone = {
    ...held,
    read: (signal?: AbortSignal) => {
      controller.abort();
      signal?.throwIfAborted();

      return held.read();
    },
  };

  const sent = await sendSearches(phone, [{ query: 'xxl', name: null }], { signal: controller.signal });

  expect(sent).toEqual({ added: 0, already: 0, cancelled: true });
  expect(held.saved).toEqual([]);
});

test('a send says how long it takes at most, longer the more it sends', () => {
  const minutes = (count: number) => Number(/\d+/.exec(howLong(count))?.[0]);

  // The read of every favourite the game holds is counted however few are sent.
  expect(howLong(0)).toBe('about 2 minutes');
  expect(howLong(10)).toMatch(/^about \d+ minutes$/);
  expect(minutes(20)).toBeGreaterThan(minutes(10));
});
