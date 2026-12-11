/**
 * The cards the Search box lays a query out as, and the trees that arrive in some other shape.
 *
 * The property everything here rests on is that laying a tree out never changes what it searches for: the string
 * composed from what the box draws has to be the string composed from the tree it came from.
 */

import { expect, test } from 'vitest';

import { all, any, named, no, shape, treeOf, yes } from '../testing/search.js';
import { asCards, cardsOf } from './cards.js';
import { compose, emptyState, fromFragment, toFragment } from './query.js';
import { CLAUSES, clausesOf } from './clauses.js';
import { isGroup, update, type Group, type Leaf, type Node } from './tree.js';

/** The cards a tree is laid out as, which every test here expects to exist. */
function cards(tree: Node): Group {
  const laid = asCards(tree);

  if (laid === null) {
    throw new Error('the tree spread past what a card can hold');
  }

  return laid;
}

const written = (tree: Node) => compose({ tree, optimise: false }).query;

test('a tree already in cards is kept as it was arranged', () => {
  const tree = all(yes('shiny'), any(yes('fire'), yes('water')), no('traded'));

  expect(cards(tree)).toEqual(tree);
});

test('an empty card goes, and a card of one alternative is that pill', () => {
  expect(shape(cards(all(any(), any(yes('fire')), named('pikachu'))))).toEqual({ all: ['fire', 'pikachu'] });
});

test('a link holding an empty group loads without it', () => {
  const { tree } = fromFragment('q=A2_O0_Npikachu');

  expect(shape(cards(tree))).toEqual({ all: ['pikachu'] });
});

test('a tree with brackets in it is kept as it was arranged, and writes the string its clauses come to', () => {
  const tree = treeOf('(pikachu&shiny),(pumpkaboo&xxl)');
  const laid = cards(tree);

  expect(shape(laid)).toEqual({ all: [{ any: [{ all: ['pikachu', 'shiny'] }, { all: ['pumpkaboo', 'xxl'] }] }] });
  expect(written(laid)).toBe(written(tree));
});

test('a group joined the way the one holding it is, or holding one part, says nothing apart from it', () => {
  expect(shape(cards(all(all(yes('shiny'), yes('lucky')), any(any(yes('fire'), yes('water')), yes('grass')))))).toEqual(
    { all: ['shiny', 'lucky', { any: ['fire', 'water', 'grass'] }] },
  );
  expect(shape(cards(any(all(yes('shiny')), yes('lucky'))))).toEqual({ all: [{ any: ['shiny', 'lucky'] }] });
});

test('an edit inside a pair keeps the pairs, and so does the link it is written to', () => {
  const laid = cards(treeOf('(pikachu&shiny),(grimer,muk&lucky)'));

  // The second pair's `muk` taken out, which leaves its species a pill of their own.
  const edited = cardsOf(update(laid, [0, 1, 0, 1], () => null));

  expect(shape(edited)).toEqual({ all: [{ any: [{ all: ['pikachu', 'shiny'] }, { all: ['grimer', 'lucky'] }] }] });
  expect(shape(cards(fromFragment(toFragment({ ...emptyState(), tree: edited })).tree))).toEqual(shape(edited));
});

test('a root joined with any is one card of alternatives', () => {
  expect(shape(cards(any(yes('shiny'), yes('lucky'))))).toEqual({ all: [{ any: ['shiny', 'lucky'] }] });
});

test('a tree spreading past what a search box takes has no cards', () => {
  const pairs = Array.from({ length: 12 }, (_, at) => all(named(`a${at}`), named(`b${at}`)));

  expect(asCards(any(...pairs))).toBeNull();
  expect(shape(cardsOf(any(...pairs)))).toEqual({ all: [] });
  expect(shape(cardsOf(all(yes('shiny'))))).toEqual({ all: ['shiny'] });
});

test('filling in an empty span can spread a search past what a search box takes, which the page refuses', () => {
  // Three OR'd groups of `side` pills multiply to `side`³ clauses, which fits; one pill more in a group does not. A
  // span with neither end set writes nothing, so it is that one pill more only once an end is filled in.
  const side = Math.floor(Math.cbrt(CLAUSES));
  const pills = (at: number) => Array.from({ length: side }, (_, index) => named(`g${at}p${index}`));
  const empty: Leaf = { kind: 'range', id: 'cp', from: null, to: null, negated: false };
  const laid = cards(any(all(...pills(0), empty), all(...pills(1)), all(...pills(2))));
  const filled = update(laid, [0, 0, side], (node) => (isGroup(node) ? node : { ...node, from: 1500 }));

  expect(asCards(filled)).toBeNull();
  expect(clausesOf(filled).error).toContain(String(CLAUSES));
});
