/**
 * The cards the Search box lays a query out as, and the trees that arrive in some other shape.
 *
 * The property everything here rests on is that laying a tree out as cards never changes what it searches for: a card
 * is a clause, so the string composed from the cards has to be the string composed from the tree they came from.
 */

import { expect, test } from 'vitest';

import { all, any, named, no, shape, treeOf, yes } from '../testing/search.js';
import { asCards, cardsOf, holdsBoxes, pillsOf, spelled } from './cards.js';
import { spreadOut } from './clauses.js';
import { current } from './optimise.js';
import { compose, emptyState, fromFragment, presetTree, toFragment } from './query.js';
import { PRESETS } from './terms.js';
import { group, update, type Group, type Node } from './tree.js';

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
  const tree = treeOf('(pikachu & (shiny,(pumpkaboo&xxl))), lucky');
  const laid = cards(tree);

  expect(holdsBoxes(laid)).toBe(false);
  expect(laid.parts.every((card) => pillsOf(card).length > 0)).toBe(true);
  expect(written(laid)).toBe(written(tree));
});

test("OR'd boxes of pills are drawn as written, and write the clauses the spread-out cards do", () => {
  const tree = treeOf('(pikachu&shiny),(pumpkaboo,gourgeist&xxl)');
  const laid = cards(tree);

  expect(shape(laid)).toEqual({
    all: [{ any: [{ all: ['pikachu', 'shiny'] }, { all: [{ any: ['pumpkaboo', 'gourgeist'] }, 'xxl'] }] }],
  });
  expect(holdsBoxes(laid)).toBe(true);
  expect(written(laid)).toBe(written(tree));
});

/** Legacy moves, laid out as a preset is on its way into the box. */
const legacy = () => {
  const preset = PRESETS.find(({ id }) => id === 'legacymoves');

  if (preset === undefined) {
    throw new Error('no Legacy moves preset');
  }

  return cards(presetTree(preset));
};

/** The boxes of a one-card layout of OR'd boxes. */
const boxesOf = (laid: Group) => {
  const [only] = laid.parts;

  if (laid.parts.length !== 1 || only === undefined || only.kind !== 'group') {
    throw new Error('not one card of boxes');
  }

  return only.parts;
};

test('Legacy moves is eleven boxes of species and move joined by OR, and copies the clauses it always did', () => {
  const laid = legacy();
  const boxes = boxesOf(laid);

  expect(boxes).toHaveLength(11);
  expect(shape(boxes[0] as Node)).toEqual({ all: ['pikachu', '@grass knot'] });
  expect(shape(boxes[1] as Node)).toEqual({ all: [{ any: ['grimer', 'muk', 'koffing', 'weezing'] }, '@1acid'] });

  // The clauses the box drew before it drew boxes, which Copy goes on writing.
  const clauses = spreadOut(laid) ?? [];
  const before = group(
    'all',
    clauses.map((pills) => (pills.length === 1 ? (pills[0] as Node) : group('any', pills))),
  );

  expect(compose({ tree: laid, optimise: false }).query).toBe(compose({ tree: before, optimise: false }).query);
  expect(current({ tree: laid, optimise: true }).query).toBe(current({ tree: before, optimise: true }).query);
});

test('a link or a favourite of boxes comes back as the same boxes', () => {
  const laid = legacy();
  const back = fromFragment(toFragment({ ...emptyState(), tree: laid }));

  expect(cards(back.tree)).toEqual(laid);
});

test('boxes spelled out as text read back as the same boxes, and a clause typed after them goes beside them', () => {
  const laid = legacy();

  expect(cards(treeOf(spelled(laid)))).toEqual(laid);

  const added = cards(treeOf(`${spelled(laid)} & shiny`));

  expect(added.parts).toHaveLength(2);
  expect(added.parts[0]).toEqual(laid.parts[0]);
  expect(shape(added.parts[1] as Node)).toBe('shiny');
});

test('a pill in a box is ruled out in place, and the boxes stay', () => {
  const edited = cardsOf(update(legacy(), [0, 1, 1], (node) => ({ ...node, negated: true }) as Node));

  expect(shape(boxesOf(edited)[1] as Node)).toEqual({
    all: [{ any: ['grimer', 'muk', 'koffing', 'weezing'] }, '!@1acid'],
  });
  expect(boxesOf(edited)).toHaveLength(11);
});

test('a pill taken out of a box leaves the rest of it, and a box of one pill is that pill', () => {
  const lessMuk = cardsOf(update(legacy(), [0, 1, 0, 1], () => null));

  expect(shape(boxesOf(lessMuk)[1] as Node)).toEqual({ all: [{ any: ['grimer', 'koffing', 'weezing'] }, '@1acid'] });

  const lessMove = cardsOf(update(legacy(), [0, 0, 1], () => null));

  expect(shape(boxesOf(lessMove)[0] as Node)).toBe('pikachu');
  expect(boxesOf(lessMove)).toHaveLength(11);
});

test('a box emptied of its group of alternatives one pill at a time keeps its move', () => {
  let laid = legacy();

  for (let left = 4; left > 1; left -= 1) {
    laid = cardsOf(update(laid, [0, 1, 0, 0], () => null));
  }

  // The last species is a pill of the box's own now, the group of one it was left in having gone.
  expect(shape(boxesOf(laid)[1] as Node)).toEqual({ all: ['weezing', '@1acid'] });

  laid = cardsOf(update(laid, [0, 1, 0], () => null));

  // `@1acid` on its own beside ten pairs spreads past what a search box takes, which is said rather than the box
  // emptied under the reader.
  expect(shape(boxesOf(laid)[1] as Node)).toBe('@1acid');
  expect(compose({ tree: laid, optimise: false }).error).not.toBeNull();
});

test('cards with no box in them hold no boxes', () => {
  expect(holdsBoxes(cards(all(yes('shiny'), any(yes('fire'), yes('water')))))).toBe(false);
});

test('a root joined with any is one card of alternatives', () => {
  expect(shape(cards(any(yes('shiny'), yes('lucky'))))).toEqual({ all: [{ any: ['shiny', 'lucky'] }] });
});

test('a tree spreading past what a search box takes has no cards', () => {
  const deep = Array.from({ length: 12 }, (_, at) =>
    all(named(`a${at}`), any(named(`b${at}`), all(named(`c${at}`), named(`d${at}`)))),
  );

  expect(asCards(any(...deep))).toBeNull();
  expect(shape(cardsOf(any(...deep)))).toEqual({ all: [] });
  expect(shape(cardsOf(all(yes('shiny'))))).toEqual({ all: ['shiny'] });
});

test('boxes spreading past what a search box takes are drawn all the same, and refused a string', () => {
  const pairs = Array.from({ length: 12 }, (_, at) => all(named(`a${at}`), named(`b${at}`)));
  const laid = cards(any(...pairs));

  expect(boxesOf(laid)).toHaveLength(12);
  expect(compose({ tree: laid, optimise: false }).error).not.toBeNull();
});
