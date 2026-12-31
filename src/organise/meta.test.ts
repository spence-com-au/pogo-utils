/**
 * Which Pokémon are meta-relevant, asked of Pokémon as an export has them and read by `rowsOf`, against lists made for
 * each case. The vended list moves as PvPoke's rankings do and lands on `master` with no tests run first, so the one
 * question asked of it here is about a Pokémon that the raid attackers have as well.
 */

import { SNAPSHOT } from '../testing/export.js';
import { DATA, siteGameMaster } from '../testing/game-master.mts';
import { rowsOf, type Display, type Row } from '../tools/inventory/snapshot.mts';
import { MADE_FORMS } from './made-forms.js';
import { formOf, metaOf } from './meta.js';
import type { Listing } from './pvp-meta.mts';
import { RAID_ATTACKERS, type RaidAttacker } from './raid-attackers.js';
import { expect, test } from 'vitest';

const SHADOW = { alignment: 1 };
const PURIFIED = { alignment: 2 };

/** A male Pokémon of the species with this number, in the form the export names, with nothing special about it. */
function held(pokemonId: number, formName: string, display: Partial<Display> = {}): Row {
  const [mon] = SNAPSHOT.pokemons;

  if (!mon?.pokemonDisplay) {
    throw new Error('the fixture’s first Pokémon has no `pokemonDisplay`');
  }

  const [row] = rowsOf(
    { pokemons: [{ ...mon, pokemonId, pokemonDisplay: { ...mon.pokemonDisplay, formName, ...display } }], tags: [] },
    DATA,
  );

  return row as Row;
}

/** Whether a Pokémon is meta-relevant where these are all that is listed. */
const covered = (row: Row, { pvp = [], raids = [] }: { pvp?: Listing[]; raids?: RaidAttacker[] }) =>
  metaOf(DATA, { pvp, raids })(row);

const TYRANITAR = { raids: [{ species: 'Tyranitar' }] };

test('a listed Pokémon covers itself and all that can evolve into it', () => {
  for (const [dex, name] of [
    [246, 'Larvitar'],
    [247, 'Pupitar'],
    [248, 'Tyranitar'],
  ] as const) {
    expect(covered(held(dex, `${name}Normal`), TYRANITAR), name).toBe(true);
  }

  expect(covered(held(247, 'PupitarNormal'), { raids: [{ species: 'Larvitar' }] }), 'not what it becomes').toBe(false);
  expect(covered(held(147, 'DratiniNormal'), TYRANITAR)).toBe(false);
});

test('either list is enough', () => {
  const pvp = [{ dex: 248, form: null, shadow: false }];

  expect(covered(held(246, 'LarvitarNormal'), { pvp })).toBe(true);
  expect(covered(held(246, 'LarvitarNormal'), { pvp, raids: [{ species: 'Rayquaza' }] })).toBe(true);
  expect(covered(held(384, 'RayquazaNormal'), { pvp, raids: [{ species: 'Rayquaza' }] })).toBe(true);
});

test('a form covers its own line and no other form’s', () => {
  const galarian = { raids: [{ species: 'Slowbro', form: 'Galarian' }] };

  expect(covered(held(79, 'SlowpokeGalarian'), galarian)).toBe(true);
  expect(covered(held(80, 'SlowbroNormal'), galarian)).toBe(false);
  expect(covered(held(79, 'SlowpokeNormal'), galarian)).toBe(false);
  expect(covered(held(79, 'SlowpokeGalarian'), { raids: [{ species: 'Slowbro' }] })).toBe(false);

  // Clodsire is in no region, and only the Paldean Wooper evolves into it.
  expect(covered(held(194, 'WooperPaldea'), { raids: [{ species: 'Clodsire' }] })).toBe(true);
  expect(covered(held(194, 'WooperNormal'), { raids: [{ species: 'Clodsire' }] })).toBe(false);

  // Forms with no region: only a Dusk Rockruff becomes the Dusk Lycanroc.
  expect(covered(held(744, 'RockruffDusk'), { raids: [{ species: 'Lycanroc', form: 'Dusk' }] })).toBe(true);
  expect(covered(held(744, 'RockruffNormal'), { raids: [{ species: 'Lycanroc', form: 'Dusk' }] })).toBe(false);
  expect(covered(held(744, 'RockruffNormal'), { raids: [{ species: 'Lycanroc', form: 'Midnight' }] })).toBe(true);

  // Zygarde evolves from one of its own forms into another, and back in the game master's branches.
  expect(covered(held(718, 'ZygardeTenPercent'), { raids: [{ species: 'Zygarde', form: 'Complete' }] })).toBe(true);
  expect(covered(held(718, 'ZygardeTenPercent'), TYRANITAR)).toBe(false);
});

test('a branch only one gender takes covers that gender alone', () => {
  const froslass = { raids: [{ species: 'Froslass' }] };

  expect(covered(held(361, 'SnoruntNormal', { gender: 2 }), froslass)).toBe(true);
  expect(covered(held(361, 'SnoruntNormal', { gender: 1 }), froslass)).toBe(false);
  expect(covered(held(361, 'SnoruntNormal', { gender: 0 }), froslass), 'a gender the export leaves out').toBe(true);
});

test('a costume counts as the form under it, and one that cannot evolve covers nothing further', () => {
  const [charizard, charmander] = [{ raids: [{ species: 'Charizard' }] }, { raids: [{ species: 'Charmander' }] }];
  const holiday2016 = { costume: 1 };
  const january2020 = { costume: 11 };
  const summer2020 = { costume: 15 };

  expect(covered(held(4, 'CharmanderNormal', summer2020), charmander)).toBe(true);
  expect(covered(held(4, 'CharmanderNormal', summer2020), charizard)).toBe(false);
  expect(covered(held(4, 'CharmanderNormal', holiday2016), charizard), 'a costume that evolves').toBe(true);
  expect(covered(held(4, 'CharmanderNormal', january2020), charizard), 'let through by its form').toBe(true);

  // Costumes the game master has as forms, one with branches of its own and one with none.
  expect(covered(held(613, 'CubchooWinter2020'), { raids: [{ species: 'Beartic' }] })).toBe(true);
  expect(covered(held(4, 'CharmanderFall2019'), charizard)).toBe(false);
  expect(covered(held(4, 'CharmanderFall2019'), charmander)).toBe(true);
});

test('a costume with stats of its own counts as itself, and not as the form under it', () => {
  const [ordinary, armored] = [held(150, 'MewtwoNormal'), held(150, 'MewtwoA')];
  const listed = (form: string | null) => ({ pvp: [{ dex: 150, form, shadow: false }] });

  expect(covered(armored, listed('A'))).toBe(true);
  expect(covered(ordinary, listed('A'))).toBe(false);
  expect(covered(armored, listed(null))).toBe(false);
  expect(covered(ordinary, listed(null))).toBe(true);
});

test('a fused or crowned form covers the one it is made from, less its Shadows, and not the other way round', () => {
  const white = { raids: [{ species: 'Kyurem', form: 'White' }] };

  expect(covered(held(646, 'KyuremWhite'), white)).toBe(true);
  expect(covered(held(646, 'KyuremNormal'), white)).toBe(true);
  expect(covered(held(646, 'KyuremNormal', SHADOW), white)).toBe(false);
  expect(covered(held(646, 'KyuremBlack'), white)).toBe(false);
  expect(covered(held(646, 'KyuremWhite'), { raids: [{ species: 'Kyurem' }] })).toBe(false);

  const crowned = { pvp: [{ dex: 888, form: 'Crowned Sword', shadow: false }] };

  expect(covered(held(888, 'ZacianHero'), crowned)).toBe(true);
  expect(covered(held(889, 'ZamazentaHero'), crowned)).toBe(false);
  expect(covered(held(898, 'CalyrexNormal'), { raids: [{ species: 'Calyrex', form: 'Ice Rider' }] })).toBe(true);
});

test('each species with a fused or crowned form has one other, which the site’s own lists cover', () => {
  const data = siteGameMaster();

  for (const [species, made] of Object.entries(MADE_FORMS)) {
    const forms = data.forms.filter((form) => form.species === species && !form.costume).map(({ form }) => form);

    expect(forms, species).toEqual(expect.arrayContaining([...made]));
    expect(forms.length - made.length, species).toBe(1);
  }

  for (const [dex, name] of [
    [646, 'KyuremNormal'],
    [800, 'NecrozmaNormal'],
    [888, 'ZacianHero'],
    [889, 'ZamazentaHero'],
  ] as const) {
    expect(metaOf(DATA)(held(dex, name)), name).toBe(true);
  }
});

test('what a Mega Evolves from is not meta-relevant for that alone', () => {
  expect(formOf(siteGameMaster(), { species: 'Mega Beedrill' }), 'a Mega is no entry').toBeUndefined();
  expect(metaOf(DATA, { pvp: [], raids: Object.values(RAID_ATTACKERS).flat() })(held(13, 'WeedleNormal'))).toBe(false);
});

test('a Shadow covers Shadows alone, and any other Pokémon only what is not one', () => {
  const shadow = { raids: [{ species: 'Tyranitar', shadow: true as const }] };

  expect(covered(held(246, 'LarvitarNormal', SHADOW), shadow)).toBe(true);
  expect(covered(held(246, 'LarvitarNormal'), shadow)).toBe(false);
  expect(covered(held(246, 'LarvitarNormal', PURIFIED), shadow)).toBe(false);
  expect(covered(held(246, 'LarvitarNormal', SHADOW), TYRANITAR)).toBe(false);
  expect(covered(held(246, 'LarvitarNormal', PURIFIED), TYRANITAR)).toBe(true);
  expect(covered(held(248, 'TyranitarNormal', SHADOW), { pvp: [{ dex: 248, form: null, shadow: true }] })).toBe(true);
});

test('a species or a form the game data does not know is not meta-relevant', () => {
  expect(covered(held(9999, 'MysterymonNormal'), TYRANITAR)).toBe(false);
  expect(covered(held(248, 'TyranitarSummer2030'), TYRANITAR)).toBe(false);
});

test('every raid attacker is a form the site’s game master has, listed once', () => {
  const data = siteGameMaster();
  const attackers = Object.values(RAID_ATTACKERS).flat();
  const names = attackers.map(({ species, form, shadow }) =>
    [shadow && 'Shadow', form, species].filter(Boolean).join(' '),
  );

  expect(attackers.filter((attacker) => formOf(data, attacker) === undefined)).toStrictEqual([]);
  expect(formOf(data, { species: 'Mewtwo', form: 'A' }), 'a costume, which no Pokémon’s form is').toBeUndefined();
  expect(names.filter((name, index) => names.indexOf(name) !== index)).toStrictEqual([]);
  expect(Object.keys(RAID_ATTACKERS).filter((type) => !data.types.includes(type))).toStrictEqual([]);
});

test('Rayquaza is meta-relevant by the site’s own lists', () => {
  expect(metaOf(DATA)(held(384, 'RayquazaNormal'))).toBe(true);
});
