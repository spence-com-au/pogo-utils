/**
 * What the page composes, and a link out and back in.
 *
 * A fragment is the one thing here a stranger writes, so most of this is about what arrives: a token that names no
 * term, an arity claiming more parts than there are, a nesting deeper than the stack would survive. The round trip
 * itself is swept rather than sampled — the encoding is a token stream with no brackets to match, which is exactly the
 * kind of thing that is right for the trees someone thought of.
 */

import { expect, test } from 'vitest';

import { all, any, keys, named, no, shape, treeOf, yes } from '../testing/search.js';
import {
  compose,
  copiesAs,
  copyable,
  dexFragment,
  emptyState,
  fromFragment,
  isPartial,
  nameFragment,
  builtInTree,
  builtInView,
  toFragment,
  type State,
} from './query.js';
import { layoutOf } from './layout.js';
import { current } from './optimise.js';
import { group, isGroup, NESTING, type Node } from './tree.js';
import { BUILT_IN_FILTERS, RANGES, TERMS_BY_ID, type BuiltInFilter } from './terms.js';
import type { View } from './view.js';

/** A state as the page would have it, with only the part a test is about spelled out. */
const state = (tree: Node, optimise = false): State => ({ ...emptyState(), tree, optimise });

/** The round trip as the page makes it: write the link, then read it back the way the router hands it over. */
const roundTrip = (chosen: State) => fromFragment(toFragment(chosen));

test('the clauses of the tree, joined, are the string', () => {
  // One `&` between clauses and nothing else: in-game search is a conjunction, and an arrangement in this form is
  // a list of its terms.
  expect(compose(state(all(yes('shiny')))).query).toBe('shiny');
  expect(compose(state(all(yes('shiny'), yes('lucky')))).query).toBe('shiny & lucky');
  expect(compose(state(all(yes('shiny'), any(yes('fire'), yes('water'))))).query).toBe('shiny & fire,water');

  const spread = compose(state(any(all(named('pikachu'), yes('shiny')), all(named('pumpkaboo'), yes('xxl')))));

  // A shiny Pikachu or an XXL Pumpkaboo, as the four clauses the game will take for it.
  expect(spread.query).toBe('pikachu,pumpkaboo & pikachu,xxl & shiny,pumpkaboo & shiny,xxl');
  expect(spread.clauses).toBe(4);
});

test('Compact writes the clauses with no spaces between them', () => {
  expect(compose(state(all(yes('shiny'), any(yes('fire'), yes('water'))), true)).query).toBe('shiny&fire,water');
});

test('an empty layout composes nothing', () => {
  expect(compose(emptyState()).query).toBe('');
  expect(compose(state(all(any(), all()))).query).toBe('');
});

test('a comma binds tighter than an ampersand, which is the one thing the string is read against', () => {
  /*
   * Stated rather than proved — Niantic's list never combines the two operators in an example — and the page does not
   * warn about it, a warning that would be on for every arrangement holding an `any` being furniture. So it is pinned
   * here instead: an `any` nested in the root composes one clause of alternatives, and that is only the search the
   * layout drew if the comma binds first.
   */
  expect(compose(state(all(yes('shiny'), any(yes('fire'), yes('water'))))).query).toBe('shiny & fire,water');
  expect(compose(state(all(yes('shiny'), yes('lucky')))).query).toBe('shiny & lucky');
  expect(compose(state(any(yes('fire'), yes('water')))).query).toBe('fire,water');
});

test('`copiesAs` is what Copy writes for typed text, and nothing where Copy is off', () => {
  expect(copiesAs('iv(37-45)')).toBe('3*,4*');
  expect(copiesAs('shiny&(fire,water)')).toBe('shiny & fire,water');

  // A function the game has no search for, and text that does not read, both leave Copy off.
  expect(copiesAs('species(saur)')).toBeNull();
  expect(copiesAs('shiny&(fire')).toBeNull();
  expect(copiesAs('')).toBeNull();
});

test('Copy is on only for a string that composes and holds nothing only the export can answer', () => {
  const at = (
    query: string,
    error: string | null = null,
    localOnly: readonly string[] = [],
    unknown: readonly string[] = [],
  ) => copyable({ query, error, localOnly, unknown });

  expect(at('shiny')).toBe(true);
  expect(at('')).toBe(false);
  expect(at('shiny', 'too wide')).toBe(false);
  expect(at('species(saur)', null, ['species(saur)'])).toBe(false);
  expect(at('filter(Mine)', null, [], ['Mine'])).toBe(false);
});

test('a query too wide to write says so and composes nothing', () => {
  const wide = any(...Array.from({ length: 11 }, (_, at) => all(named(`a${at}`), named(`b${at}`))));
  const broken = compose(state(wide));

  expect(broken.query).toBe('');
  expect(broken.error).not.toBeNull();
  expect(compose(state(all(yes('shiny')))).error).toBeNull();
});

test('Safe to transfer carries the buddy caveat and no other, so each IV span it rules out goes as the bars left over', () => {
  const builtIn = BUILT_IN_FILTERS.find(({ id }) => id === 'transfer');

  if (!builtIn) {
    throw new Error('`terms.js` carries no Safe to transfer built-in filter');
  }

  /*
   * The game ignores a negation on an IV term, so a `!4attack` keeping a high-IV Pokémon would put it on the list
   * instead. `clauses.js` sends each one as the bars left over and names any it cannot, so the caveats being the buddy
   * level's alone is what says every IV span the high-IV groups rule out reached the game as bars it reads.
   *
   * And the buddy caveat pinned here rather than only where the pattern is: `clauses.test.js` drives the pattern
   * through names a reader typed, which leaves the spelling this built-in filter composes untested, and this is the one
   * string the page says costs a shiny.
   */
  expect(compose(state(builtInTree(builtIn))).mishandled.map(({ term }) => term)).toEqual(['!buddy5']);
});

test('a built-in filter composes its query, or the clauses its brackets come to, with names only where it means them', () => {
  /*
   * Composing it back makes the string in `terms.js` the search the phone is sent. It cannot catch a misspelt term,
   * which reads as a name pill and writes back as typed, so `0atack` would pass that half: the names are pinned too,
   * and a new built-in filter fails here until its names are listed.
   */
  const meant: Record<string, readonly string[]> = {
    allpokemon: [],
    apex: ['lugia', 'ho-oh'],
    legacymoves: [
      'pikachu',
      '@grass knot',
      'grimer',
      'muk',
      'koffing',
      'weezing',
      '@1acid',
      'chansey',
      '@psybeam',
      'staryu',
      'starmie',
      'porygon',
      'pichu',
      '@quick attack',
      'shedinja',
      '@bite',
      'beldum',
      '@struggle',
      'dialga',
      '@roar of time',
      'palkia',
      '@spacial rend',
      'tornadus',
      '@bleakwind storm',
      'thundurus',
      '@wildbolt storm',
      'landorus',
      '@sandsear storm',
      'pawmi',
      '@brick break',
    ],
    nundo: [],
    transfer: [],
    specialmoves: ['@return', '@frustration', '@1special', '@2special', '@3special', 'smeargle'],
    tradeable: ['zygarde', 'eternatus', 'meltan', 'melmetal'],
  };

  /*
   * A built-in filter written with brackets the game has none of, and the clauses it goes out as. Legacy moves is the
   * species it names, then each of them ruled out unless it holds its move. Safe to transfer is each thing worth
   * keeping ruled out, with the shadows and each way round of the high IVs a clause apiece, the high IVs written as the
   * bars left over. Pinned to the character, so a string the reader pastes cannot grow for nothing.
   */
  const species =
    'pikachu,grimer,muk,koffing,weezing,chansey,staryu,starmie,porygon,pichu,shedinja,beldum,dialga,palkia';
  const transfer = [
    '!shiny',
    '!xxl',
    '!xxs',
    '!buddy5',
    '!hypertraining',
    '!candyxl',
    '!mythical',
    '!@special',
    '!background',
    '!costume',
    '!defender',
    '!gigantamax',
    '!languagetag',
    '!count1',
    '!#',
    '!favorite',
    '!shadow,!3*',
    '0-3attack,0-3defense,0-2hp',
    '0-3attack,0-2defense,0-3hp',
    '0-2attack,0-3defense,0-3hp',
  ];
  const sent: Record<string, string> = {
    legacymoves: [
      `${species},tornadus,thundurus,landorus,pawmi`,
      '!pikachu,@grass knot',
      '!grimer,@1acid',
      '!muk,@1acid',
      '!koffing,@1acid',
      '!weezing,@1acid',
      '!chansey,@psybeam',
      '!staryu,@quick attack',
      '!starmie,@quick attack',
      '!porygon,@quick attack',
      '!pichu,@quick attack',
      '!shedinja,@bite',
      '!beldum,@struggle',
      '!dialga,@roar of time',
      '!palkia,@spacial rend',
      '!tornadus,@bleakwind storm',
      '!thundurus,@wildbolt storm',
      '!landorus,@sandsear storm',
      '!pawmi,@brick break',
    ].join(' & '),
    transfer: transfer.join(' & '),
    specialmoves: [
      '@special',
      '!@return,@1special,@2special',
      '!@return,@1special,@3special',
      '!@frustration,@1special,@2special',
      '!@frustration,@1special,@3special',
      '!smeargle',
    ].join(' & '),
  };

  /*
   * And what Compact sends, each species as its dex number where that is no longer. Two keep a name: `porygon` reaches
   * Porygon2 and Porygon-Z as well, so `pory` is shorter than the three numbers, and `muk` is inside Pyukumuku's name,
   * a reading `dexOf` will not guess at. The pairs are shortened before they are written by species, so a move's
   * numbers run together over the gaps no other pair names, `!88-110` beside `@1acid`.
   */
  const compact: Record<string, string> = {
    allpokemon: '',
    apex: '249-250&shadow,purified&research',
    legacymoves: [
      '25,88,109-110,muk,113,120-121,172,pory,292,374,483,484,641,642,645,921',
      '!25,@grass knot',
      '!88-110,@1acid',
      '!muk,@1acid',
      '!113,@psybeam',
      '!120-172,@quick attack',
      '!pory,@quick attack',
      '!292,@bite',
      '!374,@struggle',
      '!483,@roar of time',
      '!484,@spacial rend',
      '!641,@bleakwind storm',
      '!642,@wildbolt storm',
      '!645,@sandsear storm',
      '!921,@brick break',
    ].join('&'),
    nundo: '0attack&0defense&0hp',
    transfer: transfer.join('&'),
    specialmoves: [
      '@special',
      '!@return,@1special,@2special',
      '!@return,@1special,@3special',
      '!@frustration,@1special,@2special',
      '!@frustration,@1special,@3special',
      '!sme',
    ].join('&'),
    tradeable: '!shadow&!traded&!zy&!ete&!mythical,808-809',
  };
  const nameTexts = (node: Node): string[] =>
    isGroup(node) ? node.parts.flatMap(nameTexts) : node.kind === 'name' ? [node.text] : [];
  expect(BUILT_IN_FILTERS.map(({ id }) => id)).toEqual(Object.keys(meant));
  expect(BUILT_IN_FILTERS.map(({ id }) => id)).toEqual(Object.keys(compact));

  for (const builtIn of BUILT_IN_FILTERS) {
    const tree = builtInTree(builtIn);

    expect(compose(state(tree)).query, builtIn.label).toBe(sent[builtIn.id] ?? builtIn.query);
    expect(current(state(layoutOf(tree), true)).query, builtIn.label).toBe(compact[builtIn.id]);
    expect(nameTexts(tree), builtIn.label).toEqual(meant[builtIn.id]);
  }
});

test("the Pokédex's links into this page arrive as the one name or dex number they asked for", () => {
  /*
   * `pokedex.tsx` offers *Search for it* and *Search its family*, and builds each link through `dexFragment` or
   * `nameFragment` rather than spelling the fragment at the call site. A fragment spelled there goes on saying so after
   * the page it points at has stopped reading it, and the only sign would be a link that opens with an empty layout.
   * This is that link followed.
   */
  for (const text of ['charmander', '+charmander', "farfetch'd", 'mr. mime']) {
    const arrived = fromFragment(nameFragment(text));

    expect({ text, shape: shape(arrived.tree), query: compose(arrived).query }).toEqual({
      text,
      shape: { all: [text] },
      query: text,
    });
  }

  // The pill the Search box reads out of a typed `151`, which finds Mew alone, where `mew` finds Mewtwo too.
  const numbered = fromFragment(dexFragment(151));

  expect(numbered).toEqual(state(treeOf('151')));
  expect(compose(numbered).query).toBe('151');
});

/*
 * The link. A fragment carries the arrangement as a token stream, a group writing how it joins and how many parts it
 * has, so reading one is a descent with a counter rather than a story about unbalanced brackets.
 */

test('an arrangement survives the round trip', () => {
  const chosen = state(
    all(
      yes('shiny'),
      no('lucky'),
      any(named('pikachu'), named('+charmander')),
      { kind: 'range', id: 'cp', from: 1500, to: null, negated: false },
      any(all(yes('fire'), { kind: 'range', id: 'dex', from: 1, to: 151, negated: true })),
    ),
    true,
  );

  expect(roundTrip(chosen)).toEqual(chosen);

  // The toggle travels as the one value that means it, so a link saying anything else arrives with it off rather than
  // on by accident.
  expect(fromFragment('s=1').optimise).toBe(true);
  expect(fromFragment('s=true').optimise).toBe(false);
});

test('the grouping and the sort travel in the link, and the defaults go unwritten', () => {
  const grouped: State = { ...state(all(yes('costume'))), group: ['species', 'form', 'costume'], sort: keys('count') };

  expect(toFragment(grouped)).toBe('q=A1_Tcostume&g=species,form,costume&o=count');
  expect(roundTrip(grouped)).toEqual(grouped);
  expect(roundTrip({ ...emptyState(), sort: keys('cp') })).toEqual({ ...emptyState(), sort: keys('cp') });

  // Ungrouped and Recent is what a link with neither opens in, so neither is written: a filter saved before the
  // two were carried is a link with neither, and opens the same.
  expect(toFragment(emptyState())).toBe('');
  expect(fromFragment('q=A1_Tshiny')).toMatchObject({ group: [], sort: keys('recent') });
});

test('a sort of many keys travels as each in turn, a reversed one with a `-` before it', () => {
  const sorting: State = { ...emptyState(), sort: keys('number,shiny,-cp') };

  expect(toFragment(sorting)).toBe('o=number,shiny,-cp');
  expect(roundTrip(sorting)).toEqual(sorting);

  // Recent the other way round is not the default, so it is written.
  expect(toFragment({ ...emptyState(), sort: keys('-recent') })).toBe('o=-recent');
});

test("a grouping from a stranger keeps the fields it can, each once and in the list's order", () => {
  expect(fromFragment('g=costume,species,species').group).toEqual(['species', 'costume']);
  expect(fromFragment('g=costume,types,,height').group).toEqual(['costume']);
  expect(fromFragment('g=costume,family').group).toEqual(['family', 'costume']);
  expect(fromFragment('g=').group).toEqual([]);

  // An order it does not know is dropped, as is Count with nothing to count, and a sort left with no key is Recent.
  expect(fromFragment('o=sideways').sort).toEqual(keys('recent'));
  expect(fromFragment('o=count').sort).toEqual(keys('recent'));
  expect(fromFragment('o=-').sort).toEqual(keys('recent'));
  expect(fromFragment('g=nonsense&o=count').sort).toEqual(keys('recent'));
  expect(fromFragment('g=shiny&o=count').sort).toEqual(keys('count'));
});

test('a sort from a stranger keeps the keys that order something, each order once', () => {
  expect(fromFragment('o=cp,sideways,-cp,-hp').sort).toEqual(keys('cp,-hp'));
  expect(fromFragment('o=number,,count,shiny').sort).toEqual(keys('number,shiny'));
  expect(fromFragment('g=species&o=number,count').sort).toEqual(keys('number,count'));

  // Recent leaves no two Pokémon level, so nothing after it could order anything.
  expect(fromFragment('o=number,-recent,cp').sort).toEqual(keys('number,-recent'));
});

test("a built-in filter sets the grouping and sort it names, and leaves the reader's where it names none", () => {
  const reader: View = { group: ['shiny'], sort: keys('cp') };
  const plain: BuiltInFilter = { id: 'plain', label: 'Plain', note: '', query: 'shiny' };

  // All Pokémon lays every Pokémon out a card to each variant in Pokédex order, and the rest leave the reader's view.
  for (const builtIn of BUILT_IN_FILTERS) {
    expect(builtInView(reader, builtIn), builtIn.label).toEqual(
      builtIn.id === 'allpokemon'
        ? { group: ['species', 'form', 'costume', 'shiny', 'alignment', 'max', 'background'], sort: keys('number') }
        : reader,
    );
  }

  expect(builtInView(reader, plain)).toEqual(reader);
  expect(builtInView(reader, { ...plain, group: ['costume', 'species'] })).toEqual({
    group: ['species', 'costume'],
    sort: keys('cp'),
  });
  expect(builtInView(reader, { ...plain, group: ['species'], sort: keys('count') })).toEqual({
    group: ['species'],
    sort: keys('count'),
  });

  // Count with no grouping orders nothing, whichever side the grouping was taken from.
  expect(builtInView({ group: [], sort: keys('recent') }, { ...plain, sort: keys('count') })).toEqual({
    group: [],
    sort: keys('recent'),
  });
  expect(builtInView(reader, { ...plain, group: [], sort: keys('count') })).toEqual({
    group: [],
    sort: keys('recent'),
  });
});

test('a name carries the characters the token stream uses for itself', () => {
  // `_` separates the tokens and `encodeURIComponent` leaves it alone, so a nickname holding one would otherwise end
  // its token early and the rest of the name would read as a pill of its own. `#` is both the game's "has any tag"
  // and the character a fragment begins with, and `%` is what the encoding escapes with.
  for (const text of ['my_shiny', 'a_b_c', '#', 'half%', 'é 50%_x', '#a=b']) {
    for (const negated of [false, true]) {
      const chosen = state(all(named(text, negated)));

      expect({ text, negated, back: roundTrip(chosen).tree }).toEqual({ text, negated, back: chosen.tree });
    }
  }
});

test('a link holds no pill whose text the game would read as more than one', () => {
  // A name holding an operator draws as one pill and goes to the game as several terms: `x,4*` is `x` OR `4*`.
  for (const text of ['x,4*', 'tag&more', 'a|b', 'a;b', 'type: null', '!pikachu', 'a!b', 'Mr. Mime (shiny)']) {
    expect({ text, back: shape(fromFragment(toFragment(state(all(named(text), yes('shiny'))))).tree) }).toEqual({
      text,
      back: { all: ['shiny'] },
    });
  }

  // An atom's value refuses the operators, and a stray bracket is refused as well: `tag(a)b` is not the one pill.
  expect(shape(fromFragment('q=A2_Xtag.a)b_Tshiny').tree)).toEqual({ all: ['shiny'] });
  expect(shape(fromFragment('q=A2_Xtag.a(b_Tshiny').tree)).toEqual({ all: ['shiny'] });
  expect(fromFragment('q=A1_Xtag.keep').tree).toEqual(
    all({ kind: 'atom', name: 'tag', value: 'keep', negated: false }),
  );
});

test('an empty arrangement is carried by no key at all', () => {
  expect(toFragment(emptyState())).toBe('');
  expect(toFragment(state(emptyTreeLike()))).toBe('');
  expect(shape(fromFragment('').tree)).toEqual({ all: [] });
});

/** An empty root, written out the long way so the test does not lean on `emptyState` for both halves. */
const emptyTreeLike = () => group('all', []);

test('a token that names nothing is dropped, and the parts after it are not shifted', () => {
  expect(TERMS_BY_ID.has('shiny')).toBe(true);
  expect(TERMS_BY_ID.has('sparkly')).toBe(false);

  // A group always consumes the parts it declared, dropped or not, so one bad pill cannot take the next one with it.
  expect(shape(fromFragment('q=A3_Tshiny_Tsparkly_Tlucky').tree)).toEqual({ all: ['shiny', 'lucky'] });
  expect(shape(fromFragment('q=A2_Tsparkly_Tlucky').tree)).toEqual({ all: ['lucky'] });
  expect(shape(fromFragment('q=A2_Rnope.1.2_Tlucky').tree)).toEqual({ all: ['lucky'] });
  expect(shape(fromFragment('q=A2_Zwhat_Tlucky').tree)).toEqual({ all: ['lucky'] });
});

test.each([
  ['a dropped token', 'q=A2_Tshiny_Tsparkly', true],
  ['a token cut short', 'q=A3_Tshiny_T!legendary_T!favor', true],
  ['a group with fewer parts than it declared', 'q=A3_Tshiny_T!legendary', true],
  ['a nested group with fewer parts', 'q=A2_Tshiny_O2_Tlucky', true],
  ['a nested group with a dropped token', 'q=A2_O2_Tlucky_Tsparkly_Tshiny', true],
  ['a group cut before its number', 'q=A2_Tshiny_O', true],
  ['a root cut before its number', 'q=A', true],
  ['a span cut before its second end', 'q=A2_Tshiny_Rcp.1500', true],
  ['a span cut before its first end', 'q=A2_Tshiny_Rcp', true],
  ['a token past the end of the root', 'q=Tshiny_Tlucky', true],
  ['no token it knows', 'q=garbage', true],
  ['every token read', 'q=A2_Tshiny_O2_Tlucky_T!legendary', false],
  ['a name', 'q=A1_Npikachu', false],
  ['a span', 'q=A2_Tshiny_Rcp.1500.2500', false],
  ['a span with its second end open', 'q=A1_Rcp.1500.', false],
  ['a span with its first end open', 'q=A1_Rcp..1500', false],
  ['no search', 'g=species', false],
])('a link with %s is read in part: %s is %s', (_, fragment, partial) => {
  expect(isPartial(fragment)).toBe(partial);
});

test('a bound from a stranger is clamped to the pill that could have produced it', () => {
  const dex = RANGES.find((range) => range.id === 'dex');
  const year = RANGES.find((range) => range.id === 'year');

  const first = (fragment: string) => {
    const { tree } = fromFragment(fragment);

    return isGroup(tree) ? tree.parts[0] : undefined;
  };

  expect([dex?.min, dex?.max]).toEqual([1, 1025]);
  expect([year?.min, year?.max]).toEqual([2016, 2099]);

  // An unclamped bound hands the game a span no pill could have made — `0-9999` out of a dex box that stops at 1025.
  expect(first('q=A1_Rdex.0.9999')).toEqual({
    kind: 'range',
    id: 'dex',
    from: 1,
    to: 1025,
    negated: false,
  });

  expect(first('q=A1_Ryear.1999.2020')).toEqual({
    kind: 'range',
    id: 'year',
    from: 2016,
    to: 2020,
    negated: false,
  });

  // A bound that is not a number is the empty box it looks like, which the writer then leaves open.
  expect(shape(fromFragment('q=A1_Rdex..151').tree)).toEqual({ all: ['-151'] });
  expect(shape(fromFragment('q=A1_Rdex.x.y').tree)).toEqual({ all: ['…'] });
});

test('an arity claiming more parts than there are is a short tree rather than a hang', () => {
  // Clamped to the tokens actually left, so a link claiming a billion parts reads the two it has and stops.
  expect(shape(fromFragment('q=A99999999_Tshiny_Tlucky').tree)).toEqual({ all: ['shiny', 'lucky'] });
  expect(shape(fromFragment('q=A2_Tshiny').tree)).toEqual({ all: ['shiny'] });
  expect(shape(fromFragment('q=Ax_Tshiny').tree)).toEqual({ all: [] });
});

test('a link nested deeper than the limit is refused on the way down rather than by the stack', () => {
  /*
   * The reader recurses once per group, so a link claiming ten thousand of them would exhaust the stack before
   * anything could refuse it — which is why the depth is checked before descending rather than measured afterwards.
   * Neither the layout nor the box can reach this, each holding a tree to `NESTING` groups: only a hand-made link can.
   */
  const deep = (count: number) => `q=${Array.from({ length: count }, () => 'A1').join('_')}_Tshiny`;

  const depth = (node: Node): number => (isGroup(node) && node.parts[0] ? 1 + depth(node.parts[0]) : 0);

  expect(depth(fromFragment(deep(NESTING)).tree)).toBe(NESTING);
  expect(depth(fromFragment(deep(10_000)).tree)).toBeLessThanOrEqual(NESTING);
  expect(compose(fromFragment(deep(10_000))).error).toBeNull();

  // The group dropped for its depth takes its own group's parts with it, so the root's second part is still `lucky`.
  const dropped = ['A2', ...Array.from({ length: NESTING - 1 }, () => 'A1'), 'A2', 'A1', 'Tshiny', 'Tshiny', 'Tlucky'];
  const { tree } = fromFragment(`q=${dropped.join('_')}`);
  const parts = isGroup(tree) ? tree.parts : [];

  expect(parts).toHaveLength(2);
  expect(parts[1]).toEqual({ kind: 'term', id: 'lucky', negated: false });
});

test('a tree nested exactly as deep as the limit survives the round trip, with the siblings after each group', () => {
  // Levels count out from the innermost group, which is level 0, and the junction alternates with them.
  const junction = (level: number) => (level % 2 === 0 ? 'all' : 'any');

  // A `lucky` after the group at every level, so a group dropped or misread anywhere would hand its parts to a sibling.
  const wrap = (node: Node, from: number, to: number): Node => {
    let wrapped = node;

    for (let level = from; level < to; level += 1) {
      wrapped = group(junction(level), [wrapped, no('lucky')]);
    }

    return wrapped;
  };

  const exact = wrap(yes('shiny'), 0, NESTING);

  expect(roundTrip(state(exact)).tree).toEqual(exact);

  // One level over the limit drops the innermost group and the `shiny` in it, and keeps every sibling after it.
  const { tree } = roundTrip(state(wrap(yes('shiny'), 0, NESTING + 1)));

  expect(tree).toEqual(wrap(group(junction(1), [no('lucky')]), 2, NESTING + 1));
});

/** Every tree of up to `size` nodes over two pills and both junctions, which is enough shapes to sweep. */
function* trees(size: number): Generator<Node> {
  if (size <= 1) {
    yield yes('shiny');
    yield no('lucky');
    yield named('pika_chu');
    yield { kind: 'range', id: 'cp', from: 100, to: null, negated: false };
    return;
  }

  for (const junction of ['all', 'any'] as const) {
    for (const one of trees(size - 1)) {
      yield group(junction, [one]);

      for (const two of trees(1)) {
        yield group(junction, [one, two]);
      }
    }
  }
}

test('every arrangement this writes, it reads back', () => {
  // The sweep rather than a handful, because the encoding is a flat token stream: an arity read one short or one long
  // puts the rest of the tree in the wrong place, and the result is still a tree.
  let swept = 0;

  for (const tree of trees(3)) {
    const chosen = state(group('all', [tree]));

    expect({ shape: shape(roundTrip(chosen).tree), query: compose(roundTrip(chosen)).query }).toEqual({
      shape: shape(chosen.tree),
      query: compose(chosen).query,
    });

    swept += 1;
  }

  // Derived from the generator's shape rather than transcribed, and exact rather than a floor: each level above the
  // pills is either junction over the level below alone or with one more pill, so `pills * (2 * (1 + pills)) ** 2` is
  // the whole sweep. A generator that quietly lost shapes would otherwise read as a pass.
  const pills = [...trees(1)].length;

  expect(swept).toBe(pills * (2 * (1 + pills)) ** 2);
});
