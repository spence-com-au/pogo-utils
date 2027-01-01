/**
 * The reductions, and the arrangements they are deliberately silent about.
 *
 * Every one of them is local to one junction node. An arrangement can put a category's terms in two groups, or inside
 * an `any` the rest of the query is not AND'd with, so "this category's terms" and "the terms AND'd with the rest" are
 * not the same set, and each case below says which junction it is about — and the pair of cases per reduction, one for
 * each junction, is where the work is.
 *
 * Every expectation is derived from `terms.js` and pinned against it first. A test that spells out `shadow&!purified`
 * is asserting that two ids still exist and still sit in a category declaring exclusivity; a renamed id would leave it
 * asserting nothing, and that reads exactly like a pass.
 */

import { expect, test } from 'vitest';

import FAMILIES from '../pokemon/evolutions.json' with { type: 'json' };
import POKEMON, { speciesNamed } from '../pokemon/pokedex.js';
import { nameOf } from '../pokemon/species.js';
import { all, any, named, no, yes } from '../testing/search.js';
import { emptyState, fromFragment, nameFragment, type State } from './link.js';
import { CATEGORIES, RANGES, TERMS_BY_ID, type Category } from './terms.js';
import { leafText, type Leaf, type Node } from './tree.js';
import { byForm, JUDGE } from '../testing/export.js';
import { compose, current, optimise } from '../testing/with-built-ins.js';
import type { Row } from '../tools/inventory/snapshot.mts';

const span = (from: number | null, to: number | null): Leaf => ({ kind: 'range', id: 'dex', from, to, negated: false });

/** What an untouched string, or one rewritten without straying, says about itself. */
const EXACT = { numbered: false, fragment: false };

const state = (tree: Node): State => ({ ...emptyState(), tree });

/** An arrangement with *Compact* on, which is the only state the page hands the optimiser. */
const shortening = (tree: Node): State => ({ ...state(tree), optimise: true });

/** The string an arrangement composes to once shortened, which is the only thing the page shows for it. */
const short = (tree: Node) => compose(optimise(shortening(tree)).state).query;

/** The same, plus what was said about it. */
const told = (tree: Node) => {
  const { state: shortened, rewrites, lossy } = optimise(shortening(tree));

  return { query: compose(shortened).query, rewrites, lossy };
};

/** One category by id. It throws rather than defaulting, a category gone being a precondition gone. */
function category(id: string): Category {
  const found = CATEGORIES.find((entry) => entry.id === id);

  if (!found) {
    throw new Error(`\`terms.js\` carries no ${id} category`);
  }

  return found;
}

/** The text a term writes, pinned so a case spelling it out is pinned to the table. */
const term = (id: string) => TERMS_BY_ID.get(id)?.term;

test('a name is written as short as it goes, wherever the pill sits', () => {
  // `charmander` names one species and so does `4`, and the game reads the two the same way.
  expect(told(all(named('charmander')))).toEqual({
    query: '4',
    rewrites: [['charmander', '4']],
    lossy: { numbered: true, fragment: false },
  });

  // The same pair is named once however many pills it reached.
  expect(told(any(all(named('charmander'), yes('shiny')), all(named('charmander'), yes('xxl')))).rewrites).toEqual([
    ['charmander', '4'],
  ]);

  // The one reduction that needs to know nothing about what is around it, so it reaches a pill at any depth. Shortened
  // to dex numbers, the two parts are two species, which `bySpecies` writes a clause apiece.
  expect(short(any(all(named('charmander'), yes('shiny')), named('bulbasaur')))).toBe('4,1&!4,shiny');

  // A name that resolves to nothing is passed through: a nickname or a misspelling.
  expect(told(all(named('mr snuggles')))).toEqual({ query: 'mr snuggles', rewrites: [], lossy: EXACT });
});

test('a name shortened to a fragment says it now matches more nicknames and misses a tag named in full', () => {
  // `jy` reaches Jynx alone among species, as `jynx` does and in fewer characters than `124`. But the game matches a
  // name against nicknames too, and `jy` is also every Pokémon nicknamed *Jyoti* — a match the reader did not ask for,
  // which is the wrong direction to be silent about in a string a mass transfer is run from.
  expect(told(all(named('jynx')))).toEqual({
    query: 'jy',
    rewrites: [['jynx', 'jy']],
    lossy: { numbered: false, fragment: true },
  });
});

test('a required name no shorter as a fragment takes the dex number, and a ruled-out one the fragment', () => {
  // `eev` and `133` are as long as each other, and the number drops a nickname where the fragment would add one.
  expect(told(all(named('eevee')))).toEqual({
    query: '133',
    rewrites: [['eevee', '133']],
    lossy: { numbered: true, fragment: false },
  });

  // Behind a `!` the two trade places: `!133` would let through a Pokémon nicknamed Eevee that `!eevee` rules out.
  expect(short(all({ kind: 'name', text: 'eevee', negated: true }))).toBe('!eev');
});

test('a ruled-out name reaching several species keeps its fragment rather than a comma', () => {
  // `nidoran` is both Nidoran, which the dex cannot run together, and `nidor` would reach Nidorina and Nidorino too.
  expect([Number(speciesNamed('NIDORAN_F')), Number(speciesNamed('NIDORAN_M'))]).toEqual([29, 32]);
  expect(short(all(named('nidoran')))).toBe('29,32');

  // Ruled out, `!29,32` would be not 29 *or* 32, which is every Pokémon — a reader excluding both Nidoran would have
  // excluded nothing, from a string a mass transfer is run from.
  const ruled: Leaf = { kind: 'name', text: 'nidoran', negated: true };

  expect(told(all(ruled))).toEqual({
    query: '!nidora',
    rewrites: [['nidoran', 'nidora']],
    lossy: { numbered: false, fragment: true },
  });
  expect(short(any(ruled, yes('shiny')))).toBe('!nidora,shiny');

  // A single span has no comma to lose the `!` across, so a ruled-out name reaching one species still becomes it.
  expect(short(all({ kind: 'name', text: 'charmander', negated: true }))).toBe('!4');
});

test('a family is written as the dex numbers of its species where that is shorter', () => {
  // `+charmander` is the Charmander family, which the game master has as the three species of the Charizard line. The
  // numbers drop the nicknames the name would also match, as `charmander` written `4` does.
  expect(FAMILIES).toContainEqual([4, 5, 6]);
  expect(told(all(named('+charmander')))).toEqual({
    query: '4-6',
    rewrites: [['+charmander', '4-6']],
    lossy: { numbered: true, fragment: false },
  });

  // Ruled out it is still one span, and so still the numbers.
  expect(short(all(named('+charmander', true)))).toBe('!4-6');

  // Once numbers, a family joins the arithmetic a name's numbers do: the Charizard line inside Gen 1 is just that line.
  expect(short(all(named('+charmander'), yes('gen1')))).toBe('4-6');

  // Steelix's family is Onix too, two spans apart, which is still shorter than `+steeli`, `steel` being the Steel type.
  // Ruled out, the comma would be the game's OR, so it keeps the fragment for the reason a ruled-out `nidoran` does.
  expect(FAMILIES).toContainEqual([95, 208]);
  expect(short(all(named('+steelix')))).toBe('95,208');
  expect(short(all(named('+steelix', true)))).toBe('!+steeli');
});

test('a family is written as a fragment that reaches others of it, where that is shorter', () => {
  // `slowb` is the shortest fragment reaching Slowbro alone, but `slo` reaches Slowpoke and Slowking as well, the same
  // one family, and fewer characters than its three numbers spread over two spans. A shorter fragment of the same name
  // matches more nicknames, as `eevee` cut to `eev` does.
  expect(FAMILIES).toContainEqual([79, 80, 199]);
  expect(told(all(named('+slowbro')))).toEqual({
    query: '+slo',
    rewrites: [['+slowbro', '+slo']],
    lossy: { numbered: false, fragment: true },
  });

  // Eevee's nine are 27 characters as numbers, where `eev` already reaches Eevee alone, so the fragment is taken.
  expect(FAMILIES).toContainEqual([133, 134, 135, 136, 196, 197, 470, 471, 700]);
  expect(told(all(named('+eevee')))).toEqual({
    query: '+eev',
    rewrites: [['+eevee', '+eev']],
    lossy: { numbered: false, fragment: true },
  });
});

test('a family the game master does not hold keeps the fragment that reaches its species alone', () => {
  // Basculegion is not in the game, so neither its family nor its number can be had from the game master. `bascule`
  // reaches it and nothing else, where `bascul` would take Basculin too.
  expect(Number(speciesNamed('BASCULEGION'))).toBe(902);
  expect(FAMILIES.flat()).not.toContain(902);
  expect(told(all(named('+basculegion')))).toEqual({
    query: '+bascule',
    rewrites: [['+basculegion', '+bascule']],
    lossy: { numbered: false, fragment: true },
  });

  // Basculin's family is Basculin alone in the game master, so it has a number, and no fragment reaching Basculegion
  // can stand for it.
  expect(short(all(named('+basculin')))).toBe(`${Number(speciesNamed('BASCULIN'))}`);
});

test('a name is matched as the game spells it, punctuation and all', () => {
  // The game's name is `Farfetch'd`, which is what the typeahead's species row writes, so `farfetch` reaches it and the
  // constant's apostrophe-less `farfetchd` reaches nothing.
  expect(short(all(named('farfetch')))).toBe(`${Number(speciesNamed('FARFETCHD'))}`);
  expect(told(all(named('farfetchd')))).toEqual({ query: 'farfetchd', rewrites: [], lossy: EXACT });

  // A fragment never ends on the space inside a name: `mime ` reaches Mime Jr. alone, but goes out trimmed to `mime`,
  // which Mr. Mime holds too. Their family's numbers are three spans, longer than the name.
  expect(FAMILIES).toContainEqual([122, 439, 866]);
  expect(short(all(named('+mime jr.')))).toBe('+mime j');
});

test('a name pill holding a catalogue term is that term to the game, and is not shortened as a name', () => {
  // `dark` is the Dark type, and Darkrai the only species whose name holds it, so read as a name it would go out as
  // `491` — and a ruled-out `!dark` as `!491`, every other Dark type let into a transfer string.
  expect(term('dark')).toBe('dark');
  expect(short(all(named('darkrai')))).toBe(`${Number(speciesNamed('DARKRAI'))}`);
  expect(told(all(named('dark', true)))).toEqual({ query: '!dark', rewrites: [], lossy: EXACT });

  for (const { term: text } of CATEGORIES.flatMap((entry) => entry.terms)) {
    expect(told(all(named(text)))).toEqual({ query: text, rewrites: [], lossy: EXACT });
  }
});

test('a name is never shortened to a catalogue term', () => {
  // `dark` is the shortest fragment reaching Darkrai alone, and being the Dark type's text, `+dark` would be that text
  // behind a `+`, which nothing says the game reads as Darkrai's family. Darkrai's family is Darkrai alone, so it goes
  // out as its number: half the length of `+darkr`, the fragment it took before the families were known here, and
  // narrowed rather than widened into every Pokémon nicknamed *Darkr…*.
  expect(term('dark')).toBe('dark');
  expect(FAMILIES).toContainEqual([Number(speciesNamed('DARKRAI'))]);
  expect(told(all(named('+darkrai')))).toEqual({
    query: `${Number(speciesNamed('DARKRAI'))}`,
    rewrites: [['+darkrai', `${Number(speciesNamed('DARKRAI'))}`]],
    lossy: { numbered: true, fragment: false },
  });

  // Wherever a family keeps a fragment, it is no term behind the `+`. Ruled out as well, where a family over several
  // spans keeps its fragment however long its numbers are. A term or a species added later can meet another the same
  // way.
  const terms = new Set(CATEGORIES.flatMap((entry) => entry.terms).map((entry) => entry.term));

  for (const constant of Object.keys(POKEMON)) {
    for (const negated of [false, true]) {
      const family = short(all(named(`+${nameOf(constant).toLowerCase()}`, negated))).replace(/^!/, '');

      expect(family.startsWith('+') && terms.has(family.slice(1)), family).toBe(false);
    }
  }
});

test('dex spans AND’d collapse into their overlap, and OR’d into their union', () => {
  const gen1 = term('gen1');
  const gen2 = term('gen2');

  expect([gen1, gen2]).toEqual(['1-151', '152-251']);
  expect(category('generation').exclusive).toBeUndefined();

  // An `any` of two generations is the span they cover between them.
  expect(short(any(yes('gen1'), yes('gen2')))).toBe('1-251');

  // An `all` of them is nothing at all — no species is in two generations — so the pills stay as the two clauses they
  // were. Writing their overlap would be writing no clause, turning a search that finds nothing into one that finds
  // everything.
  expect(short(all(yes('gen1'), yes('gen2')))).toBe('1-151&152-251');

  // A name that became a number joins the arithmetic: Charmander inside Gen 1 is just Charmander.
  expect(short(all(named('charmander'), yes('gen1')))).toBe('4');
  expect(short(all(span(1, 151), yes('gen1')))).toBe('1-151');
  expect(short(all(span(100, 400), yes('gen1')))).toBe('100-151');

  /*
   * So does a span with an end left open, which the writer spells as a dash with nothing after it. A dex pill is read
   * back *through that writer*, so the open end has to be closed against the dex here or the pill drops out of the
   * arithmetic silently — leaving both it and the generation it should have absorbed in the string, which looks like a
   * reduction that merely declined rather than one that could not read its own input.
   *
   * **What comes back out is closed at both ends on purpose, though an open one would be a character shorter.** A
   * collapse landing on the dex's own floor could write `-151` where this writes `1-151`, and the answer is the
   * generation terms: `1-151` is the Gen 1 term as well as a dex span, so the page's own shortened output reads back
   * as the term that says *Gen 1* where `-151` reads back as an anonymous span. A reduction is shown to the reader to
   * be checked, and one character is not worth the spelling they can recognise. The character is only ever on offer
   * where a bound sits exactly on `WHOLE`, which is the overlap a generation has with the ends of the dex.
   */
  expect(short(all(span(null, 400), yes('gen1')))).toBe('1-151');
  expect(short(all(span(100, null), yes('gen1')))).toBe('100-151');
});

test('spans covering the whole dex earn no clause either way', () => {
  const dex = RANGES.find((range) => range.id === 'dex');

  expect([dex?.min, dex?.max]).toEqual([1, 1025]);

  // Every generation at once is every species, which says nothing — and in an `any` it makes the whole group say
  // nothing, where in an `all` it is only those pills that have earned nothing.
  const every = CATEGORIES.find((entry) => entry.id === 'generation')?.terms.map((one) => yes(one.id)) ?? [];

  expect(short(any(...every))).toBe('');
  expect(short(all(yes('shiny'), span(1, 1025), span(1, 1025)))).toBe('shiny');
});

test('a span over the whole of any range earns no clause, unless only some species hold one', () => {
  expect(RANGES.filter((range) => range.sparse).map((range) => range.id)).toEqual([
    'megalevel',
    'dynamaxmoves',
    'gigantamaxmoves',
    'maxmove',
    'maxguard',
    'maxspirit',
  ]);

  // Every range, so a row added to `terms.js` is held to this as well as the ones there now.
  for (const range of RANGES) {
    const floor = range.min ?? 0;
    const pill = (from: number | null, to: number | null, negated = false): Leaf => ({
      kind: 'range',
      id: range.id,
      from,
      to,
      negated,
    });

    // Open above the floor, open below the ceiling, and the two ends typed the wrong way round.
    for (const one of [pill(floor, null), pill(null, range.max), pill(range.max, floor)]) {
      const text = leafText(one);

      // In an `any` it is true of everything, so the group asks nothing and the `shiny` beside it never filtered.
      expect({
        text,
        all: short(all(yes('shiny'), one)),
        any: short(all(yes('lucky'), any(yes('shiny'), one))),
      }).toEqual({
        text,
        all: range.sparse ? `shiny&${text}` : 'shiny',
        any: range.sparse ? `lucky&shiny,${text}` : 'lucky',
      });
    }

    // Ruled out it matches nothing, and dropping it would turn that into a search for everything; one short of either
    // bound still says something.
    for (const one of [pill(floor, null, true), pill(floor + 1, null), pill(null, range.max - 1)]) {
      expect(short(all(yes('shiny'), one))).toBe(`shiny&${leafText(one)}`);
    }
  }
});

test('a negated span is left out of the arithmetic', () => {
  // Ruling a span out is not asking for one, so there is nothing to intersect it with.
  const ruled: Leaf = { kind: 'range', id: 'dex', from: 1, to: 151, negated: true };

  expect(short(all(yes('gen1'), ruled))).toBe('1-151&!1-151');
});

test('an all asking for one term of an exclusive category drops the refusals beside it', () => {
  const appraisal = category('appraisal');

  expect(appraisal.exclusive).toBe(true);

  // A Pokémon has one star rating, so a refusal of another beside the one asked for says nothing.
  expect(short(all(yes('star4'), no('star0')))).toBe(term('star4'));

  // Refusing the very term asked for is a search for nothing, and the reader is owed the sight of that: it is left
  // standing whatever other refusals beside it go.
  expect(short(all(yes('star3'), no('star3')))).toBe('3*&!3*');
  expect(short(all(yes('star3'), no('star3'), no('star0')))).toBe('3*&!3*');

  // A category that declares nothing gets nothing: a Pokémon can be any number of these at once.
  expect(category('status').exclusive).toBeUndefined();
  expect(short(all(yes('shiny'), no('lucky')))).toBe('shiny&!lucky');

  /*
   * The regional forms are the category that *reads* exclusive and is not, which is the whole of why they declare
   * nothing: the community phrase list has Hisuian Decidueye — an Alola species — as the one Pokémon two regions
   * together will find, so the refusal below takes away a Pokémon that `alola` on its own matches. Declaring the fact
   * would have dropped the refusal and put that one back in.
   */
  expect(category('form').exclusive).toBeUndefined();
  expect(short(all(yes('alola'), no('hisui')))).toBe('alola&!hisui');
});

test('a term the game also reads as a tag is never dropped or added by a category', () => {
  // Nothing is both Shadow and Purified, but the game reads `purified` as a tag's name as well, so `shadow&!purified`
  // leaves out a Shadow tagged `Purified` that `shadow` finds (#1617).
  expect(category('rocket').exclusive).toBe(true);
  expect([term('shadow'), term('purified')]).toEqual(['shadow', 'purified']);
  expect(short(all(yes('shadow'), no('purified')))).toBe('shadow&!purified');
  expect(short(all(yes('shadow'), no('shadow'), no('purified')))).toBe('shadow&!shadow&!purified');

  // Either backdrop is a backdrop, but `background` finds a Pokémon tagged so and not one tagged with either of them.
  expect(short(any(yes('locationbackground'), yes('specialbackground')))).toBe('locationbackground,specialbackground');
  expect(short(all(no('locationbackground'), no('specialbackground')))).toBe('!locationbackground&!specialbackground');
  expect(short(any(yes('background'), yes('locationbackground')))).toBe('background,locationbackground');

  // Every term of an exhaustive category still asks nothing: a tag can only add a Pokémon to a search for all of them.
  expect(short(any(...category('type').terms.map((one) => yes(one.id))))).toBe('');

  // Copies of one term are still one, the game finding the same for either.
  expect(short(any(yes('shadow'), yes('shadow')))).toBe('shadow');
});

test('a compacted search finds the tagged Pokémon the arranged one does, or says how it strays', () => {
  const shadow: Row = { ...byForm('PikachuNormal'), shadow: true, purified: false, tags: ['Purified'] };
  const tagged: Row = { ...byForm('PikachuNormal'), tags: ['Jynx'] };
  const found = (tree: Node, row: Row) => JUDGE(tree, row);
  const copied = (tree: Node) => optimise(shortening(tree)).state.tree;

  // A word is read as a tag's whole name too, which two of Compact's rewrites would stray on (#1617). The category's is
  // refused: `shadow&!purified` is not cut to `shadow`, which would find a Shadow tagged `Purified`.
  const refused = all(yes('shadow'), no('purified'));

  expect([found(refused, shadow), found(copied(refused), shadow)]).toEqual(['no', 'no']);

  // A shortened name is still taken, and says that it misses a tag with the full name, as a dex number says it does.
  const jynx = all(named('jynx'));

  expect([found(jynx, tagged), found(copied(jynx), tagged)]).toEqual(['yes', 'no']);
  expect(told(jynx).lossy).toEqual({ numbered: false, fragment: true });

  const zigzagoon = all(named('zigzagoon'));
  const taggedZigzagoon: Row = { ...tagged, tags: ['Zigzagoon'] };

  expect([found(zigzagoon, taggedZigzagoon), found(copied(zigzagoon), taggedZigzagoon)]).toEqual(['yes', 'no']);
  expect(told(zigzagoon).lossy).toEqual({ numbered: true, fragment: false });
});

test('an any of every term of an exhaustive category asks for nothing at all', () => {
  const type = category('type');
  const appraisal = category('appraisal');

  expect([type.exhaustive, appraisal.exhaustive]).toEqual([true, true]);

  // Every species has a type and every Pokémon has a star rating, so asking for any of them asks for nothing.
  expect(short(any(...type.terms.map((one) => yes(one.id))))).toBe('');
  expect(short(any(...appraisal.terms.map((one) => yes(one.id))))).toBe('');

  // One short of all of them is not everything, and Type is not exclusive, so there is nothing further to do: a
  // Gyarados is Flying, which is among the seventeen types that are not Water, and it is still not `!water`.
  const butOne = type.terms.slice(0, -1);

  expect(short(any(...butOne.map((one) => yes(one.id))))).toBe(butOne.map((one) => one.term).join(','));
});

test('an any holding every term of an exhaustive category asks nothing, whatever else is beside them', () => {
  const type = category('type');
  const appraisal = category('appraisal');

  expect([type.exhaustive, appraisal.exhaustive]).toEqual([true, true]);
  expect(TERMS_BY_ID.has('shiny')).toBe(true);

  // Everything OR'd with Shiny is still everything, where splicing the category away alone would leave `shiny`.
  expect(short(any(yes('shiny'), ...type.terms.map((one) => yes(one.id))))).toBe('');
  expect(short(any(...appraisal.terms.map((one) => yes(one.id)), named('pikachu')))).toBe('');

  // Nested, the group goes and the `all` around it keeps the rest of what it asks.
  expect(short(all(yes('lucky'), any(...appraisal.terms.map((one) => yes(one.id)), yes('shiny'))))).toBe('lucky');

  // The group it leaves names no species, so the part holding it is not one `bySpecies` can rule out by species: read
  // as one, the shiny part would drop out of the string and leave `25&!25,lucky`.
  const stars = all(yes('shiny'), any(...appraisal.terms.map((one) => yes(one.id))));

  expect(short(any(stars, all(named('pikachu'), yes('lucky'))))).toBe('shiny,25&shiny,lucky');
});

test('every gender is not every Pokémon, so no choice of them is rewritten', () => {
  const gender = category('gender');

  // The game finds Eternatus under none of the three.
  expect([gender.exclusive, gender.exhaustive]).toEqual([true, undefined]);

  // `!female` is shorter, and takes in the Eternatus this leaves out.
  expect(short(any(yes('male'), yes('genderunknown')))).toBe('male,genderunknown');
  expect(short(any(...gender.terms.map((one) => yes(one.id))))).toBe('male,female,genderunknown');
});

test('copies of one term are one term, not every term of its category', () => {
  const appraisal = category('appraisal');

  expect(appraisal.terms.length).toBe(5);

  // Five copies of `0*` ask for `0*`, however many pills that is.
  const copies = Array.from({ length: appraisal.terms.length }, () => yes('star0'));

  expect(short(any(...copies))).not.toBe('');
  expect(short(any(...copies)).split(',')).toContain(term('star0'));
});

test('an any of all but some of a partition is written as the complement where that is shorter', () => {
  const appraisal = category('appraisal');

  expect([appraisal.exclusive, appraisal.exhaustive]).toEqual([true, true]);
  expect(appraisal.terms.map((one) => one.term)).toEqual(['0*', '1*', '2*', '3*', '4*']);

  // Four of the five ratings say the fifth, and `!4*` is eight characters shorter than `0*,1*,2*,3*`.
  expect(short(any(yes('star0'), yes('star1'), yes('star2'), yes('star3')))).toBe('!4*');

  // Two of them are not: `!0*&!1*&!2*` is longer than `3*,4*`, so the two spellings are weighed and the short one won.
  expect(short(any(yes('star3'), yes('star4')))).toBe('3*,4*');

  // Three of them leave two out, and `!3*&!4*` is shorter than `0*,1*,2*` — but the pills go back into this `any`,
  // where `!3*,!4*` is every Pokémon there is, none being both. Every choice of three stays as it was arranged.
  const ids = appraisal.terms.map((one) => one.id);
  const threes = ids.flatMap((first, i) =>
    ids.slice(i + 1).flatMap((second, j) => ids.slice(i + j + 2).map((third) => [first, second, third])),
  );

  expect(threes).toHaveLength(10);

  for (const three of threes) {
    expect(short(any(...three.map(yes)))).toBe(three.map(term).join(','));
  }

  // An `all` of two is a search for nothing, and the reader is owed the sight of that rather than a rewrite of it.
  expect(short(all(yes('star3'), yes('star4')))).toBe('3*&4*');
});

test('a category arriving at one junction with mixed polarity is left alone', () => {
  /*
   * `any[shadow, !purified]` really is `!purified`, shadow being inside it — but the facts in `terms.js` are stated
   * for a category's choices arriving on one side, which is the arrangement the catalogue leads a reader to. A
   * reduction nobody has thought about is worth less than the clause it saves.
   */
  expect(short(any(yes('shadow'), no('purified')))).toBe('shadow,!purified');
  expect(short(any(yes('star0'), no('star4')))).toBe('0*,!4*');
});

test('a category split across two groups is two separate questions', () => {
  // The whole of what being local to one node means: a pill one group over is a pill the reduction knows nothing
  // about, which is the only reading that cannot make a search broader than it was.
  expect(short(all(yes('shadow'), any(no('purified'), yes('shiny'))))).toBe('shadow&!purified,shiny');
});

test('the arrangement the reader made is never the one that was shortened', () => {
  const tree = all(named('charmander'), yes('gen1'));
  const before = structuredClone(tree);

  optimise(state(tree));

  // The layout and the link go on carrying what was placed, so turning the toggle off puts the long string back rather
  // than leaving a rewrite to undo.
  expect(tree).toEqual(before);
});

test('shortening an already shortened arrangement changes nothing further', () => {
  const cases: Node[] = [
    all(named('charmander'), yes('gen1')),
    all(named('+charmander'), yes('shiny')),
    all(named('+slowbro'), yes('shiny')),
    any(yes('star0'), yes('star1'), yes('star2'), yes('star3')),
    any(yes('locationbackground'), yes('specialbackground')),
    all(yes('shadow'), no('purified')),
    any(yes('gen1'), yes('gen2')),
    all(yes('shiny'), any(yes('fire'), yes('water'))),
  ];

  for (const tree of cases) {
    const once = optimise(state(tree)).state;
    const twice = optimise(once).state;

    expect({ tree: compose(once).query, again: compose(twice).query }).toEqual({
      tree: compose(once).query,
      again: compose(once).query,
    });
  }
});

test('the phone is sent the string shown with no spaces between the clauses, whatever the toggle', () => {
  const tree = all(named('charmander'), yes('shiny'));

  // Off, the arrangement as it stands: the phone would type each space and count it towards the box's limit.
  expect(current(state(tree))).toMatchObject({ query: 'charmander & shiny', tight: 'charmander&shiny' });

  // On, the shortened string, which is tight already.
  expect(current(shortening(tree))).toMatchObject({ query: '4&shiny', tight: '4&shiny' });
});

test('the page shows the shortened string only where it is shorter, and says nothing of a rewrite otherwise', () => {
  const tree = all(named('charmander'));

  // The optimiser being off shows the arrangement as it stands, whatever it could have shortened to.
  expect(current(state(tree))).toMatchObject({ query: 'charmander', rewrites: [], lossy: EXACT });

  // Shorter is taken.
  expect(current({ ...state(tree), optimise: true })).toMatchObject({
    query: '4',
    rewrites: [['charmander', '4']],
    lossy: { numbered: true, fragment: false },
  });

  // Nothing to rewrite still drops the spaces between the clauses, which is shorter than the string the reader saw.
  expect(current(shortening(all(yes('shiny'), yes('lucky'))))).toMatchObject({
    query: 'shiny&lucky',
    rewrites: [],
    lossy: EXACT,
  });

  // No shorter is the string as arranged, with the lossiness of the rewrite that was not taken left behind.
  expect(current({ ...state(all(named('mr snuggles'))), optimise: true })).toMatchObject({
    query: 'mr snuggles',
    rewrites: [],
    lossy: EXACT,
  });
});

test('a reduction to nothing is not taken, an empty string from a box full of pills reading as a broken page', () => {
  const appraisal = category('appraisal');
  const everything = any(...appraisal.terms.map((one) => yes(one.id)));

  expect(short(everything)).toBe('');
  expect(current({ ...state(everything), optimise: true })).toMatchObject({
    query: compose(state(everything)).query,
    rewrites: [],
    lossy: EXACT,
  });

  // Untaken, it still leaves out the spaces between the clauses, which are Compact's to drop either way.
  const types = any(...category('type').terms.map((one) => yes(one.id)));
  const both = all(everything, types);
  const spaced = compose(state(both)).query;

  expect(short(both)).toBe('');
  expect(current(shortening(both))).toMatchObject({
    query: spaced.replaceAll(' & ', '&'),
    rewrites: [],
    lossy: EXACT,
  });
});

/**
 * A name pill comes out of the fragment of a link someone shared, with no bound on its length, and with Compact on its
 * text is tried as a dex span on every render. So a long run of digits ending in something other than a digit has to
 * cost its length rather than its square, which is the shape that backtracks when the two bounds of a span can trade
 * digits. The budget is generous for linear work and orders of magnitude short of what the quadratic version took.
 */
test('a long run of digits from a shared link costs its length, not its square', () => {
  const text = `${'1'.repeat(40_000)}x`;
  const started = performance.now();

  expect(current({ ...fromFragment(nameFragment(text)), optimise: true }).query).toBe(text);
  expect(performance.now() - started).toBeLessThan(1_000);
});

test('Compact sends a ruled-out IV span as the spans left over, as the plain string does', () => {
  // The game ignores the `!` on an IV term, so a Compact `!4attack` would find what it rules out.
  const ruledOut: Leaf = { kind: 'range', id: 'ivattack', from: 4, to: 4, negated: true };

  expect(short(all(ruledOut, yes('shiny')))).toBe('0-3attack&shiny');
  expect(short(all(ruledOut, yes('shiny')))).toBe(
    compose(state(all(ruledOut, yes('shiny')))).query.replaceAll(' ', ''),
  );
});
