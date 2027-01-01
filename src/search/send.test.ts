import { expect, test } from 'vitest';

import { heldAs, howLong, offers, picked, roomBeside, same, sendSearches, tooMany } from './send.js';
import type { Favourites } from '../tools/search/saved.mts';
import { read } from './parse.js';
import { BUILT_IN_FILTERS } from './terms.js';
import { ownKey, type OwnFilter } from './filters.js';
import { emptyState, toFragment } from './link.js';

const own = (label: string, typed: string, hidden?: true): OwnFilter => {
  const { tree } = read(typed);

  if (tree === null) {
    throw new Error(`${typed} reads as nothing`);
  }

  return { label, fragment: toFragment({ ...emptyState(), tree }), ...(hidden && { hidden }) };
};

/** Every built-in's id, which hides them all. */
const EVERY_BUILT_IN = BUILT_IN_FILTERS.map(({ id }) => id);

test('every shown filter is offered with its search as Copy writes it, named as the panel names it', () => {
  const offered = offers([own('Big ones', 'xxl&shiny')], []);

  expect(offered).toContainEqual({
    key: ownKey('Big ones'),
    label: 'Big ones',
    search: { query: 'xxl & shiny', name: 'Big ones' },
  });
  expect(offered).toContainEqual({
    key: 'builtin:apex',
    label: 'Apex',
    search: { query: 'lugia,ho-oh & shadow,purified & research', name: 'Apex' },
  });
  expect(offered).toHaveLength(BUILT_IN_FILTERS.length + 1);
});

test('a filter that searches for nothing is offered with no search, since the game’s empty search finds everything', () => {
  const layout: OwnFilter = {
    label: 'By species',
    fragment: toFragment({ ...emptyState(), said: { group: ['species'] } }),
  };
  const others = EVERY_BUILT_IN.filter((id) => id !== 'allpokemon');

  // So is one whose search expands to nothing, as a reference to All Pokémon does.
  expect(offers([layout, own('Everything', 'filter(All Pokémon)')], others)).toEqual([
    { key: 'builtin:allpokemon', label: 'All Pokémon', search: null, why: 'everything' },
    { key: ownKey('By species'), label: 'By species', search: null, why: 'everything' },
    { key: ownKey('Everything'), label: 'Everything', search: null, why: 'everything' },
  ]);
});

test('a hidden filter is not offered, built-in or the reader’s own', () => {
  expect(offers([own('Gone', 'xxs', true)], EVERY_BUILT_IN)).toEqual([]);
});

test('a filter Copy cannot copy is offered with no search, and one no keyboard writes goes as it is, name and all', () => {
  const offered = offers(
    [own('Local', 'iv(44-)'), own('Fairy babies', 'flabébé'), own('Nidoran ♀', 'shiny'), own('Percent', 'Zog%')],
    EVERY_BUILT_IN,
  );

  expect(offered).toEqual([
    { key: ownKey('Fairy babies'), label: 'Fairy babies', search: { query: 'flabébé', name: 'Fairy babies' } },
    { key: ownKey('Local'), label: 'Local', search: null, why: 'local' },
    { key: ownKey('Nidoran ♀'), label: 'Nidoran ♀', search: { query: 'shiny', name: 'Nidoran ♀' } },
    { key: ownKey('Percent'), label: 'Percent', search: { query: 'Zog%', name: 'Percent' } },
  ]);
});

test('a filter that uses one the reader does not have says so, unless the game could not run it anyway', () => {
  const inner = own('Keepers', 'shiny');
  const outer = own('Pikachu to keep', 'filter(Keepers) & pikachu');
  const local = own('Best to keep', 'filter(Keepers) & iv(40-)');
  const why = (...filters: OwnFilter[]) =>
    offers(filters, EVERY_BUILT_IN).map((offer) => (offer.search === null ? offer.why : offer.search.query));

  expect(why(outer)).toEqual(['missing']);
  expect(why(local)).toEqual(['local']);
  expect(why(inner, outer)).toEqual(['shiny', 'shiny & pikachu']);
});

test('a filter whose search is over the 1,024 characters the game allows says so, and one of exactly that many goes', () => {
  const tags = Array.from({ length: 102 }, (_, at) => `#keep${1000 + at}`).join(',');
  const offered = offers([own('Fits', `${tags},#abc`), own('Too long', `${tags},#abcd`)], EVERY_BUILT_IN);

  expect(offered.map(({ search }) => search?.query.length)).toEqual([1024, undefined]);
  expect(offered[1]).toEqual({ key: ownKey('Too long'), label: 'Too long', search: null, why: 'long' });
});

test('filters are offered in the order the panel draws them, so the game lists the picked ones that way too', () => {
  const others = EVERY_BUILT_IN.filter((id) => id !== 'nundo');
  const offered = offers([own('Big ones', 'xxl')], others, [ownKey('Big ones')]);

  expect(offered.map(({ label }) => label)).toEqual(['Big ones', 'Nundo']);
});

test('only the filters picked are sent, in the order offered rather than picked, and never one the game cannot take', () => {
  const offered = offers([own('Big ones', 'xxl'), own('Local', 'iv(44-)'), own('Small ones', 'xxs')], EVERY_BUILT_IN);
  const keys = ['Small ones', 'Local', 'Big ones'].map(ownKey);

  expect(picked(offered, keys)).toEqual({
    keys: [ownKey('Big ones'), ownKey('Small ones')],
    labels: ['Big ones', 'Small ones'],
    searches: [
      { query: 'xxl', name: 'Big ones' },
      { query: 'xxs', name: 'Small ones' },
    ],
  });
});

test('a pick naming a filter no longer offered drops it, and picking none sends nothing', () => {
  const offered = offers([own('Big ones', 'xxl'), own('Gone', 'xxs', true)], EVERY_BUILT_IN);

  expect(picked(offered, [ownKey('Gone'), ownKey('Removed'), 'builtin:apex']).keys).toEqual([]);
  expect(picked(offered, [ownKey('Gone'), ownKey('Big ones')]).keys).toEqual([ownKey('Big ones')]);
  expect(picked(offered, [])).toEqual({ keys: [], labels: [], searches: [] });
});

test('a search the game holds is compared as Copy would write it', () => {
  expect(same('xxl&shiny')).toBe(same('xxl & shiny'));
  expect(same('  not a (search  ')).toBe('not a (search');

  // A view tail is the Search box's alone: in the game it is a name search, so the two are different searches.
  expect(same('pikachu | sort by cp')).not.toBe(same('pikachu'));
});

test('one of this page’s functions typed into the game is not the search it stands for here', async () => {
  const others = EVERY_BUILT_IN.filter((id) => id !== 'nundo');
  const offered = offers([own('To keep', 'tag(Keep)')], others);
  const held = ['filter(Nundo)', 'tag(Keep)'];
  const searches = [
    { query: '0attack & 0defense & 0hp', name: 'Nundo' },
    { query: '#Keep', name: 'To keep' },
  ];

  expect(picked(offered, ['builtin:nundo', ownKey('To keep')]).searches).toEqual(searches);
  expect(
    heldAs(offered, [
      { name: 'One', query: 'filter(Nundo)' },
      { name: 'Two', query: 'tag(Keep)' },
    ]).size,
  ).toBe(0);
  expect(await sendSearches(game(held), searches)).toEqual({ added: 2, already: 0, cancelled: false });
});

test('a filter the game has is told by its search, however it is named or spelt there', () => {
  const offered = offers([own('Big ones', 'xxl&shiny'), own('Small ones', 'xxs')], []);

  const held = [
    { name: 'My favourite', query: 'lugia,ho-oh&shadow,purified&research' },
    { name: '', query: 'xxl & shiny' },
    { name: 'Again', query: 'xxl&shiny' },
    { name: 'Empty', query: '' },
    { name: 'By hand', query: 'not a (search' },
  ];

  expect(heldAs(offered, held)).toEqual(
    new Map([
      ['builtin:apex', 'search'],
      [ownKey('Big ones'), 'search'],
    ]),
  );
  expect(heldAs(offered, []).size).toBe(0);
});

test('a filter the game has another search under the name of is told by the name the game would cut its own to', () => {
  const named = (label: string, name: string) =>
    heldAs(offers([own(label, 'xxl')], EVERY_BUILT_IN), [{ name, query: 'xxs' }]).get(ownKey(label));

  expect(named('Big', 'Big')).toBe('name');
  expect(named('Biggest of them', 'Biggest of')).toBe('name');
  expect(named('Biggest of them', 'Biggest of them')).toBeUndefined();
  expect(named('Fire 🔥 types', 'Fire types')).toBe('name');
  expect(named('★ flabébé éé', '★ flabébé éé')).toBe('name');
  expect(named('Small', 'Big')).toBeUndefined();

  // Neither has a name in the game, which shows the search in its place.
  expect(named('🎉', '')).toBeUndefined();

  // The filter's own search counts first, as where the reader sent the new one and has yet to remove the old.
  const both = [
    { name: 'Big', query: 'xxs' },
    { name: 'Big', query: 'xxl' },
  ];

  expect(heldAs(offers([own('Big', 'xxl')], EVERY_BUILT_IN), both).get(ownKey('Big'))).toBe('search');
});

test('a name the game has on another of the filters offered is not told as taken', () => {
  const offered = offers([own('Big', 'xxl'), own('Small', 'xxs')], EVERY_BUILT_IN);

  // As where the reader swapped the names over, or gave a filter the name an earlier one was sent under.
  expect(heldAs(offered, [{ name: 'Big', query: 'xxs' }])).toEqual(new Map([[ownKey('Small'), 'search']]));

  // One the panel does not show is no reason for the name to be on it.
  expect(heldAs(offered.slice(0, 1), [{ name: 'Big', query: 'xxs' }])).toEqual(new Map([[ownKey('Big'), 'name']]));
});

test('one the game cannot take is told as neither, whatever name it has', () => {
  expect(heldAs(offers([own('Local', 'iv(44-)')], EVERY_BUILT_IN), [{ name: 'Local', query: '4*' }]).size).toBe(0);
});

/** A game holding `held`, which records what it is asked to save. */
function game(held: string[]): Favourites & { saved: [string, string][] } {
  const saved: [string, string][] = [];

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
    { query: 'xxl', name: 'Big' },
    { query: 'xxl ', name: 'Big again' },
  ];

  expect(await sendSearches(phone, searches)).toEqual({ added: 1, already: 2, cancelled: false });
  expect(phone.saved).toEqual([['xxl', 'Big']]);
  expect(await sendSearches(phone, searches)).toEqual({ added: 0, already: 3, cancelled: false });
});

test('a send past the 12 favourites the game keeps saves none of them, says how many fit and which the game holds', async () => {
  const held = Array.from({ length: 10 }, (_, at) => `${at + 1}*`);
  const searches = ['1*', 'xxl', 'xxs', 'shiny'].map((query) => ({ query, name: query }));
  const phone = game(held);
  const told: string[] = [];

  await expect(sendSearches(phone, searches, { progress: (states) => told.push(states.join(' ')) })).rejects.toThrow(
    'the game keeps 12 favourite searches and holds 10, so it has room for 2 of these 3 and nothing was sent. ' +
      'Remove 1 in the game, or pick fewer, and send again.',
  );
  expect(phone.saved).toEqual([]);
  expect(told).toEqual(['already waiting waiting waiting']);

  await expect(sendSearches(phone, searches.slice(0, 3))).resolves.toEqual({ added: 2, already: 1, cancelled: false });
  await expect(sendSearches(phone, searches)).rejects.toThrow(
    'the game keeps 12 favourite searches and holds 12, so it has room for 0 of these 1 and nothing was sent. ' +
      'Remove 1 in the game and send again.',
  );

  // Every one already held saves nothing, so a full game is no reason to refuse it.
  await expect(sendSearches(phone, searches.slice(0, 3))).resolves.toEqual({ added: 0, already: 3, cancelled: false });
});

test('a send of more than the game keeps, which no removal makes room for, says to pick fewer', async () => {
  const searches = Array.from({ length: 13 }, (_, at) => ({ query: `cp${1000 + at}-`, name: `${at}` }));

  await expect(sendSearches(game(['shiny']), searches)).rejects.toThrow(
    'the game keeps 12 favourite searches and holds 1, so it has room for 11 of these 13 and nothing was sent. ' +
      'Pick fewer and send again.',
  );
});

test('progress says which the game holds once read, then each save as it starts and ends', async () => {
  const told: string[] = [];
  const searches = ['xxl', 'shiny', 'xxs'].map((query) => ({ query, name: query }));

  await sendSearches(game(['shiny']), searches, { progress: (states) => told.push(states.join(' ')) });

  expect(told).toEqual([
    'waiting already waiting',
    'saving already waiting',
    'added already waiting',
    'added already saving',
    'added already added',
  ]);
});

test('a save that throws ends as failed, so the send does not look still under way once the error is out', async () => {
  const told: string[] = [];
  const held = game([]);
  const phone = {
    ...held,
    save: (query: string, name: string) =>
      query === 'b' ? Promise.reject(new Error('The shell timed out')) : held.save(query, name),
  };

  const searches = ['a', 'b', 'c'].map((query) => ({ query, name: query }));
  const sending = sendSearches(phone, searches, { progress: (states) => told.push(states.join(' ')) });

  await expect(sending).rejects.toThrow('The shell timed out');
  expect(told.at(-1)).toBe('added failed waiting');
  expect(held.saved).toEqual([['a', 'a']]);
});

test('a cancel pressed during a save lets that save finish and starts no other', async () => {
  const controller = new AbortController();
  const held = game([]);
  const phone = {
    ...held,
    save: async (query: string, name: string) => {
      controller.abort();
      await held.save(query, name);
    },
  };

  const searches = ['a', 'b', 'c'].map((query) => ({ query, name: query }));
  const sent = await sendSearches(phone, searches, { signal: controller.signal });

  expect(sent).toEqual({ added: 1, already: 0, cancelled: true });
  expect(held.saved).toEqual([['a', 'a']]);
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

  const sent = await sendSearches(phone, [{ query: 'xxl', name: 'Big' }], { signal: controller.signal });

  expect(sent).toEqual({ added: 0, already: 0, cancelled: true });
  expect(held.saved).toEqual([]);
});

test('a send says how long it takes at most, longer the more it sends', () => {
  const minutes = (count: number) => Number(/\d+/.exec(howLong(count))?.[0]);

  // The read of every favourite the game holds is counted however few are sent.
  expect(howLong(0)).toBe('about 2 minutes');
  expect(howLong(10)).toMatch(/^about \d+ minutes$/);
  expect(minutes(20)).toBeGreaterThan(minutes(10));

  // With how many the game holds known, only those are counted: 30s to walk, 4s to read each and 90s to save each.
  expect(howLong(1, 0)).toBe('about 2 minutes');
  expect(howLong(1, 12)).toBe(howLong(1));
  expect(howLong(1, 7)).toBe('about 3 minutes');
});

test('more searches than the game keeps are too many', () => {
  expect(tooMany(0)).toBe(0);
  expect(tooMany(12)).toBe(0);
  expect(tooMany(13)).toBe(1);

  // Beside what the game is known to hold, which can be more than the page takes it to keep.
  expect(tooMany(5, roomBeside(8))).toBe(1);
  expect(tooMany(4, roomBeside(8))).toBe(0);
  expect(tooMany(4, roomBeside(13))).toBe(4);
});
