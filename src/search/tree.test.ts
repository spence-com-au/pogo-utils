/**
 * What a pill writes, and the path edits the layout is changed through.
 *
 * `leafText` is asserted against `terms.js` rather than against literals, for the reason `optimise.test.ts` gives: a
 * renamed id or a moved ceiling leaves a test asserting nothing, and that reads exactly like a pass.
 */

import { expect, test, vi } from 'vitest';

import { all, any, named, no, range, shape, yes } from '../testing/search.js';
import { read } from './parse.js';
import { builtInTree, fromFragment } from './query.js';
import { bounded, BUILT_IN_FILTERS, TERMS_BY_ID } from './terms.js';
import { arranged, emptyTree, isGroup, leafLabel, leafText, update, type Group, type Leaf } from './tree.js';

test('a pill writes the term the table gives it, and a name writes itself', () => {
  const shiny = TERMS_BY_ID.get('shiny');
  const star = TERMS_BY_ID.get('star4');

  expect([shiny?.term, star?.term]).toEqual(['shiny', '4*']);

  expect(leafText(yes('shiny'))).toBe('shiny');
  expect(leafText({ kind: 'term', id: 'star4', negated: true })).toBe('!4*');
  expect(leafText(named('pikachu'))).toBe('pikachu');
  expect(leafText({ kind: 'name', text: '  +charmander  ', negated: false })).toBe('+charmander');
});

test('a pill with nothing to write yet writes nothing', () => {
  // Each of these is a pill a reader can see in the layout, and none of them is something to tell the game about.
  expect(leafText({ kind: 'range', id: 'cp', from: null, to: null, negated: false })).toBeNull();
  expect(leafText({ kind: 'name', text: '   ', negated: false })).toBeNull();

  // An id no table carries is the one case that is a fault rather than an unfinished pill, and answers the same way.
  expect(TERMS_BY_ID.has('sparkly')).toBe(false);
  expect(leafText(yes('sparkly'))).toBeNull();
  expect(leafText({ kind: 'range', id: 'nope', from: 1, to: 2, negated: false })).toBeNull();
});

test('a span pill leaves an empty bound open rather than filling it from its own range', () => {
  /*
   * The floor and the ceiling are asserted first so the strings below are known to be *omitting* a bound the table
   * could have supplied rather than agreeing with one by accident — filling them is what wrote `cp3000-5000` and
   * `1-151`. The dex carries no prefix, a bare span being how the game searches dex numbers, so its open low end is
   * the bare leading dash the phrase list gives as its own example of the form.
   */
  expect(range('cp').max).toBe(99999);
  expect([range('dex').prefix, range('dex').min]).toEqual(['', 1]);

  expect(leafText({ kind: 'range', id: 'cp', from: 3000, to: null, negated: false })).toBe('cp3000-');
  expect(leafText({ kind: 'range', id: 'dex', from: null, to: 151, negated: false })).toBe('-151');

  // Both boxes filled is the closed span it always was, including when the reader types the higher number into the
  // lower box, and a span whose ends meet is the one number it holds.
  expect(leafText({ kind: 'range', id: 'cp', from: 100, to: 2000, negated: false })).toBe('cp100-2000');
  expect(leafText({ kind: 'range', id: 'cp', from: 2000, to: 100, negated: false })).toBe('cp100-2000');
  expect(leafText({ kind: 'range', id: 'cp', from: 100, to: 100, negated: false })).toBe('cp100');

  /*
   * A span open at the bottom needs no dash in two cases, and the two are separate tests because the ranges whose
   * floor is not nought pull them apart — `to === (range.min ?? 0)` alone would write the `-0` the second forbids,
   * and `to === 0` alone would leave the first spelling a dash it has no use for.
   *
   * On the floor, the span is the single value sitting on it: `min` is the whole of what a bound can be, which is
   * what `bounded` holds every builder to.
   */
  expect([range('dex').min, range('year').min]).toEqual([1, 2016]);
  expect(leafText({ kind: 'range', id: 'dex', from: null, to: 1, negated: false })).toBe('1');
  expect(leafText({ kind: 'range', id: 'year', from: null, to: 2016, negated: false })).toBe('year2016');

  /*
   * And a nought never goes to the right of a dash, whatever the floor, because `-0` is the one spelling two of the
   * list's rules both claim — `{phrase}-{N}` reads it as values at or below nought, and "If `{M}` is 0, the search is
   * treated as `{phrase}{N}-` instead" reads it as an `{N}` that is not there — with nothing saying which wins. `0`
   * is claimed by `{phrase}{N}` alone. Preferring one reading over two is the whole of the reason and the only one
   * the list supports; what the game answers for `-0` is not written down.
   *
   * **Not the round trip, which cannot tell these two apart where the arm does its work.** `bounded` clamps a nought
   * to the floor, so below a floor above nought *neither* spelling composes itself: `-0` reads back `{ null, 1 }` and
   * `0` reads back `{ 1, 1 }`, and both write `1`. The property only separates them where the floor is nought, and
   * there the test above has already fired.
   */
  expect(leafText({ kind: 'range', id: 'dex', from: null, to: 0, negated: false })).toBe('0');
  expect(leafText({ kind: 'range', id: 'year', from: null, to: 0, negated: false })).toBe('year0');

  // Both unreachable through `bounded`, which is what makes this an invariant held rather than a bug fixed.
  expect([bounded(0, range('dex')), bounded(0, range('year'))]).toEqual([1, 2016]);

  // Where the floor *is* nought the two cases are one, which is every range with no `min`.
  expect(range('hp').min).toBeUndefined();
  expect(leafText({ kind: 'range', id: 'hp', from: null, to: 0, negated: false })).toBe('hp0');
  expect(leafText({ kind: 'range', id: 'hp', from: 0, to: null, negated: false })).toBe('hp0-');
});

test('one distance is written with both its ends, the game reading a bare one as everything nearer', () => {
  expect(range('distance').bareIsCeiling).toBe(true);

  // `distance100` is everything within 100 km, so the one value says its top as well as its bottom.
  expect(leafText({ kind: 'range', id: 'distance', from: 100, to: 100, negated: false })).toBe('distance100-100');

  // Save on the floor, where everything within nought is nought, and `distance0-0` would be `distance0-`: everything.
  expect(leafText({ kind: 'range', id: 'distance', from: 0, to: 0, negated: false })).toBe('distance0');

  // The span open below is what the bare spelling meant all along, and keeps its dash.
  expect(leafText({ kind: 'range', id: 'distance', from: null, to: 100, negated: false })).toBe('distance-100');
});

test('a pill says the label its term said, so the layout and the catalogue agree', () => {
  expect(leafLabel(yes('shiny'))).toBe(TERMS_BY_ID.get('shiny')?.label);
  expect(leafLabel(yes('gen1'))).toBe(TERMS_BY_ID.get('gen1')?.label);
  expect(leafLabel(named('pikachu'))).toBe('pikachu');
  expect(leafLabel({ kind: 'range', id: 'cp', from: null, to: null, negated: false })).toBe(range('cp').label);
});

test('a pill names the category of a term that says little on its own', () => {
  expect(leafLabel(yes('kanto'))).toBe('Region: Kanto');
  expect(leafLabel(yes('star4'))).toBe('Appraisal: 4 ★');
  expect(leafLabel(yes('xl'))).toBe('Size: XL');
  expect(leafLabel(yes('genderunknown'))).toBe('Gender: Unknown');
  expect(leafLabel(yes('locationbackground'))).toBe('Background: Location');

  // A label already holding the category's name is not given it twice.
  expect(leafLabel(yes('background'))).toBe('Any Background');

  // The four type categories say their operator in words, the mark left to the term.
  expect(leafLabel(yes('fire'))).toBe('Type: Fire');
  expect(leafLabel(yes('weakwater'))).toBe('Weak to: Water');
  expect(leafLabel(yes('strongwater'))).toBe('Strong against: Water');
  expect(leafLabel(yes('moveice'))).toBe('Move type: Ice');
});

test('a pill says in words what the mark in front of the reader’s own text asks for', () => {
  expect(leafLabel(named('@1acid'))).toBe('Fast Move: acid');
  expect(leafLabel(named('@2Hydro Pump'))).toBe('First Charged Move: Hydro Pump');
  expect(leafLabel(named('@3crunch'))).toBe('Second Charged Move: crunch');
  expect(leafLabel(named('@4future'))).toBe('Plus Move: future');
  expect(leafLabel(named('@grass knot'))).toBe('Move: grass knot');
  expect(leafLabel(named('#keepers'))).toBe('Tag: keepers');
  expect(leafLabel(named('+eevee'))).toBe('Family: eevee');

  // A slot past the four is part of the move's name, as the game reads it.
  expect(leafLabel(named('@5acid'))).toBe('Move: 5acid');

  // Digits alone are a dex number, `@14` finding Charmander, and a mark with nothing after it asks for nothing yet.
  expect(['@14', '@5', '@1', '@', '+'].map((text) => leafLabel(named(text)))).toEqual(['@14', '@5', '@1', '@', '+']);
});

test('a name holding a term’s text says what that term’s pill does, as the grid reads it', () => {
  // A link carries its names as they are, so `@fire` can arrive as a name rather than the term.
  expect(fromFragment('q=A1_N%2540fire').tree).toEqual(all(named('@fire')));
  expect(leafLabel(named('@fire'))).toBe(leafLabel(yes('movefire')));
  expect(leafLabel(named('@special'))).toBe(leafLabel(yes('special')));
  expect(leafLabel(named('#remote trade'))).toBe(leafLabel(yes('remotetrade')));
  expect(leafLabel(named('Dark'))).toBe('Type: Dark');
});

test('an edit rebuilds only the spine down to what it changed', () => {
  const inner = any(yes('fire'), yes('water'));
  const tree = all(yes('shiny'), inner, yes('lucky'));
  const changed = update(tree, [1, 0], (node) => ({ ...(node as Leaf), negated: true }));

  expect(shape(changed)).toEqual({ all: ['shiny', { any: ['!fire', 'water'] }, 'lucky'] });

  // Everything off the spine is the node it already was, which is what lets a render decide what to redraw by
  // identity rather than by comparing two trees.
  expect(isGroup(changed) && changed.parts[0]).toBe(tree.parts[0]);
  expect(isGroup(changed) && changed.parts[2]).toBe(tree.parts[2]);
  expect(isGroup(changed) && changed.parts[1]).not.toBe(inner);
});

test('an edit answering null takes the node out', () => {
  const tree = all(yes('shiny'), yes('lucky'), yes('costume'));

  expect(shape(update(tree, [1], () => null))).toEqual({ all: ['shiny', 'costume'] });

  // The root is the one node that cannot go: the layout has to have something to be the parts of, and an empty root
  // group is how a query says nothing.
  expect(shape(update(tree, [], () => null))).toEqual(shape(tree));
});

test('a path gone stale changes nothing, however it went stale', () => {
  const tree = all(yes('shiny'), any(yes('fire'), yes('water')), yes('lucky'));
  const change = vi.fn(() => null);

  // Past the end of the root's parts, which is where a path points once something before it has been taken out: the
  // root comes back as it was, and `change` is never handed a node that is not there.
  expect(update(tree, [3], change)).toBe(tree);

  // The same one level down, and through a pill, which has no parts to index. The spine above is rebuilt on the way
  // back up, so it is the shape that is asserted rather than the identity.
  expect(shape(update(tree, [1, 2], change))).toEqual(shape(tree));
  expect(shape(update(tree, [0, 0], change))).toEqual(shape(tree));

  // And a root that is itself a pill, which a path of any length is past the end of.
  const leaf = yes('shiny');

  expect(update(leaf, [0], change)).toBe(leaf);
  expect(change).not.toHaveBeenCalled();
});

test('an empty tree is a group with nothing in it, joined the way the game joins its clauses', () => {
  const tree = emptyTree();

  expect([tree.junction, tree.parts.length]).toEqual(['all', 0]);
});

test('a tree is written back with brackets only round an `all` inside an `any`, and reads back as itself', () => {
  const pairs = any(all(named('pikachu'), yes('shiny')), all(any(named('grimer'), named('muk')), yes('lucky')));

  expect(arranged(pairs)).toBe('(pikachu & shiny), (grimer,muk & lucky)');
  expect(arranged(all(any(yes('fire'), yes('water')), yes('shiny')))).toBe('fire,water & shiny');

  // A pill with nothing written yet is left out, which drops the brackets round a pair it leaves one pill, and the
  // finished pills beside it stay.
  const unfinished: Leaf = { kind: 'range', id: 'cp', from: null, to: null, negated: false };

  expect(arranged(any(all(yes('shiny'), unfinished), yes('lucky')))).toBe('shiny, lucky');
  expect(arranged(any(all(unfinished), all(yes('shiny'), unfinished), yes('lucky')))).toBe('shiny, lucky');
  expect(arranged(all(yes('shiny'), any(unfinished, yes('lucky'))))).toBe('shiny & lucky');
  expect(arranged(all(any(unfinished), yes('lucky')))).toBe('lucky');

  // An empty box is the empty search, which is All Pokémon's.
  for (const builtIn of BUILT_IN_FILTERS) {
    const tree = builtInTree(builtIn);

    expect(read(arranged(tree)).tree ?? emptyTree(), builtIn.label).toEqual(tree);
  }
});

test('a group whose every pill is ruled out is written as one `!( … )`, and reads back as itself', () => {
  const folded: [Group, string][] = [
    [all(no('shiny'), no('lucky'), no('shadow')), '!(shiny, lucky, shadow)'],

    // Turned round, an `all` inside is bracketed as any `all` inside an `any` is.
    [all(no('shiny'), any(no('shadow'), no('star3'))), '!(shiny, (shadow & 3*))'],

    // Beside a pill that is not ruled out, only the group that is folds, and a lone `!` stays on its pill.
    [all(yes('shiny'), any(no('lucky'), no('shadow'))), 'shiny & !(lucky & shadow)'],
    [all(yes('shiny'), no('lucky')), 'shiny & !lucky'],
  ];

  for (const [tree, text] of folded) {
    expect(arranged(tree)).toBe(text);
    expect(read(text).tree, text).toEqual(tree);
  }

  expect(arranged(all(no('shiny')))).toBe('!shiny');
  expect(arranged(any(no('shadow'), no('star3')))).toBe('!(shadow & 3*)');

  // A pill with nothing written yet is left out first, so it neither stops the fold nor lands inside it.
  const unfinished: Leaf = { kind: 'range', id: 'cp', from: null, to: null, negated: false };

  expect(arranged(all(no('shiny'), no('lucky'), unfinished))).toBe('!(shiny, lucky)');

  // Safe to transfer, opened into its pills, comes back as one bracket behind a `!`.
  const transfer = BUILT_IN_FILTERS.find(({ id }) => id === 'transfer');

  expect(transfer && arranged(builtInTree(transfer))).toMatch(/^!\(shiny, xxl, xxs, .*, \(shadow & 3\*\), /);
});
