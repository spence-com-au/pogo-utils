/**
 * The layout the Search box draws a query as, and the trees that arrive in some other shape.
 *
 * The property everything here rests on is that laying a tree out never changes what it searches for: the string
 * composed from what the box draws has to be the string composed from the tree it came from.
 */

import { expect, test } from 'vitest';

import { all, any, named, no, shape, treeOf, yes } from '../testing/search.js';
import { asLayout, clausesOf, compose, layoutOf } from '../testing/with-built-ins.js';
import { wordsOf } from './layout.js';
import { CLAUSES } from './clauses.js';
import { emptyState, fromFragment, toFragment } from './link.js';
import { isGroup, laidOut, update, type Group, type Leaf, type Node } from './tree.js';

/** The layout a tree is drawn as, which every test here expects to exist. */
function layout(tree: Node): Group {
  const laid = asLayout(tree);

  if (laid === null) {
    throw new Error('the tree spread past what the layout can hold');
  }

  return laid;
}

const written = (tree: Node) => compose({ tree, optimise: false }).query;

test('a tree already laid out is kept as it was arranged', () => {
  const tree = all(yes('shiny'), any(yes('fire'), yes('water')), no('traded'));

  expect(layout(tree)).toEqual(tree);
});

test('an empty group goes, and a group of one alternative is that pill', () => {
  expect(shape(layout(all(any(), any(yes('fire')), named('pikachu'))))).toEqual({ all: ['fire', 'pikachu'] });
});

test('a link holding an empty group loads without it', () => {
  const { tree } = fromFragment('q=A2_O0_Npikachu');

  expect(shape(layout(tree))).toEqual({ all: ['pikachu'] });
});

test('a tree with brackets in it is kept as it was arranged, and writes the string its clauses come to', () => {
  const tree = treeOf('(pikachu&shiny),(pumpkaboo&xxl)');
  const laid = layout(tree);

  expect(shape(laid)).toEqual({ all: [{ any: [{ all: ['pikachu', 'shiny'] }, { all: ['pumpkaboo', 'xxl'] }] }] });
  expect(written(laid)).toBe(written(tree));
});

test('a group joined the way the one holding it is, or holding one part, says nothing apart from it', () => {
  expect(
    shape(layout(all(all(yes('shiny'), yes('lucky')), any(any(yes('fire'), yes('water')), yes('grass'))))),
  ).toEqual({ all: ['shiny', 'lucky', { any: ['fire', 'water', 'grass'] }] });
  expect(shape(layout(any(all(yes('shiny')), yes('lucky'))))).toEqual({ all: [{ any: ['shiny', 'lucky'] }] });
});

test('an edit inside a pair keeps the pairs, and so does the link it is written to', () => {
  const laid = layout(treeOf('(pikachu&shiny),(grimer,muk&lucky)'));

  // The second pair's `muk` taken out, which leaves its species a pill of their own.
  const edited = layoutOf(update(laid, [0, 1, 0, 1], () => null));

  expect(shape(edited)).toEqual({ all: [{ any: [{ all: ['pikachu', 'shiny'] }, { all: ['grimer', 'lucky'] }] }] });
  expect(shape(layout(fromFragment(toFragment({ ...emptyState(), tree: edited })).tree))).toEqual(shape(edited));
});

test('a root joined with any is one group of alternatives', () => {
  expect(shape(layout(any(yes('shiny'), yes('lucky'))))).toEqual({ all: [{ any: ['shiny', 'lucky'] }] });
});

test('a tree spreading past what a search box takes has no layout', () => {
  const pairs = Array.from({ length: 12 }, (_, at) => all(named(`a${at}`), named(`b${at}`)));

  expect(asLayout(any(...pairs))).toBeNull();
  expect(shape(layoutOf(any(...pairs)))).toEqual({ all: [] });
  expect(shape(layoutOf(all(yes('shiny'))))).toEqual({ all: ['shiny'] });
});

test('a bracket the box takes out does not hide a pill every alternative shares from the cap', () => {
  // Ten alternatives spread past the cap unless the `shiny` each asks for is lifted out of them, and the first one's
  // extra brackets would keep it from being seen as shared: a bracket inside it, or a group of one around it, which a
  // link's `O1` token restores.
  const types = ['water', 'grass', 'electric', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic'];
  const alternatives = types.map((type) => `(shiny&${type})`).join(',');
  const others = types.map((type) => all(yes('shiny'), yes(type)));
  const first = all(yes('shiny'), yes('fire'), yes('lucky'));
  const plain = written(layout(any(first, ...others)));

  expect(written(layout(treeOf(`((shiny&fire)&lucky),${alternatives}`)))).toBe(plain);
  expect(written(layout(any(any(first), ...others)))).toBe(plain);
});

test('a search that fits only by a bracket the box takes out is refused, and the tree laid out says why', () => {
  // The nine pills two alternatives share are lifted out of the bracket holding them, which fits beside a third of
  // eleven pills. Laid out, the bracket is gone and the three alternatives share nothing, which spreads past the cap.
  // Built by hand, as a link can carry it: typed, the reader lays the bracket into the `any` around it as the box does.
  const shared = Array.from({ length: 9 }, (_, at) => named(`s${at}`));
  const third = all(...Array.from({ length: 11 }, (_, at) => named(`c${at}`)));
  const tree = any(any(all(...shared, named('a')), all(...shared, named('b'))), third);

  expect(asLayout(tree)).toBeNull();
  expect(clausesOf(tree).error).toBeNull();
  expect(clausesOf(laidOut(tree)).error).toMatch(/too long/);
});

test('a filter is measured by the search it holds, so one spreading a search past the cap is refused', () => {
  // Nine OR'd pairs beside a `filter(…)` pill spread to 2⁹ clauses with the pill as one, which fits, and to twice that
  // with the pill as the two clauses its filter holds, which does not.
  const pairs = Array.from({ length: 9 }, (_, at) => all(named(`a${at}`), named(`b${at}`)));
  const tree = any(treeOf('filter(Two)'), ...pairs);
  const two = new Map([['two', all(named('x'), named('y'))]]);
  const one = new Map([['two', any(named('x'), named('y'))]]);

  expect(asLayout(tree, two)).toBeNull();
  expect(shape(layoutOf(tree, two))).toEqual({ all: [] });
  expect(clausesOf(laidOut(tree), two).error).toMatch(/too long/);

  expect(asLayout(tree, one)).not.toBeNull();
  expect(clausesOf(laidOut(tree), one).error).toBeNull();
});

test('a filter is measured as the one pill it is as well, which is how the Search box writes it', () => {
  // Every alternative asks for the same ten pills once the filter is its search, which lifts them out into 11 clauses.
  // With the filter one pill they are not shared by every alternative, so three alternatives of eleven spread to 11³.
  const shared = Array.from({ length: 10 }, (_, at) => named(`s${at}`));
  const tree = any(treeOf('filter(Wide)'), ...['b', 'c', 'd'].map((last) => all(...shared, named(last))));
  const wide = new Map([['wide', all(...shared, named('a'))]]);

  expect(asLayout(tree, wide)).toBeNull();
  expect(clausesOf(laidOut(tree), wide).error).toMatch(/too long/);
});

test('filling in an empty span can spread a search past what a search box takes, which the page refuses', () => {
  // Three OR'd groups of `side` pills multiply to `side`³ clauses, which fits; one pill more in a group does not. A
  // span with neither end set writes nothing, so it is that one pill more only once an end is filled in.
  const side = Math.floor(Math.cbrt(CLAUSES));
  const pills = (at: number) => Array.from({ length: side }, (_, index) => named(`g${at}p${index}`));
  const empty: Leaf = { kind: 'range', id: 'cp', from: null, to: null, negated: false };
  const laid = layout(any(all(...pills(0), empty), all(...pills(1)), all(...pills(2))));
  const filled = update(laid, [0, 0, side], (node) => (isGroup(node) ? node : { ...node, from: 1500 }));

  expect(asLayout(filled)).toBeNull();
  expect(clausesOf(filled).error).toMatch(/too long/);
});

test.each([
  ['shiny', 'Shiny'],
  ['!lucky', '!Lucky'],
  ['fire,water', 'Type: Fire or Type: Water'],
  ['shiny & (pikachu, (cp1500- & !filter("Trade fodder")))', 'Shiny and (pikachu or (cp1500- and !Trade fodder))'],
  ['@hydro pump & costume(gofest)', 'Move: hydro pump and costume(gofest)'],
  ['', ''],
])('`%s` reads as %s in a title', (search, words) => {
  expect(wordsOf(search === '' ? all() : layout(treeOf(search)))).toBe(words);
});

test('a pill with nothing written yet is left out of a title, with the brackets it was the reason for', () => {
  const unwritten: Leaf = { kind: 'range', id: 'cp', from: null, to: null, negated: false };

  expect(wordsOf(all(unwritten, any(yes('shiny'), yes('lucky'))))).toBe('Shiny or Lucky');
});
