/**
 * How an IV spread ranks in a league and what powering up costs, against PvPoke's ranks and the totals players publish.
 */

import { DATA } from '../testing/game-master.mts';
import { buildUnder, costBetween, rankIn, type Payer } from './build.mts';
import { cpOf, type Form, type IVs } from './game-master.mts';
import { expect, test } from 'vitest';

function formOf(species: string, name: string | null = null): Form {
  const form = DATA.forms.find((one) => one.species === species && one.form === name && !one.costume);

  if (!form) {
    throw new Error(`no ${species}`);
  }

  return form;
}

/** `0/15/15`, the way a spread is written, attack first. */
function spread(text: string): IVs {
  const [attack = 0, defense = 0, stamina = 0] = text.split('/').map(Number);

  return { attack, defense, stamina };
}

/**
 * Each as PvPoke has it, off `generateIVCombinations` in its `src/js/pokemon/Pokemon.js` on 2026-12-30, sorted by
 * `overall` at its level cap of 50.
 */
test.each<[string, string | null, number, string, { rank: number; level: number; cp: number }]>([
  ['Azumarill', null, 1500, '0/15/15', { rank: 1, level: 45.5, cp: 1499 }],
  ['Azumarill', null, 1500, '15/15/15', { rank: 2550, level: 36, cp: 1497 }],
  ['Medicham', null, 1500, '5/15/15', { rank: 1, level: 50, cp: 1499 }],
  ['Marowak', 'Alola', 1500, '0/14/13', { rank: 12, level: 33.5, cp: 1495 }],
  ['Swampert', null, 1500, '2/14/11', { rank: 1455, level: 18.5, cp: 1464 }],
  ['Swampert', null, 2500, '0/14/15', { rank: 26, level: 33, cp: 2490 }],
  ['Talonflame', null, 2500, '4/15/9', { rank: 1008, level: 50, cp: 2314 }],
  ['Charizard', null, 2500, '15/15/15', { rank: 1381, level: 30.5, cp: 2497 }],
  ['Umbreon', null, 2500, '15/15/15', { rank: 1, level: 50, cp: 2416 }],
  ['Garchomp', null, Infinity, '15/15/15', { rank: 1, level: 50, cp: 4479 }],
  ['Dragonite', null, Infinity, '15/14/13', { rank: 20, level: 50, cp: 4258 }],
  ['Metagross', null, Infinity, '10/12/14', { rank: 162, level: 50, cp: 4171 }],
  ['Gyarados', null, Infinity, '0/0/0', { rank: 4096, level: 50, cp: 3354 }],
])('%s (%s) under %s CP ranks %s as PvPoke does', (species, form, cap, iv, { rank, level, cp }) => {
  expect(rankIn(DATA, formOf(species, form), spread(iv), cap)).toMatchObject({ rank, build: { level, cp } });
});

test('of two spreads that come to the same stats, the one with more HP goes first, as in PvPoke', () => {
  const charizard = formOf('Charizard');
  const [more, less] = ['15/15/15', '15/15/14'].map((iv) => rankIn(DATA, charizard, spread(iv), Infinity));

  expect([more?.build.hp, less?.build.hp]).toEqual([168, 168]);
  expect([more?.rank, less?.rank]).toEqual([1, 2]);
});

test('a build is the highest level that fits, and none where even level 1 is over', () => {
  const azumarill = formOf('Azumarill');
  const multiplier = (level: number) => DATA.cpm.find(([at]) => at === level)?.[1] ?? 0;
  const build = buildUnder(DATA, azumarill, spread('15/15/15'), 1500);

  expect(build).toMatchObject({ level: 36, cp: 1497 });
  expect(cpOf(azumarill, spread('15/15/15'), multiplier(36.5))).toBeGreaterThan(1500);
  expect(buildUnder(DATA, azumarill, spread('15/15/15'), Infinity)?.level, "a best buddy's boost included").toBe(51);
  expect(buildUnder(DATA, azumarill, spread('15/15/15'), Infinity, 40)?.level).toBe(40);
  expect(buildUnder(DATA, azumarill, spread('15/15/15'), 9)).toBeNull();
  expect(rankIn(DATA, azumarill, spread('15/15/15'), 9)).toBeNull();
});

const USUAL: Payer = { dex: 1, shadow: false, purified: false, lucky: false };

/**
 * From 40 to 50, the totals
 * [Pokémon GO Hub](https://pokemongohub.net/post/guide/guide-to-power-up-costs-in-pokemon-go/) and other guides give:
 * 250,000 Stardust with 296 Candy XL, 360 for a shadow and 272 for a purified one.
 */
test.each<[string, Partial<Payer>, number, number, [number, number, number]]>([
  ['the usual cost to 40', {}, 1, 40, [270_000, 304, 0]],
  ['the usual cost past 40', {}, 40, 50, [250_000, 0, 296]],
  ['a shadow, each Candy rounded up', { shadow: true }, 40, 50, [300_000, 0, 360]],
  ['a purified one, each Candy rounded up', { purified: true }, 40, 50, [225_000, 0, 272]],
  ['a lucky one, half the Stardust alone', { lucky: true }, 40, 50, [125_000, 0, 296]],
  ['a lucky and purified one, both off the Stardust', { lucky: true, purified: true }, 40, 50, [112_500, 0, 272]],
  ['a species with costs of its own, as Eternatus', { dex: 890 }, 40, 50, [250_000, 0, 8900]],
  ['one power-up from a half level', {}, 38.5, 39, [9000, 12, 0]],
  ['nothing, at the level already', {}, 50, 50, [0, 0, 0]],
  ['nothing, past the level already', {}, 45, 40, [0, 0, 0]],
])('%s', (_, payer, from, to, [stardust, candy, candyXl]) => {
  expect(costBetween(DATA, { ...USUAL, ...payer }, from, to)).toEqual({ stardust, candy, candyXl });
});
