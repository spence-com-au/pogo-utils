/**
 * Whether the clauses say what the arrangement said.
 *
 * That is the one thing worth proving here, and pinning output strings barely touches it: an `any` of two `all`s has a
 * right answer four clauses long, and a reader comparing it against a literal in a test file is checking a
 * transcription rather than the arithmetic. So each case is built as the tree the page would hold, read twice — once
 * through `clausesOf`, and once as a predicate this file evaluates itself — and the two are compared over every
 * assignment of the terms in them. One assertion then covers the distribution, the absorption, the clause that asks
 * nothing and the pill that has nothing to say, and it goes on covering them when any of those is rewritten.
 *
 * The tree is the input, so there is no parser between the test and the thing under test and no spelling to agree
 * about. What `tree.js` keeps negation on the pills buys here is that nothing has to be put into negation normal form
 * first: a case is already in it.
 *
 * Nothing is derived from `terms.js` except the terms themselves, since what the arithmetic does is true of any pill.
 * Real ones are used all the same, a case that reads as a search being a case worth checking.
 */

import { expect, test } from 'vitest';

import { all, any, assignments, holds, named, no, treeOf, yes } from '../testing/search.js';
import { clausesOf, readsAsSpecies } from '../testing/with-built-ins.js';
import { CLAUSES, PILLS } from './clauses.js';
import { RANGES_BY_ID } from './terms.js';
import { arranged, isGroup, leafText, spanned, type Leaf, type Node } from './tree.js';

/**
 * The same question asked of the clauses, read the way the game reads them: every clause has to be satisfied, and a
 * clause is satisfied by any one of its alternatives. No clauses at all is a search for everything, which is what the
 * `.every` of an empty list says and what a group that asked nothing reduces to.
 */
const matches = (clauses: readonly string[], on: ReadonlySet<string>) =>
  clauses.every((clause) =>
    clause.split(',').some((text) => (text.startsWith('!') ? !on.has(text.slice(1)) : on.has(text))),
  );

/** The clauses a tree comes to, having refused to come to any being a failure rather than an answer. */
function clausesFor(node: Node) {
  const { clauses, error } = clausesOf(node);

  expect(error).toBeNull();

  return clauses;
}

/** The whole of the comparison: the tree and its clauses answer alike for every Pokémon either can tell apart. */
function agrees(node: Node, terms: readonly string[]) {
  const clauses = clausesFor(node);

  for (const on of assignments(terms)) {
    expect({ on: [...on].sort(), holds: matches(clauses, on) }).toEqual({
      on: [...on].sort(),
      holds: holds(node, on),
    });
  }
}

test('an any of two alls asks what the arrangement asked', () => {
  // A shiny Fire type or an XXL Water type: an `any` of two `all`s.
  agrees(any(all(yes('shiny'), yes('fire')), all(yes('xxl'), yes('water'))), ['shiny', 'fire', 'xxl', 'water']);
});

test('an all of anys is already what the game takes and comes back saying the same thing', () => {
  agrees(all(any(yes('fire'), yes('water')), any(yes('shiny'), yes('lucky'))), ['fire', 'water', 'shiny', 'lucky']);
});

test('a ruled-out pill inside an any asks what the arrangement asked', () => {
  agrees(any(no('shiny'), yes('lucky')), ['shiny', 'lucky']);
  agrees(all(no('shiny'), yes('lucky')), ['shiny', 'lucky']);
});

test('three groups deep asks what the arrangement asked', () => {
  agrees(all(yes('legendary'), any(all(yes('fire'), no('shiny')), any(yes('xxs'), yes('xxl')), yes('lucky'))), [
    'legendary',
    'fire',
    'shiny',
    'xxs',
    'xxl',
    'lucky',
  ]);
});

test('a pill beside its own negation asks what the arrangement asked, either way round', () => {
  agrees(all(yes('shiny'), no('shiny')), ['shiny']);
  agrees(any(yes('shiny'), no('shiny')), ['shiny']);
});

test('a pill repeated across several groups asks what the arrangement asked', () => {
  agrees(any(all(yes('shiny'), yes('fire')), all(yes('shiny'), yes('water'))), ['shiny', 'fire', 'water']);
});

test('a group with nothing in it asks nothing, wherever it is', () => {
  agrees(all(yes('shiny'), all()), ['shiny']);
  agrees(all(yes('shiny'), any()), ['shiny']);
  agrees(any(yes('shiny'), all()), ['shiny']);

  // An `any` holding an empty group is a group one of whose parts asks nothing, so the whole of it asks nothing.
  expect(clausesFor(any(yes('shiny'), any()))).toEqual([]);
});

test('a pill with nothing written in it yet asks nothing, wherever it is', () => {
  // A span pill is added before it is filled, which is a pill the reader can see and the game cannot be told about.
  const pending: Leaf = { kind: 'range', id: 'cp', from: null, to: null, negated: false };

  expect(clausesFor(all(yes('shiny'), pending))).toEqual(['shiny']);
  expect(clausesFor(any(yes('shiny'), pending))).toEqual([]);

  // A term pill naming nothing in the table is the same answer: a link that rotted past a rename drops the pill it can
  // no longer spell rather than writing a term the game will not match.
  expect(clausesFor(all(yes('shiny'), yes('sparkly')))).toEqual(['shiny']);
});

test('a clause true of everything earns no clause', () => {
  // `(a&b),(!a&c)` spreads to four clauses, and `a,!a` is one of them: every Pokémon is shiny or is not.
  expect(clausesFor(any(all(yes('shiny'), yes('fire')), all(no('shiny'), yes('water'))))).toEqual([
    'shiny,water',
    'fire,!shiny',
    'fire,water',
  ]);
});

test('a Mega level beside its opposite keeps its clause, as neither finds what cannot Mega Evolve', () => {
  expect(clausesFor(treeOf('mega1-,!mega1-'))).toEqual(['mega1-,!mega1-']);
  expect(clausesFor(treeOf('mega,!mega'))).toEqual(['mega0-,!mega0-']);
  expect(clausesFor(treeOf('(mega1- & shiny),(!mega1- & lucky)'))).toEqual([
    'mega1-,!mega1-',
    'mega1-,lucky',
    'shiny,!mega1-',
    'shiny,lucky',
  ]);

  // A Buddy level, the other level the page has a note for, is every Pokémon's.
  expect(clausesFor(treeOf('buddy5,!buddy5'))).toEqual([]);
});

test('a clause offering everything another offers earns no clause of its own', () => {
  expect(clausesFor(all(yes('shiny'), any(yes('shiny'), yes('lucky'))))).toEqual(['shiny']);
  expect(clausesFor(all(any(yes('fire'), yes('water')), any(yes('water'), yes('fire'))))).toEqual(['fire,water']);
});

test('a pill repeated within one clause is one alternative', () => {
  expect(clausesFor(any(any(yes('fire'), yes('water')), any(yes('fire'), yes('grass'))))).toEqual(['fire,water,grass']);
});

test('the clauses keep the order the pills were arranged in', () => {
  expect(clausesFor(all(yes('lucky'), yes('shiny'), yes('costume')))).toEqual(['lucky', 'shiny', 'costume']);
  expect(clausesFor(all(yes('costume'), yes('shiny'), yes('lucky')))).toEqual(['costume', 'shiny', 'lucky']);

  // Including a pill lifted out of an `any`, which takes the place of the first pill the parts did not share rather
  // than the front of the string: a shared pill arranged last is written last.
  expect(clausesFor(any(all(yes('shiny'), yes('fire')), all(yes('shiny'), yes('water'))))).toEqual([
    'shiny',
    'fire,water',
  ]);
  expect(clausesFor(any(all(yes('fire'), yes('shiny')), all(yes('water'), yes('shiny'))))).toEqual([
    'fire,water',
    'shiny',
  ]);
});

test('an empty layout is a query for everything rather than a broken one', () => {
  expect(clausesOf(all())).toEqual({ clauses: [], error: null, mishandled: [], localOnly: [], unknown: [] });
});

/**
 * `count` OR'd pairs of pills unique to `at`, which spread to two to the power of `count` clauses between them.
 *
 * Name pills rather than term pills, because a term pill is written through `terms.js` and an id that table does not
 * carry writes nothing at all, leaving pills pending and no clauses to count.
 */
const pairs = (count: number, at = 0) =>
  any(...Array.from({ length: count }, (_, index) => all(named(`g${at}a${index}`), named(`g${at}b${index}`))));

/** The most OR'd pairs that still fit inside the cap, and so the largest building block a test can lay end to end. */
const UNDER = Math.floor(Math.log2(CLAUSES));

/*
 * A pill shared by every part of an `any` is lifted out of it before the distribution, which is what decides whether
 * a realistic arrangement can be written at all. The truth tables above already cover whether it is *sound* — several
 * of them hold arrangements with a shared pill. What is left to pin is the arithmetic it saves, the shapes it has to
 * leave alone, and that it never changes the answer.
 */

test('a pill every part of an any asks for is written once rather than in every clause', () => {
  // *A shiny Fire, or a shiny Water, or a shiny Grass* — one `any` holding an `all` per type. Said as a product this
  // is two to the power of the types named; said as a sum it is `shiny` and one clause of types.
  const shinyTypes = (count: number) =>
    any(...Array.from({ length: count }, (_, at) => all(yes('shiny'), named(`t${at}`))));

  expect(clausesFor(shinyTypes(3))).toEqual(['shiny', 't0,t1,t2']);
  expect(clausesFor(shinyTypes(6))).toEqual(['shiny', 't0,t1,t2,t3,t4,t5']);

  // Ten spread to 1024 clauses unfactored, which is past the cap: the string could not be written at all before.
  expect(clausesFor(shinyTypes(10))).toEqual(['shiny', 't0,t1,t2,t3,t4,t5,t6,t7,t8,t9']);
  expect(clausesFor(shinyTypes(40))).toHaveLength(2);
});

test('a pill shared from inside a bracket of its own is lifted out all the same', () => {
  // Ten alternatives each asking for `shiny`, spreading past the cap unless it is lifted, with the first one's held in
  // a bracket of its own: a redundant one, as a link can carry, or the search a `filter(…)` beside another pill holds.
  const types = ['water', 'grass', 'electric', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic'];
  const others = types.map((type) => all(yes('shiny'), yes(type), yes('lucky')));
  const lifted = ['shiny', `fire,${types.join(',')}`, 'lucky'];

  expect(clausesFor(any(all(all(yes('shiny'), yes('fire')), yes('lucky')), ...others))).toEqual(lifted);

  const filters = new Map([['flames', all(yes('shiny'), yes('fire'))]]);
  const { clauses, error } = clausesOf(any(all(treeOf('filter(Flames)'), yes('lucky')), ...others), filters);

  expect(error).toBeNull();
  expect(clauses).toEqual(lifted);
});

test('a part asking for nothing beyond what is shared is the whole of what the any asks', () => {
  // `any(shiny, all(shiny, fire))` is `shiny`: every other part is shiny and then some.
  expect(clausesFor(any(yes('shiny'), all(yes('shiny'), yes('fire'))))).toEqual(['shiny']);
  expect(clausesFor(any(all(yes('shiny'), yes('lucky')), all(yes('shiny'), yes('lucky'), yes('fire'))))).toEqual([
    'shiny',
    'lucky',
  ]);
});

test('two groups over the same pills are not the same shared part', () => {
  /*
   * `all(a, b)` and `any(a, b)` hold the same pills and ask opposite questions, so what a part asks has to carry the
   * junction as well as the pills. Without it both subgroups below read as one shared part, one of them is lifted and
   * the other thrown away, and the search narrows from `s and (a or b)` to `s and a and b` — a wrong answer rather
   * than a missed reduction, which is why this is a test and not a measurement.
   */
  const tree = any(
    all(yes('shiny'), all(yes('fire'), yes('water'))),
    all(yes('shiny'), any(yes('fire'), yes('water'))),
  );

  agrees(tree, ['shiny', 'fire', 'water']);
  expect(clausesFor(tree)).toEqual(['shiny', 'fire,water']);
});

test('a name that spells a group is not that group', () => {
  /*
   * What a part asks for is compared as text, so a pill and a group have to be told apart by more than what they say.
   * The box reads `PUNCTUATION` between names, but a shared `#q=` fragment carries whatever text it likes, so every
   * character `key` builds a group out of is one a name can hold. Read as one shared part, the name is lifted out of
   * both branches and the group's own search is dropped with it: `shiny,lucky` stops being asked at all and the literal
   * text is demanded instead, which is a different search rather than a missed reduction.
   *
   * The groups are `any`s because those are the ones compared whole: an `all` held in a part's `all` is laid into it
   * before anything is compared, so its pills are compared one by one instead.
   */
  const spelled = named('any(shiny|lucky)');
  const tree = any(all(spelled, yes('fire')), all(any(yes('shiny'), yes('lucky')), yes('water')));

  agrees(tree, ['any(shiny|lucky)', 'shiny', 'lucky', 'fire', 'water']);
  expect(clausesFor(tree)).toEqual([
    'any(shiny|lucky),shiny,lucky',
    'any(shiny|lucky),water',
    'fire,shiny,lucky',
    'fire,water',
  ]);

  /*
   * And the separator between siblings, which a first character cannot guard: each of these spells the key of the
   * `any(a, b)` beside it under one of the schemes this has carried — the bare text, the `=` that replaced it, and the
   * quoting that replaced that. The group of one around the name is what an `O1` token in a fragment restores.
   */
  for (const text of ['a|=b', '"a"|"b"']) {
    const forged = any(all(any(named(text)), yes('fire')), all(any(named('a'), named('b')), yes('water')));

    agrees(forged, [text, 'a', 'b', 'fire', 'water']);
    expect({ text, clauses: clausesFor(forged) }).toEqual({
      text,
      clauses: [`${text},a,b`, `${text},water`, 'fire,a,b', 'fire,water'],
    });
  }
});

test('an any with nothing in common is left as the product it is', () => {
  // Nothing to lift, so these are the clauses they always were. That the cap still refuses an `any` this wide is the
  // two tests below, over the OR'd pairs of distinct pills `pairs` builds for exactly that.
  expect(clausesFor(any(all(yes('shiny'), yes('fire')), all(yes('lucky'), yes('water'))))).toEqual([
    'shiny,lucky',
    'shiny,water',
    'fire,lucky',
    'fire,water',
  ]);
});

test('factoring never changes the answer, over every arrangement the sweep can build', () => {
  /*
   * The gate for the whole idea. Factoring rewrites the tree before it is distributed, so what it has to be held to is
   * that the search is the one that was arranged — checked against the truth table, the one oracle here that knows
   * nothing about how either side is computed.
   */
  const pills = [yes('shiny'), yes('lucky'), yes('fire'), no('shiny')];
  const terms = ['shiny', 'lucky', 'fire'];
  let swept = 0;

  for (const one of pills) {
    for (const two of pills) {
      for (const three of pills) {
        for (const four of pills) {
          // Shapes with something in common between the parts, which is what factoring reaches for.
          for (const tree of [
            any(all(one, two), all(three, four)),
            any(all(one, two), all(one, three), all(one, four)),
            all(one, any(all(two, three), all(two, four))),
            any(one, all(two, three), all(two, four)),
            any(all(one, any(two, three)), all(one, four)),
            any(all(all(one, two), three), all(one, four)),
          ]) {
            agrees(tree, terms);
            swept += 1;
          }
        }
      }
    }
  }

  expect(swept).toBe(pills.length ** 4 * 6);
});

/*
 * An `any` whose parts each name species no other part does is written as one of those species and, for each part,
 * *not those species, or the rest of what it asks*. The truth tables above cannot hold it to the arrangement: they
 * treat every pill as a question of its own, where no Pokémon is two species, and that is what the rewrite rests on.
 */

/** A dex pill: one number, the span between two, or the span from one up where `to` is null. */
const dex = (from: number, to: number | null = from, negated = false): Leaf => ({
  kind: 'range',
  id: 'dex',
  from,
  to,
  negated,
});

/** Whether a Pokémon with dex number `at` and `on` true of it passes one pill, written as the game reads it. */
function passes(text: string, at: number, on: ReadonlySet<string>) {
  const negated = text.startsWith('!');
  const asked = negated ? text.slice(1) : text;
  const [, low, dash, high] = /^(\d*)(-?)(\d*)$/.exec(asked) ?? [];
  const from = low ? Number(low) : 1;
  const to = high ? Number(high) : dash ? Infinity : from;
  const held = low || high ? at >= from && at <= to : on.has(asked);

  return held !== negated;
}

/** Whether a tree takes that Pokémon in, each pill read as `passes` reads it in a clause. */
const takes = (node: Node, at: number, on: ReadonlySet<string>): boolean =>
  !isGroup(node)
    ? passes(leafText(node) ?? '', at, on)
    : node.junction === 'all'
      ? node.parts.every((part) => takes(part, at, on))
      : node.parts.some((part) => takes(part, at, on));

/** The tree and its clauses answer alike for a Pokémon of each dex number from 0 to `last`, whatever else is true. */
function agreesBySpecies(node: Node, terms: readonly string[], last: number) {
  const clauses = clausesFor(node);

  for (let at = 0; at <= last; at += 1) {
    for (const on of assignments(terms)) {
      const passed = clauses.every((clause) => clause.split(',').some((text) => passes(text, at, on)));

      expect({ at, on: [...on].sort(), passed }).toEqual({ at, on: [...on].sort(), passed: takes(node, at, on) });
    }
  }
}

test('an any of species, each with what it asks, is written a clause a part rather than as a product', () => {
  expect(clausesFor(treeOf('(25 & shiny), (88,89,109,110 & lucky)'))).toEqual([
    '25,88,89,109,110',
    '!25,shiny',
    '!88-110,lucky',
  ]);

  // Past the cap as a product, and a clause more than the pairs as this.
  const many = any(...Array.from({ length: UNDER + 1 }, (_, at) => all(dex(at + 1), named(`t${at}`))));

  expect(clausesFor(many)).toHaveLength(UNDER + 2);
});

test('a span reaches over species no part names, and stops at one another part does', () => {
  expect(clausesFor(treeOf('(1,5 & shiny), (3 & lucky)'))).toEqual(['1,5,3', '!1,shiny', '!5,shiny', '!3,lucky']);
  expect(clausesFor(treeOf('(1,5 & shiny), (7 & lucky)'))).toEqual(['1,5,7', '!1-5,shiny', '!7,lucky']);
});

test('parts that can match one Pokémon between them are left to the product', () => {
  // Overlapping spans, and a name, which matches a nickname or a tag as readily as a species.
  for (const typed of ['(1-5 & shiny), (3 & lucky)', '(pikachu & shiny), (25 & lucky)']) {
    expect(clausesFor(treeOf(typed)), typed).toHaveLength(4);
  }
});

test('names are written by species only where the product is past the cap, and the page is told so', () => {
  // Under it a name is left to the product, matching a nickname or a tag as readily as a species.
  const few = treeOf('(pikachu & shiny), (grimer & lucky)');

  expect(clausesFor(few)).toHaveLength(4);
  expect(readsAsSpecies(few)).toBe(false);

  // Past it, each name is ruled out on its own beside what its part asks.
  const names = ['bulbasaur', 'charmander', 'squirtle', 'caterpie', 'weedle', 'pidgey', 'rattata', 'spearow', 'ekans'];
  const many = [...names, 'pikachu', 'grimer'].slice(0, UNDER + 1);
  const paired = any(...many.map((name, at) => all(named(name), named(`t${at}`))));

  expect(clausesFor(paired)).toEqual([many.join(','), ...many.map((name, at) => `!${name},t${at}`)]);
  expect(readsAsSpecies(paired)).toBe(true);

  // A filter holding that search says so as well, being sent to the game as what it holds.
  expect(readsAsSpecies(treeOf('filter(Paired)'), new Map([['paired', paired]]))).toBe(true);
  expect(readsAsSpecies(treeOf('filter(Paired)'), new Map([['paired', few]]))).toBe(false);

  // Dex numbers past it are written by species exactly, and pairs with no species in them are refused, so neither is.
  const numbered = any(...many.map((_, at) => all(dex(at + 1), named(`t${at}`))));

  expect(readsAsSpecies(numbered)).toBe(false);
  expect(readsAsSpecies(pairs(UNDER + 1))).toBe(false);
});

test('writing by species never changes the answer, over every arrangement the sweep can build', () => {
  // Species alone, in spans, in an `any`, open at the top, and a dex ruled out, which confines nothing.
  const species = [dex(1), dex(2), dex(2, 3), any(dex(1), dex(4)), dex(5, null), dex(3, 3, true)];
  const rests = [[yes('shiny')], [no('shiny')], [yes('lucky'), yes('fire')], []];
  const parts = species.flatMap((one) => rests.map((rest) => all(one, ...rest)));
  let swept = 0;

  for (const one of parts) {
    for (const two of parts) {
      agreesBySpecies(any(one, two), ['shiny', 'lucky', 'fire'], 7);
      swept += 1;
    }
  }

  // And three parts, which is where a span has two others' species to stop at.
  agreesBySpecies(
    any(all(dex(1), yes('shiny')), all(dex(3), yes('lucky')), all(any(dex(2), dex(6)), yes('fire'))),
    ['shiny', 'lucky', 'fire'],
    7,
  );

  expect(swept).toBe(parts.length ** 2);
});

test('an arrangement that spreads past the cap is refused rather than built', () => {
  // Derived from the cap rather than transcribed, so a cap moved either way moves both of these with it.
  expect(clausesOf(pairs(UNDER + 1)).error).toMatch(/too long/);
  expect(clausesFor(pairs(UNDER))).toHaveLength(2 ** UNDER);
});

test('a pill with nothing written in it does not wave a product past the cap', () => {
  // It zeroes the `any` it sits in, but only after every part before it has been multiplied out — which, from a link
  // putting `Rcp..` beside twenty OR'd triples, is 3^20 clauses built to be thrown away.
  const pending: Leaf = { kind: 'range', id: 'cp', from: null, to: null, negated: false };

  expect(clausesOf(any(pairs(UNDER + 1), pending)).error).toMatch(/too long/);
  expect(clausesFor(any(pairs(UNDER), pending))).toEqual([]);
});

test('the cap bounds the whole tree rather than the one node it is checked in', () => {
  // An `any` multiplies and an `all` sums, so a check inside the product could only ever bound one group. Two groups
  // each inside the cap are over it between them, and twenty of them spread to 10,240 clauses and half a megabyte of
  // query with nothing said about it.
  const groups = (count: number) => all(...Array.from({ length: count }, (_, at) => pairs(UNDER, at)));

  expect(clausesFor(groups(1))).toHaveLength(2 ** UNDER);

  for (const count of [2, 20]) {
    const { clauses, error } = clausesOf(groups(count));

    expect({ count, clauses, says: error?.includes('too long') }).toEqual({ count, clauses: [], says: true });
  }
});

test('the pills the clauses repeat are bounded too, as a few clauses can each repeat hundreds of names', () => {
  // Brackets of 20 and 25 are 500 clauses, each holding a pill of either and every name beside them, in either order.
  const product = 20 * 25;
  const most = PILLS / product - 2;
  const listed = (prefix: string, count: number) => Array.from({ length: count }, (_, at) => named(`${prefix}${at}`));
  const brackets = [all(...listed('a', 20)), all(...listed('b', 25))];

  for (const treeOver of [
    (count: number) => any(...listed('n', count), ...brackets),
    (count: number) => any(...brackets, ...listed('n', count)),
  ]) {
    expect(clausesFor(treeOver(most))).toHaveLength(product);
    expect(clausesOf(treeOver(most + 1)).error).toMatch(/too long/);
  }

  // A long list alone is one clause, and the widest two of the site's own filters come to stays well inside.
  expect(clausesFor(any(...listed('n', 1000)))).toHaveLength(1);
  expect(clausesOf(treeOf('filter(Apex), filter(Legacy moves)')).error).toBeNull();
});

/*
 * The terms the game mishandles behind a `!`. Nothing between the layout and the string negates one of these — the
 * pills carry their own, the reductions only ever drop things and `bySpecies` rules out species alone — so one
 * arrives only as a pill the reader turned round themselves. A ruled-out IV range is written as the spans left over,
 * which the game reads as meant; a name spelling one, or a mega or buddy level, goes out as it is and is named, this
 * page's output ending up in a mass transfer.
 */

test('a negation the game ignores is named, however the number was spelled', () => {
  for (const term of ['1hp', '4attack', '3-defense', '-1attack', '0-2hp']) {
    expect(clausesOf(all(named(term, true), yes('shiny'))).mishandled).toEqual([
      { term: `!${term}`, note: expect.stringContaining('ignores a negation') },
    ]);
  }
});

test('a ruled-out IV range is sent as the spans left over, whichever of the four shapes its span takes', () => {
  /*
   * The game ignores the `!` on an IV term, so `!4hp` would find exactly what it rules out. The box keeps the pill as
   * the reader placed it, and the game is sent the bars left over, each run of them as one span, which is how a
   * ruled-out `attack(15)` is sent too.
   */
  const spans: [string, Leaf, string][] = [
    ['!4hp', { kind: 'range', id: 'ivhp', from: 4, to: 4, negated: true }, '0-3hp'],
    ['!0-2hp', { kind: 'range', id: 'ivhp', from: 0, to: 2, negated: true }, '3-4hp'],
    ['!3-defense', { kind: 'range', id: 'ivdefense', from: 3, to: null, negated: true }, '0-2defense'],
    ['!-1attack', { kind: 'range', id: 'ivattack', from: null, to: 1, negated: true }, '2-4attack'],
    ['!3attack', { kind: 'range', id: 'ivattack', from: 3, to: 3, negated: true }, '0-2attack,4attack'],
    ['!1-3defense', { kind: 'range', id: 'ivdefense', from: 1, to: 3, negated: true }, '0defense,4defense'],

    // Two ends filled the wrong way round are the span the boxes swap them into.
    ['!1-3defense', { kind: 'range', id: 'ivdefense', from: 3, to: 1, negated: true }, '0defense,4defense'],
  ];

  for (const [typed, pill, sent] of spans) {
    const tree = all(pill, yes('shiny'));

    expect(arranged(tree)).toBe(`${typed} & shiny`);
    expect(clausesOf(tree)).toEqual({
      clauses: [sent, 'shiny'],
      error: null,
      mishandled: [],
      localOnly: [],
      unknown: [],
    });
  }

  /*
   * A span over the whole range rules out every Pokémon, and no span the game reads finds none, so it goes out as it
   * came in, still named.
   */
  expect(clausesOf(all({ kind: 'range', id: 'ivhp', from: 0, to: 4, negated: true }, yes('shiny'))).mishandled).toEqual(
    expect.arrayContaining([{ term: '!0-4hp', note: expect.stringContaining('ignores a negation') }]),
  );

  // Inside a ruled-out group, each span the negation reaches is sent as what is left of it.
  expect(clausesOf(treeOf('!(4attack & 4defense & 3-hp)')).clauses).toEqual(['0-3attack,0-3defense,0-2hp']);

  // The stat is a different range reading the same word, and the game handles a negation on it perfectly well.
  expect(clausesOf(all({ kind: 'range', id: 'hp', from: 4, to: 4, negated: true })).mishandled).toEqual([]);
});

test('a negated mega level is named for answering with less than it was asked for', () => {
  expect(clausesOf(all(named('mega2', true), yes('shiny'))).mishandled).toEqual([
    { term: '!mega2', note: expect.stringContaining('Mega Evolve') },
  ]);
});

/*
 * A buddy level is the one of the three that is a state rather than a spelling — the game answers a level search with
 * the buddy in hand where it has failed to load — so every spelling of a level is named and the bare word is not. That
 * pair is the whole of the pattern: there is no `buddy` phrase for the bug to reach, so `!buddy` is a nickname search,
 * and naming it would warn about a search the reader is not making.
 */

test('a negated buddy level is named, and the bare word is not', () => {
  for (const term of ['buddy1-', 'buddy3', 'buddy2-5', 'buddy-4', 'buddy0']) {
    expect(clausesOf(all(named(term, true), yes('shiny'))).mishandled).toEqual([
      { term: `!${term}`, note: expect.stringContaining('check before you transfer') },
    ]);
  }

  expect(clausesOf(all(named('buddy', true), yes('shiny'))).mishandled).toEqual([]);
});

/*
 * And each level caveat reaches its range's own ceiling, which is what makes the pattern derived rather than copied: a
 * literal `[0-3]` beside a `max: 3` passes every test above and stops covering the level the day the table gains one.
 * Driven off `RANGES_BY_ID` rather than off the figures, so raising a ceiling without the pattern following fails here.
 */

test('a caveat covers the ceiling its range gives', () => {
  for (const [id, said] of [
    ['megalevel', 'Mega Evolve'],
    ['buddylevel', 'check before you transfer'],
    ['ivattack', 'ignores a negation'],
    ['ivdefense', 'ignores a negation'],
    ['ivhp', 'ignores a negation'],
  ] as const) {
    const range = RANGES_BY_ID.get(id);

    if (!range) {
      throw new Error(`\`terms.js\` carries no ${id} range`);
    }

    // Through `spanned`, so the term is composed as the writer composes one: prefix for a level, suffix for an IV.
    for (const term of [spanned(range, `${range.max}`), spanned(range, `${range.min ?? 0}-${range.max}`)]) {
      expect({ term, mishandled: clausesOf(all(named(term, true), yes('shiny'))).mishandled }).toEqual({
        term,
        mishandled: [{ term: `!${term}`, note: expect.stringContaining(said) }],
      });
    }
  }
});

test('the same term is named once however many clauses it reached', () => {
  expect(
    clausesOf(any(all(named('1hp', true), yes('shiny')), all(named('1hp', true), yes('lucky')))).mishandled,
  ).toEqual([{ term: '!1hp', note: expect.stringContaining('ignores a negation') }]);
});

test('a region term is named where it keeps out forms that the rest of its clause may find', () => {
  const note = (variant: string) =>
    `the game leaves out every ${variant} variant here, even one that another word finds`;

  const noted = (node: Node) => clausesOf(node).mishandled.map((one) => [one.term, one.note]);

  for (const [region, variant] of [
    ['alola', 'Alolan'],
    ['galar', 'Galarian'],
    ['hisui', 'Hisuian'],
    ['paldea', 'Paldean'],
  ] as const) {
    expect(noted(any(no(region), named('vulpix')))).toEqual([[`!${region}`, note(variant)]]);
  }

  for (const region of ['kanto', 'johto', 'hoenn', 'sinnoh', 'unova', 'kalos']) {
    expect(noted(any(yes('alola'), yes(region)))).toEqual([[region, note('regional')]]);
  }

  // Each of these keeps out nothing that it would not on its own.
  for (const node of [no('alola'), all(no('alola'), yes('shiny')), any(yes('kanto'), yes('johto'))]) {
    expect(noted(node)).toEqual([]);
  }

  expect(noted(any(no('kanto'), named('vulpix')))).toEqual([]);
  expect(noted(any(yes('alola'), named('vulpix')))).toEqual([]);
});

/*
 * A span over the whole of its range is the one note computed rather than looked up, so it is swept over every range
 * and every way a span can reach both bounds: open at either end, or filled the wrong way round. A range only some
 * species hold a value in is the exception, its whole span being the search for those species.
 */

test('a span over the whole of its range is named for matching every Pokémon', () => {
  // The terms this note names, leaving out the negation caveats a ruled-out IV, buddy or mega level draws as well.
  const inert = (node: Node) =>
    clausesOf(node)
      .mishandled.filter(({ note }) => note.includes('matches every Pokémon'))
      .map(({ term }) => term);

  for (const range of RANGES_BY_ID.values()) {
    const floor = range.min ?? 0;
    const pill = (from: number | null, to: number | null, negated = false): Leaf => ({
      kind: 'range',
      id: range.id,
      from,
      to,
      negated,
    });

    for (const one of [pill(floor, null), pill(null, range.max), pill(range.max, floor)]) {
      const term = leafText(one);

      expect({ term, named: inert(all(yes('shiny'), one)) }).toEqual({ term, named: range.sparse ? [] : [term] });
    }

    // Ruled out it matches nothing, which the empty list says for itself; one short of either bound says something.
    for (const one of [pill(floor, null, true), pill(floor + 1, null), pill(null, range.max - 1)]) {
      expect({ term: leafText(one), named: inert(all(yes('shiny'), one)) }).toEqual({ term: leafText(one), named: [] });
    }
  }
});

test('a term the game reads properly is not named, negated or otherwise', () => {
  const cases: Node[] = [
    all(named('1hp'), yes('shiny')),
    all(no('shiny'), named('1hp')),
    all(named('hp100-500', true)),
    all(no('megaevolve')),
    all(named('attack', true)),
    all(named('5hp', true)),
    all(named('1spd', true)),
  ];

  for (const [at, node] of cases.entries()) {
    expect({ at, mishandled: clausesOf(node).mishandled }).toEqual({ at, mishandled: [] });
  }
});

/*
 * The shortcut phrases, which are the other thing the game reads as something else. These need no negation to go
 * wrong: the phrase list has them "internally a range", so a longer word beginning with one collapses to it and an `@`
 * in front of one is dropped. A reader is owed that before they run the string, `@counter` answering with everything
 * they hold two of and looking entirely deliberate while it does.
 */

test('a word a shortcut phrase swallows is named, with the span the game reads instead and what that finds', () => {
  for (const [text, span, finds, meant] of [
    ['counter', 'count2-', 'you have two or more of', 'name'],
    ['@counter', 'count2-', 'you have two or more of', 'move'],
    ['@count', 'count2-', 'you have two or more of', 'move'],
    ['@dynamax cannon', 'dynamax1-', 'that can Dynamax', 'move'],
    ['gigantamaximum', 'gigantamax1-', 'that can Gigantamax', 'name'],
  ] as const) {
    const instead = `it finds every Pokémon ${finds}, not the ones with that ${meant}`;

    expect(clausesOf(all(named(text), yes('shiny'))).mishandled).toEqual([
      { term: text, note: `the game reads this as \`${span}\`, so ${instead}` },
    ]);
  }
});

test('a swallowed phrase is named as the reader will see it, negation and all', () => {
  /*
   * `Mishandled.term` is the text as it appears in the string, which is what `mishandling` honours by putting the `!`
   * back, so a query reading `!counter&shiny` carries a caveat pointing at `!counter` and not at `counter`, a string
   * it does not contain. A negated nickname is also the case where a swallowed phrase is hardest to spot, the reader
   * believing they have ruled something out.
   */
  expect(clausesOf(all(named('counter', true), yes('shiny')))).toEqual({
    clauses: ['!counter', 'shiny'],
    error: null,
    mishandled: [
      {
        term: '!counter',
        note:
          'the game reads this as `!count2-`, so it leaves out every Pokémon you have two or more of, not the ones ' +
          'with that name',
      },
    ],
    localOnly: [],
    unknown: [],
  });

  // Both polarities of one word are two strings and two caveats, each naming the text that is actually in the query.
  expect(
    clausesOf(any(all(named('counter'), yes('shiny')), all(named('counter', true), yes('lucky')))).mishandled.map(
      (one) => one.term,
    ),
  ).toEqual(['counter', '!counter']);
});

/*
 * A pill is one alternative within a clause, so the game's own separators inside one are a search the layout is not
 * showing. The box reads a typed comma as an or for this reason (`PUNCTUATION` in `parse.ts`) rather than keeping it
 * inside a pill.
 */

test('a comma inside one pill is the game’s own or, which is why the box reads a typed one as an or', () => {
  const whole = clausesOf(all(named('@3crunch,bite'), yes('shiny')));

  // One pill in the layout, two alternatives in the clause the game reads.
  expect(whole.clauses).toEqual(['@3crunch,bite', 'shiny']);
  expect(whole.clauses[0]?.split(',')).toHaveLength(2);

  // Split instead, each part carrying the mark, it is the two pills it looks like and each is its own clause.
  expect(clausesOf(all(named('@3crunch'), named('@3bite'), yes('shiny'))).clauses).toEqual([
    '@3crunch',
    '@3bite',
    'shiny',
  ]);
});

test('a phrase the shortcut leaves alone is not named', () => {
  const cases: Node[] = [
    // The `#` is the way out the phrase list names, so a tag written as one is the tag and not the span.
    all(named('#counter')),

    // `mega` is the one the list records as patched, so a word beginning with it is a word again.
    all(named('megalodon')),

    // A span the writer produced, rather than a word a reader wrote: `count10-` is the search it looks like.
    all({ kind: 'range', id: 'count', from: 10, to: null, negated: false }),

    // And the shortcut itself swallows nothing, which is why `parse.js` reads one as the span it stands for.
    all(named('count')),
    all(named('dynamax')),

    /*
     * A slot digit between the `@` and the phrase, which is neither of the list's two bullets: both of those put the
     * phrase against the start of a token, where this has a `3` in front of it. Left unnamed because there is no
     * recorded reading to name it with. Pinned so the boundary is a decision rather than something that fell out.
     */
    all(named('@3counter')),

    // A term whose own word is the shortcut, arriving as the term.
    all(yes('dynamax'), yes('gigantamax')),
  ];

  for (const [at, node] of cases.entries()) {
    expect({ at, mishandled: clausesOf(node).mishandled }).toEqual({ at, mishandled: [] });
  }
});

test('a negation the composed string does not carry is not named', () => {
  /*
   * The distribution writes a `!1hp` in both of these and then throws away the clause holding it — the first as a
   * clause true of everything, the second as one `shiny` already covers. Naming it anyway put "`!1hp` — the game
   * ignores a negation on an IV term" beside a string with no `!1hp` anywhere in it, which is the opposite of what the
   * page says these notes are for.
   */
  // `1hp , (!1hp & legendary)` spreads to `1hp,!1hp` and `1hp,legendary`; the first is true of everything and goes,
  // and with it the only clause that held the negation.
  expect(clausesOf(any(named('1hp'), all(named('1hp', true), yes('legendary'))))).toEqual({
    clauses: ['1hp,legendary'],
    error: null,
    mishandled: [],
    localOnly: [],
    unknown: [],
  });

  expect(clausesOf(all(yes('shiny'), any(yes('shiny'), named('1hp', true))))).toEqual({
    clauses: ['shiny'],
    error: null,
    mishandled: [],
    localOnly: [],
    unknown: [],
  });

  // The same term in a clause that does survive is still named, so this has not simply turned the warning off.
  expect(clausesOf(all(yes('shiny'), any(yes('lucky'), named('1hp', true)))).mishandled).toEqual([
    { term: '!1hp', note: expect.stringContaining('ignores a negation') },
  ]);
});
