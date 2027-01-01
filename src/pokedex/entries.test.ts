/**
 * What a Pokédex row says, which is more than a copy of `pokedex.js` in four places: a flag read across a species and
 * every form under it, a shiny weighed only over the released ones, what of it there is to mark, and a form of a
 * regional variant named by both. Each fails by showing a reader something false rather than by failing to render.
 */

import { expect, test } from 'vitest';

import { CATEGORIES, ENTRIES, GENERATION_NUMBERS, entryOf, generationOf, tileNumber } from './entries.js';
import { GENERATIONS } from '../pokemon/generations.js';
import Pokemon from '../pokemon/pokemon.js';

/** One row by the name the page shows. It throws rather than narrowing: a species gone is a precondition gone. */
function entry(name: string) {
  const found = ENTRIES.find((row) => row.name === name);

  if (!found) {
    throw new Error(`\`entries.js\` carries no row named ${name}`);
  }

  return found;
}

test('a dex number belongs to the generation whose last number it reaches, both ends included', () => {
  const lasts = GENERATIONS.map(({ last }) => last);

  // The lookup is the first generation the number reaches the end of, which is the right answer only while the table is
  // in dex order — so that is a precondition of the function rather than an observation about the table.
  expect(lasts).toEqual([...lasts].sort((one, two) => one - two));
  expect(GENERATION_NUMBERS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);

  // 151 beside 152 is the pair that separates `<=` from `<`. Off by one and every generation's last species is filed
  // under the next one, which on the page is Mew shown as a Gen 2 Pokémon.
  expect([generationOf(151), generationOf(152)]).toEqual([1, 2]);
  expect([generationOf(251), generationOf(252)]).toEqual([2, 3]);

  // The table reaches 1025 and so does the dex, so no row can take the `null`: it is reachable by asking about a number
  // no species has, which is how a tenth generation arrives before `generations.js` has heard of it.
  expect([Math.max(...lasts), Math.max(...ENTRIES.map(({ dex }) => dex))]).toEqual([1025, 1025]);
  expect(ENTRIES.filter(({ generation }) => generation === null)).toEqual([]);
  expect(generationOf(1026)).toBe(null);
});

test('a category one form carries files the whole species under it', () => {
  const flabebe = entry('Flabébé');

  // Flabébé itself is not regional and three of its five flowers are, so reading the species alone would leave it off
  // the Regional filter on a page that shows a regional form directly beneath it.
  expect(flabebe.species.regional).toBe(false);
  expect(flabebe.variants.filter(({ pokemon }) => pokemon.regional).map(({ name }) => name)).toEqual([
    'Flabébé (Red Flower)',
    'Flabébé (Yellow Flower)',
    'Flabébé (Blue Flower)',
  ]);

  expect(flabebe.categories).toEqual(['regional']);
});

test("the categories are a list in the table's order, and a species in none of them gets an empty one", () => {
  // Regional overlaps the other four, which is the whole reason a species carries a list rather than one field: Mime
  // Jr. is a Baby and a regional both, and either read as the single answer loses the other.
  expect(entry('Mime Jr.').categories).toEqual(['baby', 'regional']);

  // In the table's order rather than the species', so two cards compared side by side are compared in one order.
  expect(CATEGORIES.map(({ id }) => id)).toEqual(['legendary', 'mythical', 'ultraBeast', 'baby', 'regional']);

  // An empty array rather than a missing field, since the page maps over it to draw the chips.
  expect(entry('Bulbasaur').categories).toEqual([]);
});

/**
 * The species here are built for the case rather than read from the dex: whether Phione or Rotom's Fan form is in the
 * game is Niantic's to change, and a release would otherwise break a test of code that is still right.
 */
test('a shiny that exists only on a part of the dex nobody can catch is not a shiny the page offers', () => {
  // A part with a shiny that is not released: weighing every part rather than the released ones would put a shiny chip
  // on a card for a species that cannot be caught at all, shiny or otherwise.
  const unreleased = new Pokemon(900).isNotReleased();

  expect([unreleased.released, unreleased.shinyEligible]).toEqual([false, true]);
  expect(entryOf('UNRELEASED', unreleased)).toMatchObject({ released: false, shiny: false });

  // The same gate over `spawns`, where ignoring it is the louder error: the table still carries the spawn flag the
  // species would have, so weighing every part would promise a wild encounter with something that cannot be met.
  expect(unreleased.spawns).toBe(true);
  expect(entryOf('UNRELEASED', unreleased).spawns).toBe(false);

  // The same reading from the other side: a species is in the game, and has a shiny, if any one part of it does.
  expect(entryOf('RELEASED', new Pokemon(901))).toMatchObject({ released: true, shiny: true, spawns: true });
});

test('a species is in the game if any part of it is, rather than only if all of it is', () => {
  // The species itself is out and so is its form while its regional variant is in, so asking for every part would leave
  // the row off the released filter altogether — a card hidden for a species a reader already has in their bag.
  const species = new Pokemon(902).addRegion('IN').addForm('OUT').inEveryForm().isNotReleased();

  expect([species, species.form('OUT'), species.region('IN')].map((part) => part.released)).toEqual([
    false,
    false,
    true,
  ]);
  expect(entryOf('MIXED', species).released).toBe(true);
});

test('the shiny hunt registers a form at a time, and the others the species whole', () => {
  const { slots } = entryOf('SPECIES', new Pokemon(910).addRegion('Galarian'));

  // The species is a slot of its own beside its regional variant, as Meowth is beside the Alolan and Galarian ones.
  expect(slots.shiny).toEqual([
    { key: '910', name: 'Species', spawns: true },
    { key: '910/Galarian', name: 'Galarian Species', spawns: true },
  ]);

  for (const whole of [slots.xxl, slots.xxs, slots.perfect]) {
    expect(whole).toEqual([{ key: '910', name: 'Species', spawns: true }]);
  }
});

test('Mew has its shiny to register and nothing in the other hunts', () => {
  const { slots } = entry('Mew');

  expect(slots.shiny.map(({ key }) => key)).toEqual(['151']);
  expect([slots.xxl, slots.xxs, slots.perfect]).toEqual([[], [], []]);
});

test('a species declared as forms is those forms, with no plain one beside them to mark', () => {
  const keys = (species: Pokemon) => entryOf('SPECIES', species).slots.shiny.map(({ key }) => key);

  expect(keys(new Pokemon(911).addForms('RED', 'BLUE'))).toEqual(['911/RED', '911/BLUE']);

  // Paldean Tauros is its three breeds, and Tauros is still itself.
  expect(keys(new Pokemon(912).withRegion('Paldean').addForms('AQUA', 'BLAZE'))).toEqual([
    '912',
    '912/Paldean/AQUA',
    '912/Paldean/BLAZE',
  ]);
});

test('what nobody can register is not a slot, so it is never missing', () => {
  const species = new Pokemon(913).addForms('OUT', 'DULL', 'IN');

  species.form('OUT').isNotReleased();
  species.form('DULL').isNotShinyEligible();

  const { slots } = entryOf('SPECIES', species);

  expect(slots.shiny.map(({ key }) => key)).toEqual(['913/IN']);
  expect(slots.xxl.map(({ key }) => key)).toEqual(['913']);

  // Nothing at all for a species with no part of it in the game, whatever shiny it is declared with.
  expect(entryOf('SPECIES', new Pokemon(914).isNotReleased()).slots).toEqual({
    shiny: [],
    xxl: [],
    xxs: [],
    perfect: [],
  });
});

test('a slot spawns where the wild turns up what it stands for', () => {
  const species = new Pokemon(915).isLegendary().addRegion('Alolan');

  species.region('Alolan').doesSpawn();

  const { slots } = entryOf('SPECIES', species);

  // The shiny slots answer for one form each, and the species whole for any form of it.
  expect(slots.shiny.map(({ spawns }) => spawns)).toEqual([false, true]);
  expect(slots.xxl.map(({ spawns }) => spawns)).toEqual([true]);
});

test('a form of a regional variant is named by both, so it is not read as a form of the species', () => {
  // The three breeds hang off Paldean Tauros rather than off Tauros, and the recursion carries the label down with
  // them: naming a form from the species would give `Tauros (Combat Breed)`, a Kantonian bull that does not exist.
  expect(entry('Tauros').variants.map(({ name }) => name)).toEqual([
    'Paldean Tauros',
    'Paldean Tauros (Combat Breed)',
    'Paldean Tauros (Blaze Breed)',
    'Paldean Tauros (Aqua Breed)',
  ]);

  // A region goes in front and a form in brackets. Which of the two a variant is cannot be shown here to turn on a
  // `!== null` rather than on truthiness: the dex carries four regions and no empty one, so no data can separate them,
  // and the check is held by the compiler instead — a truthiness test is `TS2345: Argument of type 'string | null' is
  // not assignable to parameter of type 'string'` on that line, because `''` leaves the form nullable in the branch
  // that names it.
  expect(entry('Articuno').variants.map(({ name }) => name)).toEqual(['Galarian Articuno']);
  expect(entry('Flabébé').variants[0]?.name).toBe('Flabébé (Red Flower)');
});

test('the rows are the whole dex in strictly ascending order', () => {
  // Strictly rather than merely ascending: two rows at one number would draw two cards a reader cannot tell apart, and
  // the page offers no second key to order them by.
  expect(ENTRIES).toHaveLength(1025);
  expect(ENTRIES.filter((row, at) => at > 0 && row.dex <= (ENTRIES[at - 1]?.dex ?? 0))).toEqual([]);
  expect([ENTRIES[0]?.name, ENTRIES.at(-1)?.name]).toEqual(['Bulbasaur', 'Pecharunt']);
});

test('a dex number is printed four wide', () => {
  // The games print `0001`, and the padding is what makes a column of numbers line up. `padStart` does not truncate,
  // which is why the four-digit end of the dex is worth asserting beside the one-digit start.
  expect([tileNumber(1), tileNumber(151), tileNumber(1025)]).toEqual(['0001', '0151', '1025']);
});
