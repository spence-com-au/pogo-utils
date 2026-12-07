/**
 * The cards the Search box lays a query out as, and the trees that arrive in some other shape.
 *
 * The property everything here rests on is that laying a tree out as cards never changes what it searches for: a card
 * is a clause, so the string composed from the cards has to be the string composed from the tree they came from.
 */

import { expect, test } from 'vitest';

import { all, any, named, no, shape, yes } from '../testing/search.js';
import { asCards, cardsOf, pillsOf } from './cards.js';
import { compose, fromFragment } from './query.js';
import { read } from './parse.js';
import { type Group, type Node } from './tree.js';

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

test('a tree deeper than cards is multiplied out into the clauses its string is written as', () => {
  const tree = read('(pikachu&shiny),(pumpkaboo&xxl)').tree;

  if (tree === null) {
    throw new Error('the query did not parse');
  }

  const laid = cards(tree);

  expect(laid.parts.every((card) => pillsOf(card).length > 0)).toBe(true);
  expect(written(laid)).toBe(written(tree));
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
