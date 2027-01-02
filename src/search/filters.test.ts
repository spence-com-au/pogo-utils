/**
 * The reader's filters and what is hidden as storage holds them: what a load trusts, what a save replaces, the refusal
 * a reader has to be told about, and the order the panel draws them in beside the built-ins. The fragment itself is
 * `link.test.ts`'s, so the round trip here is only the one that proves a filter is that fragment and nothing of its
 * own. Then what `filter(…)` refers to: the search Copy writes in its place, ruled out, through another filter, in a
 * loop, by a name nobody holds and by a name folded, what of it a rename changes, and the view typed in the box lays
 * the results out in. Last, a built-in pressed as one `filter(…)` pill, and a pill opened up into its search.
 */

import { beforeEach, expect, test } from 'vitest';

import { movedTo } from '../moving.js';
import { JUDGE, ROWS } from '../testing/export.js';
import { keys as linkSort, treeOf } from '../testing/search.js';
import { installFakeStorage, type FakeStorage } from '../testing/storage.js';
import { readBox } from './complete.js';
import { layoutOf } from './layout.js';
import { clausesOf } from './clauses.js';
import {
  allFilters,
  COLLAPSED_KEY,
  filterKey,
  HIDDEN_KEY,
  inNameOrder,
  loadCollapsed,
  loadHidden,
  loadOrder,
  loadOwnFilters,
  loadPicked,
  ORDER_KEY,
  ownKey,
  ownPressed,
  OWN_FILTERS_KEY,
  PICKED_KEY,
  referenceTo,
  refersToItself,
  relaid,
  saidCollapsed,
  saidOpened,
  storeCollapsed,
  storeHidden,
  storeOrder,
  storeOwnFilters,
  storePicked,
  toggled,
  withoutOwnFilter,
  withOwnFilter,
  withRenamedOwnFilter,
  withToggledOwnFilter,
  withoutItself,
  viewIn,
  views,
  type OwnFilter,
} from './filters.js';
import { emptyState, fromFragment, toFragment, type Boxed, type State } from './link.js';
import { compose, copiesAs, copyable } from './query.js';
import {
  allOpened,
  builtInTree,
  collapsible,
  expanded,
  lookup,
  opened,
  putBack,
  referable,
  references,
  sameName,
} from './references.js';
import { BUILT_IN_FILTERS, type BuiltInFilter } from './terms.js';
import { arranged, emptyTree, update, type Node } from './tree.js';
import { emptyView, writeTail, type View } from './view.js';

let storage: FakeStorage;

beforeEach(() => {
  storage = installFakeStorage();
});

const shiny = { label: 'Shinies', fragment: 'q=A1_Tshiny' };
const lucky = { label: 'Luckies', fragment: 'q=A1_Tlucky' };

test('nothing saved, and storage that will not answer, both read as no filters', () => {
  expect(loadOwnFilters()).toEqual([]);

  storage.throws = true;

  expect(loadOwnFilters()).toEqual([]);
});

test('a save is what the next load reads', () => {
  expect(storeOwnFilters([shiny, lucky])).toBe(true);
  expect(loadOwnFilters()).toEqual([shiny, lucky]);
});

test('a description is kept with its filter, and one saved without a description loads without one', () => {
  const described = { ...lucky, description: 'For trades' };

  storeOwnFilters([shiny, described]);

  expect(loadOwnFilters()).toEqual([shiny, described]);

  storeOwnFilters([{ ...shiny, description: undefined }]);

  expect(storage.getItem(OWN_FILTERS_KEY)).toBe(JSON.stringify([shiny]));
});

test('a refused write says so rather than passing for a save', () => {
  storage.refusesWrites = true;

  expect(storeOwnFilters([shiny])).toBe(false);
  expect(loadOwnFilters()).toEqual([]);
});

test('whatever storage holds that is not a filter is dropped', () => {
  storage.setItem(
    OWN_FILTERS_KEY,
    JSON.stringify([
      shiny,
      null,
      'q=A0',
      { label: 'no fragment' },
      { fragment: 'q=A0' },
      { label: 'not text', fragment: 'q=A0', description: 7 },
    ]),
  );

  expect(loadOwnFilters()).toEqual([shiny]);

  storage.setItem(OWN_FILTERS_KEY, '{"label":"not a list"}');

  expect(loadOwnFilters()).toEqual([]);

  storage.setItem(OWN_FILTERS_KEY, 'not json');

  expect(loadOwnFilters()).toEqual([]);
});

test('saving under a name already taken replaces that filter where it stands', () => {
  const brighter = { label: 'Shinies', fragment: 'q=A2_Tshiny_Tlucky' };

  expect(withOwnFilter([shiny, lucky], brighter)).toEqual([brighter, lucky]);
  expect(withOwnFilter([lucky], shiny)).toEqual([lucky, shiny]);

  // Matched folded, as `filter(…)` finds one, so the save is the one a reference reaches.
  const shouted = { ...brighter, label: 'SHINIES!' };

  expect(withOwnFilter([shiny, lucky, { ...shiny, label: 'shinies' }], shouted)).toEqual([shouted, lucky]);

  storeOwnFilters(withOwnFilter([shiny], shouted));

  expect(copied('filter(Shinies)')).toBe('shiny & lucky');
});

test('filters whose names differ by a symbol or an emoji are each kept, and each found by its own name', () => {
  const pairs = [
    ['Nidoran♀', 'Nidoran♂'],
    ['CP <1500', 'CP >1500'],
    ['🔥 counters', '💧 counters'],
    ['Raid 5★', 'Raid 5'],
  ] as const;

  for (const [one, other] of pairs) {
    storeOwnFilters(withOwnFilter([own(one, 'shiny')], own(other, 'lucky')));

    expect(loadOwnFilters().map(({ label }) => label)).toEqual([one, other]);
    expect(copied(`filter(${one})`)).toBe('shiny');
    expect(copied(`filter(${other})`)).toBe('lucky');
  }
});

test('removing a filter leaves the rest in order', () => {
  expect(withoutOwnFilter([shiny, lucky], 'Shinies')).toEqual([lucky]);
  expect(withoutOwnFilter([shiny, lucky], 'Nothing by that name')).toEqual([shiny, lucky]);
});

test('a filter hidden is shown again by the same press, and stored as it was before', () => {
  const hidden = withToggledOwnFilter([shiny, lucky], 'Luckies');

  expect(hidden).toEqual([shiny, { ...lucky, hidden: true }]);
  expect(storeOwnFilters(hidden)).toBe(true);
  expect(loadOwnFilters()).toEqual(hidden);

  expect(withToggledOwnFilter(hidden, 'Luckies')).toEqual([shiny, lucky]);
  expect(withToggledOwnFilter(hidden, 'Nothing by that name')).toEqual(hidden);
});

test('a hidden filter goes with its flag when removed, and shows when saved over', () => {
  const hidden = withToggledOwnFilter([shiny, lucky], 'Shinies');

  expect(withoutOwnFilter(hidden, 'Shinies')).toEqual([lucky]);
  expect(withOwnFilter(hidden, shiny)).toEqual([shiny, lucky]);
});

test('a filter whose hidden flag is not a boolean is dropped', () => {
  const kept = [
    { ...shiny, hidden: true },
    { ...lucky, hidden: false },
  ];

  storage.setItem(OWN_FILTERS_KEY, JSON.stringify([...kept, { ...lucky, hidden: 'yes' }, { ...lucky, hidden: 1 }]));

  expect(loadOwnFilters()).toEqual(kept);
  expect(withToggledOwnFilter(kept, 'Luckies')).toEqual([kept[0], { ...lucky, hidden: true }]);
});

test("hidden built-ins are kept by id beside the reader's filters, and a refusal says so", () => {
  expect(loadHidden()).toEqual([]);
  expect(storeHidden(['nundo', 'apex'])).toBe(true);
  expect(loadHidden()).toEqual(['nundo', 'apex']);
  expect(loadOwnFilters()).toEqual([]);

  storage.setItem(HIDDEN_KEY, JSON.stringify(['nundo', 7, null, { id: 'apex' }]));

  expect(loadHidden()).toEqual(['nundo']);

  storage.refusesWrites = true;

  expect(storeHidden([])).toBe(false);
  expect(loadHidden()).toEqual(['nundo']);
});

test('a built-in hidden under an id since renamed stays hidden under the one it became', () => {
  storage.setItem(HIDDEN_KEY, JSON.stringify(['legacymovesets', 'nundo']));

  expect(loadHidden()).toEqual(['legacymoves', 'nundo']);
  expect(BUILT_IN_FILTERS.map(({ id }) => id)).toContain('legacymoves');
  expect(toggled(loadHidden(), 'legacymoves')).toEqual(['nundo']);
});

test('a built-in hidden is shown again by the same press', () => {
  expect(toggled([], 'nundo')).toEqual(['nundo']);
  expect(toggled(['apex', 'nundo'], 'nundo')).toEqual(['apex']);
  expect(toggled(toggled(['apex'], 'nundo'), 'nundo')).toEqual(['apex']);
});

test('folded panels are kept by id beside the filters, and a refusal says so', () => {
  // A first visit has nothing stored at all, which `null` tells from a stored empty list (= reader opened everything).
  expect(loadCollapsed()).toBeNull();
  expect(storeCollapsed([])).toBe(true);
  expect(loadCollapsed()).toEqual([]);

  expect(storeCollapsed(['results', 'filters'])).toBe(true);
  expect(loadCollapsed()).toEqual(['results', 'filters']);

  storage.setItem(COLLAPSED_KEY, JSON.stringify(['results', 7, null, { id: 'favourites' }]));

  expect(loadCollapsed()).toEqual(['results']);

  storage.refusesWrites = true;

  expect(storeCollapsed([])).toBe(false);
  expect(loadCollapsed()).toEqual(['results']);
});

test('a storage that cannot be read reads as a first visit', () => {
  storage.throws = true;

  expect(loadCollapsed()).toBeNull();
});

test('corrupt storage reads as a first visit rather than as the reader opening everything', () => {
  storage.setItem(COLLAPSED_KEY, 'not json');

  expect(loadCollapsed()).toBeNull();

  storage.setItem(COLLAPSED_KEY, JSON.stringify({ query: true }));

  expect(loadCollapsed()).toBeNull();
});

test("the built-in filters and the reader's own are one list by name, whatever the case of the names", () => {
  const builtIn = (label: string): BuiltInFilter => ({ id: label, label, note: '', query: '' });
  const saved = (label: string): OwnFilter => ({ label, fragment: '' });
  const labels = (builtIns: readonly BuiltInFilter[], theirs: readonly OwnFilter[]) =>
    allFilters(builtIns, theirs).map(({ label }) => label);

  expect(labels([builtIn('Nundo'), builtIn('Apex')], [saved('my shinies'), saved('Zygarde cells')])).toEqual([
    'Apex',
    'my shinies',
    'Nundo',
    'Zygarde cells',
  ]);

  // One of the reader's saved under a built-in's name sits after that built-in rather than taking its place.
  expect(allFilters([builtIn('Apex')], [saved('Apex')]).map((one) => 'builtIn' in one)).toEqual([true, false]);
});

test('the reader’s order is kept, and a refusal says so', () => {
  expect(ORDER_KEY).toBe('search:order');
  expect(loadOrder()).toEqual([]);
  expect(storeOrder(['builtin:nundo', 'own:shinies'])).toBe(true);
  expect(loadOrder()).toEqual(['builtin:nundo', 'own:shinies']);

  storage.setItem(ORDER_KEY, JSON.stringify(['builtin:apex', 7, null, { key: 'own:shinies' }]));

  expect(loadOrder()).toEqual(['builtin:apex']);

  storage.throws = true;

  expect(storeOrder(['builtin:apex'])).toBe(false);
  expect(loadOrder()).toEqual([]);
});

test('a built-in moved under an id since renamed stays where it was put under the one it became', () => {
  storage.setItem(ORDER_KEY, JSON.stringify(['own:legacymovesets', 'builtin:legacymovesets', 'builtin:apex']));

  // Only a built-in's id is read through: one of the reader's own named alike is theirs to keep.
  expect(loadOrder()).toEqual(['own:legacymovesets', 'builtin:legacymoves', 'builtin:apex']);
});

test('the filters picked to send are kept, read through renamed built-ins', () => {
  expect(PICKED_KEY).toBe('search:send');
  expect(loadPicked()).toEqual([]);
  expect(storePicked(['builtin:nundo', 'own:shinies'])).toBe(true);
  expect(loadPicked()).toEqual(['builtin:nundo', 'own:shinies']);

  storage.setItem(PICKED_KEY, JSON.stringify(['builtin:legacymovesets', 7, null, 'own:legacymovesets']));

  expect(loadPicked()).toEqual(['builtin:legacymoves', 'own:legacymovesets']);

  storage.throws = true;

  expect(storePicked(['builtin:apex'])).toBe(false);
  expect(loadPicked()).toEqual([]);
});

test('a filter stands in the order by its id or its name folded, so one of the reader’s and a built-in never mix', () => {
  const [apex] = allFilters(
    BUILT_IN_FILTERS.filter(({ id }) => id === 'apex'),
    [],
  );
  const [saved] = allFilters([], [{ label: 'Apex', fragment: '' }]);

  expect(apex && filterKey(apex)).toBe('builtin:apex');
  expect(saved && filterKey(saved)).toBe('own:apex');

  // Saving `apex` over `Apex` keeps its place, as saving it keeps its place in the list.
  expect(ownKey('APEX ')).toBe(ownKey('Apex'));
  expect(ownKey('🦄')).not.toBe(ownKey('🐉'));
});

test('a place in the order and a pick kept before symbols counted are still those of the filter they were', () => {
  const keptBefore = JSON.stringify(['own:nidoran', 'builtin:legacymovesets', 'own:bigones']);

  storeOwnFilters([own('Big ones', 'xxl'), own('Nidoran♀', 'shiny'), own('Nidoran♂', 'lucky')]);
  storage.setItem(ORDER_KEY, keptBefore);
  storage.setItem(PICKED_KEY, keptBefore);

  expect(loadOrder()).toEqual(['own:nidoran♀', 'builtin:legacymoves', 'own:bigones']);
  expect(loadPicked()).toEqual(['own:nidoran♀', 'builtin:legacymoves', 'own:bigones']);

  // One saved later under just the name they were kept by takes neither.
  storeOwnFilters([...loadOwnFilters(), own('Nidoran', 'xxs')]);

  expect(loadOrder()).toEqual(['own:nidoran♀', 'builtin:legacymoves', 'own:bigones']);
  expect(loadPicked()).toEqual(['own:nidoran♀', 'builtin:legacymoves', 'own:bigones']);
});

test('a filter named in emoji alone keeps its place too, though its key held the spaces and invisible marks in it', () => {
  storeOwnFilters([own('❤\uFE0F', 'shiny'), own('🦄 🐉', 'lucky'), own('👩\u200D🚀', 'xxl')]);
  storage.setItem(ORDER_KEY, JSON.stringify(['own:🦄 🐉', 'own:👩\u200D🚀', 'own:❤\uFE0F']));

  expect(loadOrder()).toEqual(['🦄 🐉', '👩\u200D🚀', '❤\uFE0F'].map(ownKey));
});

/** Three built-ins and two of the reader's own, which the order tests put in every order. */
const ordering: BuiltInFilter[] = ['Apex', 'Nundo', 'Tradeable'].map((label) => ({
  id: label.toLowerCase(),
  label,
  note: '',
  query: '',
}));
const mine: OwnFilter[] = [
  { label: 'Trade bait', fragment: '' },
  { label: 'Big ones', fragment: '' },
];
const ordered = (order: readonly string[]) => allFilters(ordering, mine, order).map(({ label }) => label);

test('the filters are in order by name before the reader moves any', () => {
  expect(ordered([])).toEqual(['Apex', 'Big ones', 'Nundo', 'Trade bait', 'Tradeable']);
});

test('a number in a filter’s name counts as one, so 500 is before 1500', () => {
  const numbered = ['CP 1500', 'CP 2500', 'CP 500', '4* 10', '4* 9'].map((label) => ({ label, fragment: '' }));

  expect(allFilters([], numbered).map(({ label }) => label)).toEqual(['4* 9', '4* 10', 'CP 500', 'CP 1500', 'CP 2500']);
});

test('the filters are in the reader’s order once they move one, with any it does not hold after the rest by name', () => {
  expect(ordered(['builtin:tradeable', 'own:tradebait', 'own:gone', 'builtin:apex'])).toEqual([
    'Tradeable',
    'Trade bait',
    'Apex',
    'Big ones',
    'Nundo',
  ]);
});

test('a filter the order holds twice is where it was first put', () => {
  expect(ordered(['builtin:nundo', 'builtin:apex', 'builtin:nundo'])).toEqual([
    'Nundo',
    'Apex',
    'Big ones',
    'Trade bait',
    'Tradeable',
  ]);
});

test('an order that lays the filters out by name says nothing, so it is stored as none', () => {
  expect(inNameOrder(ordering, mine, [])).toBe(true);
  expect(inNameOrder(ordering, mine, ['builtin:apex', 'own:bigones', 'builtin:nundo'])).toBe(true);
  expect(inNameOrder(ordering, mine, ['builtin:tradeable'])).toBe(false);

  // Big ones moved to the front, and then removed: what is left of the order is by name again.
  const front = ['own:bigones', 'builtin:apex', 'builtin:nundo', 'own:tradebait', 'builtin:tradeable'];
  const kept = mine.filter(({ label }) => label !== 'Big ones');

  expect(inNameOrder(ordering, mine, front)).toBe(false);
  expect(
    inNameOrder(
      ordering,
      kept,
      front.filter((key) => key !== 'own:bigones'),
    ),
  ).toBe(true);
});

test('a move stored draws the filters in the order it moved them to, and one saved after goes on the end', () => {
  const order = movedTo(allFilters(ordering, mine), filterKey, 'own:bigones', {
    key: 'builtin:tradeable',
    after: true,
  }).map(filterKey);

  expect(ordered(order)).toEqual(['Apex', 'Nundo', 'Trade bait', 'Tradeable', 'Big ones']);

  expect(
    allFilters(ordering, [...mine, { label: 'Aardvarks', fragment: '' }], order).map(({ label }) => label),
  ).toEqual(['Apex', 'Nundo', 'Trade bait', 'Tradeable', 'Big ones', 'Aardvarks']);
});

/** What each `filter(…)` finds by the filters in storage now, as the page reads them. */
const stored = () => lookup(loadOwnFilters());

test('a filter saved from an arrangement composes the string that arrangement did', () => {
  for (const builtIn of BUILT_IN_FILTERS) {
    const tree = builtInTree(builtIn);
    const fragment = toFragment({ ...emptyState(), tree });

    storeOwnFilters([{ label: builtIn.label, fragment }]);

    const [loaded] = loadOwnFilters();

    expect(compose({ tree: fromFragment(loaded?.fragment ?? '').tree, optimise: false }, stored()).query).toBe(
      compose({ tree, optimise: false }, stored()).query,
    );
  }
});

/** What Copy writes for a typed search, or null where Copy is off. */
const copied = (typed: string) => copiesAs(typed, stored());

/** One of the reader's filters holding a typed search. */
const own = (label: string, typed: string, hidden?: boolean): OwnFilter => ({
  label,
  fragment: toFragment({ ...emptyState(), tree: treeOf(typed) }),
  ...(hidden === undefined ? {} : { hidden }),
});

test('the storage keys keep their earlier names, so filters and hidden built-ins saved before load as they were', () => {
  expect(OWN_FILTERS_KEY).toBe('search:favourites');
  expect(HIDDEN_KEY).toBe('search:hidden-presets');

  storage.setItem(OWN_FILTERS_KEY, JSON.stringify([shiny]));
  storage.setItem(HIDDEN_KEY, JSON.stringify(['apex']));
  storage.setItem(COLLAPSED_KEY, JSON.stringify(['favourites', 'results']));

  expect(loadOwnFilters()).toEqual([shiny]);
  expect(loadHidden()).toEqual(['apex']);

  // The panel folded while it was called Favourites is the Filters panel folded.
  expect(loadCollapsed()).toEqual(['filters', 'results']);
});

test('two filters referred to are two pills, copy as both searches typed out, and find what those find', () => {
  const both = treeOf('filter(Apex) & filter(Nundo)');
  const typed = 'lugia,ho-oh & shadow,purified & research & 0attack & 0defense & 0hp';

  expect(layoutOf(both, stored()).parts).toEqual([
    { kind: 'atom', name: 'filter', value: 'Apex', negated: false },
    { kind: 'atom', name: 'filter', value: 'Nundo', negated: false },
  ]);

  expect(copied('filter(Apex) & filter(Nundo)')).toBe(copied(typed));
  expect(copied('filter(Apex) & filter(Nundo)')).not.toBeNull();

  // The pills stay references in the box and in the link, and are written out only for the game.
  expect(arranged(both)).toBe('filter(Apex) & filter(Nundo)');
  expect(fromFragment(toFragment({ ...emptyState(), tree: both })).tree).toEqual(both);

  for (const search of ['filter(Nundo)', 'filter(Apex)', 'filter(Tradeable) & shiny']) {
    const asked = expanded(treeOf(search), stored());

    expect(
      ROWS.map((row) => JUDGE(asked, row)),
      search,
    ).toEqual(ROWS.map((row) => JUDGE(builtInTreeOf(search), row)));
  }
});

/** The search a reference to one built-in names, typed out, beside whatever else the search holds. */
function builtInTreeOf(search: string) {
  const text = search.replace(/filter\(([^)]+)\)/gu, (_, label: string) => {
    const builtIn = BUILT_IN_FILTERS.find((one) => one.label === label);

    return `(${arranged(builtIn ? builtInTree(builtIn) : treeOf(''))})`;
  });

  return treeOf(text);
}

test('a filter ruled out is its search ruled out, as a bracketed group is', () => {
  expect(copied('!filter(Nundo)')).toBe(copied('!(0attack & 0defense & 0hp)'));
  expect(copied('!filter(Nundo) & shiny')).toBe('1-4attack,1-4defense,1-4hp & shiny');
});

test('a filter true of everything for a blank pill in an any matches nothing ruled out', () => {
  const blank: Node = { kind: 'range', id: 'cp', from: null, to: null, negated: false };
  const tree: Node = {
    kind: 'group',
    junction: 'all',
    parts: [{ kind: 'group', junction: 'any', parts: [treeOf('shiny'), blank] }],
  };

  storeOwnFilters([{ label: 'Open', fragment: toFragment({ ...emptyState(), tree }) }]);

  expect(copied('!filter(Open)')).toBe('shiny & !shiny');

  const asked = expanded(treeOf('!filter(Open)'), stored());

  expect(new Set(ROWS.map((row) => JUDGE(asked, row)))).toEqual(new Set(['no']));
});

test('a filter that searches for nothing finds no Pokémon ruled out, and Copy is off', () => {
  storeOwnFilters([{ label: 'By family', fragment: 'g=family' }, own('None', '!filter(All Pokémon)')]);

  const found = (search: string) => ROWS.filter((row) => JUDGE(expanded(treeOf(search), stored()), row) === 'yes');
  const shinies = ROWS.filter((row) => row.shiny);

  expect(shinies).not.toHaveLength(0);

  for (const [search, finds, local] of [
    ['!filter(All Pokémon)', [], '!filter(All Pokémon)'],
    ['!filter(By family)', [], '!filter(By family)'],
    ['filter(None)', [], 'filter(None)'],
    ['!filter(None)', ROWS, '!filter(None)'],
    ['shiny, !filter(All Pokémon)', shinies, '!filter(All Pokémon)'],
    ['shiny & !filter(All Pokémon)', [], '!filter(All Pokémon)'],
  ] as const) {
    expect(found(search), search).toEqual(finds);
    expect(copied(search), search).toBeNull();
    expect(clausesOf(treeOf(search), stored()).localOnly, search).toEqual([local]);
  }
});

test('a name the box cannot read inside filter(…) is one saving refuses, and every built-in can be read', () => {
  for (const name of ['Nundo', 'Special moves', 'Raid 5★', ' Rare ', '⭐']) {
    expect(referable(name), name).toBe(true);
  }

  for (const name of ['Raid: 5★', 'Best :)', 'a, b', 'x & y', '!rare']) {
    expect(referable(name), name).toBe(false);
  }

  expect(BUILT_IN_FILTERS.filter(({ label }) => !referable(label))).toEqual([]);
});

test('names of symbols alone are told apart, though they fold to nothing', () => {
  expect(sameName('🔥', '⭐')).toBe(false);
  expect(sameName('⭐', ' ⭐ ')).toBe(true);
  expect(withOwnFilter([own('🔥', 'shiny')], own('⭐', 'lucky')).map(({ label }) => label)).toEqual(['🔥', '⭐']);

  storeOwnFilters([own('🔥', 'shiny'), own('⭐', 'lucky')]);

  expect(copied('filter(⭐)')).toBe('lucky');
});

test('a blank pill in a filter does not stop it being ruled out', () => {
  const blank: Node = { kind: 'range', id: 'cp', from: null, to: null, negated: false };
  const tree: Node = { kind: 'group', junction: 'all', parts: [treeOf('shiny'), treeOf('lucky'), blank] };

  storeOwnFilters([{ label: 'Blank', fragment: toFragment({ ...emptyState(), tree }) }]);

  expect(copied('!filter(Blank)')).toBe(copied('!shiny,!lucky'));
  expect(copied('!filter(Blank) & 4*')).toBe('!shiny,!lucky & 4*');
});

test('a filter can refer to another, and saving one again changes every search that names it', () => {
  storeOwnFilters([own('Rare', 'filter(Nundo),shiny')]);

  expect(copied('filter(Rare) & lucky')).toBe(copied('(0attack&0defense&0hp),shiny & lucky'));

  storeOwnFilters([own('Rare', 'filter(Apex),shiny')]);

  expect(copied('filter(Rare) & lucky')).toBe(copied('(lugia,ho-oh & shadow,purified & research),shiny & lucky'));
});

test('a filter that would reach itself is refused at save, directly or through others', () => {
  const kept = [own('Rare', 'filter(Odd),shiny'), own('Odd', 'lucky')];

  expect(refersToItself(own('Rare', 'filter(Rare) & lucky'), kept)).toBe(true);
  expect(refersToItself(own('rare', 'filter(RARE)'), kept)).toBe(true);
  expect(refersToItself(own('Odd', 'filter(Rare)'), kept)).toBe(true);
  expect(refersToItself(own('Odd', 'filter(Nundo) & lucky'), kept)).toBe(false);
  expect(refersToItself(own('New', 'filter(Rare) & filter(Odd)'), kept)).toBe(false);

  // Saved under a built-in's name, one of the reader's wins, so naming that built-in in it is naming itself.
  expect(refersToItself(own('Apex', 'filter(Apex) & shiny'), kept)).toBe(true);
});

test('a filter that names itself without its symbols is refused at save as well', () => {
  const saved = [own('Nidoran♀', 'shiny')];

  expect(refersToItself(own('Nidoran♀', 'filter(nidoran) & lucky'), saved)).toBe(true);

  // The other Nidoran names the one saved first, not itself.
  expect(refersToItself(own('Nidoran♂', 'filter(nidoran) & lucky'), saved)).toBe(false);
});

test('a filter that names the one it is saved over gets what that held in its place', () => {
  const byFamily = { label: 'By family', fragment: 'g=family' };

  const kept = [
    own('Rare', 'shiny, lucky'),
    own('Odd', 'filter(Rare) & shadow'),
    byFamily,
    own('Any', 'filter(By family), shiny'),
  ];

  const saved = (label: string, typed: string) => withoutItself(own(label, typed), kept);

  for (const [label, typed, held] of [
    ['Rare', 'filter(Rare) & 4*', '(shiny, lucky) & 4*'],
    ['rare', '!filter(RARE), 4*', '(!shiny & !lucky), 4*'],
    ['Nundo', 'filter(Nundo) & shiny', '0attack & 0defense & 0hp & shiny'],

    // Through another, which goes on naming it, so it is opened up as well.
    ['Rare', 'filter(Odd) & 4*', '(shiny, lucky) & shadow & 4*'],

    // One that only lays the finds out holds no search.
    ['By family', 'filter(By family) & shiny', 'shiny'],
    ['By family', 'filter(By family)', ''],
    ['By family', '!filter(By family)', '!iv(0-45)'],

    // Any finds every Pokémon, so a search that rules it out finds none, and goes on finding none.
    ['By family', '!filter(Any)', 'shiny & !shiny'],

    // References to any other stay.
    ['Rare', 'filter(Rare) & filter(By family)', '(shiny, lucky) & filter(By family)'],
    ['Odd', 'filter(Rare) & 4*', 'filter(Rare) & 4*'],
  ] as const) {
    const filter = saved(label, typed);

    expect(fromFragment(filter.fragment).tree, `${typed} as ${label}`).toEqual(
      layoutOf(held === '' ? emptyTree() : treeOf(held), stored()),
    );
    expect(refersToItself(filter, kept)).toBe(false);
  }

  // The grouping and the order are the search's own, and the rest is as typed.
  const sorted = { ...byFamily, fragment: 'q=A1_Xfilter.By%2520family&g=family&o=cp', description: 'Mine' };

  expect(withoutItself(sorted, kept)).toEqual({ ...sorted, fragment: 'g=family&o=cp' });
});

test('a filter still refers to itself where its name finds none yet, or one in a loop', () => {
  const loop = [own('One', 'filter(Two) & shiny'), own('Two', 'filter(One) & lucky')];

  for (const [filter, kept] of [
    [own('New', 'filter(New) & shiny'), []],
    [own('One', 'filter(Two) & 4*'), loop],
  ] as const) {
    expect(refersToItself(withoutItself(filter, kept), kept)).toBe(true);
  }
});

test('a loop that reaches storage anyway is left as an unknown reference rather than expanded forever', () => {
  storeOwnFilters([own('One', 'filter(Two) & shiny'), own('Two', 'filter(One) & lucky')]);

  const { unknown } = clausesOf(treeOf('filter(One)'), stored());

  expect(unknown).toEqual(['One']);
  expect(copied('filter(One)')).toBeNull();
});

test('a name this browser holds no filter under is an unknown pill that turns Copy off', () => {
  const tree = treeOf('filter(Gone) & shiny');
  const composed = compose({ tree, optimise: false }, stored());

  expect(composed.unknown).toEqual(['Gone']);
  expect(composed.localOnly).toEqual([]);
  expect(copyable(composed)).toBe(false);
  expect(layoutOf(tree, stored()).parts[0]).toEqual({ kind: 'atom', name: 'filter', value: 'Gone', negated: false });

  // Saved, it resolves, in the same search with nothing else changed.
  storeOwnFilters([own('Gone', 'lucky')]);

  expect(copied('filter(Gone) & shiny')).toBe('lucky & shiny');
});

test('a name is matched folded, one of the reader’s wins over a built-in, and a hidden one still resolves', () => {
  expect(copied('filter(apex)')).toBe(copied('filter(Apex)'));
  expect(copied('filter(LEGACY MOVES)')).toBe(copied('filter(Legacy moves)'));

  storeOwnFilters([own('nundo', 'shiny', true)]);
  storeHidden(['apex']);

  expect(copied('filter(Nundo)')).toBe('shiny');
  expect(copied('filter(Apex)')).toBe(copied('lugia,ho-oh & shadow,purified & research'));
});

test('the first of the reader’s filters folding to a name wins over a later one, however they are listed', () => {
  storeOwnFilters([own('Nundo', 'shiny'), own('nundo', 'lucky')]);

  expect(copied('filter(Nundo)')).toBe('shiny');

  storeOwnFilters([own('nundo', 'lucky'), own('Nundo', 'shiny')]);

  expect(copied('filter(Nundo)')).toBe('lucky');
});

test('a name without its symbols finds the first filter saved with them, unless one has just that name', () => {
  storeOwnFilters([own('Nidoran♀', 'shiny'), own('Nidoran♂', 'lucky'), own('Nundo ⭐', 'xxl')]);

  expect(copied('filter(nidoran)')).toBe('shiny');
  expect(copied('filter(Nundo)')).toBe(copied('0attack & 0defense & 0hp'));

  storeOwnFilters([own('Nidoran♀', 'shiny'), own('Nidoran', 'lucky')]);

  expect(copied('filter(nidoran)')).toBe('lucky');
});

test('a name with a symbol no filter has is unknown, rather than the filter with another', () => {
  storeOwnFilters([own('Nidoran♀', 'shiny'), own('Fire', 'lucky')]);

  for (const name of ['Nidoran♂', 'Fire 🔥']) {
    expect(compose({ tree: treeOf(`filter(${name})`), optimise: false }, stored()).unknown).toEqual([name]);
  }
});

test('a name in quotes is the same filter, a filter always wanting its whole name', () => {
  storeOwnFilters([own('Nundo', 'shiny')]);

  expect(copied('filter("Nundo")')).toBe('shiny');
  expect(copied('filter("nundo") & lucky')).toBe('shiny & lucky');
  expect(compose({ tree: treeOf('filter("Gone")'), optimise: false }, stored()).unknown).toEqual(['Gone']);
});

test('a filter renamed keeps its place and all it had, and each that names it finds it still', () => {
  const kanto = { ...own('Kanto shinys', 'shiny & 1-151', true), description: 'For trades' };

  // The view and the description of one that names it are left as they are, and so is anything else so called.
  const naming = (name: string) => [
    own('Nested', `(lucky, (4* & !filter(${name}))) & filter(${name}) & nickname(kanto shinys) & filter(Apex)`),
    { ...viewed('Laid out', `filter(${name}) | group by species, form | sort by cp`), description: 'Kanto shinys' },
  ];

  // This one does not name it, so not even the part of it that is no longer a term goes.
  const other = { label: 'Other', fragment: 'q=A2_Tgone_Xfilter.Kanto' };

  for (const written of ['Kanto shinys', 'KANTO shinys', '"kanto-shinys"']) {
    const [nested, laid] = naming(written) as [OwnFilter, OwnFilter];
    const [nestedNow, laidNow] = naming('Kanto shinies') as [OwnFilter, OwnFilter];

    expect(withRenamedOwnFilter([nested, kanto, laid, other], 'Kanto shinys', 'Kanto shinies'), written).toEqual([
      nestedNow,
      { ...kanto, label: 'Kanto shinies' },
      laidNow,
      other,
    ]);
  }
});

test('a filter named without its symbols is still found once it is renamed, and no other is taken for it', () => {
  const named = own('Mine', 'filter(nidoran) & filter(Nidoran♂)');
  const list = [own('Nidoran♀', 'shiny'), own('Nidoran♂', 'lucky'), named];

  expect(withRenamedOwnFilter(list, 'Nidoran♀', 'Nidorina').at(-1)).toEqual(
    own('Mine', 'filter(Nidorina) & filter(Nidoran♂)'),
  );
  expect(withRenamedOwnFilter(list, 'Nidoran♂', 'Nidorino').at(-1)).toEqual(
    own('Mine', 'filter(nidoran) & filter(Nidorino)'),
  );
});

test('a filter renamed to one it names has that one’s search in its place, and the other goes', () => {
  const list = [own('Best', '4* & filter(Lucky ones)'), own('Lucky ones', 'lucky'), own('Both', 'filter(Best)')];

  expect(withRenamedOwnFilter(list, 'Best', 'lucky ones')).toEqual([
    own('lucky ones', '4* & lucky'),
    own('Both', 'filter(lucky ones)'),
  ]);
});

test('a filter holding a function the game has no search for turns Copy off as that function does', () => {
  storeOwnFilters([own('Gofest', 'costume(gofest) & shiny')]);

  const composed = compose({ tree: treeOf('filter(Gofest) & lucky'), optimise: false }, stored());

  expect(composed.localOnly).toEqual(['costume(gofest)']);
  expect(composed.unknown).toEqual([]);
  expect(copyable(composed)).toBe(false);
});

/** The page once `typed` is in the box, over a view the reader picked with the buttons. */
const page = (typed: string, chosen: View = emptyView()): State => {
  const { tree, said } = readBox(typed);

  return { ...emptyState(), tree: tree ?? emptyTree(), said, chosen };
};

/** The view a search typed in the box lays its results out in, with `theirs` as the reader's filters. */
const laidOut = (typed: string, theirs: readonly OwnFilter[] = [], chosen?: View) =>
  viewIn(page(typed, chosen), views(theirs));

/** What the box says of a page, its view tail with it. */
const boxed = ({ tree, said }: Boxed) => [arranged(tree), writeTail(said)].filter((part) => part !== '').join(' ');

/** One of the reader's filters, saved from a search as it is typed, its view tail with it. */
const viewed = (label: string, typed: string): OwnFilter => ({ label, fragment: toFragment(page(typed)) });

const ALL_POKEMON: View = {
  group: ['species', 'form', 'costume', 'shiny', 'alignment', 'max', 'background'],
  sort: linkSort('number'),
};

const FORMS_BY_CP: View = { group: ['species', 'form'], sort: linkSort('-cp') };
const mineByCp = viewed('Mine', 'shiny | group by species, form | sort by cp');

test('a reference lays the results out as pressing its filter does, where the search says nothing of its own', () => {
  expect(laidOut('filter(All Pokémon)')).toEqual(ALL_POKEMON);
  expect(laidOut('shiny & filter(all pokemon)')).toEqual(ALL_POKEMON);
  expect(laidOut('filter(Mine) & lucky', [mineByCp])).toEqual(FORMS_BY_CP);

  // One that says neither, as Apex does and one of the reader's saved with no view tail does, leaves the reader's own.
  for (const typed of ['shiny', 'filter(Apex)', 'filter(Shinies)', 'filter(Gone)']) {
    expect(laidOut(typed, [shiny]), typed).toEqual(emptyView());
    expect(laidOut(typed, [shiny], FORMS_BY_CP), typed).toEqual(FORMS_BY_CP);
  }

  // The search is the filter's all the same.
  expect(stored().get('apex')).toEqual(treeOf('lugia,ho-oh & shadow,purified & research'));
});

test('a view tail says each part it names over what a reference says', () => {
  expect(laidOut('filter(All Pokémon) | sort by !cp')).toEqual({ ...ALL_POKEMON, sort: linkSort('cp') });
  expect(laidOut('filter(All Pokémon) | group by species')).toEqual({ ...ALL_POKEMON, group: ['species'] });
  expect(laidOut('filter(All Pokémon) | group by nothing | sort by recent')).toEqual(emptyView());
  expect(laidOut('filter(Mine) | group by costume', [mineByCp])).toEqual({ ...FORMS_BY_CP, group: ['costume'] });
});

test('a filter that names another is laid out as that one is, but for what its own view tail says', () => {
  const theirs = [
    mineByCp,
    viewed('Outer', 'filter(Mine) & lucky'),
    viewed('By name', 'filter(Outer) | sort by name'),
    viewed('Round', 'filter(About)'),
    viewed('About', 'filter(Round) | sort by hp'),
  ];

  expect(laidOut('filter(Outer)', theirs)).toEqual(FORMS_BY_CP);
  expect(laidOut('filter(By name)', theirs)).toEqual({ ...FORMS_BY_CP, sort: linkSort('name') });

  // A list restored from elsewhere can have two name each other.
  expect(laidOut('filter(Round)', theirs)).toEqual({ group: [], sort: linkSort('-hp') });
});

test('a reference ruled out says nothing of the view', () => {
  expect(laidOut('!filter(All Pokémon)')).toEqual(emptyView());
  expect(laidOut('!filter(Mine) & filter(All Pokémon)', [mineByCp])).toEqual(ALL_POKEMON);
});

test('each part comes from the first filter the search names that has one', () => {
  expect(laidOut('filter(Mine) & filter(All Pokémon)', [mineByCp])).toEqual(FORMS_BY_CP);
  expect(laidOut('filter(All Pokémon), filter(Mine)', [mineByCp])).toEqual(ALL_POKEMON);

  const costumes = viewed('Costumes', 'lucky | group by costume');

  expect(laidOut('filter(Apex) & filter(Costumes) & filter(All Pokémon)', [costumes])).toEqual({
    group: ['costume'],
    sort: linkSort('number'),
  });
});

test('Count from a filter or the reader sorts nothing until something is grouped', () => {
  const counted = viewed('Counted', 'shiny | sort by !count');

  expect(laidOut('filter(Counted)', [counted])).toEqual(emptyView());
  expect(laidOut('filter(Counted) | group by form', [counted])).toEqual({ group: ['form'], sort: linkSort('count') });
});

test('the buttons change the reader’s own view, or the view tail where the search says that part', () => {
  const filters = views([]);
  const view: View = { group: ['form'], sort: linkSort('cp') };

  /** What the box says and what the reader has picked, once the buttons ask for `view`. */
  const pressed = (typed: string) => {
    const state = relaid(page(typed), view, filters);

    expect(viewIn(state, filters), typed).toEqual(view);

    return [boxed(state), writeTail(state.chosen)];
  };

  expect(pressed('shiny')).toEqual(['shiny', '| group by form | sort by !cp']);
  expect(pressed('shiny | sort by hp')).toEqual(['shiny | sort by !cp', '| group by form | sort by recent']);

  // The part the search has as it is wanted is left alone, and what a filter says is only overridden by the tail.
  expect(pressed('shiny | sort by !cp')).toEqual(['shiny | sort by !cp', '| group by form | sort by recent']);
  expect(pressed('filter(All Pokémon)')).toEqual([
    'filter(All Pokémon) | group by form | sort by !cp',
    '| group by nothing | sort by recent',
  ]);

  const regrouped = relaid(page('filter(All Pokémon)'), { ...ALL_POKEMON, group: ['form'] }, filters);

  expect(boxed(regrouped)).toBe('filter(All Pokémon) | group by form');
});

test('a filter opened up leaves its view in the tail, but for what a filter still named says', () => {
  const theirs = [mineByCp, viewed('Outer', 'filter(Mine) & lucky')];
  const known = lookup(theirs);

  const open = (typed: string) => {
    const was = page(typed);
    const tree = allOpened(was.tree, known);

    return boxed({ tree, said: saidOpened(was, tree, views(theirs)) });
  };

  expect(open('filter(Mine) & 4*')).toBe('shiny & 4* | group by species, form | sort by cp');
  expect(open('filter(Mine) | sort by name')).toBe('shiny | group by species, form | sort by name');
  expect(open('filter(Outer) | sort by name')).toBe('filter(Mine) & lucky | sort by name');
  expect(open('filter(Apex) | sort by name')).toMatch(/ \| sort by name$/);
});

test('a filter opened up keeps its view over what a filter still named says instead', () => {
  const inner = viewed('Inner', 'shiny | group by form | sort by name');
  const outer = viewed('Outer', 'filter(Inner) & lucky | group by species | sort by !cp');
  const filters = views([inner, outer]);
  const known = lookup([inner, outer]);

  /** The search with the filter its first pill names opened up, and whether its finds are laid out as they were. */
  const open = (typed: string) => {
    const was = page(typed);
    const tree = update(was.tree, [0], (node) => opened(node, known) ?? node);
    const now = { ...was, tree, said: saidOpened(was, tree, filters) };

    expect(viewIn(now, filters), typed).toEqual(viewIn(was, filters));

    return boxed(now);
  };

  // One it names itself, and one beside it.
  expect(open('filter(Outer)')).toBe('filter(Inner) & lucky | group by species | sort by !cp');
  expect(open('filter(Inner) & filter(Outer)')).toBe('shiny & filter(Outer) | group by form | sort by name');

  // Each part on its own.
  expect(open('filter(Outer) | sort by hp')).toBe('filter(Inner) & lucky | group by species | sort by hp');
});

test('a ruled-out filter opened up keeps its view over what a filter ruled out in it says, until collapsed', () => {
  const rest = viewed('Rest', '0* & !filter(Mine)');
  const filters = views([mineByCp, rest]);
  const held = new Map([['rest', fromFragment(rest.fragment).tree]]);
  const byRegion: View = { group: ['region'], sort: linkSort('-cp') };

  for (const [typed, chosen, tail] of [
    ['!filter(Rest)', emptyView(), '| group by nothing | sort by recent'],
    ['!filter(Rest)', { group: ['region'], sort: linkSort('name') }, '| group by region | sort by name'],
    ['!filter(Rest) | sort by hp', emptyView(), '| group by nothing | sort by hp'],

    // What the reader typed stays as it is collapsed, though they picked the same.
    ['!filter(Rest) | group by nothing', emptyView(), '| group by nothing | sort by recent'],

    // What the reader picked is what the filter in it says too, so there is nothing to keep.
    ['!filter(Rest)', FORMS_BY_CP, ''],
    ['!filter(Rest) & filter(Mine)', byRegion, ''],
  ] as const) {
    const was = page(typed, chosen);
    const open = allOpened(was.tree, held);
    const now = { ...was, tree: open, said: saidOpened(was, open, filters) };

    expect(writeTail(now.said), typed).toBe(tail);
    expect(viewIn(now, filters), typed).toEqual(viewIn(was, filters));

    const collapsed = { ...now, tree: was.tree, said: saidCollapsed(now, was.tree, filters, was.said) };

    expect(boxed(collapsed)).toBe(typed);
    expect(viewIn(collapsed, filters), typed).toEqual(viewIn(was, filters));
  }
});

test('a filter saved over itself keeps the view of the one whose search takes the place of its name', () => {
  const saved = (typed: string, kept: OwnFilter) =>
    boxed(fromFragment(withoutItself(viewed(kept.label, typed), [mineByCp, kept]).fragment));

  expect(saved('filter(Mine) & 4* | sort by name', mineByCp)).toBe(
    'shiny & 4* | group by species, form | sort by name',
  );

  expect(saved('!filter(Rest) & 4*', viewed('Rest', '0* & !filter(Mine)'))).toBe(
    '!0*,filter(Mine) & 4* | group by nothing | sort by recent',
  );
});

const legacy = BUILT_IN_FILTERS.find(({ label }) => label === 'Legacy moves');

test('a built-in pressed is one filter(…) pill naming it, which copies as its search does', () => {
  for (const builtIn of BUILT_IN_FILTERS) {
    const reference = referenceTo(builtIn, []);

    expect(reference, builtIn.label).toEqual(treeOf(`filter(${builtIn.label})`));
    expect(arranged(expanded(reference ?? treeOf(''), stored())), builtIn.label).toBe(arranged(builtInTree(builtIn)));
  }
});

test('a built-in that searches for nothing is pressed as its pill all the same, which asks nothing', () => {
  const every = BUILT_IN_FILTERS.find(({ id }) => id === 'allpokemon');

  expect(every && referenceTo(every, [])).toEqual(treeOf('filter(All Pokémon)'));
  expect(every && builtInTree(every)).toEqual(emptyTree());
  expect(copied('filter(All Pokémon) & shiny')).toBe('shiny');
});

test('one of the reader’s pressed is its search, or its pill where it only lays the finds out', () => {
  expect(boxed(ownPressed('Shiny', page('shiny | sort by cp')))).toBe('shiny | sort by cp');
  expect(boxed(ownPressed('By family', page('| group by family')))).toBe('filter(By family)');
});

test('a built-in that shares a name with one of the reader’s is pressed as its search, which the pill would not find', () => {
  expect(legacy).toBeDefined();

  if (legacy) {
    expect(referenceTo(legacy, [own('LEGACY MOVES', 'shiny')])).toBeNull();
    expect(referenceTo(legacy, [own('Luckies', 'lucky')])).not.toBeNull();
  }
});

test('a filter(…) pill opens up into the search it names, ruled out where it was, and one level only', () => {
  storeOwnFilters([own('Mine', 'filter(Nundo) & shiny')]);

  const known = stored();
  const pill = (typed: string) => layoutOf(treeOf(typed), known).parts[0] ?? treeOf('');

  expect(opened(pill('filter(Nundo)'), known)).toEqual(treeOf('0attack & 0defense & 0hp'));
  expect(opened(pill('!filter(Nundo)'), known)).toEqual(treeOf('!0attack,!0defense,!0hp'));
  expect(opened(pill('filter(Mine)'), known)).toEqual(treeOf('filter(Nundo) & shiny'));
  expect(opened(pill('filter(Gone)'), known)).toBeNull();
  expect(opened(pill('shiny'), known)).toBeNull();
});

/** A search with every filter in `names` that can be collapsed in it put back, written as the box writes it. */
function collapsedIn(typed: string, names: readonly string[], known = stored()) {
  const tree = layoutOf(treeOf(typed), known);

  return arranged(collapsible(tree, names, known).reduceRight<Node>(putBack, tree));
}

test('a filter opened up collapses back into its pill wherever it was', () => {
  storeOwnFilters([own('Either', 'fire,water'), own('One', 'shiny')]);

  const known = stored();

  for (const typed of [
    'filter(Tradeable)',
    'lucky & filter(Tradeable) & pikachu',
    '!filter(Nundo) & pikachu',
    'filter(Nundo),pikachu',
    '!filter(Nundo),pikachu',
    'filter(Either) & pikachu',
    'filter(Either),pikachu',
    'filter(One) & pikachu',
    'filter(Nundo) & filter(Tradeable)',
  ]) {
    const tree = layoutOf(treeOf(typed), known);
    const names = references(tree).map(({ value }) => value);

    expect(collapsedIn(arranged(layoutOf(allOpened(tree, known), known)), names), typed).toBe(arranged(tree));
  }
});

test('a filter collapses only once opened up, and only while its pills are as it has them', () => {
  const nundo = '0attack & 0defense & 0hp';

  expect(collapsedIn(`${nundo} & shiny`, ['Nundo'])).toBe('filter(Nundo) & shiny');

  for (const [typed, names] of [
    [nundo, []],
    [nundo, ['Gone', 'All Pokémon', 'Tradeable']],
    ['0attack & 0hp', ['Nundo']],
    ['0attack & !0defense & 0hp', ['Nundo']],
    ['0attack & 0defense & shiny & 0hp', ['Nundo']],
    ['0attack,0defense,0hp', ['Nundo']],
  ] as const) {
    expect(collapsedIn(typed, names), typed).toBe(typed);
  }
});

test('a filter opened up inside another collapses first, and pills two filters start with go to the longer one', () => {
  storeOwnFilters([own('Short', '0attack'), own('Outer', 'filter(Nundo) & shiny')]);

  const names = ['Short', 'Outer', 'Nundo'];

  expect(collapsedIn('0attack & 0defense & 0hp & shiny', names)).toBe('filter(Nundo) & shiny');
  expect(collapsedIn('filter(Nundo) & shiny', names)).toBe('filter(Outer)');
});
