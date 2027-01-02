/**
 * Form titles, over every form the tests' game master has: the ones it names by a code read as the game or the Pokédex
 * page has them, the rest stay as they are, and no two forms of a species read alike.
 */

import { expect, test } from 'vitest';

import { DATA } from '../testing/game-master.mts';
import { formConstant, formTitle, formWords, otherNamesOf } from './forms.js';
import { fold, formNameOf } from './names.js';
import { speciesNamed } from './pokedex.js';
import { regionOf } from './regions.js';
import { constantOf } from './species.js';

/** Every form the game master has a name for, but for the costumes. */
const FORMS = DATA.forms.flatMap(({ species, form, costume }) => (costume || form === null ? [] : [{ species, form }]));

test('a form the game master names by a code is shown by the name the game or the Pokédex page has', () => {
  const titled = FORMS.filter(
    ({ species, form }) => species !== 'Spinda' && regionOf(form) === null && formTitle(species, form) !== form,
  );

  expect(
    Object.fromEntries(titled.map(({ species, form }) => [`${species} (${form})`, formTitle(species, form)])),
  ).toEqual({
    'Unown (Exclamation Point)': '!',
    'Unown (Question Mark)': '?',
    'Lugia (S)': 'Apex',
    'Ho-Oh (S)': 'Apex',
    'Cherrim (Sunny)': 'Sunshine',
    'Basculin (Red Striped)': 'Red-Striped',
    'Basculin (Blue Striped)': 'Blue-Striped',
    'Basculin (White Striped)': 'White-Striped',
    'Scatterbug (Pokeball)': 'Poké Ball',
    'Spewpa (Pokeball)': 'Poké Ball',
    'Vivillon (Pokeball)': 'Poké Ball',
    'Zygarde (Ten Percent)': '10%',
    'Zygarde (Fifty Percent)': '50%',
    'Zygarde (Complete Ten Percent)': 'Complete 10%',
    'Zygarde (Complete Fifty Percent)': 'Complete 50%',
    'Oricorio (Pau)': "Pa'u",
    'Oricorio (Pompom)': 'Pom-Pom',
    'Zacian (Hero)': 'Hero of Many Battles',
    'Zamazenta (Hero)': 'Hero of Many Battles',
    'Maushold (Family Of Three)': 'Family of Three',
    'Maushold (Family Of Four)': 'Family of Four',
    'Dudunsparce (Two)': 'Two-Segment',
    'Dudunsparce (Three)': 'Three-Segment',
  });

  // The game master counts Spinda's patterns from nought.
  expect(['00', '04', '19'].map((form) => formTitle('Spinda', form))).toEqual(['Pattern 1', 'Pattern 5', 'Pattern 20']);
});

test('a regional form is titled by the adjective of its region, whichever way the game master names it', () => {
  const firstWords = (names: readonly string[]) => [...new Set(names.map((name) => name.split(' ')[0]))].sort();
  const regional = FORMS.filter(({ form }) => regionOf(form) !== null);

  expect(firstWords(regional.map(({ form }) => form))).toEqual(['Alola', 'Galarian', 'Hisuian', 'Paldea']);
  expect(firstWords(regional.map(({ species, form }) => formTitle(species, form)))).toEqual([
    'Alolan',
    'Galarian',
    'Hisuian',
    'Paldean',
  ]);
  expect([formTitle('Tauros', 'Paldea Aqua'), formWords('Darmanitan', 'Galarian Zen')]).toEqual([
    'Paldean Aqua',
    'Galarian Zen',
  ]);
});

test('a form is filed under a constant the Pokédex has, so the two pages cannot come to spell it differently', () => {
  // The two whose Apex form the Pokédex does not keep.
  const without = new Set(['Lugia', 'Ho-Oh']);

  const recoded = FORMS.filter(
    ({ species, form }) => fold(formConstant(species, form)) !== fold(form) && !without.has(species),
  );

  const strays = recoded.filter(
    ({ species, form }) =>
      !speciesNamed(constantOf(species)).variants.some((variant) => variant.form === formConstant(species, form)),
  );

  expect(recoded.length).toBeGreaterThan(20);
  expect(strays).toEqual([]);
  expect(formNameOf(formConstant('Dudunsparce', 'Two'))).toBe('Two-Segment Form');
});

test('no two forms of a species share a title, or a title in words', () => {
  for (const naming of [formTitle, formWords]) {
    const names = FORMS.map(({ species, form }) => `${species} ${naming(species, form)}`);

    expect(names.filter((name, at) => names.indexOf(name) !== at)).toEqual([]);
  }
});

test('a title in words can always be typed into an atom', () => {
  expect(FORMS.filter(({ species, form }) => fold(formWords(species, form)) === '')).toEqual([]);
  expect([formWords('Unown', 'Exclamation Point'), formWords('Unown', 'Question Mark')]).toEqual([
    'Exclamation Point',
    'Question Mark',
  ]);
  expect(formWords('Zygarde', 'Fifty Percent')).toBe('50%');
});

test('a title gives back the names the game master has for it', () => {
  expect([otherNamesOf('Apex'), otherNamesOf('Hero of Many Battles'), otherNamesOf('Pattern 1')]).toEqual([
    ['S'],
    ['Hero'],
    ['00'],
  ]);
  expect([otherNamesOf('Hero'), otherNamesOf('S')]).toEqual([[], []]);
});
