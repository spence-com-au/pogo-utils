/**
 * The arithmetic and the fuzzy matching, against the tests' game master rather than the live one, a test of a reader
 * not being allowed to reach the network. `loadGameData` is therefore untested here; everything downstream of it is,
 * which is where the pipeline's claims live — CP is a pure function of a form, three IVs and a level's multiplier.
 *
 * **Every expectation is derived from the formula and checked against a number the game printed** rather than recorded
 * from a run of the code, which would pass whatever the code did.
 */

import { expect, test } from 'vitest';
import { closest, cpOf, distance, familyNames, type Form } from './game-master.mts';
import { DATA } from '../testing/game-master.mts';

const form = (species: string, name: string | null = null) => {
  const found = DATA.forms.find((f) => f.species === species && f.form === name && !f.costume);

  if (!found) {
    throw new Error(`${species} ${name} is not in the tests' game master`);
  }

  return found;
};

const iv = (attack: number, defense: number, stamina: number) => ({ attack, defense, stamina });

/** The CP multiplier for a level, or null where the table has nothing at that level. */
const multiplierOf = (level: number) => DATA.cpm.find(([at]) => at === level)?.[1] ?? null;

/**
 * The fixture's own shape, pinned because every assertion below is read out of it and a truncated or swapped file
 * would otherwise surface as arithmetic that has stopped agreeing with the game. `JSON.parse` answers `any`, so the
 * `as GameData` cast in `src/testing/game-master.mts` is unchecked and this is the only thing standing behind it.
 *
 * They move only when the tests' copy is refreshed from `data/game-master.json`, whose re-vend prints these six
 * figures as `pnpm vend:game-master` writes it: read a change here as the refresh being reviewed.
 */
test('the tests’ game master is the shape the readers are asserted against', () => {
  expect({
    forms: DATA.forms.length,
    species: DATA.species.length,
    megas: DATA.megas.length,
    moves: DATA.moves.length,
    types: DATA.types.length,
    cpm: DATA.cpm.length,
  }).toStrictEqual({ forms: 1473, species: 1024, megas: 64, moves: 350, types: 18, cpm: 101 });
});

/**
 * The type chart's order, which `loadGameData` writes down because the game master does not say it. One matchup per
 * row of the game's own chart, each one a pair the alphabetical order the templates come in would get wrong, so
 * reading the scalars in that order instead fails here.
 */
test('the type chart reads in the order the game deals damage', () => {
  const chart = DATA.effectiveness;

  expect([
    chart['Fire']?.['Grass'],
    chart['Water']?.['Fire'],
    chart['Grass']?.['Water'],
    chart['Electric']?.['Ground'],
    chart['Normal']?.['Ghost'],
    chart['Fighting']?.['Ghost'],
    chart['Dragon']?.['Fairy'],
    chart['Poison']?.['Steel'],
    chart['Ice']?.['Dragon'],
    chart['Psychic']?.['Dark'],
    chart['Ground']?.['Flying'],
    chart['Dark']?.['Psychic'],
  ]).toStrictEqual([1.6, 1.6, 1.6, 0.390625, 0.390625, 0.390625, 0.390625, 0.390625, 1.6, 0.390625, 0.390625, 1.6]);
  expect(Object.keys(chart).sort()).toStrictEqual([...DATA.types].sort());
});

/**
 * The trainer-battle numbers rather than the raid ones, and the ordinary move where a name is several: the game's
 * battle screen prints only Hydro Pump, which is 130 for everyone but the Blastoise that has its own 90.
 */
test('a move is read with its trainer-battle power, energy and turns', () => {
  expect(DATA.combat['Hydro Pump']).toStrictEqual({ type: 'Water', power: 130, energy: -75, turns: 1 });
  expect(DATA.combat['Avalanche']).toStrictEqual({ type: 'Ice', power: 90, energy: -45, turns: 1 });
  expect(DATA.combat['Shadow Sneak']).toStrictEqual({ type: 'Ghost', power: 75, energy: -50, turns: 1 });
  expect(DATA.combat['Mud Shot'], 'a fast move gains energy').toStrictEqual({
    type: 'Ground',
    power: 3,
    energy: 9,
    turns: 2,
  });
  expect(DATA.combat['Lock-On']?.turns, 'one turn, its `durationTurns` left out').toBe(1);
  expect(DATA.combat['Confusion']?.turns).toBe(4);
});

/**
 * The multiplier table, which is the one input neither formula can derive. The game master carries a value per whole
 * level and `loadGameData` fills in the half steps, each the root mean square of the two either side.
 *
 * What this can and cannot say is worth being exact about, because it is not what it looks like. It reads the **vended
 * table**, where the half steps are already computed, so it asserts that the file is self-consistent and not that the
 * code which built it is right — measured by replacing that root mean square with an arithmetic one and watching every
 * assertion here pass. The code is checked in `download.test.mts` instead, by "a half level holds the root mean square
 * of the whole levels either side", which runs `loadGameData` over a game master of its own.
 */
test('the multiplier table runs from 1 to 51 in half steps', () => {
  expect(DATA.cpm[0]?.[0], 'the table no longer starts at level 1').toBe(1);
  expect(DATA.cpm.at(-1)?.[0], 'the table no longer stops at level 51').toBe(51);
  expect(multiplierOf(1)).toBeCloseTo(0.094, 6);
  expect(multiplierOf(40)).toBeCloseTo(0.7903, 4);

  // Half levels exist and whole ones above the top do not, which is what a reader offering `51.5` has to be told.
  expect(multiplierOf(20.5)).not.toBe(null);
  expect(multiplierOf(51.5), 'the half steps no longer stop at 51').toBe(null);
  expect(multiplierOf(0), 'there is no level 0').toBe(null);

  const whole = multiplierOf(20) ?? 0;
  const next = multiplierOf(21) ?? 0;
  expect(multiplierOf(20.5), 'a half level is no longer the root mean square of its neighbours').toBeCloseTo(
    Math.sqrt((whole * whole + next * next) / 2),
    12,
  );
});

/**
 * CP against three numbers the game itself printed, which is the only way to check this that is not a restatement of
 * the formula. Each is a species, a level and a triple read off a Pokémon's screen, and each derives the CP that screen
 * showed.
 */
test('a CP derives to the number the game printed', () => {
  for (const [species, name, level, ivs, cp] of [
    ['Ho-Oh', null, 25, iv(13, 15, 15), 2738],
    ['Nidoran♂', null, 20, iv(15, 15, 15), 491],
    ['Thundurus', 'Incarnate', 20, iv(7, 7, 10), 1792],
  ] as [string, string | null, number, ReturnType<typeof iv>, number][]) {
    const multiplier = multiplierOf(level);
    expect(multiplier, `there is no multiplier for level ${level}`).not.toBe(null);
    expect(cpOf(form(species, name), ivs, multiplier ?? 0), `${species} at level ${level}`).toBe(cp);
  }
});

/**
 * The size bands, each one `heights[i]` to `heights[i + 1]` metres, which a Pokémon the export gives no size is banded
 * by. Pikachu's are 0.49, 0.5, 0.75, 1.25, 1.5 and 1.75 times its 0.4m, and Minior's Meteor forms have none.
 */
test('a form carries the heights its size bands meet at, or none', () => {
  expect(form('Pikachu').heights).toStrictEqual([0.196, 0.2, 0.3, 0.5, 0.6, 0.7]);
  expect(form('Minior', 'Meteor').heights).toBe(null);
});

test('an edit distance is over folded text, so case and accents cost nothing', () => {
  expect(distance('Pikachu', 'pikachu')).toBe(0);
  expect(distance('Nidoran♀', 'nidoran')).toBe(0);
  expect(distance('Flabébé', 'flabebe')).toBe(0);
  expect(distance('Pikachv', 'Pikachu')).toBe(1);
  expect(distance('Mr. Mime', 'mrmime')).toBe(0);
});

test('an edit distance takes an `m` for an `rn` as one edit, either way round', () => {
  expect(distance('Xemeas', 'Xerneas')).toBe(1);
  expect(distance('Xerneas', 'Xemeas')).toBe(1);
  expect(distance('Xemeas', 'Xerneas', true)).toBe(1);
  expect(distance('Moonblast', 'Moonblast')).toBe(0);
});

test('an edit distance within a phrase is to its nearest stretch', () => {
  expect(distance('TIVE', 'Super Effective', true)).toBe(0);
  expect(distance('EFFEt', 'Not Very Effective', true)).toBe(1);
  expect(distance('Dive', 'Super Effective', true)).toBe(1);
  expect(distance('TIVE', 'Super Effective'), 'without it, the whole phrase').toBe(10);
});

/**
 * The slack is a quarter of what was read, which is what separates a misreading from a different word. Both sides
 * matter: too tight and `Pikachv` is a nickname, too loose and every nickname becomes whichever species it is nearest.
 */
test('a misread name reaches its species and a nickname does not', () => {
  const species = DATA.species;
  const name = (s: string) => s;

  expect(closest('Pikachv', species, name)).toBe('Pikachu');
  expect(closest('Charizrd', species, name)).toBe('Charizard');
  expect(closest('Nickname', species, name), 'a nickname was answered as a species').toBe(null);

  // Two characters is refused outright rather than by the slack, and `Mw` is what tells the two apart: it is one edit
  // from `Mew` and so would match on distance alone, where `96%` is three from everything and would be refused either
  // way. Measured — with the length guard removed, `96%` still answers null and only this line fails.
  expect(closest('Mw', species, name), 'a two-character reading is matching on edit distance alone').toBe(null);
  expect(closest('96%', species, name), 'a nickname of digits was answered as a species').toBe(null);
  expect(closest('Mew', species, name), 'three characters is long enough to match').toBe('Mew');

  // Both Nidoran fold to `nidoran`, which is why the name cannot tell them apart and the Pokédex entry's number is
  // what has to. Asserted here so that a change to `fold` which happened to separate them is reported rather than
  // quietly making a reader elsewhere look better than it is.
  expect(distance('Nidoran♀', 'Nidoran♂'), 'the two Nidoran no longer fold to one string').toBe(0);
});

test('a form is found by the species and form name the scan writes', () => {
  const autumn = form('Deerling', 'Autumn');

  expect([autumn.dex, autumn.types, autumn.attack, autumn.defense, autumn.stamina]).toStrictEqual([
    585,
    ['Normal', 'Grass'],
    115,
    100,
    155,
  ]);

  // The ordinary form of a species carries no form name rather than `Normal`, which is what lets a label be written as
  // the species alone — and null rather than empty, which is how the fixture table spells no form.
  expect(form('Pikachu').form).toBe(null);
});

/**
 * Every form carries the file its artwork lives in, or null where the game draws none — which is a statement about the
 * game rather than a gap in the data, and so says whether consulting the artwork could narrow a form at all.
 */
test('a form names the icon the game draws it with, or says it has none', () => {
  expect(form('Deerling', 'Autumn').icon).toBe('pm585.fAUTUMN.icon.png');
  expect(form('Pikachu').icon, 'the ordinary form takes the bare name').toBe('pm25.icon.png');

  const drawn = DATA.forms.filter((f: Form) => f.icon !== null);
  expect(drawn.length, 'no form has an icon, so the resolution has stopped working').toBeGreaterThan(0);
  expect(drawn.length, 'every form has an icon, so nothing exercises a form the game draws none for').toBeLessThan(
    DATA.forms.length,
  );
});

test('a family is named after the species its id names, whichever of it comes first', () => {
  const names = familyNames(DATA.forms);
  const name = (family: string) => names.get(family)?.name;

  // Pichu comes later in the dex and evolves into Pikachu, but the game names the family after Pikachu.
  expect(names.get('FAMILY_PIKACHU')).toEqual({ name: 'Pikachu', dex: 25 });
  expect(names.get('FAMILY_EEVEE')).toEqual({ name: 'Eevee', dex: 133 });

  // The id spells a name without its marks, accents and spaces.
  expect(name('FAMILY_NIDORAN_FEMALE')).toBe('Nidoran♀');
  expect(name('FAMILY_FLABEBE')).toBe('Flabébé');
  expect(name('FAMILY_TYPE_NULL')).toBe('Type: Null');
  expect(name('FAMILY_GREATTUSK')).toBe('Great Tusk');
  expect(name('FAMILY_CHIENPAO')).toBe('Chien-Pao');

  // Every family the forms fall into has a name.
  expect(names.size).toBe(new Set(DATA.forms.map(({ family }) => family)).size);
});
