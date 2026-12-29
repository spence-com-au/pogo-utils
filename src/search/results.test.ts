/**
 * The results the Search page draws, from the made-up PGSharp export the converter is tested on: which Pokémon a search
 * finds, or which pills it cannot check, in the game's orders, with the picture each is drawn with.
 */

import { ICON_BASE } from '../pokedex/icons.js';
import { byForm, holding, JUDGE as judge, ROWS, SNAPSHOT } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { keys, treeOf } from '../testing/search.js';
import { installFakeStorage } from '../testing/storage.js';
import { rowsOf, type Display, type Mon, type Row } from '../tools/inventory/snapshot.mts';
import {
  cloudsOver,
  forgetStoredSort,
  isUnknown,
  resultsOf,
  shownName,
  sorted,
  sprites,
  STORED_SORT_KEY,
  tellsApart,
  whyUnchecked,
} from './results.js';
import { expanded, lookup } from './filters.js';
import { leafText } from './tree.js';
import { DEFAULT_SORT, SORTS } from './view.js';
import { expect, test } from 'vitest';

/** The names the grid shows for these Pokémon. */
const shown = (rows: readonly Row[]) => rows.map((row) => shownName(row));

/** A typed search's results, by the names the grid shows. */
function results(query: string, rows: readonly Row[] = ROWS) {
  const found = resultsOf(treeOf(query), rows, judge);

  if ('unchecked' in found) {
    return { unchecked: found.unchecked.map(leafText) };
  }

  const { matches, unknown, hiddenPower } = found;

  return {
    matches: shown(matches),
    unknown: shown(unknown),
    hiddenPower: shown(hiddenPower),
  };
}

/** The fixture's names in a sort written as a link writes it, `number,shiny,-cp`. */
const names = (sort: string) => shown(sorted(ROWS, keys(sort)));

test('a match is drawn as one and the rest not, where the search settles every Pokémon', () => {
  expect(results('shiny')).toEqual({ matches: ['Alolan Marowak'], unknown: [], hiddenPower: [] });
  expect(results('cp1000-')).toEqual({
    matches: ['Alolan Marowak', 'Sparky', 'Venusaur', 'Sylveon', 'Dragonite'],
    unknown: [],
    hiddenPower: [],
  });
});

test('a search unsure of any Pokémon the game data knows draws none, only the pills it could not check', () => {
  // The same Pokémon match as above, and still none are drawn, since some of the rest might match too.
  expect(results('cp1000- , evolve')).toEqual({ unchecked: ['evolve'] });

  // `evolve` cannot be judged of anything, but beside `shiny` only the one shiny Pokémon is left waiting on it, which
  // is still one too many.
  expect(results('evolve & shiny')).toEqual({ unchecked: ['evolve'] });
  expect(results('evolve, shiny')).toEqual({ unchecked: ['evolve'] });

  // Every pill it could not check is named, in the order the search writes them.
  expect(results('evolve, @weather')).toEqual({ unchecked: ['evolve', '@weather'] });
});

test('each pill it could not check comes with why, and with the filter that asks for it', () => {
  const filters = lookup([
    { label: 'Mine', fragment: 'q=A2_Tevolve_Tshiny' },
    { label: 'Leavers', fragment: 'q=A1_T!evolve' },
  ]);

  const why = (query: string) => {
    const tree = treeOf(query);
    const found = resultsOf(expanded(tree, filters), ROWS, judge);

    return 'unchecked' in found ? whyUnchecked(found.unchecked, tree, filters) : null;
  };

  const candy = 'Needs the candy to evolve it now, which the export does not carry.';

  expect(why('evolve')).toEqual([candy]);
  expect(why('!evolve, countcandy50-')).toEqual([
    `Can Evolve Now: ${candy}`,
    'Candy: Needs the candy you have, which the export does not carry.',
  ]);

  // By what the filter asks, whether the filter itself is ruled out or not.
  expect(why('filter(Mine)')).toEqual([`Mine asks for Can Evolve Now. ${candy}`]);
  expect(why('filter("Leavers")')).toEqual([`Leavers leaves out Can Evolve Now. ${candy}`]);
  expect(why('!filter(Leavers)')).toEqual([`Leavers leaves out Can Evolve Now. ${candy}`]);

  // A pill the reader placed is there to see, whatever filter asks for it too.
  expect(why('filter(Mine), evolve')).toEqual([candy]);
});

test('a Pokémon the game data does not know is set aside, and the rest are still drawn', () => {
  // The one Pokémon the game data does not know is unsure of every species and move pill, and only of those.
  expect(results('pikachu')).toEqual({ matches: ['Pikachu', 'Pikachu'], unknown: ['Unknown'], hiddenPower: [] });
  expect(results('legendary, shiny')).toEqual({ matches: ['Alolan Marowak'], unknown: ['Unknown'], hiddenPower: [] });

  // A pill unsure of a Pokémon the game data knows still leaves no results, and names only that pill.
  expect(results('pikachu, evolve')).toEqual({ unchecked: ['evolve'] });
});

test('a Pokémon with a move the game data does not know is set aside the same way', () => {
  // Pikachu is a species the game data knows, with a second move it has no name for, so `special` is unsure of it.
  const fresh = { ...holding(byForm('PikachuNormal'), 'Quick Attack', 99999), nickname: 'Fresh' };
  const found = resultsOf(treeOf('@special'), [...ROWS, fresh], judge);

  expect('unknown' in found && shown(found.unknown)).toEqual(['Unknown', 'Fresh']);
});

/** The export's ordinary Pikachu under a nickname, showing something else, or as another species. */
function shows(nickname: string, display: Partial<Display>, pokemonId = 25): Mon {
  const pikachu = SNAPSHOT.pokemons.find((mon) => mon.pokemonDisplay?.formName === 'PikachuNormal');

  if (!pikachu?.pokemonDisplay) {
    throw new Error('the fixture has no PikachuNormal');
  }

  return { ...pikachu, nickname, pokemonId, pokemonDisplay: { ...pikachu.pokemonDisplay, ...display } };
}

test('a Pokémon in a form the game data does not know is set aside where its costume or its form is asked', () => {
  // One in no costume, and one in each of two new ones, which the export gives by a number and as a form.
  const pokemons = [
    shows('Plain', {}),
    shows('Numbered', { costume: 9999 }),
    shows('Formed', { form: 9999, formName: 'PikachuNewYear2027' }),
  ];
  const rows = rowsOf({ ...SNAPSHOT, pokemons }, DATA);
  const set = { unknown: ['Formed'], hiddenPower: [] };

  expect(results('costume', rows)).toEqual({ matches: ['Numbered'], ...set });
  expect(results('!costume', rows)).toEqual({ matches: ['Plain'], ...set });
  expect(results('costume(new year 2027)', rows)).toEqual({ matches: [], ...set });
  expect(results('!form(alola)', rows)).toEqual({ matches: ['Plain', 'Numbered'], ...set });

  // It is a Pikachu whatever it wears.
  expect(results('pikachu', rows)).toEqual({
    matches: ['Plain', 'Numbered', 'Formed'],
    unknown: [],
    hiddenPower: [],
  });
});

test('a Pokémon in a costume the game data does not number is set aside where the search turns on its costume', () => {
  const pokemons = [
    shows('Plain', {}),
    shows('Holiday', { costume: 1 }),
    shows('Newer', { costume: 9999 }),
    shows('Newer Shiny', { costume: 9999, shiny: true }),
  ];
  const rows = rowsOf({ ...SNAPSHOT, pokemons }, DATA);
  const set = { unknown: ['Newer', 'Newer Shiny'], hiddenPower: [] };

  expect(results('costume(holiday)', rows)).toEqual({ matches: ['Holiday'], ...set });
  expect(results('!costume(holiday)', rows)).toEqual({ matches: ['Plain'], ...set });

  // A shiny one is found whatever it wears.
  expect(results('costume(holiday), shiny', rows)).toEqual({
    matches: ['Holiday', 'Newer Shiny'],
    unknown: ['Newer'],
    hiddenPower: [],
  });

  // Psyduck has had one costume, `Holiday 2023`, and Magikarp none.
  const others = [
    shows('Psyduck', { costume: 9999, formName: 'PsyduckNormal' }, 54),
    shows('Magikarp', { costume: 9999, formName: 'MagikarpNormal' }, 129),
  ];

  expect(results('costume(holiday)', rowsOf({ ...SNAPSHOT, pokemons: others }, DATA))).toEqual({
    matches: [],
    unknown: ['Psyduck', 'Magikarp'],
    hiddenPower: [],
  });
});

/** A Pokémon with a Hidden Power, beside two whose moves the export gives the types of. */
const WITH_HIDDEN_POWER: readonly Row[] = [
  { ...holding(byForm('PikachuNormal'), 'Hidden Power', 'Struggle'), nickname: 'Hidden' },
  { ...holding(byForm('PikachuNormal'), 'Dragon Breath', 'Outrage'), nickname: 'Dragon' },
  { ...holding(byForm('PikachuNormal'), 'Thunder Shock', 'Discharge'), nickname: 'Electric' },
];

test('a Pokémon whose Hidden Power is all that is in doubt is set aside, and the rest are still drawn', () => {
  const set = { unknown: [], hiddenPower: ['Hidden'] };

  expect(results('@dragon', WITH_HIDDEN_POWER)).toEqual({ matches: ['Dragon'], ...set });
  expect(results('!@dragon', WITH_HIDDEN_POWER)).toEqual({ matches: ['Electric'], ...set });
  expect(results('@1dragon', WITH_HIDDEN_POWER)).toEqual({ matches: ['Dragon'], ...set });
  expect(results('>water', WITH_HIDDEN_POWER)).toEqual({ matches: ['Electric'], ...set });
  expect(results('@dragon, >water', WITH_HIDDEN_POWER)).toEqual({ matches: ['Dragon', 'Electric'], ...set });
});

test('a Pokémon with Hidden Power is judged as any other where the type of that move settles nothing', () => {
  const none = { unknown: [], hiddenPower: [] };

  // Hidden Power is never Normal, which leaves `@normal` to Struggle, and it is never Fairy either.
  expect(results('@normal', WITH_HIDDEN_POWER)).toEqual({ matches: ['Hidden'], ...none });
  expect(results('@fairy', WITH_HIDDEN_POWER)).toEqual({ matches: [], ...none });

  // Its other move answers the search by itself, or another pill rules it out.
  const outrage = { ...holding(byForm('PikachuNormal'), 'Hidden Power', 'Outrage'), nickname: 'Outrage' };

  expect(results('@dragon', [outrage])).toEqual({ matches: ['Outrage'], ...none });
  expect(results('@dragon & !@hidden power', WITH_HIDDEN_POWER)).toEqual({ matches: ['Dragon'], ...none });
});

test('a Pokémon with Hidden Power that another pill is unsure of still leaves no results', () => {
  const [hidden] = WITH_HIDDEN_POWER;

  expect(results('evolve', WITH_HIDDEN_POWER)).toEqual({ unchecked: ['evolve'] });
  expect(results('@weather', WITH_HIDDEN_POWER)).toEqual({ unchecked: ['@weather'] });
  expect(results('@dragon & evolve', WITH_HIDDEN_POWER)).toEqual({ unchecked: ['@dragon', 'evolve'] });

  // `evolve` alone is in doubt here, the move being named rather than asked its type.
  expect(results('@hidden power & evolve', hidden && [hidden])).toEqual({ unchecked: ['evolve'] });
});

test('a Pokémon with Hidden Power and a move the game data does not know counts as unknown', () => {
  const fresh = { ...holding(byForm('PikachuNormal'), 'Hidden Power', 99999), nickname: 'Fresh' };

  expect(results('@dragon', [fresh])).toEqual({ matches: [], unknown: ['Fresh'], hiddenPower: [] });
});

test('a pill the export cannot answer holds nothing up where another pill rules the Pokémon out', () => {
  // `legendary` cannot be judged of the Pokémon the game data does not know, but `shiny` already says it is not one.
  expect(results('legendary & shiny')).toEqual({ matches: [], unknown: [], hiddenPower: [] });
});

test('sorts as the game does, ties falling to the newest catch', () => {
  expect(names('recent').slice(0, 3)).toEqual(['Sinistea (Antique)', 'Pikachu', 'Dragonite']);
  expect(names('favourite')[0]).toBe('Pikachu');
  expect(names('number').slice(0, 3)).toEqual(['Venusaur', 'Charmander', 'Pikachu']);
  expect(names('number').at(-1)).toBe('Unknown');
  expect(names('cp').slice(0, 2)).toEqual(['Dragonite', 'Venusaur']);
  const hp = (rows: readonly Row[]) => rows.map((row) => row.hp);

  expect(hp(sorted(ROWS, keys('hp')))).toEqual(hp(ROWS).toSorted((one, two) => two - one));

  // Sort by name reads the species, so `Alolan Marowak` lands under `M` the way the game's own list orders it.
  expect(names('name').slice(0, 2)).toEqual(['Charmander', 'Dragonite']);
});

test('the Pokémon the game data does not know comes last of the ones the demo phone opens Search on', () => {
  // The fixture is `DEMO_STATS` as well, so its order is what a reader without a phone sees first.
  expect(sorted(ROWS, DEFAULT_SORT).findIndex(isUnknown)).toBe(ROWS.length - 1);
});

test('each key orders only what the keys before it leave level, and any can run the other way', () => {
  const cps = (sort: string) => sorted(ROWS, keys(sort)).map(({ cp }) => cp);

  // The two Pikachu share a dex number, so Pokédex alone leaves them to the newer catch, and CP after it decides.
  expect(cps('number').slice(2, 4)).toEqual([700, 764]);
  expect(cps('number,cp').slice(2, 4)).toEqual([764, 700]);
  expect(cps('number,-cp').slice(2, 4)).toEqual([700, 764]);

  // Shiny puts the one shiny Pokémon first, and the keys after it order the rest.
  expect(names('shiny,number').slice(0, 3)).toEqual(['Alolan Marowak', 'Venusaur', 'Charmander']);
  expect(names('-shiny').at(-1)).toBe('Alolan Marowak');

  expect(names('-recent').slice(0, 2)).toEqual(['Unknown', 'Venusaur']);
  expect(cps('-cp').slice(0, 2)).toEqual([100, 300]);
  expect(names('-name')[0]).toBe('Venusaur');
});

test('IVs put the highest total first whichever stat it is in, and Level the highest level', () => {
  const [one] = ROWS as [Row];
  const row = (attack: number, defense: number, stamina: number, level: number): Row => ({
    ...one,
    iv: { attack, defense, stamina },
    level,
  });
  const rows = [row(15, 0, 0, 20.5), row(15, 15, 14, 1), row(0, 15, 15, 41), row(14, 15, 15, 20)];

  const by = (sort: string) =>
    sorted(rows, keys(sort)).map(({ iv, level }) => `${iv.attack}/${iv.defense}/${iv.stamina} at ${level}`);

  // Two total 44, which the level after them settles.
  expect(by('iv,level')).toEqual(['14/15/15 at 20', '15/15/14 at 1', '0/15/15 at 41', '15/0/0 at 20.5']);
  expect(by('-iv')[0]).toBe('15/0/0 at 20.5');
  expect(by('level')).toEqual(['0/15/15 at 41', '15/0/0 at 20.5', '14/15/15 at 20', '15/15/14 at 1']);
  expect(by('-level')[0]).toBe('15/15/14 at 1');
});

test('Count leaves each Pokémon to the keys after it, as it is inside an opened group', () => {
  expect(names('count')).toEqual(names('recent'));
  expect(names('count,cp')).toEqual(names('cp'));
});

test('an order tells Pokémon apart where any of them differ by it, and one Pokémon alone by none', () => {
  const apart = (...rows: [Row, ...Row[]]) => SORTS.map(({ id }) => id).filter((by) => tellsApart(rows, by));
  const [pikachu, other] = ROWS.filter(({ species }) => species === 'Pikachu') as [Row, Row];

  expect(apart(pikachu, other)).toEqual(['recent', 'favourite', 'hp', 'cp', 'iv']);
  expect(apart(pikachu, other, { ...pikachu, nickname: 'Sparky' })).toContain('name');
  expect(apart(pikachu, byForm('MarowakAlola'))).toEqual(expect.arrayContaining(['number', 'name', 'shiny']));
  expect(apart(pikachu)).toEqual([]);

  // Two the game data does not know have no number for Pokédex to tell them apart by.
  const unknown = { ...pikachu, species: null, dex: null };

  expect(apart(unknown, { ...unknown, cp: 10 })).toEqual(['cp']);
});

test('the sort an earlier visit kept in storage is cleared, the link carrying it now', () => {
  const storage = installFakeStorage();

  storage.setItem(STORED_SORT_KEY, '"cp"');
  forgetStoredSort();
  expect(storage.getItem(STORED_SORT_KEY)).toBeNull();

  storage.throws = true;
  expect(() => forgetStoredSort()).not.toThrow();
});

test("the card's name works in the form the game leaves to the sprite", () => {
  // Builds a row with the one field under test set, which `shownName` reads.
  const stub = (fields: Partial<Row>): Row => ({ ...ROWS[0], ...fields }) as Row;

  // A nickname carries the reader's own name whole; the form is never grafted on.
  expect(shownName(stub({ nickname: 'Sparky', species: 'Deoxys', form: 'Attack' }))).toBe('Sparky');

  // Regional variants take their region's adjective, whether the game master stores the noun (`Alola`, `Paldea`) or
  // the adjective already (`Galarian`, `Hisuian`).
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

  // By its form title, where the game master's own name is a code, and only on the species it is a code for.
  expect(
    [
      { species: 'Zacian', form: 'Hero' },
      { species: 'Palafin', form: 'Hero' },
      { species: 'Lugia', form: 'S' },
      { species: 'Raikou', form: 'S' },
      { species: 'Unown', form: 'Question Mark' },
      { species: 'Spinda', form: '04' },
    ].map((fields) => shownName(stub({ nickname: null, ...fields }))),
  ).toEqual([
    'Zacian (Hero of Many Battles)',
    'Palafin (Hero)',
    'Lugia (Apex)',
    'Raikou (S)',
    'Unown (?)',
    'Spinda (Pattern 5)',
  ]);

  // No form at all is the species alone.
  expect(shownName(stub({ nickname: null, species: 'Pikachu', form: null }))).toBe('Pikachu');
});

test('a Pokémon is drawn in its own form, costume and colouring, else as its species', () => {
  // Minior's row of the table `build:sprites` writes, as `icons.test.mts` pins it.
  const spriteOf = sprites(DATA, { 774: 'pm774.fMETEOR.icon.png' });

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

  // Two of Pikachu's costumes have one name: the flowers, which the export gives by number, and the scarf, by its form.
  const gofest: Row = { ...pikachu, costume: ['Gofest 2022'] };
  const flowers: Row = { ...gofest, costumeEvolves: false };

  expect(spriteOf(flowers)).toBe(`${ICON_BASE}pm25.cGOFEST_2022_NOEVOLVE.icon.png`);
  expect(spriteOf({ ...flowers, shiny: true })).toBe(`${ICON_BASE}pm25.cGOFEST_2022_NOEVOLVE.s.icon.png`);
  expect(spriteOf(gofest)).toBe(`${ICON_BASE}pm25.fGOFEST_2022.icon.png`);
  expect(spriteOf({ ...gofest, shiny: true })).toBe(`${ICON_BASE}pm25.fGOFEST_2022.s.icon.png`);

  expect(spriteOf({ ...pikachu, form: 'Nowhere' })).toBe(`${ICON_BASE}pm25.icon.png`);
  expect(spriteOf(byName('Unknown'))).toBeNull();

  /*
   * Minior, which the game draws only as a form, has no ordinary form to find, and its dex number derives
   * `pm774.icon.png`, which `pogo_assets` does not hold. So with no form to go by, as a group's card not grouped by
   * form has none, it is drawn as the Pokédex draws it, and in its own form where it has one.
   */
  const minior: Row = { ...pikachu, dex: 774, species: 'Minior', form: null };

  expect(spriteOf(minior)).toBe(`${ICON_BASE}pm774.fMETEOR.icon.png`);
  expect(spriteOf({ ...minior, shiny: true })).toBe(`${ICON_BASE}pm774.fMETEOR.s.icon.png`);
  expect(spriteOf({ ...minior, form: 'Meteor Blue' })).toBe(`${ICON_BASE}pm774.fMETEOR_BLUE.icon.png`);

  // Scatterbug's patterns are all named and none has artwork, so each draws the species' render, shiny and all.
  const scatterbug: Row = { ...pikachu, dex: 664, species: 'Scatterbug', form: 'Tundra' };

  expect(spriteOf(scatterbug)).toBe(`${ICON_BASE}pm664.icon.png`);
  expect(spriteOf({ ...scatterbug, shiny: true })).toBe(`${ICON_BASE}pm664.s.icon.png`);

  // A costume with no picture yet draws the Pokémon without it, where a form with none keeps to the pixel sprite, the
  // plain species being the wrong Pokémon for it.
  const undrawn = DATA.forms.map((form) =>
    form.form === 'Gofest 2026 Cap Red' ? { ...form, icon: null, shiny: null } : form,
  );
  const capless = sprites({ ...DATA, forms: undrawn }, {});
  const cap: Row = { ...pikachu, costume: ['Gofest 2026 Cap Red'] };

  expect(undrawn).not.toEqual(DATA.forms);
  expect(capless(cap)).toBe(`${ICON_BASE}pm25.icon.png`);
  expect(capless({ ...cap, shiny: true })).toBe(`${ICON_BASE}pm25.s.icon.png`);
  expect(spriteOf({ ...pikachu, dex: 800, species: 'Necrozma', form: 'Ultra' })).toMatch(/\/pokemon\/800\.png$/);

  // A Gigantamax Pokémon draws its Gigantamax render over its form's or costume's, and a Dynamax one draws its own.
  expect(spriteOf({ ...pikachu, max: 'gigantamax' })).toBe(`${ICON_BASE}pm25.fGIGANTAMAX.icon.png`);
  expect(spriteOf({ ...hat, max: 'gigantamax', shiny: true })).toBe(`${ICON_BASE}pm25.fGIGANTAMAX.s.icon.png`);
  expect(spriteOf({ ...pikachu, max: 'dynamax' })).toBe(`${ICON_BASE}pm25.icon.png`);

  // A species with no Gigantamax render, or a game master vended before the table, draws the Pokémon as any other.
  expect(spriteOf({ ...byName('Alolan Marowak'), max: 'gigantamax' })).toBe(`${ICON_BASE}pm105.fALOLA.s.icon.png`);
  expect(sprites({ ...DATA, gigantamaxIcons: undefined }, {})({ ...pikachu, max: 'gigantamax' })).toBe(
    `${ICON_BASE}pm25.icon.png`,
  );
});

test('the clouds go only over a Gigantamax Pokémon whose picture has none of its own', () => {
  const spriteOf = sprites(DATA, {});
  const clouded = (row: Row) => cloudsOver(row, spriteOf(row));

  const pikachu = ROWS.find((row) => row.species === 'Pikachu' && row.max === null) as Row;
  const marowak = ROWS.find((row) => row.species === 'Marowak') as Row;

  // Pikachu has a Gigantamax render, shiny and not, with the clouds in it, and Marowak has none.
  expect(clouded({ ...pikachu, max: 'gigantamax', shiny: false })).toBe(false);
  expect(clouded({ ...pikachu, max: 'gigantamax', shiny: true })).toBe(false);
  expect(clouded({ ...marowak, max: 'gigantamax' })).toBe(true);

  // A species the game data does not know is drawn as a question mark, which says nothing of what it is.
  expect(clouded({ ...pikachu, dex: null, max: 'gigantamax' })).toBe(true);

  // A Dynamax Pokémon has the same `X` and never the clouds.
  expect(clouded({ ...marowak, max: 'dynamax' })).toBe(false);
  expect(clouded(marowak)).toBe(false);
});

test('a costume drawn on each size of a species is drawn on the size wearing it', () => {
  const costume = (form: string) => ({
    dex: 710,
    name: 'Fall 2022',
    form,
    icon: `pm710.f${form.toUpperCase()}.cFALL_2022.icon.png`,
    shiny: null,
    evolves: true,
  });

  const spriteOf = sprites({ ...DATA, costumeIcons: [costume('Average'), costume('Super')] }, {});
  const [first] = ROWS;
  const drawn = (form: string) =>
    spriteOf({ ...first, dex: 710, form, costume: ['Fall 2022'], shiny: false, max: null, gender: null } as Row);

  expect(drawn('Average')).toBe(`${ICON_BASE}pm710.fAVERAGE.cFALL_2022.icon.png`);
  expect(drawn('Super')).toBe(`${ICON_BASE}pm710.fSUPER.cFALL_2022.icon.png`);
});

test('a female is drawn in her own picture where she has one, and in the shared one where she has not', () => {
  const spriteOf = sprites(DATA, {});
  const [first] = ROWS;

  /** The pictures a female and a male of one look are drawn in, by file name. */
  const pair = (over: Partial<Row>, draw = spriteOf) =>
    (['female', 'male'] as const).map((gender) =>
      draw({ ...first, form: null, costume: [], shiny: false, max: null, ...over, gender } as Row)?.replace(
        ICON_BASE,
        '',
      ),
    );

  expect(pair({ dex: 521 })).toEqual(['pm521.g2.icon.png', 'pm521.icon.png']);
  expect(pair({ dex: 450, shiny: true })).toEqual(['pm450.g2.s.icon.png', 'pm450.s.icon.png']);
  expect(pair({ dex: 215, form: 'Hisuian' })).toEqual(['pm215.fHISUIAN.g2.icon.png', 'pm215.fHISUIAN.icon.png']);
  expect(pair({ dex: 25, costume: ['Holiday 2016'] })).toEqual([
    'pm25.cHOLIDAY_2016.g2.icon.png',
    'pm25.cHOLIDAY_2016.icon.png',
  ]);

  // Most species look the same either way, as Bulbasaur does, and so does a Gigantamax Pokémon.
  expect(pair({ dex: 1 })).toEqual(['pm1.icon.png', 'pm1.icon.png']);
  expect(pair({ dex: 25, max: 'gigantamax' })).toEqual(['pm25.fGIGANTAMAX.icon.png', 'pm25.fGIGANTAMAX.icon.png']);

  // A gender the export leaves out draws the shared picture, and so does a game master vended before the table.
  expect(spriteOf({ ...first, dex: 521, gender: null } as Row)).toBe(`${ICON_BASE}pm521.icon.png`);
  expect(pair({ dex: 521 }, sprites({ ...DATA, femaleIcons: undefined }, {}))).toEqual([
    'pm521.icon.png',
    'pm521.icon.png',
  ]);
});
