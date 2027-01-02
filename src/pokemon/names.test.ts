/**
 * The functions the search box and the Pokédex both read a name through, so a defect here is the same defect on two
 * pages. They close the gap between a constant and the name a game displays, and every way of getting that wrong is
 * quiet: a species shown under a name nobody recognises, or one a reader can see and cannot type.
 *
 * `fold` is worth the most, both consumers only ever asking whether a folded name contains a folded query — so a
 * character it keeps that no keyboard writes is a species unreachable from the search box on a page that renders
 * perfectly, which is why these are built around the whole dex rather than samples.
 */

import { expect, test } from 'vitest';

import POKEMON, { speciesNamed } from './pokedex.js';
import type Pokemon from './pokemon.js';
import { fold, foldKeepingSymbols, formNameOf, otherSign } from './names.js';
import { nameOf } from './species.js';

/** Every species' constant, which is all `nameOf` is asked for but the odd one the game master names ahead of it. */
const CONSTANTS = Object.keys(POKEMON);

/** Every form name hung off a variant at any depth, which is the whole input domain `formNameOf` has. */
const FORMS = (() => {
  const found = new Set<string>();

  const walk = (pokemon: Pokemon) => {
    for (const variant of pokemon.variants) {
      if (variant.form !== null) {
        found.add(variant.form);
      }

      walk(variant.pokemon);
    }
  };

  for (const species of Object.values(POKEMON)) {
    walk(species);
  }

  return [...found];
})();

test('every name in the dex folds to something a keyboard can actually write', () => {
  // This is the contract both consumers stand on rather than a property of any one name, so it is asserted over all
  // 1,025 at once: a single character surviving the fold is one species that cannot be found by typing, on a page that
  // shows it correctly and offers no hint that the search will never reach it.
  expect(CONSTANTS.filter((constant) => !/^[a-z0-9]+$/.test(fold(nameOf(constant))))).toEqual([]);
  expect(CONSTANTS).toHaveLength(1025);

  // The punctuation a constant drops from a name is therefore punctuation the fold drops as well, so a name typed
  // either way is found.
  expect(['HO_OH', 'MR_MIME', 'TYPE_NULL', 'PORYGON_Z'].map((name) => fold(nameOf(name)))).toEqual([
    'hooh',
    'mrmime',
    'typenull',
    'porygonz',
  ]);
});

test('an accent is decomposed before the strip, not kept because it is a letter', () => {
  // `é` is a letter, so the character class alone keeps it and `Flabébé` stays unsearchable from an ordinary keyboard.
  // What removes it is `NFD` splitting it into an `e` and a combining acute, which is a mark rather than a letter.
  expect(fold('Flabébé')).toBe('flabebe');
  expect('Flabébé'.toLowerCase().replace(/[^\p{Letter}\p{Number}]/gu, '')).toBe('flabébé');

  // A digit survives where the symbol beside it does not, which is what `\p{Number}` is in the class for.
  expect(fold(formNameOf('TEN_PERCENT_FORME'))).toBe('10forme');

  // What no name can show is the class being Unicode-aware rather than `[^a-z0-9]`. Decomposition and lower-casing run
  // first, so nothing reaching the class is outside ASCII and the two agree on all 1,025 — a difference held by the
  // choice of class rather than by the data, and it would take a name in a script this dex does not carry to see.
  const ascii = (name: string) =>
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[^a-z0-9]/g, '');

  expect(CONSTANTS.filter((constant) => fold(nameOf(constant)) !== ascii(nameOf(constant)))).toEqual([]);
});

test('a separator folds away rather than becoming a space, because a hyphen is typed both ways', () => {
  // One fold has to answer both readings of `Porygon-Z`, and only the dropping one does: a space would make `porygonz`
  // miss, where dropping it leaves `porygon z` to fold to the same thing the typed query does.
  expect([fold('Porygon-Z'), fold('porygonz'), fold('porygon z')]).toEqual(['porygonz', 'porygonz', 'porygonz']);
  expect([fold('Ho-Oh'), fold('ho oh'), fold('hooh')]).toEqual(['hooh', 'hooh', 'hooh']);
});

test('two species can fold to one search, and the two Nidoran are that pair', () => {
  // The symbols are what tell them apart and the fold drops both, so `nidoran` is one query reaching two species —
  // which is how the game behaves and a thing no consumer may assume away by treating a folded name as a key.
  expect([fold(nameOf('NIDORAN_F')), fold(nameOf('NIDORAN_M'))]).toEqual(['nidoran', 'nidoran']);

  const folded = CONSTANTS.map((constant) => fold(nameOf(constant)));
  const collided = CONSTANTS.filter((constant, at) => folded.indexOf(folded[at] ?? '') !== at);

  // And they are the only pair, so a second collision appearing is a rename worth looking at rather than business as
  // usual — this assertion is what would say so.
  expect(collided).toEqual(['NIDORAN_M']);
});

test('a form that is nothing but punctuation folds to nothing, which is a limit rather than a bug', () => {
  // Unown `!` and `?` are named by the characters themselves, so there is no query that reaches them: both consumers
  // test containment, and the empty string is contained by everything rather than finding anything. Asserted so that
  // the limit is visible and so a later change to `fold` cannot quietly turn these two into matches for every query.
  expect(FORMS.filter((form) => fold(formNameOf(form)) === '')).toEqual(['EXCLAMATION_MARK', 'QUESTION_MARK']);
  expect([formNameOf('EXCLAMATION_MARK'), formNameOf('QUESTION_MARK')]).toEqual(['!', '?']);

  // Every other form does fold to something typeable, so this is two names and not a class of them.
  expect(FORMS.filter((form) => !/^[a-z0-9]*$/.test(fold(formNameOf(form))))).toEqual([]);
  expect(FORMS.length).toBeGreaterThan(200);
});

test('a constant the tables do not speak for is titled from its own words', () => {
  // It is how most forms are named, so it has to be right for a constant nobody has looked at. A species not in the dex
  // is named the same way.
  expect(nameOf('NOT_A_SPECIES')).toBe('Not A Species');
  expect(formNameOf('COMBAT_BREED')).toBe('Combat Breed');

  // An underscore becomes a space and every word is capitalised, which `join('')` or a single capital would each lose.
  expect(formNameOf('LA_REINE_TRIM')).toBe('La Reine Trim');

  // `charAt` is used rather than an index read, which differ only on an empty segment: a constant spelled `A__B` would
  // get a stray space from one and throw on the other. None of the 1,240 names here has one, so that is a choice held
  // by this assertion rather than by anything the compiler or the data would say.
  expect([...CONSTANTS, ...FORMS].filter((name) => name.split('_').includes(''))).toEqual([]);
});

test('a spelling in the table wins over the rule, and the two tables are not one', () => {
  // `Ho Oh` is what the rule gives and `Ho-Oh` is what the game shows, so the lookup is the whole of the difference.
  expect(nameOf('HO_OH')).toBe('Ho-Oh');
  expect(nameOf('MR_MIME')).toBe('Mr. Mime');
  expect(nameOf('TYPE_NULL')).toBe('Type: Null');

  // Each table speaks for its own half, and reading the other would be silent for every name but these: a form key put
  // through `nameOf` titles rather than resolving, and a species key through `formNameOf` does the same.
  expect([nameOf('EXCLAMATION_MARK'), formNameOf('EXCLAMATION_MARK')]).toEqual(['Exclamation Mark', '!']);
  expect([nameOf('HO_OH'), formNameOf('HO_OH')]).toEqual(['Ho-Oh', 'Ho Oh']);

  // The forms the games write with a lower-case `of`, which is the one thing the rule cannot know: it capitalises every
  // segment alike, so `Hero Of Many Battles` is what it writes and the table is what corrects it.
  expect([nameOf('HERO_OF_MANY_BATTLES'), formNameOf('HERO_OF_MANY_BATTLES')]).toEqual([
    'Hero Of Many Battles',
    'Hero of Many Battles',
  ]);
});

test('no species calls one of its forms a Form and another a Forme', () => {
  // The games pick one word per species — every Meloetta is a Forme, every Minior a Form — and `titleise` keeps
  // whichever suffix the constant carries, so a species that declares one of each shows one label wrong with nothing
  // failing. Read per species rather than over `FORMS`, which pools every species' names and so cannot see the mix.
  const suffixes = (pokemon: Pokemon, found = new Set<string>()) => {
    for (const variant of pokemon.variants) {
      const suffix = variant.form?.match(/_(FORME?)$/)?.[1];

      if (suffix !== undefined) {
        found.add(suffix);
      }

      suffixes(variant.pokemon, found);
    }

    return found;
  };

  expect(CONSTANTS.filter((constant) => suffixes(speciesNamed(constant)).size > 1)).toEqual([]);
  expect([formNameOf('PIROUETTE_FORME'), formNameOf('CORE_FORM')]).toEqual(['Pirouette Forme', 'Core Form']);
});

test('a sign typed tells a name from one with another sign, and from no name without one', () => {
  expect(otherSign('Nidoran♀', 'nidoran♂')).toBe(true);
  expect(otherSign('Nidoran♀', 'Nidoran ♀')).toBe(false);
  expect(otherSign('Nidoran♀', 'nidoran')).toBe(false);
  expect(otherSign('Pikachu', 'pikachu♂')).toBe(false);

  // A phone's keyboard can write a sign as its emoji, which is the sign with an invisible mark after it.
  expect(otherSign('Nidoran♀', 'nidoran♀\uFE0F')).toBe(false);
});

test('a name folded with its symbols kept is told from one with other symbols, and from nothing else', () => {
  expect(foldKeepingSymbols('Nidoran♂')).toBe('nidoran♂');
  expect(foldKeepingSymbols('CP <1500')).toBe('cp<1500');
  expect(foldKeepingSymbols('🔥 Flabébé!')).toBe('🔥flabebe');

  // A phone's keyboard can write a sign as its emoji, which is the sign with an invisible mark after it.
  expect(foldKeepingSymbols('Nidoran♀\uFE0F')).toBe(foldKeepingSymbols('Nidoran♀'));

  for (const name of CONSTANTS.map((constant) => nameOf(constant)).filter((one) => !/\p{Symbol}/u.test(one))) {
    expect(foldKeepingSymbols(name), name).toBe(fold(name));
  }
});
