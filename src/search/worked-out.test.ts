/** What the detail dialog says it has worked out of a Pokémon. The sums behind it are `build.test.mts`'s. */

import { byForm, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import type { Row } from '../tools/inventory/snapshot.mts';
import { workedOut } from './worked-out.js';
import { expect, test } from 'vitest';

/** The fixture's Unown R as another species at a level of its own, plain unless `over` says. */
function mon(species: string, level: number, over: Partial<Row> = {}): Row {
  const dex = DATA.forms.find((form) => form.species === species)?.dex ?? null;

  return { ...byForm('UnownR'), dex, species, form: null, costume: [], level, unboostedLevel: level, ...over };
}

/** Each row as its label against its lines. */
const said = (row: Row) =>
  Object.fromEntries(
    workedOut(row, DATA)?.facts.map((fact) => [fact.label, fact.kind === 'lines' ? fact.lines : null]) ?? [],
  );

const AZUMARILL = { attack: 0, defense: 15, stamina: 15 };

test('says what it comes to and costs at level 40 and 50, and its rank in each league', () => {
  expect(said(mon('Azumarill', 20, { iv: AZUMARILL }))).toEqual({
    'Level 40': ['CP 1400', '225,000 Stardust, 248 Candy'],
    'Level 50': ['CP 1583', '475,000 Stardust, 248 Candy, 296 Candy XL'],
    'Great League': ['Rank 1 of 4,096', 'Level 45.5, CP 1499'],
    'Ultra League': ['Rank 1,654 of 4,096', 'Level 50, CP 1583'],
    'Master League': ['Rank 1,654 of 4,096', 'Level 50, CP 1583'],
  });
});

test('leaves out level 40 once it is there, and any cost at level 50', () => {
  expect(said(mon('Azumarill', 40, { iv: AZUMARILL }))).toMatchObject({
    'Level 50': ['CP 1583', '250,000 Stardust, 296 Candy XL'],
  });
  expect(Object.keys(said(mon('Azumarill', 40)))[0]).toBe('Level 50');
  expect(said(mon('Azumarill', 50, { iv: AZUMARILL }))['Level 50']).toEqual(['CP 1583']);
});

test('gives a Best Buddy level 51, and works from its level without the boost', () => {
  const boosted = said(mon('Azumarill', 50, { iv: AZUMARILL, level: 51, bestBuddy: true }));

  expect(boosted['Level 50']).toEqual(['CP 1583']);
  expect(boosted['Level 51']).toEqual(['CP 1602', 'While it is your buddy']);
  expect(said(mon('Azumarill', 50))['Level 51']).toBeUndefined();
});

test('says so where it is past the level a league holds it to', () => {
  const league = (level: number, over: Partial<Row> = {}) =>
    said(mon('Azumarill', level, { iv: AZUMARILL, ...over }))['Great League'];

  expect(league(45.5)).toEqual(['Rank 1 of 4,096', 'Level 45.5, CP 1499']);
  expect(league(46)).toEqual(['Rank 1 of 4,096', 'Level 45.5, CP 1499', 'Its CP is already too high']);
  expect(league(45.5, { level: 46.5, bestBuddy: true }), 'over only while it is the buddy').toHaveLength(2);
});

test('charges a shadow, a purified and a lucky Pokémon what each pays', () => {
  const cost = (over: Partial<Row>) => said(mon('Azumarill', 40, over))['Level 50']?.[1];

  expect(cost({ shadow: true })).toBe('300,000 Stardust, 360 Candy XL');
  expect(cost({ purified: true })).toBe('225,000 Stardust, 272 Candy XL');
  expect(cost({ lucky: true })).toBe('125,000 Stardust, 296 Candy XL');
});

test('goes by the form it is in, and by a costume’s own stats where it has them', () => {
  const master = (over: Partial<Row>) => said(mon('Mewtwo', 20, { iv: AZUMARILL, ...over }))['Master League']?.[1];
  const [plain, armoured] = [master({}), master({ costume: ['A'] })];

  expect(plain).toMatch(/^Level 50, CP \d+$/);
  expect(armoured).toMatch(/^Level 50, CP \d+$/);
  expect(armoured).not.toBe(plain);
  expect(said(mon('Marowak', 20, { form: 'Alola' }))).not.toEqual({});
});

test('is left out where the game data lacks its species or its form', () => {
  expect(workedOut(mon('Azumarill', 20, { dex: null }), DATA)).toBeNull();
  expect(workedOut(mon('Azumarill', 20, { unknownForm: true }), DATA)).toBeNull();
  expect(ROWS.filter((row) => row.dex !== null && workedOut(row, DATA) === null)).toEqual([]);
});
