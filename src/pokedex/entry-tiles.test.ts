/**
 * What a species' Pokédex entry is made of, against the real dex and the game master the tests keep: its forms, how
 * each looks and the tiles of each, in the game's order.
 */

import { expect, test } from 'vitest';

import type { GameData } from '../core/game-master.mts';
import { ICON_BASE } from '../pokemon/pogo-assets.js';
import { DATA, siteGameMaster } from '../testing/game-master.mts';
import type { Row } from '../tools/inventory/snapshot.mts';
import { ENTRY_BY_DEX, HUNTS, type Entry } from './entries.js';
import { costumesOf, formsOf, tilesOf, type EntryForm } from './entry-tiles.js';
import type { Marks } from './marks.js';
import { sprites } from './pictures.js';

const NO_MARKS = Object.fromEntries(HUNTS.map(({ id }) => [id, new Set()])) as unknown as Marks;

const entry = (dex: number) => ENTRY_BY_DEX.get(dex) as Entry;

/** The form of a species labelled `label`, or its main one. */
function formOf(dex: number, label?: string, data: GameData | null = DATA) {
  const forms = formsOf(entry(dex), data, {});

  return forms.find((form) => (label === undefined ? form.main : form.label === label)) as EntryForm;
}

/** A Pokémon the export holds, with nothing special about it but what `over` says. */
const held = (dex: number, over: Partial<Row> = {}) =>
  ({
    dex,
    form: null,
    shiny: false,
    lucky: false,
    shadow: false,
    purified: false,
    max: null,
    megaEvolved: [],
    costume: null,
    costumeEvolves: null,
    caught: 0,
    ...over,
  }) as unknown as Row;

/** The tiles of a species' form, each as its label with a star after a registered one. */
const tiles = (dex: number, { label, rows = null }: { label?: string; rows?: readonly Row[] | null } = {}) =>
  tilesOf({ entry: entry(dex), form: formOf(dex, label), gender: null, data: DATA, marks: NO_MARKS, rows }).map(
    ({ label: words, registered }) => `${words}${registered ? '*' : ''}`,
  );

const file = (picture: string | null) => picture?.replace(ICON_BASE, '');

test('a species is itself and its regional variants, or the forms it is declared as, less any not released', () => {
  const labels = (dex: number) => formsOf(entry(dex), DATA, {}).map(({ label }) => label);

  expect(labels(1)).toEqual(['']);
  expect(labels(52)).toEqual(['', 'Alolan', 'Galarian']);
  expect(labels(128)).toEqual(['', 'Paldean Combat Breed', 'Paldean Blaze Breed', 'Paldean Aqua Breed']);
  expect(labels(201).slice(0, 3)).toEqual(['A', 'B', 'C']);

  // One not in the game is still drawn.
  expect(labels(1017)).toHaveLength(1);
});

test('an entry opens on a form that can be caught, not on one taken only in battle', () => {
  const forms = formsOf(entry(774), DATA, {});

  expect(forms.map(({ label, battleOnly, main }) => ({ label, battleOnly, main }))).toEqual([
    { label: 'Meteor Form', battleOnly: true, main: false },
    { label: 'Core Form', battleOnly: false, main: true },
  ]);

  // The core comes in seven colours, which the game master has no one form for.
  expect(file(formOf(774).picture(false, null))).toBe('pm774.fBLUE.icon.png');
});

test('the types, genders and picture are those of the form', () => {
  const look = (dex: number, label?: string) => {
    const { types, genders, picture } = formOf(dex, label);

    return [types, genders, file(picture(false, 'female')), file(picture(true, 'male'))];
  };

  expect(look(52)).toEqual([['Normal'], ['male', 'female'], 'pm52.icon.png', 'pm52.s.icon.png']);
  expect(look(52, 'Alolan')).toEqual([['Dark'], ['male', 'female'], 'pm52.fALOLA.icon.png', 'pm52.fALOLA.s.icon.png']);
  expect(look(137).at(1)).toEqual([]);

  // A female Unfezant is another colour, and Hippopotas has each gender as a form of its own.
  expect(look(521).slice(2)).toEqual(['pm521.g2.icon.png', 'pm521.s.icon.png']);
  expect(look(449, 'Male')[1]).toEqual(['male']);
  expect(look(449, 'Female')[1]).toEqual(['female']);

  // So each is drawn as its own in the row of forms, whichever is picked.
  expect(file(formOf(449, 'Male').picture(false, null))).toBe('pm449.icon.png');
  expect(file(formOf(449, 'Female').picture(false, null))).toBe('pm449.g2.icon.png');

  // None of Scatterbug's patterns has a picture but the species'.
  expect(file(formOf(664).picture(false, null))).toBe('pm664.icon.png');
});

test('the site’s game master says which species have one gender', () => {
  const data = siteGameMaster();
  const genders = (dex: number) => formOf(dex, undefined, data).genders;

  expect([29, 32, 113, 128, 1].map(genders)).toEqual([['female'], ['male'], ['female'], ['male'], ['male', 'female']]);
});

test('until the game master lands an entry has the species’ picture and the tiles that need no more', () => {
  const meowth = formsOf(entry(52), null, {});

  expect(meowth.map(({ picture }) => file(picture(false, null)) ?? null)).toEqual(['pm52.icon.png', null, null]);
  expect(meowth.map(({ genders }) => genders)).toEqual([null, null, null]);

  const [form] = formsOf(entry(6), null, {}) as [EntryForm];
  const shown = tilesOf({ entry: entry(6), form, gender: null, data: null, marks: NO_MARKS, rows: null });

  expect(shown.map(({ label }) => label)).toEqual(['', 'Shiny', '100%', 'Lucky', 'XXL', 'XXS']);
});

test('the main form has every tile, in the game’s order, and another its plain and shiny ones', () => {
  expect(tiles(1)).toEqual(['*', 'Shiny', '100%', 'Lucky', 'XXL', 'XXS', 'Shadow', 'Purified']);
  expect(tiles(6)).toEqual([
    '*',
    'Shiny',
    '100%',
    'Lucky',
    'XXL',
    'XXS',
    'Mega X',
    'Mega Y',
    'G-Max',
    'Shadow',
    'Purified',
  ]);
  expect(tiles(52, { label: 'Alolan' })).toEqual(['*', 'Shiny']);
  expect(tiles(382)).toContain('Primal');

  // Unown has no Shadow, and Mew and Zygarde are never traded where Meltan is.
  expect(tiles(201)).toEqual(['*', 'Shiny', '100%', 'Lucky', 'XXL', 'XXS']);
  expect(tiles(151)).not.toContain('Lucky');
  expect(tiles(718)).not.toContain('Lucky');
  expect(tiles(808)).toContain('Lucky');

  expect(tiles(1017)).toEqual([]);
});

test('what no Pokédex mark says is registered once the export holds one', () => {
  const rows = [
    held(6, { lucky: true }),
    held(6, { megaEvolved: [3] }),
    held(6, { purified: true }),
    held(6, { max: 'gigantamax' }),
    held(4, { shadow: true }),
  ];

  // A purified one was a Shadow before.
  expect(tiles(6, { rows }).filter((words) => words.endsWith('*'))).toEqual([
    '*',
    'Lucky*',
    'Mega Y*',
    'G-Max*',
    'Shadow*',
    'Purified*',
  ]);

  expect(tiles(4, { rows }).filter((words) => words.endsWith('*'))).toEqual(['*', 'Shadow*']);
});

/** The costumes `rows` hold on a species' form: each one's title, then its tiles as `tiles` has them and a picture. */
const worn = (dex: number, rows: readonly Row[], label?: string) =>
  costumesOf({
    entry: entry(dex),
    form: formOf(dex, label),
    gender: null,
    data: DATA,
    rows,
    pictureOf: sprites(DATA, {}),
  }).map(({ title, tiles: own }) => [
    title,
    ...own.map(({ label: words, registered, picture }) => `${words}${registered ? '*' : ''} ${file(picture)}`),
  ]);

test('each costume held is there once, on the form that wears it, with a plain tile and a shiny one', () => {
  const rows = [
    held(25, { species: 'Pikachu', costume: ['Holiday 2016'], shiny: true, caught: 2 }),
    held(25, { species: 'Pikachu', costume: ['Holiday 2016'], caught: 3 }),
    held(25, { species: 'Pikachu', costume: ['Fall 2018'], caught: 1 }),
    held(25, { species: 'Pikachu', costume: ['Fall 2018', 'Fall 2019'] }),
    held(25, { species: 'Pikachu', costume: [] }),
    held(1, { species: 'Bulbasaur', costume: ['Fall 2019'] }),
    held(77, { species: 'Ponyta', form: 'Galarian', costume: ['Gofest 2021'] }),
  ];

  expect(worn(25, rows)).toEqual([
    ['Fall 2018', '* pm25.cFALL_2018.icon.png', 'Shiny pm25.cFALL_2018.s.icon.png'],
    ['Holiday 2016', '* pm25.cHOLIDAY_2016.icon.png', 'Shiny* pm25.cHOLIDAY_2016.s.icon.png'],
  ]);

  expect(worn(77, rows)).toEqual([]);

  // Which the tests' game master has no picture of, so it is drawn without it, and whether its shiny is out is unknown.
  expect(worn(77, rows, 'Galarian')).toEqual([['GO Fest 2021', '* pm77.fGALARIAN.icon.png']]);
});

test('a costume whose shiny is not out has no tile for it, unless the export holds one', () => {
  const doctor = held(25, { species: 'Pikachu', costume: ['Doctor'] });
  const plain = '* pm25.fDOCTOR.icon.png';

  // Which has a shiny picture in the game all the same.
  expect(worn(25, [doctor])).toEqual([['Doctor', plain]]);
  expect(worn(25, [doctor, { ...doctor, shiny: true }])).toEqual([['Doctor', plain, 'Shiny* pm25.fDOCTOR.s.icon.png']]);
});
