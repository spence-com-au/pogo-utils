/**
 * The results the Search page draws, from the made-up PGSharp export the converter is tested on: which Pokémon a search
 * finds, which it might, in the game's orders, with the picture each is drawn with.
 */

import { type GameData } from '../core/game-master.mts';
import { ICON_BASE } from '../pokedex/icons.js';
import { fixture } from '../testing/fixture.js';
import { installFakeStorage } from '../testing/storage.js';
import { parseSnapshot, rowsOf, type Row } from '../tools/inventory/snapshot.mts';
import { judging } from './judge.js';
import { read } from './parse.js';
import { loadSort, resultsOf, shownName, SORT_KEY, sorted, sprites, storeSort, type Sort } from './results.js';
import { expect, test } from 'vitest';

const text = (path: string) => new TextDecoder().decode(fixture(new URL(path, import.meta.url)));
const DATA = JSON.parse(text('../../data/game-master.json')) as GameData;
const ROWS = rowsOf(parseSnapshot(text('../tools/inventory/fixtures/snapshot.json')), DATA);
const judge = judging({ rows: ROWS, data: DATA, now: new Date(2026, 11, 1, 12).getTime() });

/** A typed search's results, by the names the grid shows. */
function results(query: string) {
  const { tree } = read(query);

  if (tree === null) {
    throw new Error(`${query} read as nothing`);
  }

  const { sure, unsure, unchecked } = resultsOf(tree, ROWS, judge);

  return { sure: sure.map(shownName), unsure: unsure.map(shownName), unchecked };
}

const names = (sort: Sort) => sorted(ROWS, sort).map(shownName);

test('a match is drawn as one, a Pokémon the search cannot settle as one that might be, the rest not', () => {
  expect(results('cp1000- , evolve')).toEqual({
    sure: ['Alolan Marowak', 'Sparky', 'Venusaur', 'Sylveon', 'Dragonite'],
    unsure: ['Pikachu', 'Unown (R)', 'Charmander', 'Pikachu', 'Sinistea (Antique)', 'Flabébé (Blue)', 'Unknown'],
    unchecked: ['evolve'],
  });

  expect(results('shiny')).toEqual({ sure: ['Alolan Marowak'], unsure: [], unchecked: [] });
});

test('a pill is named as unchecked only where it left a Pokémon unsure', () => {
  // `evolve` cannot be judged of anything, but beside `shiny` only the one shiny Pokémon is left waiting on it.
  expect(results('evolve & shiny')).toEqual({ sure: [], unsure: ['Alolan Marowak'], unchecked: ['evolve'] });
  expect(results('evolve, shiny').unchecked).toEqual(['evolve']);
  expect(results('legendary, shiny').unchecked).toEqual(['legendary']);
});

test('sorts as the game does, ties falling to the newest catch', () => {
  expect(names('recent').slice(0, 3)).toEqual(['Pikachu', 'Alolan Marowak', 'Venusaur']);
  expect(names('favourite')[0]).toBe('Pikachu');
  expect(names('number').slice(0, 3)).toEqual(['Venusaur', 'Charmander', 'Pikachu']);
  expect(names('number').at(-1)).toBe('Unknown');
  expect(names('cp').slice(0, 2)).toEqual(['Dragonite', 'Venusaur']);
  const hp = (rows: readonly Row[]) => rows.map((row) => row.hp ?? 0);

  expect(hp(sorted(ROWS, 'hp'))).toEqual(hp(ROWS).toSorted((one, two) => two - one));

  // Sort by name reads the species, so `Alolan Marowak` lands under `M` the way the game's own list orders it.
  expect(names('name').slice(0, 2)).toEqual(['Charmander', 'Dragonite']);
});

test('the order picked is kept, Recent standing in where storage holds none or will not answer', () => {
  const storage = installFakeStorage();

  expect(loadSort()).toBe('recent');
  storeSort('cp');
  expect(loadSort()).toBe('cp');

  // JSON, as the backup carries only what parses, and writes it back through `JSON.stringify`.
  expect(storage.getItem(SORT_KEY)).toBe('"cp"');

  storage.setItem(SORT_KEY, '"sideways"');
  expect(loadSort()).toBe('recent');
  storage.setItem(SORT_KEY, 'cp');
  expect(loadSort()).toBe('recent');

  storage.throws = true;
  expect(() => storeSort('hp')).not.toThrow();
  expect(loadSort()).toBe('recent');
});

test("the card's name takes the form the game writes beside the sprite", () => {
  // Builds a row with the one field under test set, which `shownName` reads.
  const stub = (fields: Partial<Row>): Row => ({ ...ROWS[0], ...fields }) as Row;

  // A nickname carries the reader's own name whole; the form is never grafted on.
  expect(shownName(stub({ nickname: 'Sparky', species: 'Deoxys', form: 'Attack' }))).toBe('Sparky');

  // Regional variants read as the prefixes the game uses — both when the game master stores the noun (`Alola`,
  // `Paldea`) and when it stores the adjective already (`Galarian`, `Hisuian`).
  expect(shownName(stub({ nickname: null, species: 'Raichu', form: 'Alola' }))).toBe('Alolan Raichu');
  expect(shownName(stub({ nickname: null, species: 'Meowth', form: 'Galarian' }))).toBe('Galarian Meowth');
  expect(shownName(stub({ nickname: null, species: 'Zoroark', form: 'Hisuian' }))).toBe('Hisuian Zoroark');
  expect(shownName(stub({ nickname: null, species: 'Tauros', form: 'Paldea' }))).toBe('Paldean Tauros');

  // A Paldean breed or a Galarian Zen keeps its sub-form word after the species in parens, since each is information
  // a reader picks a card by; a Galarian Standard is the ordinary Galarian form, which the game shows unlabelled.
  expect(shownName(stub({ nickname: null, species: 'Tauros', form: 'Paldea Aqua' }))).toBe('Paldean Tauros (Aqua)');
  expect(shownName(stub({ nickname: null, species: 'Darmanitan', form: 'Galarian Zen' }))).toBe(
    'Galarian Darmanitan (Zen)',
  );
  expect(shownName(stub({ nickname: null, species: 'Darmanitan', form: 'Galarian Standard' }))).toBe(
    'Galarian Darmanitan',
  );

  // Non-regional forms bracket after the species, so an Unown letter and a Deoxys mode each name themselves.
  expect(shownName(stub({ nickname: null, species: 'Unown', form: 'R' }))).toBe('Unown (R)');
  expect(shownName(stub({ nickname: null, species: 'Deoxys', form: 'Attack' }))).toBe('Deoxys (Attack)');

  // No form at all is the species alone.
  expect(shownName(stub({ nickname: null, species: 'Pikachu', form: null }))).toBe('Pikachu');
});

test('a Pokémon is drawn in its own form, costume and colouring, else as its species', () => {
  const spriteOf = sprites(DATA);

  const byName = (name: string) => {
    const row = ROWS.find((one) => shownName(one) === name);

    if (!row) {
      throw new Error(`the fixture has no ${name}`);
    }

    return row;
  };

  const pikachu = byName('Pikachu');
  const hat: Row = { ...pikachu, costume: ['Adventure Hat 2020'] };

  expect(spriteOf(byName('Alolan Marowak'))).toBe(`${ICON_BASE}pm105.fALOLA.s.icon.png`);
  expect(spriteOf(byName('Sparky'))).toBe(`${ICON_BASE}pm386.fATTACK.icon.png`);
  expect(spriteOf(pikachu)).toBe(`${ICON_BASE}pm25.icon.png`);
  expect(spriteOf(hat)).toBe(`${ICON_BASE}${DATA.forms.find((form) => form.form === 'Adventure Hat 2020')?.icon}`);
  expect(spriteOf({ ...pikachu, dex: 104, species: 'Cubone', costume: ['Fall 2023'], shiny: true })).toBe(
    `${ICON_BASE}pm104.cFALL_2023.s.icon.png`,
  );
  expect(spriteOf({ ...pikachu, form: 'Nowhere' })).toBe(`${ICON_BASE}pm25.icon.png`);
  expect(spriteOf(byName('Unknown'))).toBeNull();
});
