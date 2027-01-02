/**
 * What a species' Pokédex entry is made of, against the real dex and the game master the tests keep: its forms, how
 * each looks and the tiles of each, in the game's order.
 */

import { expect, onTestFinished, test, vi } from 'vitest';

import type { GameData } from '../core/game-master.mts';
import { ICON_BASE } from '../pokemon/pogo-assets.js';
import { DATA, siteGameMaster } from '../testing/game-master.mts';
import { marksOf } from '../testing/marks.js';
import type { Row } from '../inventory/snapshot.mts';
import { ENTRIES, ENTRY_BY_DEX, HUNTS, type Entry } from './entries.js';
import { costumesOf, formsOf, tilesOf, type EntryForm } from './entry-tiles.js';
import type { Marks } from './marks.js';
import { sprites } from './pictures.js';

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
    costume: null,
    costumeEvolves: null,
    caught: 0,
    tradedAt: null,
    ...over,
  }) as unknown as Row;

/** The tiles of a species' form, each as its label with a star after a registered one. */
const tiles = (dex: number, { label, marks = marksOf() }: { label?: string; marks?: Marks } = {}) =>
  tilesOf({ entry: entry(dex), form: formOf(dex, label), gender: null, data: DATA, marks }).map(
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
    { label: 'Core Form', battleOnly: false, main: true },
    { label: 'Meteor Form', battleOnly: true, main: false },
  ]);

  // The core comes in seven colours, which the game master has no one form for.
  expect(file(formOf(774).picture(false, null))).toBe('pm774.fBLUE.icon.png');

  // It is the same form before the game master lands, which is what says that the other is for battle alone.
  expect(formsOf(entry(774), null, {}).find(({ main }) => main)?.label).toBe('Core Form');
});

test('a species declared as forms opens on one of its own, ahead of a regional variant', () => {
  expect(formsOf(entry(555), DATA, {}).map(({ label, main }) => ({ label, main }))).toEqual([
    { label: 'Standard Mode', main: true },
    { label: 'Galarian Standard Mode', main: false },
  ]);

  expect(formOf(555).types).toEqual(['Fire']);
  expect(tiles(555)).toContain('Lucky');
  expect(tiles(555, { label: 'Galarian Standard Mode' })).toEqual(['*', 'Shiny']);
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
  const shown = tilesOf({ entry: entry(6), form, gender: null, data: null, marks: marksOf() });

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

test('a Mega has a tile with its own picture, from the day it comes out', () => {
  const data = siteGameMaster();
  const megas = (dex: number) =>
    tilesOf({ entry: entry(dex), form: formOf(dex), gender: null, data, marks: marksOf() })
      .filter(({ icon }) => icon === 'mega')
      .map(({ picture }) => picture);

  onTestFinished(() => void vi.useRealTimers());

  // Clefable's has been out since November 2026.
  vi.setSystemTime(new Date(2027, 0, 8, 23, 59));
  expect(megas(36)).toEqual([`${ICON_BASE}pm36.fMEGA.icon.png`]);
  expect(megas(478)).toEqual([]);

  vi.setSystemTime(new Date(2027, 0, 9));

  expect(megas(478)).toEqual([`${ICON_BASE}pm478.fMEGA.icon.png`]);
});

/** The tiles of a species' main form that are there without editing, each as `tiles` has it. */
const seen = (dex: number, marks = marksOf()) =>
  tilesOf({ entry: entry(dex), form: formOf(dex), gender: null, data: DATA, marks })
    .filter(({ hidden }) => !hidden)
    .map(({ label, registered }) => `${label}${registered ? '*' : ''}`);

test('a Mythical, or a species never traded, has its 100%, XXL and XXS tiles once they are registered', () => {
  // Mew, Meltan, which is traded, Zygarde and Eternatus.
  expect(seen(151)).toEqual(['*', 'Shiny']);
  expect(seen(808)).toEqual(['*', 'Shiny', 'Lucky']);
  expect(seen(718)).toEqual(['*']);
  expect(seen(890)).toEqual(['*']);

  // Each comes with its own mark, and not with another's.
  expect(seen(893, marksOf({ xxs: ['893'] }))).toEqual(['*', 'XXS*']);
  expect(seen(386, marksOf({ perfect: ['386'], xxs: ['386'], xxl: ['151'] }))).toEqual(['*', 'Shiny', '100%*', 'XXS*']);

  // Any other species has them from the start, one that is Legendary included.
  expect(seen(150)).toEqual(expect.arrayContaining(['100%', 'XXL', 'XXS']));
});

test('a Mythical has a tile for its shiny before it is registered, where the shiny is out', () => {
  const mythicals = ENTRIES.filter(({ released, categories }) => released && categories.includes('mythical'));

  expect(mythicals.some(({ shiny }) => shiny)).toBe(true);

  for (const { dex, name, shiny } of mythicals) {
    expect(seen(dex).includes('Shiny'), name).toBe(shiny);
  }
});

test('every Pokédex slot of a species is one tile of one of its forms', () => {
  for (const one of ENTRIES) {
    const marks = formsOf(one, null, {})
      .flatMap((form) => tilesOf({ entry: one, form, gender: null, data: null, marks: marksOf() }))
      .flatMap(({ mark }) => (mark === null || mark.list === 'tiles' ? [] : [`${mark.list} ${mark.key}`]));
    const slots = HUNTS.flatMap(({ id }) => one.slots[id].map(({ key }) => `${id} ${key}`));

    expect(marks.sort(), one.name).toEqual(slots.sort());
  }
});

test('a tile that is no hunt’s is registered by its own mark, for its species alone', () => {
  const marks = marksOf({ tiles: ['6/lucky', '6/mega-3', '6/gigantamax', '4/shadow', '4/purified'] });
  const registered = (dex: number) => tiles(dex, { marks }).filter((words) => words.endsWith('*'));

  expect(registered(6)).toEqual(['*', 'Lucky*', 'Mega Y*', 'G-Max*']);
  expect(registered(4)).toEqual(['*', 'Shadow*', 'Purified*']);
  expect(registered(1)).toEqual(['*']);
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

test('costumes are in the order they were registered, the ones that are forms after the rest', () => {
  const pikachu = (costume: string, over: Partial<Row>) =>
    held(25, { species: 'Pikachu', costume: [costume], ...over });
  const rows = [
    pikachu('Fall 2019', { caught: 1 }),
    pikachu('Kariyushi', { caught: 2, tradedAt: 6 }),
    pikachu('Doctor', { caught: 3 }),
    pikachu('Holiday 2016', { costumeEvolves: true, caught: 1, tradedAt: 5 }),
    pikachu('Winter 2018', { costumeEvolves: true, caught: 4 }),

    // One caught since is registered from then, whichever of the two the export has first.
    pikachu('Halloween 2017', { costumeEvolves: true, caught: 2, tradedAt: 7 }),
    pikachu('Halloween 2017', { costumeEvolves: true, caught: 3 }),
  ];

  expect(worn(25, rows).map(([title]) => title)).toEqual([
    'Halloween 2017',
    'Winter 2018',
    'Holiday 2016',
    'Fall 2019',
    'Doctor',
    'Kariyushi',
  ]);
});

test('a costume is registered from the first Pokémon caught in it, evolved since or not', () => {
  const wearing = (dex: number, species: string, costume: string, over: Partial<Row>) =>
    held(dex, { species, costume: [costume], costumeEvolves: true, ...over });
  const order = (rows: readonly Row[], dex: number, label?: string) => worn(dex, rows, label).map(([title]) => title);

  const pikachu = [
    wearing(25, 'Pikachu', 'Halloween 2017', { caught: Date.UTC(2018, 0) }),
    wearing(25, 'Pikachu', 'Winter 2018', { caught: Date.UTC(2019, 0) }),
  ];
  const raichu = wearing(26, 'Raichu', 'Winter 2018', { caught: Date.UTC(2017, 11) });

  expect(order([...pikachu, raichu], 25)).toEqual(['Winter 2018', 'Halloween 2017']);

  // Which could have been traded as the Raichu it is.
  expect(order([...pikachu, { ...raichu, tradedAt: Date.UTC(2017, 11) }], 25)).toEqual([
    'Halloween 2017',
    'Winter 2018',
  ]);

  // A Gourgeist is the size its Pumpkaboo was, and each size is a form with costumes of its own.
  const pumpkaboo = [
    wearing(710, 'Pumpkaboo', 'Fall 2022', { form: 'Large', caught: Date.UTC(2022, 9) }),
    wearing(710, 'Pumpkaboo', 'Fall 2023', { form: 'Large', caught: Date.UTC(2023, 9) }),
  ];
  const gourgeist = wearing(711, 'Gourgeist', 'Fall 2023', { form: 'Small', caught: Date.UTC(2021, 9) });

  expect(order([...pumpkaboo, gourgeist], 710, 'Large Size')).toEqual(['Fall 2022', 'Fall 2023']);
  expect(order([...pumpkaboo, { ...gourgeist, form: 'Large' }], 710, 'Large Size')).toEqual(['Fall 2023', 'Fall 2022']);
});

test('a costume caught before the Pokédex recorded any is registered from the next one caught', () => {
  const pikachu = (costume: string, caught: number) =>
    held(25, { species: 'Pikachu', costume: [costume], costumeEvolves: true, caught });
  const first = [pikachu('Holiday 2016', Date.UTC(2016, 11, 25)), pikachu('Anniversary', Date.UTC(2017, 2))];
  const order = (rows: readonly Row[]) => worn(25, rows).map(([title]) => title);

  expect(order([...first, pikachu('Holiday 2016', Date.UTC(2017, 11, 25))])).toEqual(['Anniversary', 'Holiday 2016']);

  // With no other held, there is only that one to go by.
  expect(order(first)).toEqual(['Holiday 2016', 'Anniversary']);
});

test('a costume whose shiny is not out has no tile for it, unless the export holds one', () => {
  const doctor = held(25, { species: 'Pikachu', costume: ['Doctor'] });
  const plain = '* pm25.fDOCTOR.icon.png';

  // Which has a shiny picture in the game all the same.
  expect(worn(25, [doctor])).toEqual([['Doctor', plain]]);
  expect(worn(25, [doctor, { ...doctor, shiny: true }])).toEqual([['Doctor', plain, 'Shiny* pm25.fDOCTOR.s.icon.png']]);
});
