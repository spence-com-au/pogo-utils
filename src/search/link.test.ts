/**
 * A link out and back in.
 *
 * A fragment is the one thing here a stranger writes, so most of this is about what arrives: a token that names no
 * term, an arity claiming more parts than there are, a nesting deeper than the stack would survive. The round trip
 * itself is swept rather than sampled — the encoding is a token stream with no brackets to match, which is exactly the
 * kind of thing that is right for the trees someone thought of.
 *
 * A fragment carries the arrangement as a token stream, a group writing how it joins and how many parts it has, so
 * reading one is a descent with a counter rather than a story about unbalanced brackets.
 */

import { expect, test } from 'vitest';

import { all, any, keys, named, no, shape, treeOf, yes } from '../testing/search.js';
import { compose } from '../testing/with-built-ins.js';
import { dexFragment, emptyState, fromFragment, isPartial, nameFragment, toFragment, type State } from './link.js';
import { RANGES, TERMS_BY_ID } from './terms.js';
import { group, isGroup, NESTING, type Node } from './tree.js';
import { emptyView } from './view.js';

/** A state as the page would have it, with only the part a test is about spelled out. */
const state = (tree: Node, optimise = false): State => ({ ...emptyState(), tree, optimise });

/** The round trip as the page makes it: write the link, then read it back the way the router hands it over. */
const roundTrip = (chosen: State) => fromFragment(toFragment(chosen));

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

test('what the search says of the view travels in the link, and what it leaves unsaid goes unwritten', () => {
  const grouped: State = {
    ...state(all(yes('costume'))),
    said: { group: ['species', 'form', 'costume'], sort: keys('count') },
  };

  expect(toFragment(grouped)).toBe('q=A1_Tcostume&g=species,form,costume&o=count');
  expect(roundTrip(grouped)).toEqual(grouped);
  expect(roundTrip({ ...emptyState(), said: { sort: keys('cp') } })).toEqual({
    ...emptyState(),
    said: { sort: keys('cp') },
  });

  // Saying no groups or Recent is not the same as saying nothing, so each is written.
  const plain: State = { ...emptyState(), said: { group: [], sort: keys('recent') } };

  expect(toFragment(plain)).toBe('g=nothing&o=recent');
  expect(roundTrip(plain)).toEqual(plain);

  expect(toFragment(emptyState())).toBe('');
  expect(fromFragment('q=A1_Tshiny')).toMatchObject({ said: {}, chosen: emptyView() });
});

test('the view picked with the buttons travels apart from what the search says, and the defaults go unwritten', () => {
  const picked: State = {
    ...state(all(yes('costume'))),
    said: { sort: keys('cp') },
    chosen: { group: ['species', 'form'], sort: keys('count') },
  };

  expect(toFragment(picked)).toBe('q=A1_Tcostume&o=cp&vg=species,form&vo=count');
  expect(roundTrip(picked)).toEqual(picked);
  expect(toFragment({ ...emptyState(), chosen: { group: [], sort: keys('-recent') } })).toBe('vo=-recent');
});

test('a sort of many keys travels as each in turn, a reversed one with a `-` before it', () => {
  const sorting: State = { ...emptyState(), said: { sort: keys('number,shiny,-cp') } };

  expect(toFragment(sorting)).toBe('o=number,shiny,-cp');
  expect(roundTrip(sorting)).toEqual(sorting);
});

test("a grouping from a stranger keeps the fields it can, each once and in the list's order", () => {
  expect(fromFragment('g=costume,species,species').said.group).toEqual(['species', 'costume']);
  expect(fromFragment('g=costume,types,,height').said.group).toEqual(['costume']);
  expect(fromFragment('vg=costume,family').chosen.group).toEqual(['family', 'costume']);

  // With no field or order it knows, a link says nothing of the view.
  for (const fragment of ['g=', 'g=types', 'o=sideways', 'o=-', 'o=', 'vg=types&vo=sideways']) {
    expect(fromFragment(fragment), fragment).toEqual(emptyState());
  }
});

test('a sort from a stranger keeps the keys that order something, each order once', () => {
  expect(fromFragment('o=cp,sideways,-cp,-hp').said.sort).toEqual(keys('cp,-hp'));
  expect(fromFragment('vo=number,,count,shiny').chosen.sort).toEqual(keys('number,count,shiny'));

  // Recent leaves no two Pokémon level, so nothing after it could order anything.
  expect(fromFragment('o=number,-recent,cp').said.sort).toEqual(keys('number,-recent'));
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

test('a link holding a range as a name opens as the range the same text is when typed', () => {
  // The box writes no such link, so it is one made by hand or kept from before the game's phrase was a range here.
  for (const text of ['candykm5-', 'cp10-', 'CP10-', '25', '-25', 'mega', '3attack', '!candykm5-', '!3attack']) {
    expect({ text, tree: fromFragment(`q=A1_N${text}`).tree }).toEqual({ text, tree: treeOf(text) });
  }

  // Text that only holds a span is a name typed, and so it is here.
  for (const text of ['cp10x', 'sparky 25', 'cp', '#25', '@25', '+25']) {
    expect(fromFragment(nameFragment(text)).tree).toEqual(all(named(text)));
  }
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
