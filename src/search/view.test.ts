/**
 * The view tail: the grouping and the order said at the end of the Search box's text, `| group species | sort cp`,
 * and the AND that `|` goes on being everywhere else.
 */

import { expect, test } from 'vitest';

import { emptyView, GROUP_FIELDS, SORTS, tailOf, writeTail, type View } from './view.js';

/** What a text's tail says, and the search in front of it. */
const read = (text: string) => {
  const { view, start } = tailOf(text);

  return { search: text.slice(0, start), view };
};

test('a tail groups and orders the results, the search in front of it left as it was', () => {
  expect(read('shiny & 4* | group species, form | sort cp')).toEqual({
    search: 'shiny & 4* ',
    view: { group: ['species', 'form'], sort: 'cp' },
  });
  expect(read('| sort hp')).toEqual({ search: '', view: { group: [], sort: 'hp' } });
  expect(read('shiny|group costume')).toEqual({ search: 'shiny', view: { group: ['costume'], sort: 'recent' } });
});

test('a text with no tail is laid out ungrouped in Recent', () => {
  expect(read('shiny & lucky')).toEqual({ search: 'shiny & lucky', view: emptyView() });
  expect(read('')).toEqual({ search: '', view: emptyView() });
});

test('a `|` with no view part after it is the AND it is in the game', () => {
  for (const text of [
    'shiny | lucky',
    'shiny | group',
    'shiny | sort',
    'shiny | group pikachu',
    'shiny | sort cp, hp',
    'shiny | sort cp & lucky',
    '(shiny | group species)',
    'shiny | !sort cp',
    'shiny | groupspecies',
    'nickname(a | sort cp)',
  ]) {
    expect(read(text), text).toEqual({ search: text, view: emptyView() });
  }

  // Only the parts at the very end are the tail: one with search after it is search.
  expect(read('shiny | sort cp | lucky')).toEqual({ search: 'shiny | sort cp | lucky', view: emptyView() });
  expect(read('shiny | sort cp | lucky | group form')).toEqual({
    search: 'shiny | sort cp | lucky ',
    view: { group: ['form'], sort: 'recent' },
  });
});

test('a field or an order is named by its id, its word or its label, in any case', () => {
  expect(read('| GROUP Species | Sort CP').view).toEqual({ group: ['species'], sort: 'cp' });
  expect(read('| sort pokedex').view.sort).toBe('number');
  expect(read('| sort Pokédex').view.sort).toBe('number');
  expect(read('| sort number').view.sort).toBe('number');
  expect(read('| group shadow or purified, max').view.group).toEqual(['alignment', 'max']);
  expect(read('| group alignment, Dynamax or Gigantamax').view.group).toEqual(['alignment', 'max']);
});

test('the fields go in the Group list’s order, each once, and an empty one between commas is passed over', () => {
  expect(read('| group form, species, form').view.group).toEqual(['species', 'form']);
  expect(read('| group species, ').view.group).toEqual(['species']);
  expect(read('| group , ').view).toEqual(emptyView());
});

test('a part written twice counts as the later one, and Count with nothing grouped is Recent', () => {
  expect(read('| sort cp | sort hp').view.sort).toBe('hp');
  expect(read('| group species | group form').view.group).toEqual(['form']);
  expect(read('shiny | sort count')).toEqual({ search: 'shiny ', view: emptyView() });
  expect(read('| group species | sort count').view).toEqual({ group: ['species'], sort: 'count' });
});

test('each part is found where its text runs, after its `|`', () => {
  const text = 'shiny |  group species, form | sort cp ';

  expect(tailOf(text).parts.map(({ start, end }) => text.slice(start, end))).toEqual([
    'group species, form',
    'sort cp',
  ]);
});

test('every view is written as a tail that reads back as it, and an ungrouped Recent as none', () => {
  expect(writeTail(emptyView())).toBe('');
  expect(writeTail({ group: ['form', 'species'], sort: 'number' })).toBe('| group species, form | sort pokedex');
  expect(writeTail({ group: ['alignment', 'max'], sort: 'recent' })).toBe('| group alignment, max');

  const views: View[] = [
    ...GROUP_FIELDS.map(({ id }) => ({ group: [id], sort: 'count' as const })),
    ...SORTS.map(({ id }) => ({ group: GROUP_FIELDS.map((field) => field.id), sort: id })),
  ];

  for (const view of views) {
    expect(read(`shiny ${writeTail(view)}`), JSON.stringify(view)).toEqual({ search: 'shiny ', view });
  }
});
