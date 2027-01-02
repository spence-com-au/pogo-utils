/**
 * Every pill the Search catalogue offers, asked of every kind of Pokémon an export can hold. The page refuses a search
 * that leaves any Pokémon unsure, so a pill `terms.ts` does not leave to the game has to be yes or no on every Pokémon
 * the bundled game data knows all of, and a Pokémon carrying something that data can't place may leave unsure only the
 * pills that read it.
 *
 * The Pokémon are the made-up export's, each also with one field at a time changed to every other value the field
 * takes, so a pill that settles on a wild Pikachu but not on one caught in a Max Battle is caught on that Pokémon.
 */

import { ATOMS } from './atoms.js';
import { CATEGORIES, RANGES, type Range } from './terms.js';
import type { Leaf, Node } from './tree.js';
import { byForm, holding, JUDGE as judge, NOW, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { treeOf, yes } from '../testing/search.js';
import { expanded } from '../testing/with-built-ins.js';
import { BALLS, ORIGINS, type Row } from '../inventory/snapshot.mts';
import { VARIANT_REGIONS } from '../pokemon/regions.js';
import { expect, test } from 'vitest';

/** One pill as a failure names it, whether `terms.ts` leaves it to the game, and the trees it is asked as. */
interface Pill {
  name: string;
  leftToGame: boolean;
  asked: readonly Node[];
}

/** A range asked at a few values: each value alone, and each as the floor and as the ceiling of a span open past it. */
function spans({ id, min = 0, max }: Range): Leaf[] {
  const values = [...new Set([min, min + 1, 2, 3, 4, 5, max - 1, max])].filter((value) => value >= min && value <= max);

  return values.flatMap((value): Leaf[] => [
    { kind: 'range', id, from: value, to: value, negated: false },
    { kind: 'range', id, from: value, to: null, negated: false },
    { kind: 'range', id, from: null, to: value, negated: false },
  ]);
}

/**
 * Pills a reader types rather than picks: a name, a family, a move by its name, in a slot or by its type in a slot, the
 * move of a Mega in slot 4 and what else the game reads there, a tag, and any nickname at all.
 */
const TYPED = [
  'pika',
  '+pika',
  '+char',
  '@quick',
  '@1quick',
  '@2disch',
  '@3focus',
  '@1electric',
  '@2fire',
  '@3fighting',
  '@1special',
  '@3special',
  '@4out',
  '@4fire',
  '@4special',
  '@4weather',
  '@4',
  '@44',
  '#keep',
  'nickname()',
];

/** The typed pills left to the game: `@weather` in a slot other than 4. */
const TYPED_LEFT_TO_GAME = ['@1weather'];

const PILLS: readonly Pill[] = [
  ...CATEGORIES.flatMap(({ terms }) =>
    terms.map(({ id, leftToGame }) => ({ name: id, leftToGame: leftToGame !== undefined, asked: [yes(id)] })),
  ),
  ...RANGES.map((range) => ({ name: range.id, leftToGame: range.leftToGame !== undefined, asked: spans(range) })),
  ...[...ATOMS.values()].map(({ name, example }) => ({
    name: `${name}(…)`,
    leftToGame: false,

    // A `filter(…)` is judged as the search it refers to, which the page puts in its place before judging.
    asked: [expanded(treeOf(example))],
  })),
  ...TYPED.map((text) => ({ name: text, leftToGame: false, asked: [treeOf(text)] })),
  ...TYPED_LEFT_TO_GAME.map((text) => ({ name: text, leftToGame: true, asked: [treeOf(text)] })),
];

const PIKACHU = byForm('PikachuNormal');
const UNKNOWN = byForm('MysterymonNormal');
const HOUR = 3_600_000;

/** Each Mega the game master has of a Pokémon's species, by the number a Pokémon names the one it took last by. */
const megasOf = (row: Row) =>
  DATA.megas.flatMap(({ dex, tempEvolution }) =>
    dex === row.dex && tempEvolution !== undefined ? [tempEvolution] : [],
  );

/**
 * Every value each field takes on a Pokémon the bundled game data knows all of, as changes to one Pokémon: off the
 * converter's own tables where it has one, and off what `Row` says the field holds where it does not.
 */
const CHANGES: readonly ((row: Row) => readonly Partial<Row>[])[] = [
  () => (['male', 'female', 'genderunknown', 'none'] as const).map((gender) => ({ gender })),
  () => (['XXS', 'XS', 'average', 'XL', 'XXL'] as const).map((size) => ({ size })),
  () => (['none', ...Object.values(ORIGINS), 'stampcollection'] as const).map((origin) => ({ origin })),
  () => (['none', ...Object.values(BALLS)] as const).map((ball) => ({ ball })),
  () => [null, 'Japan', 'United Kingdom'].map((country) => ({ country })),
  () => [
    { background: 'none', backgroundName: null, profileBackground: false },
    { background: 'location', backgroundName: 'Barcelona City Safari 2023', profileBackground: false },
    { background: 'location', backgroundName: 'Barcelona City Safari 2023', profileBackground: true },
    { background: 'special', backgroundName: 'Season 19 2025', profileBackground: false },
    { background: 'special', backgroundName: 'Season 19 2025', profileBackground: true },
  ],
  () => [{ bestBuddy: false }, { bestBuddy: true }],
  (row) => [
    { tempEvolution: null },
    ...megasOf(row).flatMap((kind) => [
      { tempEvolution: { kind, until: NOW - HOUR, cp: 3000 } },
      { tempEvolution: { kind, until: NOW + HOUR, cp: 3000 } },
    ]),
  ],
  (row) => [
    { megaEvolved: [], megaLevel: null },
    ...megasOf(row).flatMap((kind) => [null, 1, 2, 3, 4].map((megaLevel) => ({ megaEvolved: [kind], megaLevel }))),
    { megaEvolved: megasOf(row), megaLevel: 1 },
  ],
  () => [
    { max: null, maxMoves: { attack: 0, guard: 0, spirit: 0 } },

    // A Crowned Zacian, Crowned Zamazenta or Eternatus, whose Max moves the export lists without marking it as a Max.
    { max: null, maxMoves: { attack: 1, guard: 1, spirit: 0 } },
    { max: 'dynamax', maxMoves: { attack: 0, guard: 0, spirit: 0 } },
    { max: 'dynamax', maxMoves: { attack: 3, guard: 2, spirit: 1 } },
    { max: 'gigantamax', maxMoves: { attack: 1, guard: 0, spirit: 0 } },
  ],
  (row) => [
    { favourite: !row.favourite },
    { shiny: !row.shiny },
    { lucky: !row.lucky },
    { shadow: !row.shadow },
    { purified: !row.purified },
    { tradedAt: row.tradedAt === null ? 1650000000000 : null },
    { hatched: !row.hatched },
    { party: !row.party },
    { defender: !row.defender },
    { training: !row.training },
  ],
  () => [{ tags: [] }, { tags: ['Keepers'] }, { tags: ['Remote Trade'] }],
  () => [{ nickname: null }, { nickname: 'Sparky' }],
  () => [{ costume: [], costumeEvolves: null }],
  (row) =>
    [
      holding(row, 'Quick Attack', 'Discharge'),
      holding(row, 'Quick Attack', 'Discharge', 'Focus Blast'),
      holding(row, 'Quick Attack', 'Return', 'Spacial Rend'),
    ].map(({ slots, slotTypes }) => ({ slots, slotTypes })),
  () => [{ iv: { attack: 15, defense: 15, stamina: 15 } }, { iv: { attack: 0, defense: 0, stamina: 0 } }],
  () => [{ caught: NOW - HOUR }],
];

/** A Pokémon asked, and what was changed to make it, for a failure to name. */
interface Asked {
  row: Row;
  said: string;
}

/** The made-up export's Pokémon but the one species the game master lacks, each as it is and with every change. */
const POKEMON: readonly Asked[] = ROWS.filter(({ dex }) => dex !== null).flatMap((row) => [
  { row, said: row.raw.formName },
  ...CHANGES.flatMap((change) =>
    change(row).map((fields) => ({
      row: { ...row, ...fields },
      said: `${row.raw.formName} with ${JSON.stringify(fields)}`,
    })),
  ),
]);

/** Whether any of a pill's trees is unsure on a Pokémon. */
const unsureOn = (pill: Pill, row: Row) => pill.asked.some((node) => judge(node, row) === 'unsure');

test('a pill not left to the game is yes or no on every Pokémon the bundled game data knows all of', () => {
  const unsettled = PILLS.filter((pill) => !pill.leftToGame).flatMap((pill) => {
    const on = POKEMON.filter(({ row }) => unsureOn(pill, row));

    return on.length === 0 ? [] : [`${pill.name} is unsure on ${on.length}, such as ${on[0]?.said}`];
  });

  expect(unsettled).toEqual([]);
});

/**
 * A Slowpoke, whose King's Rock costs candy as well, for `item`: the made-up export holds no Pokémon that evolves by an
 * item. It stands in this test alone, since the export holds no Slowpoke for `count` to count.
 */
const SLOWPOKE: Asked = { row: { ...PIKACHU, dex: 79, form: null }, said: 'a Slowpoke' };

test('a pill left to the game is unsure on some Pokémon, or it would need no leaving', () => {
  const settled = PILLS.filter(
    (pill) => pill.leftToGame && ![...POKEMON, SLOWPOKE].some(({ row }) => unsureOn(pill, row)),
  );

  expect(settled.map(({ name }) => name)).toEqual([]);
});

/** A category's term ids, failing loudly where `terms.ts` has no such category. */
function idsIn(category: string) {
  const found = CATEGORIES.find(({ id }) => id === category);

  if (!found) {
    throw new Error(`\`terms.ts\` has no ${category} category`);
  }

  return found.terms.map(({ id }) => id);
}

/** The regions a form can be named for, any of which a form the game master lacks may be from. */
const VARIANT_REGION_IDS = Object.keys(VARIANT_REGIONS);

/**
 * A Pokémon carrying one thing the bundled data can't place, most often something a release brought before the data
 * is vended again, beside every pill not left to the game that the thing leaves unsure. A search with one of those is
 * refused.
 */
const UNPLACED: readonly { what: string; row: Row; unsure: readonly string[] }[] = [
  {
    // The export's own species number still answers a dex span, a generation and `count`.
    what: 'a species the game master lacks',
    row: holding(UNKNOWN, 'Quick Attack', 'Discharge'),
    unsure: [
      ...idsIn('type'),
      ...idsIn('weakto'),
      ...idsIn('form'),
      'legendary',
      'mythical',
      'ultrabeast',
      'eggsonly',
      'tradeevolve',
      'evolvequest',
      'fusion',
      'special',
      'candykm',
      'form(…)',
      'species(…)',
      'family(…)',
      'pika',
      '+pika',
      '+char',
      '@1special',
    ],
  },
  {
    // Quick Attack is a Normal move, which settles `@normal`, and Normal is super effective against no type at all.
    what: 'a move the game master lacks',
    row: holding(PIKACHU, 'Quick Attack', 99999),
    unsure: [
      'special',
      'adventureeffect',
      ...idsIn('strongagainst'),
      ...idsIn('movetype').filter((id) => id !== 'movenormal'),
      '@2disch',
      '@2fire',
    ],
  },
  {
    // Hidden Power takes any type but Normal and Fairy, so only Discharge's Electric and the Water and Flying it hits
    // hard are settled. One of the types Hidden Power takes hits each type hard, which leaves every other `>` to it.
    what: 'a Hidden Power, whose type the export does not carry',
    row: holding(PIKACHU, 'Hidden Power', 'Discharge'),
    unsure: [
      ...idsIn('strongagainst').filter((id) => id !== 'strongwater' && id !== 'strongflying'),
      ...idsIn('movetype').filter((id) => !['movenormal', 'movefairy', 'moveelectric'].includes(id)),
      '@1electric',
    ],
  },
  {
    what: 'a costume the game master has no name for',
    row: { ...PIKACHU, costume: null, costumeEvolves: null },
    unsure: ['tradeevolve', 'evolvequest', 'costume(…)'],
  },
  {
    // The export names a new costume as a form, which could be a new regional form instead.
    what: 'a form the game master lacks',
    row: { ...PIKACHU, unknownForm: true },
    unsure: ['costume', 'tradeevolve', 'evolvequest', 'costume(…)', 'form(…)', 'kanto', ...VARIANT_REGION_IDS],
  },
  {
    // The number names the costume, whatever the form it is worn on.
    what: 'a costume the export numbers, on a form the game master lacks',
    row: { ...PIKACHU, unknownForm: true, costume: ['Holiday 2016'], costumeEvolves: true },
    unsure: ['form(…)', 'kanto', ...VARIANT_REGION_IDS],
  },
  {
    // One of the two can evolve and the other cannot, but Pikachu evolves by candy alone, so the evolutions settle.
    what: 'a costume numbered past the vended table, which could be either of two',
    row: { ...PIKACHU, costume: ['Holiday 2016', 'Jan 2020'], costumeEvolves: null },
    unsure: ['costume(…)'],
  },
  {
    what: 'a background card the game master lacks',
    row: { ...PIKACHU, background: null, profileBackground: null },
    unsure: ['locationbackground', 'specialbackground', 'profilebackground', 'background(…)'],
  },
  {
    what: 'a size the export cannot settle',
    row: { ...PIKACHU, size: null },
    unsure: idsIn('size'),
  },
  {
    what: 'a gender the export leaves unset on a form that has genders',
    row: { ...PIKACHU, gender: null },
    unsure: idsIn('gender'),
  },
  {
    what: 'a kind of catch newer than the converter knows',
    row: { ...PIKACHU, origin: null },
    unsure: ['raid', 'research', 'rocket', 'gbl', 'snapshot'],
  },
  {
    what: 'a ball newer than the converter knows',
    row: { ...PIKACHU, ball: null },
    unsure: ['ball(…)'],
  },
  {
    // Slot 4 reads a type, `special` or `weather` as the start of a move's name, which an unknown mega move may have.
    what: 'a Mega the game master lacks, still in effect',
    row: { ...PIKACHU, tempEvolution: { kind: 1, until: NOW + HOUR, cp: 3000 } },
    unsure: ['@4out', '@4fire', '@4special', '@4weather'],
  },
];

test.each(UNPLACED)('$what leaves unsure only the pills that read it', ({ row, unsure }) => {
  const found = PILLS.filter((pill) => !pill.leftToGame && unsureOn(pill, row)).map(({ name }) => name);

  expect(found.toSorted()).toEqual(unsure.toSorted());
});
