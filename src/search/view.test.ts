/**
 * The search view's helpers the page calls on its own, as **+** does to place a key, and the view tail: the grouping
 * and the sort said at the end of the Search box's text, `| group by species | sort by cp`, and the AND that `|` goes
 * on being everywhere else. How a sort travels in a link, and what a stranger's link is cut down to, is in
 * `query.test.ts`.
 */

import { expect, test } from 'vitest';

import { movedTo } from '../moving.js';
import { keys } from '../testing/search.js';
import {
  changedInGroup,
  DEFAULT_SORT,
  emptyView,
  falling,
  firstSaid,
  GROUP_FIELDS,
  settled,
  signRefused,
  SORTS,
  tailOf,
  turned,
  withGroup,
  withKey,
  writeTail,
  type SortKey,
  type View,
} from './view.js';

/** What a text's tail says, and the search in front of it, `unsaid` taking each part the tail leaves unsaid. */
const read = (text: string, unsaid: View = emptyView()) => {
  const tail = tailOf(text);

  return { search: text.slice(0, tail.start), view: settled({ ...unsaid, ...firstSaid(tail.said, unsaid) }) };
};

/** A view grouped by `group`, in the sort a link writes as `sort`. */
const view = (group: View['group'], sort: string): View => ({ group, sort: keys(sort) });

test('a key added takes the place of the default Recent, and otherwise goes last but before a Recent that ends', () => {
  expect(withKey(DEFAULT_SORT, 'number')).toEqual(keys('number'));
  expect(withKey(keys('number'), 'cp')).toEqual(keys('number,cp'));
  expect(withKey(keys('number,-recent'), 'cp')).toEqual(keys('number,cp,-recent'));

  // Oldest first is a sort somebody picked, so it stays, behind the new key.
  expect(withKey(keys('-recent'), 'cp')).toEqual(keys('cp,-recent'));
});

test('a key turned runs the other way in its place, and one the sort does not hold turns nothing', () => {
  expect(turned(keys('number,cp'), 'cp')).toEqual(keys('number,-cp'));
  expect(turned(keys('number,-cp'), 'cp')).toEqual(keys('number,cp'));
  expect(turned(keys('name'), 'recent')).toEqual(keys('name'));
});

test('a change to the sort in an open group leaves the keys that do not order its Pokémon in their places', () => {
  /** The change made where every Pokémon of the group is one species, and none of them is shiny. */
  const changed = (sort: string, change: (was: readonly SortKey[]) => SortKey[]) =>
    changedInGroup(keys(sort), (by) => !['count', 'number', 'shiny'].includes(by), change);

  // Recent orders the Pokémon where no key does, and is a key of the sort only once the reader turns it.
  expect(changed('count', (was) => turned(was, 'recent'))).toEqual(keys('count,-recent'));
  expect(changed('count,-recent', (was) => turned(was, 'recent'))).toEqual(keys('count'));
  expect(changed('count,-recent', (was) => was.filter(({ by }) => by !== 'recent'))).toEqual(keys('count'));
  expect(changed('-count', (was) => withKey(was, 'cp'))).toEqual(keys('-count,cp'));
  expect(changed('-number,count,shiny', (was) => turned(was, 'recent'))).toEqual(keys('-number,count,shiny,-recent'));

  expect(changed('name,count,cp', (was) => turned(was, 'cp'))).toEqual(keys('name,count,-cp'));
  expect(changed('name,count,cp', (was) => withKey(was, 'hp'))).toEqual(keys('name,count,cp,hp'));
  expect(changed('name,count,cp', (was) => was.filter(({ by }) => by !== 'name'))).toEqual(keys('count,cp'));

  const several = 'number,cp,-shiny,name,count,recent';

  expect(changed(several, (was) => turned(was, 'name'))).toEqual(keys('number,cp,-shiny,-name,count,recent'));
  expect(changed(several, (was) => withKey(was, 'hp'))).toEqual(keys('number,cp,-shiny,name,count,hp,recent'));
  expect(changed(several, (was) => was.filter(({ by }) => by !== 'cp'))).toEqual(
    keys('number,-shiny,name,count,recent'),
  );

  expect(changed('cp', (was) => turned(was, 'cp'))).toEqual(keys('-cp'));

  // One moved goes ahead of the keys the group shows, and each it does not show stays as many keys along.
  const byNameFirst = (was: readonly SortKey[]) => movedTo(was, ({ by }) => by, 'name', { key: 'cp', after: false });

  expect(changed('number,-cp,-name', byNameFirst)).toEqual(keys('number,-name,-cp'));
  expect(changed('cp,number,-name,count,recent', byNameFirst)).toEqual(keys('-name,number,cp,count,recent'));
});

test('one field ticked in place of another keeps Count, and none ticked as the Group list shuts drops it', () => {
  const was = view(['species'], 'number,count,recent');
  const unticked = withGroup([], was.sort);

  // The link and the box go by the view as it is, so it never holds a Count with nothing to count.
  expect(unticked).toEqual(view([], 'number,recent'));
  expect(withGroup(['family'], was.sort)).toEqual(view(['family'], 'number,count,recent'));

  // The list opened again starts from the sort without it.
  expect(withGroup(['family'], unticked.sort)).toEqual(view(['family'], 'number,recent'));

  const counted = view(['species'], '-count');
  const alone = withGroup([], counted.sort);

  expect(alone).toEqual(emptyView());
  expect(withGroup(['form', 'family'], counted.sort)).toEqual(view(['family', 'form'], '-count'));
});

test('a tail groups and sorts the results, the search in front of it left as it was', () => {
  expect(read('shiny & 4* | group by species, form | sort by cp')).toEqual({
    search: 'shiny & 4* ',
    view: view(['species', 'form'], '-cp'),
  });
  expect(read('| sort by hp')).toEqual({ search: '', view: view([], '-hp') });
  expect(read('shiny|group by costume')).toEqual({ search: 'shiny', view: view(['costume'], 'recent') });
});

test('a sort part names its keys in turn, each from low to high, or from high to low with a `!` in front of it', () => {
  expect(read('| sort by pokedex, shiny, !cp').view.sort).toEqual(keys('number,-shiny,cp'));
  expect(read('| sort by !name, hp, !favourite').view.sort).toEqual(keys('-name,-hp,favourite'));
  expect(read('| sort by !ivs, level').view.sort).toEqual(keys('iv,-level'));

  // Recent counts the time since a Pokémon was caught, so from low to high it puts the newest first.
  expect(read('| sort by cp, recent').view.sort).toEqual(keys('-cp,recent'));
  expect(read('| sort by ! recent').view.sort).toEqual(keys('-recent'));

  // No other sign is read, so none is dropped to sort the other way from what it says.
  for (const text of ['| sort by -cp', '| sort by pokedex, - cp', '| sort by +cp', '| sort by cp-', '| sort by !−cp']) {
    expect(read(text), text).toEqual({ search: text, view: emptyView() });
  }

  // The `!` goes in front of a sort key and nowhere else.
  for (const text of ['| sort by cp!', '| sort by !!cp', '| sort by c!p', '| group by !species', '| !sort by cp']) {
    expect(read(text), text).toEqual({ search: text, view: emptyView() });
  }
});

test('a sign in a sort key is refused with the two ways to write it, and nothing else in a search is', () => {
  const cp = 'is not a way to sort. Type `cp` (Lowest first) or `!cp` (Highest first)';

  expect(signRefused('shiny | sort by -cp ')).toBe(`\`-cp\` ${cp}`);
  expect(signRefused('| sort by pokedex, cp-, name')).toBe(`\`cp-\` ${cp}`);
  expect(signRefused('| Sort by !-CP')).toBe(`\`!-CP\` ${cp}`);
  expect(signRefused('| sort by cp!')).toBe(`\`cp!\` ${cp}`);
  expect(signRefused('| sort by !!cp')).toBe(`\`!!cp\` ${cp}`);
  expect(signRefused('| sort by -name')).toBe('`-name` is not a way to sort. Type `name` (A to Z) or `!name` (Z to A)');

  for (const text of [
    'sort by -cp',
    '| sort by !cp',
    '| sort by -pikachu',
    '| sort by -cp | shiny',
    '| group by -form',
    '(shiny | sort by -cp)',
    '| sort by cp & ',
  ]) {
    expect(signRefused(text), text).toBeNull();
  }
});

test('a key falls where it runs from high to low, its button’s arrow down and its `!` in the tail', () => {
  // Recent counts the time since a Pokémon was caught, so its default, the newest first, rises.
  expect(DEFAULT_SORT.map(falling)).toEqual([false]);
  expect(keys('-recent,cp,-cp,number,-name,shiny,-favourite,count').map(falling)).toEqual([
    true,
    true,
    false,
    false,
    true,
    true,
    false,
    true,
  ]);
});

test('a sort is cut down as a link’s is: each order once, nothing after Recent, and Count only while grouped', () => {
  expect(read('| sort by cp, hp, !cp').view.sort).toEqual(keys('-cp,-hp'));
  expect(read('| sort by cp, recent, hp').view.sort).toEqual(keys('-cp,recent'));
  expect(read('| sort by cp, count').view.sort).toEqual(keys('-cp'));
  expect(read('| group by species | sort by !count, cp').view.sort).toEqual(keys('count,-cp'));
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
    'shiny | group by pikachu',
    'shiny | sort by cp, pikachu',
    'shiny | sort by cp backwards',
    'shiny | sort by cp lowest first',
    'shiny | sort by cp & lucky',
    '(shiny | group by species)',
    'shiny | !sort cp',
    'shiny | groupspecies',
    'shiny | group species',
    'shiny | sort cp',
    'shiny | group by',
    'shiny | sort bycp',
    'nickname(a | sort by cp)',
    'shiny | group by nothing, species',
    'shiny | sort by nothing',
  ]) {
    expect(read(text), text).toEqual({ search: text, view: emptyView() });
  }

  // Only the parts at the very end are the tail: one with search after it is search.
  expect(read('shiny | sort by cp | lucky')).toEqual({ search: 'shiny | sort by cp | lucky', view: emptyView() });
  expect(read('shiny | sort by cp | lucky | group by form')).toEqual({
    search: 'shiny | sort by cp | lucky ',
    view: view(['form'], 'recent'),
  });
});

test('a field or an order is named by its id, its word or its label, in any case', () => {
  expect(read('| GROUP by Species | Sort by CP').view).toEqual(view(['species'], '-cp'));
  expect(read('| sort by pokedex').view.sort).toEqual(keys('number'));
  expect(read('| sort by !Pokédex').view.sort).toEqual(keys('-number'));
  expect(read('| sort by number').view.sort).toEqual(keys('number'));
  expect(read('| group by shadow or purified, max').view.group).toEqual(['alignment', 'max']);
  expect(read('| group by alignment, Dynamax or Gigantamax').view.group).toEqual(['alignment', 'max']);
  expect(read('| group by year caught, stars, region').view.group).toEqual(['region', 'stars', 'year']);
  expect(read('| group by year').view.group).toEqual(['year']);
});

test('the fields go in the Group list’s order, each once, and an empty one between commas is passed over', () => {
  expect(read('| group by form, species, form').view.group).toEqual(['species', 'form']);
  expect(read('| group by species, ').view.group).toEqual(['species']);
  expect(read('| group by , ').view).toEqual(emptyView());
  expect(read('| sort by cp, , hp, ').view.sort).toEqual(keys('-cp,-hp'));
});

test('a part written twice counts as the later one, and Count with nothing grouped is Recent', () => {
  expect(read('| sort by cp | sort by hp').view.sort).toEqual(keys('-hp'));
  expect(read('| group by species | group by form').view.group).toEqual(['form']);
  expect(read('shiny | sort by count')).toEqual({ search: 'shiny ', view: emptyView() });
  expect(read('| group by species | sort by !count').view).toEqual(view(['species'], 'count'));

  // The tail says it all the same, for a filter in front of it to bring the grouping.
  expect(tailOf('shiny | sort by !count').said).toEqual({ sort: keys('count') });
});

test('a tail says only the parts it names, a part it leaves unsaid going as something else says it', () => {
  expect(tailOf('shiny | sort by cp').said).toEqual({ sort: keys('-cp') });
  expect(tailOf('shiny | group by form').said).toEqual({ group: ['form'] });
  expect(tailOf('shiny').said).toEqual({});

  const every = view(['species', 'form'], 'number');

  expect(read('shiny | sort by !cp', every).view).toEqual(view(['species', 'form'], 'cp'));
  expect(read('shiny | group by costume', every).view).toEqual(view(['costume'], 'number'));
  expect(read('shiny', every).view).toEqual(every);
});

test('`nothing` alone groups by nothing, which says no groups where something else would group the results', () => {
  const every = view(['species', 'form'], 'number');

  expect(tailOf('| group by nothing').said).toEqual({ group: [] });
  expect(read('| group by Nothing', every).view).toEqual(view([], 'number'));
  expect(read('| group by nothing | sort by recent', every).view).toEqual(emptyView());
});

test('the first view to say each part says it, no groups being something to say', () => {
  expect(firstSaid()).toEqual({});
  expect(firstSaid({}, { sort: keys('cp') }, { group: ['form'], sort: keys('hp') })).toEqual(view(['form'], 'cp'));
  expect(firstSaid({ group: [] }, { group: ['species'] })).toEqual({ group: [] });
});

test('each part is found where its text runs, after its `|`', () => {
  const text = 'shiny |  group by species, form | sort by cp, hp ';

  expect(tailOf(text).parts.map(({ start, end }) => text.slice(start, end))).toEqual([
    'group by species, form',
    'sort by cp, hp',
  ]);
});

test('every view is written as a tail that reads back as it', () => {
  expect(writeTail(view(['form', 'species'], 'number'))).toBe('| group by species, form | sort by pokedex');
  expect(writeTail(view(['alignment', 'max'], 'number,-shiny,-cp,favourite,-recent'))).toBe(
    '| group by alignment, max | sort by pokedex, shiny, cp, !favourite, !recent',
  );

  const all = GROUP_FIELDS.map((field) => field.id);
  const views: View[] = [
    emptyView(),
    ...GROUP_FIELDS.map(({ id }) => view([id], 'count')),
    ...SORTS.flatMap(({ id }) => [
      view(all, id),
      view(all, `-${id}`),
      view(all, `${id === 'cp' ? 'hp' : 'cp'},-${id}`),
    ]),
  ].map(settled);

  for (const one of views) {
    expect(read(`shiny ${writeTail(one)}`), JSON.stringify(one)).toEqual({ search: 'shiny ', view: one });
  }
});

test('a tail says only the parts it is given, no groups and Recent among them', () => {
  expect(writeTail({})).toBe('');
  expect(writeTail({ group: ['costume'] })).toBe('| group by costume');
  expect(writeTail({ sort: keys('cp') })).toBe('| sort by !cp');
  expect(writeTail(emptyView())).toBe('| group by nothing | sort by recent');
});
