/**
 * The `validateSnapshot` check pinning the fields `rowsOf` reads. The fixture is a valid Snapshot, so a successful run
 * pins the two sections from one place; the rest of the tests breach the shape in one spot each — a missing required
 * field, a wrong type, an optional field present but of the wrong type — and read the failing path off the
 * `SchemaError`.
 */

import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

import { SchemaError, validateSnapshot } from './schema.mts';

type Bag = Record<string, unknown>;

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/snapshot.json', import.meta.url), 'utf8')) as unknown;

/** Deep-clone the fixture so a test's mutation does not leak into the next one. */
const sample = () => JSON.parse(JSON.stringify(FIXTURE)) as Bag;

/** The first Pokémon of `bag`'s `pokemons` list, as a mutable bag. Throws if the fixture ever loses it. */
function firstMon(bag: Bag): Bag {
  const pokemons = bag.pokemons;

  if (!Array.isArray(pokemons) || pokemons.length === 0) {
    throw new Error('fixture has no pokemons');
  }

  return pokemons[0] as Bag;
}

/** The first Pokémon's `pokemonDisplay`, which the fixture pins as an object. */
function firstDisplay(bag: Bag): Bag {
  const display = firstMon(bag).pokemonDisplay;

  if (display === null || typeof display !== 'object') {
    throw new Error('fixture mon has no pokemonDisplay');
  }

  return display as Bag;
}

/** The path on the `SchemaError` a bad `value` fails at, or `null` where the validator accepts it. */
function pathFor(value: unknown): string | null {
  try {
    validateSnapshot(value);
    return null;
  } catch (error) {
    if (error instanceof SchemaError) {
      return error.path;
    }

    throw error;
  }
}

/** A copy of `bag` with `keys` dropped, built up as a fresh object so `delete` on a dynamic key never happens. */
function drop(bag: Bag, keys: readonly string[]): Bag {
  const removed = new Set(keys);

  return Object.fromEntries(Object.entries(bag).filter(([key]) => !removed.has(key)));
}

/** The second tag, which the bad-tag test mutates to breach the id type. */
function tagsOf(bag: Bag): Bag[] {
  const tags = bag.tags;

  if (!Array.isArray(tags) || tags.length < 2) {
    throw new Error('fixture needs at least two tags');
  }

  return tags as Bag[];
}

test('the fixture validates', () => {
  expect(() => validateSnapshot(FIXTURE)).not.toThrow();
});

test('the root has to be an object', () => {
  expect(pathFor(null)).toBe('$');
  expect(pathFor([])).toBe('$');
  expect(pathFor('a string')).toBe('$');
});

test('pokemons and tags have to be arrays', () => {
  expect(pathFor(drop(sample(), ['pokemons']))).toBe('$.pokemons');
  expect(pathFor(drop(sample(), ['tags']))).toBe('$.tags');
});

test('a missing required Mon field fails at the index and field name', () => {
  const bad = sample();
  (bad.pokemons as Bag[])[0] = drop(firstMon(bad), ['cpMultiplier']);
  expect(pathFor(bad)).toBe('$.pokemons[0].cpMultiplier');
});

test('the catch, trade, hatch, Party Play and gym fields are required', () => {
  for (const field of ['creationTimeMs', 'tradedTimeMs', 'hatchedFromEgg', 'caughtInParty', 'deployedFortId']) {
    const bad = sample();
    (bad.pokemons as Bag[])[0] = drop(firstMon(bad), [field]);
    expect(pathFor(bad)).toBe(`$.pokemons[0].${field}`);
  }
});

test('the ball has to be there, by its number', () => {
  const missing = sample();
  (missing.pokemons as Bag[])[0] = drop(firstMon(missing), ['pokeball']);
  expect(pathFor(missing)).toBe('$.pokemons[0].pokeball');

  const named = sample();
  firstMon(named).pokeball = 'ITEM_MASTER_BALL';
  expect(pathFor(named)).toBe('$.pokemons[0].pokeball');
});

test('whether a Pokémon is in Hyper Training has to be there, as true or false', () => {
  const missing = sample();
  (missing.pokemons as Bag[])[0] = drop(firstMon(missing), ['isActivelyTraining']);
  expect(pathFor(missing)).toBe('$.pokemons[0].isActivelyTraining');

  const counted = sample();
  firstMon(counted).isActivelyTraining = 1;
  expect(pathFor(counted)).toBe('$.pokemons[0].isActivelyTraining');
});

test('a Mon field of the wrong type fails there', () => {
  const bad = sample();
  firstMon(bad).individualAttack = '15';
  expect(pathFor(bad)).toBe('$.pokemons[0].individualAttack');
});

test('pokemonTagIds must be a list of strings, not of numbers', () => {
  const bad = sample();
  firstMon(bad).pokemonTagIds = [555];
  expect(pathFor(bad)).toBe('$.pokemons[0].pokemonTagIds[0]');
});

test('pokemonDisplay may be null or an object, nothing else', () => {
  const asNull = sample();
  firstMon(asNull).pokemonDisplay = null;
  expect(pathFor(asNull)).toBeNull();

  const bad = sample();
  firstMon(bad).pokemonDisplay = 'Pikachu';
  expect(pathFor(bad)).toBe('$.pokemons[0].pokemonDisplay');
});

test('a Display field of the wrong type fails at its path', () => {
  const bad = sample();
  firstDisplay(bad).alignment = 'shadow';
  expect(pathFor(bad)).toBe('$.pokemons[0].pokemonDisplay.alignment');
});

test('pokemonBadge has to be there, a number for the badge', () => {
  const missing = sample();
  (missing.pokemons as Bag[])[0] = {
    ...firstMon(missing),
    pokemonDisplay: drop(firstDisplay(missing), ['pokemonBadge']),
  };
  expect(pathFor(missing)).toBe('$.pokemons[0].pokemonDisplay.pokemonBadge');

  const named = sample();
  firstDisplay(named).pokemonBadge = 'POKEMON_BADGE_BEST_BUDDY';
  expect(pathFor(named)).toBe('$.pokemons[0].pokemonDisplay.pokemonBadge');
});

test('megaEvolutionLevel and locationCard are both nullable objects', () => {
  const ok = sample();
  const display = firstDisplay(ok);
  display.megaEvolutionLevel = { level: 3 };
  display.locationCard = { locationCard: 7 };
  expect(pathFor(ok)).toBeNull();

  const bad = sample();
  firstDisplay(bad).megaEvolutionLevel = { level: 'three' };
  expect(pathFor(bad)).toBe('$.pokemons[0].pokemonDisplay.megaEvolutionLevel.level');

  const badCard = sample();
  firstDisplay(badCard).locationCard = { locationCard: 'park' };
  expect(pathFor(badCard)).toBe('$.pokemons[0].pokemonDisplay.locationCard.locationCard');
});

test('locationCard has to be there, null for a Pokémon with no background', () => {
  const bad = sample();
  (bad.pokemons as Bag[])[0] = { ...firstMon(bad), pokemonDisplay: drop(firstDisplay(bad), ['locationCard']) };
  expect(pathFor(bad)).toBe('$.pokemons[0].pokemonDisplay.locationCard');
});

test('the Mega level and the Max moves have to be there, null and empty for a Pokémon with neither', () => {
  const noMega = sample();
  (noMega.pokemons as Bag[])[0] = {
    ...firstMon(noMega),
    pokemonDisplay: drop(firstDisplay(noMega), ['megaEvolutionLevel']),
  };
  expect(pathFor(noMega)).toBe('$.pokemons[0].pokemonDisplay.megaEvolutionLevel');

  const noMax = sample();
  (noMax.pokemons as Bag[])[0] = drop(firstMon(noMax), ['breadMoves']);
  expect(pathFor(noMax)).toBe('$.pokemons[0].breadMoves');
});

test('the last Mega Evolution and when it ends have to be there, each a number', () => {
  for (const key of ['currentTempEvolution', 'temporaryEvolutionFinishMs']) {
    const missing = sample();
    (missing.pokemons as Bag[])[0] = { ...firstMon(missing), pokemonDisplay: drop(firstDisplay(missing), [key]) };
    expect(pathFor(missing)).toBe(`$.pokemons[0].pokemonDisplay.${key}`);

    const named = sample();
    firstDisplay(named)[key] = 'TEMP_EVOLUTION_MEGA_Y';
    expect(pathFor(named)).toBe(`$.pokemons[0].pokemonDisplay.${key}`);
  }
});

test('an optional Mon field is checked when present, left alone when absent', () => {
  const absent = sample();
  (absent.pokemons as Bag[])[0] = drop(firstMon(absent), ['originDetail', 'originEvents', 'capturedS2CellId']);
  expect(pathFor(absent)).toBeNull();

  const bad = sample();
  firstMon(bad).originDetail = { originDetailCase: 'wild' };
  expect(pathFor(bad)).toBe('$.pokemons[0].originDetail.originDetailCase');
});

test('every optional Mon field is held to its type when present', () => {
  const retyped: [string, unknown, string][] = [
    ['originEvents', ['EVENT', 7], '[1]'],
    ['originEvents', 'EVENT', ''],
    ['capturedS2CellId', 6848613406590631936, ''],
    ['megaEvolvedForms', [1, 'MEGA'], '[1]'],
    ['megaEvolvedForms', 1, ''],
    ['preBoostedCp', '500', ''],
    ['preBoostedAdditionalCpMultiplier', '0.1', ''],
    ['originalOwnerNickname', 7, ''],
    ['isStampCollectionReward', 1, ''],
    ['numUpgrades', '40', ''],
    ['buddyKmWalked', '4.2', ''],
    ['buddyCandyAwarded', null, ''],
    ['pvpCombatStats', 9, ''],
    ['pvpCombatStats', { numTotal: '9', numWon: 4 }, '.numTotal'],
    ['pvpCombatStats', { numTotal: 9 }, '.numWon'],
  ];

  for (const [key, value, suffix] of retyped) {
    const bad = sample();
    firstMon(bad)[key] = value;
    expect(pathFor(bad)).toBe(`$.pokemons[0].${key}${suffix}`);
  }
});

test('breadMoves is a list of Max moves, each a kind and a level by number', () => {
  const notList = sample();
  firstMon(notList).breadMoves = { moveType: 1, moveLevel: 2 };
  expect(pathFor(notList)).toBe('$.pokemons[0].breadMoves');

  const named = sample();
  firstMon(named).breadMoves = [{ moveType: 'MAX_ATTACK', moveLevel: 2 }];
  expect(pathFor(named)).toBe('$.pokemons[0].breadMoves[0].moveType');

  const unlevelled = sample();
  firstMon(unlevelled).breadMoves = [{ moveType: 1 }];
  expect(pathFor(unlevelled)).toBe('$.pokemons[0].breadMoves[0].moveLevel');
});

test('originDetail, the Trainer Battles, the trainer it was traded from and where it was caught may each be null', () => {
  for (const field of ['originDetail', 'pvpCombatStats', 'originalOwnerNickname', 'capturedS2CellId']) {
    const asNull = sample();
    firstMon(asNull)[field] = null;
    expect(pathFor(asNull)).toBeNull();
  }
});

test('an egg Mon short-circuits past the rest of the fields, matching `rowsOf`’s skip', () => {
  // The row converter never reads beyond `isEgg` and `pokemonDisplay` on an egg (see `rowsOf` in `snapshot.mts`), so
  // the validator matches: PGSharp writes eggs as stripped-down entries (e.g. `phone.test.mts`'s fixture is
  // `{ id, isEgg: true, pokemonDisplay: null }`), and insisting on the rest would reject real exports.
  const bag = sample();
  (bag.pokemons as Bag[])[0] = { id: '5550000000000000002', isEgg: true, pokemonDisplay: null };
  expect(pathFor(bag)).toBeNull();
});

test('a non-egg Mon with null `pokemonDisplay` short-circuits the same as an egg', () => {
  const bag = sample();
  (bag.pokemons as Bag[])[0] = { isEgg: false, pokemonDisplay: null };
  expect(pathFor(bag)).toBeNull();
});

test('an egg accepts whatever `pokemonDisplay` carries, since `rowsOf` never reads it', () => {
  // The row converter skips the egg before reading display, so any shape here leaves the validator fine — the match
  // with `rowsOf` holds for a dict, null, a bare number or any other value.
  for (const display of [null, 123, 'whatever', {}, [], true]) {
    const bag = sample();
    (bag.pokemons as Bag[])[0] = { isEgg: true, pokemonDisplay: display };
    expect(pathFor(bag), `display=${JSON.stringify(display)}`).toBeNull();
  }
});

test('an egg still fails if `isEgg` is the wrong type', () => {
  const bad = sample();
  (bad.pokemons as Bag[])[0] = { isEgg: 'yes', pokemonDisplay: null };
  expect(pathFor(bad)).toBe('$.pokemons[0].isEgg');
});

test('a bad tag fails at the tag index', () => {
  const bad = sample();
  const tags = tagsOf(bad);
  tags[1] = { ...tags[1], id: 555 };
  expect(pathFor(bad)).toBe('$.tags[1].id');
});
