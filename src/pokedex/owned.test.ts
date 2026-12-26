/**
 * What the Pokédex marks against, from a read's rows: the dex numbers held for the grid's tiles, and — reconciled from
 * the game master's form name to the dex's own spelling — the forms held for an open species' table, and those an owned
 * form could not be told apart from. The form cases run against the real dex entries, so a change to how a variant is
 * named is a change this test sees.
 */

import { expect, test } from 'vitest';

import { ENTRIES } from './entries.js';
import { formShown, ownedForms, ownedSpecies } from './owned.js';
import { MODES } from './state.js';
import { type Row } from '../tools/inventory/snapshot.mts';

const row = (dex: number | null, form: string | null = null) => ({ dex, form }) as unknown as Row;

const entry = (dex: number) => {
  const found = ENTRIES.find((e) => e.dex === dex);

  if (found === undefined) {
    throw new Error(`no entry for dex ${dex}`);
  }

  return found;
};

test('ownedSpecies is the dex numbers held at least one of, dropping the rows that resolved to none', () => {
  expect(ownedSpecies([row(25), row(1), row(25), row(null)], 'pokemon')).toStrictEqual(new Set([25, 1]));
});

test('ownedSpecies counts only the Pokémon that fit the mode, whatever else of the species is held', () => {
  const held = (dex: number | null, over: Partial<Row> = {}): Row => ({
    ...row(dex),
    shiny: false,
    size: 'average',
    iv: { attack: 15, defense: 15, stamina: 14 },
    ...over,
  });

  const rows = [
    held(25),
    held(25, { shiny: true }),
    held(1),
    held(1, { size: 'XXL' }),
    held(4, { size: 'XL' }),
    held(4, { size: 'XXS' }),
    held(7, { size: null }),
    held(7, { iv: { attack: 15, defense: 15, stamina: 15 } }),
    held(null, { shiny: true }),
  ];

  expect(MODES.map(({ id }) => [id, [...ownedSpecies(rows, id)]])).toStrictEqual([
    ['pokemon', [25, 1, 4, 7]],
    ['shiny', [25]],
    ['xxl', [1]],
    ['xxs', [4]],
    ['perfect', [7]],
  ]);
});

test('ownedForms ticks a form the dex spells as the game master does', () => {
  // Deoxys 386: the game master's `Attack` is the dex's `Deoxys (Attack)` once squashed, and no other form's token.
  expect(ownedForms([row(386, 'Attack')], entry(386))).toStrictEqual(new Map([['Deoxys (Attack)', 'yours']]));
});

test('ownedForms ticks a regional variant the game master names shorter than the dex', () => {
  // Marowak 105: the game master's `Alola` is a prefix of the dex's region adjective `Alolan`.
  expect(ownedForms([row(105, 'Alola')], entry(105))).toStrictEqual(new Map([['Alolan Marowak', 'yours']]));
});

test('ownedForms ticks a flower form the game master names by its colour alone', () => {
  // Flabébé 669: the game master's `Blue` is a prefix of the dex's `Blue Flower`, and of no other colour's.
  expect(ownedForms([row(669, 'Blue')], entry(669))).toStrictEqual(new Map([['Flabébé (Blue Flower)', 'yours']]));
});

test('ownedForms ticks the Normal form from an ordinary-form row of a species declared as forms', () => {
  // Deoxys 386: the game master gives `DEOXYS_NORMAL` a null form, and the dex lists it as `Deoxys (Normal)`.
  expect(ownedForms([row(386, null)], entry(386))).toStrictEqual(new Map([['Deoxys (Normal)', 'yours']]));
});

test('ownedForms marks nothing from an ordinary-form row of a species whose variants are all regional', () => {
  // Marowak 105: a null form is the Kantonian Marowak, which the forms table has no row for.
  expect(ownedForms([row(105, null)], entry(105))).toStrictEqual(new Map());
});

test('ownedForms ticks a form the game master has another word for', () => {
  // Paldean Tauros 128, Unown 201 and Cherrim 421, whose `Sunny` is `SUNSHINE` in the dex. Castform 351's is `SUNNY`.
  expect(ownedForms([row(128, 'Paldea Aqua')], entry(128))).toStrictEqual(
    new Map([
      ['Paldean Tauros', 'yours'],
      ['Paldean Tauros (Aqua Breed)', 'yours'],
    ]),
  );
  expect(ownedForms([row(201, 'Exclamation Point')], entry(201))).toStrictEqual(new Map([['Unown (!)', 'yours']]));
  expect(ownedForms([row(421, 'Sunny')], entry(421))).toStrictEqual(new Map([['Cherrim (Sunshine)', 'yours']]));
  expect(ownedForms([row(351, 'Sunny')], entry(351))).toStrictEqual(new Map([['Castform (Sunny)', 'yours']]));
});

test('ownedForms ticks the ordinary form by whichever name the dex has for it', () => {
  // Dialga 483: a null form is its Altered Forme, which the dex files as `ALTERED_FORME` rather than `NORMAL`.
  expect(ownedForms([row(483, null)], entry(483))).toStrictEqual(new Map([['Dialga (Altered Forme)', 'yours']]));
});

test('ownedForms marks every form unsure from an owned form no variant claims', () => {
  // Hippopotas 449: the game master has the one form where the dex has a male and a female, so it could be either, and
  // neither is drawn as owned or as not.
  expect(ownedForms([row(449, null)], entry(449))).toStrictEqual(
    new Map([
      ['Hippopotas (Male)', 'unsure'],
      ['Hippopotas (Female)', 'unsure'],
    ]),
  );
});

test('ownedForms ticks a form the dex shows in figures by the words of its constant', () => {
  // Zygarde 718: the game master's `Fifty Percent` is `FIFTY_PERCENT_FORME`, which the dex shows as `50% Forme`.
  expect(ownedForms([row(718, 'Fifty Percent')], entry(718))).toStrictEqual(
    new Map([['Zygarde (50% Forme)', 'yours']]),
  );
});

test('ownedForms ticks a form of a regional variant by the region and the form together, and the variant too', () => {
  // Darmanitan 555: the game master's `Galarian Zen` is the Galarian one's, and its bare `Zen` the Unovan one's.
  expect(ownedForms([row(555, 'Galarian Zen')], entry(555))).toStrictEqual(
    new Map([
      ['Galarian Darmanitan', 'yours'],
      ['Galarian Darmanitan (Zen Mode)', 'yours'],
    ]),
  );
  expect(ownedForms([row(555, 'Zen')], entry(555))).toStrictEqual(new Map([['Darmanitan (Zen Mode)', 'yours']]));
});

test('ownedForms marks a regional variant unsure with its forms, until one of them is matched', () => {
  // Tauros 128: a breed the dex does not list could be any of the four rows. The game master names no such breed yet.
  const unsure = [
    ['Paldean Tauros', 'unsure'],
    ['Paldean Tauros (Combat Breed)', 'unsure'],
    ['Paldean Tauros (Blaze Breed)', 'unsure'],
    ['Paldean Tauros (Aqua Breed)', 'unsure'],
  ] as const;

  const matched = new Map([...unsure, ['Paldean Tauros', 'yours'], ['Paldean Tauros (Aqua Breed)', 'yours']] as const);

  expect(ownedForms([row(128, 'Paldea New')], entry(128))).toStrictEqual(new Map(unsure));
  expect(ownedForms([row(128, 'Paldea New'), row(128, 'Paldea Aqua')], entry(128))).toStrictEqual(matched);
  expect(ownedForms([row(128, 'Paldea Aqua'), row(128, 'Paldea New')], entry(128))).toStrictEqual(matched);
});

test('ownedForms ticks a Spinda pattern the game master counts from nought', () => {
  // Spinda 327: the game master's `00` is the dex's `PATTERN_1` alone, not the `PATTERN_10` to `PATTERN_19` it begins,
  // and its `10` is `PATTERN_11`.
  expect(ownedForms([row(327, '00')], entry(327))).toStrictEqual(new Map([['Spinda (Pattern 1)', 'yours']]));
  expect(ownedForms([row(327, '10')], entry(327))).toStrictEqual(new Map([['Spinda (Pattern 11)', 'yours']]));
});

test('ownedForms ticks the variant a form names exactly over those it only begins', () => {
  // Unown 201: `E` begins `EXCLAMATION_MARK` as well as being `Unown (E)`, and `Question Mark` is `QUESTION_MARK`.
  expect(ownedForms([row(201, 'E')], entry(201))).toStrictEqual(new Map([['Unown (E)', 'yours']]));
  expect(ownedForms([row(201, 'Question Mark')], entry(201))).toStrictEqual(new Map([['Unown (?)', 'yours']]));
});

test('ownedForms marks only the claimants unsure from an owned form two variants claim', () => {
  // Pumpkaboo 710: `S` begins both `SMALL_SIZE` and `SUPER_SIZE`. No form the game master names does this today.
  expect(ownedForms([row(710, 'S')], entry(710))).toStrictEqual(
    new Map([
      ['Pumpkaboo (Small Size)', 'unsure'],
      ['Pumpkaboo (Super Size)', 'unsure'],
    ]),
  );
});

test('ownedForms keeps a matched form yours beside an unplaced one, whichever is read first', () => {
  // Zygarde 718: `Ten Percent` is the dex's `10% Forme` alone, where `Complete Ten Percent` is no variant's, so it
  // could be any other.
  const expected = new Map(
    entry(718).variants.map(({ name }) => [name, name === 'Zygarde (10% Forme)' ? 'yours' : 'unsure'] as const),
  );

  expect(ownedForms([row(718, 'Ten Percent'), row(718, 'Complete Ten Percent')], entry(718))).toStrictEqual(expected);
  expect(ownedForms([row(718, 'Complete Ten Percent'), row(718, 'Ten Percent')], entry(718))).toStrictEqual(expected);
});

test('formShown is what the forms table has in brackets, and null where it has nothing or could mean several', () => {
  expect(formShown(412, 'Plant')).toBe('Plant Cloak');
  expect(formShown(718, 'Ten Percent')).toBe('10% Forme');
  expect(formShown(128, 'Paldea Aqua')).toBe('Aqua Breed');

  // An ordinary form where the species is its forms, and one where it has none.
  expect([formShown(386, null), formShown(25, null)]).toEqual(['Normal', null]);

  // A regional variant has nothing in brackets, and an ordinary Hippopotas could be the male or the female.
  expect([formShown(105, 'Alola'), formShown(449, null), formShown(99_999, null)]).toEqual([null, null, null]);
});

test('ownedForms marks nothing from a row of another species', () => {
  expect(ownedForms([row(105, 'Alola')], entry(386))).toStrictEqual(new Map());
});
