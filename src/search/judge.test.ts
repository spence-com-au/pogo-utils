/**
 * Searches asked of the made-up PGSharp export the converter is tested on, `fixtures/snapshot.json`, typed the way a
 * reader types them and read through `parse.js` into the tree the page holds.
 */

import { type GameData } from '../core/game-master.mts';
import { all, any, assignments, holds, named, no, yes } from '../testing/search.js';
import { fixture } from '../testing/fixture.js';
import { parseSnapshot, rowsOf, type Row } from '../tools/inventory/snapshot.mts';
import { judging, type Verdict } from './judge.js';
import { read } from './parse.js';
import { type Node } from './tree.js';
import { expect, test } from 'vitest';

const text = (path: string) => new TextDecoder().decode(fixture(new URL(path, import.meta.url)));
const DATA = JSON.parse(text('../../data/game-master.json')) as GameData;
const ROWS = rowsOf(parseSnapshot(text('../tools/inventory/fixtures/snapshot.json')), DATA);

/** Noon on 1 December 2026, where the suite runs. */
const NOW = new Date(2026, 11, 1, 12).getTime();

const judge = judging({ rows: ROWS, data: DATA, now: NOW });

const byForm = (formName: string) => {
  const row = ROWS.find((one) => one.raw.formName === formName);

  if (!row) {
    throw new Error(`the fixture has no ${formName}`);
  }

  return row;
};

const PIKACHU = byForm('PikachuNormal');
const MAROWAK = byForm('MarowakAlola');
const VENUSAUR = byForm('VenusaurNormal');
const CHARMANDER = byForm('CharmanderNormal');
const UNKNOWN = byForm('MysterymonNormal');

/** A typed search's verdict on one Pokémon. */
function ask(query: string, row: Row): Verdict {
  const { tree, error } = read(query);

  if (tree === null) {
    throw new Error(error ?? `${query} read as nothing`);
  }

  return judge(tree, row);
}

test('a pill nothing here can judge is unsure, and turning it round leaves it unsure', () => {
  expect(ask('evolve', PIKACHU)).toBe('unsure');
  expect(ask('!evolve', PIKACHU)).toBe('unsure');
  expect(ask('+pikachu', PIKACHU)).toBe('unsure');
  expect(ask('item', PIKACHU)).toBe('unsure');
});

test('a species’ category is the Pokédex’s', () => {
  expect(ask('mythical & !legendary & !ultrabeast', byForm('DeoxysAttack'))).toBe('yes');
  expect(ask('legendary, mythical, ultrabeast, eggsonly', PIKACHU)).toBe('no');
  expect(ask('legendary', UNKNOWN)).toBe('unsure');
});

test('an unsure pill is settled by a no beside it in an all, and by a yes beside it in an any', () => {
  expect(ask('evolve & shiny', PIKACHU)).toBe('no');
  expect(ask('evolve & favorite', PIKACHU)).toBe('unsure');
  expect(ask('evolve, favorite', PIKACHU)).toBe('yes');
  expect(ask('evolve, shiny', PIKACHU)).toBe('unsure');
});

test('an empty group and a pill that writes nothing ask nothing', () => {
  expect(judge(all(), PIKACHU)).toBe('yes');
  expect(judge(any(), PIKACHU)).toBe('yes');
  expect(judge({ kind: 'range', id: 'cp', from: null, to: null, negated: true }, PIKACHU)).toBe('yes');
});

test('where every pill can be judged the verdict is the truth table’s', () => {
  const terms = ['shiny', 'lucky', 'favorite'];
  const trees: Node[] = [
    all(yes('shiny'), no('lucky')),
    any(all(yes('shiny'), yes('favorite')), no('lucky')),
    all(any(no('shiny'), yes('lucky')), any(yes('favorite'), yes('shiny'))),
  ];

  for (const on of assignments(terms)) {
    const row: Row = { ...PIKACHU, shiny: on.has('shiny'), lucky: on.has('lucky'), favourite: on.has('favorite') };

    for (const tree of trees) {
      expect(judge(tree, row)).toBe(holds(tree, on) ? 'yes' : 'no');
    }
  }
});

test('a Pokémon is judged on what the export says of it', () => {
  expect(ask('pika & favorite & #keepers & male & 0*', PIKACHU)).toBe('yes');

  // IVs of 1, 2 and 3 each draw the bar's first segment, which the next fills at 6.
  expect(ask('cp700-800 & 1attack & 1defense & 1hp & !2attack', PIKACHU)).toBe('yes');
  expect(ask('@1quick & !@2quick & @discharge & @3move', PIKACHU)).toBe('yes');
  expect(ask('traded, hatched, party, defender, background', PIKACHU)).toBe('no');
  expect(ask('char', PIKACHU)).toBe('no');
});

test('how it was got and what it shows are the export’s own fields', () => {
  expect(ask('traded & party & #trade', MAROWAK)).toBe('yes');
  expect(ask('hatched & defender', VENUSAUR)).toBe('yes');

  // A background is one or the other, and the export does not say which — or whether it also shows on the profile.
  expect(ask('background', MAROWAK)).toBe('yes');
  expect(ask('locationbackground', MAROWAK)).toBe('unsure');
  expect(ask('profilebackground', MAROWAK)).toBe('unsure');
  expect(ask('locationbackground, specialbackground, profilebackground', PIKACHU)).toBe('no');
});

test('the origin terms read off the export’s `originDetailCase`', () => {
  // The user's own export settles case 1 as a wild catch, 2 hatched, 3 raid, 5 GBL, 6 Rocket shadow, 7 photobomb.
  // The fixture mirrors that — Pikachu case 1, MarowakAlola case 3, DeoxysAttack case 5, Charmander (shadow) case 6,
  // PikachuGofest2026CapRed case 7 — with Sinistea case 4 and Dragonite case 13 standing in for the unmapped cases.
  const PIKACHU_COSTUME = byForm('PikachuGofest2026CapRed');
  const DEOXYS = byForm('DeoxysAttack');
  const SINISTEA = byForm('SinisteaAHalloween202601');
  const DRAGONITE = byForm('DragoniteNormal');

  // Each term holds where its case matches and reads `no` where the case is one of the other placed origins.
  expect(ask('!raid & !research & !rocket & !gbl & !snapshot', PIKACHU)).toBe('yes');
  expect(ask('raid & !rocket & !gbl & !snapshot & !research', MAROWAK)).toBe('yes');
  expect(ask('gbl & !raid & !rocket & !snapshot & !research', DEOXYS)).toBe('yes');
  expect(ask('rocket & !raid & !gbl & !snapshot & !research', CHARMANDER)).toBe('yes');
  expect(ask('snapshot & !raid & !rocket & !gbl & !research', PIKACHU_COSTUME)).toBe('yes');

  // A sub-raid term is `no` where the Pokémon is not from a raid at all, and `unsure` on a raid catch since the case
  // does not say which kind of raid.
  expect(ask('remoteraid, exraid, megaraid, primalraid', PIKACHU)).toBe('no');
  expect(ask('remoteraid, exraid, megaraid, primalraid', MAROWAK)).toBe('unsure');

  // An unmapped case (4 or 13) leaves every origin term `unsure`; the older export that leaves `originDetail` out —
  // UnownR — does the same.
  expect(ask('raid, research, rocket, gbl, snapshot', SINISTEA)).toBe('unsure');
  expect(ask('raid, research, rocket, gbl, snapshot', DRAGONITE)).toBe('unsure');
  expect(ask('raid, research, rocket, gbl, snapshot', byForm('UnownR'))).toBe('unsure');
});

test('the catch date is counted in days where the reader is, and in the year it fell in', () => {
  // Caught on 14 November 2023 (UTC), which is 1,113 days or so before the clock above, depending on the zone.
  expect(ask('age1000-1200 & year2023', PIKACHU)).toBe('yes');
  expect(ask('age0', PIKACHU)).toBe('no');
  expect(ask('age0', byForm('UnownR'))).toBe('unsure');
});

test('a regional form is its region and not Kanto’s', () => {
  expect(ask('alola & !kanto & !galar', MAROWAK)).toBe('yes');
  expect(ask('kanto', PIKACHU)).toBe('yes');
});

test('a region is where a species comes from as well as its regional forms', () => {
  const as = (dex: number, form: string | null = null): Row => ({ ...PIKACHU, dex, form });

  expect(ask('alola & !kanto', as(37, 'Alola'))).toBe('yes');
  expect(ask('alola', as(722))).toBe('yes');
  expect(ask('hisui & !galar', as(899))).toBe('yes');
  expect(ask('paldea', as(906))).toBe('yes');

  // An Alola species keeps its region in a Hisuian form, which makes it the one Pokémon two regions find.
  expect(ask('alola & hisui', as(724, 'Hisuian'))).toBe('yes');
});

test('the five regions between Kanto and Alola leave out regional forms the same way', () => {
  const as = (dex: number, form: string | null = null): Row => ({ ...PIKACHU, dex, form });

  // A species takes its home region where no regional form takes it away.
  expect(ask('johto', as(158))).toBe('yes');
  expect(ask('hoenn', as(252))).toBe('yes');
  expect(ask('sinnoh', as(387))).toBe('yes');
  expect(ask('unova', as(495))).toBe('yes');
  expect(ask('kalos', as(650))).toBe('yes');

  // A regional form of an early-generation species is its region and no longer its home's: `johto` misses Hisuian
  // Typhlosion the same way `kanto` misses Alolan Vulpix.
  expect(ask('hisui & !johto', as(157, 'Hisuian'))).toBe('yes');

  // Kalos is not in the community list's range — Kanto through Unova — but `homeOf`'s generation-7 cutoff drops
  // regional forms from `kalos` by inference from the same rule: Hisuian Avalugg is Hisui's and not Kalos'.
  expect(ask('hisui & !kalos', as(713, 'Hisuian'))).toBe('yes');
});

test('types, what hurts them and what the moves hit are read off the game data', () => {
  // Marowak's Alolan form is Fire and Ghost: Water hurts the Fire and leaves the Ghost alone, Fighting cannot touch it.
  expect(ask('fire & ghost & <water & !<fighting', MAROWAK)).toBe('yes');

  // Quick Attack and Discharge, Normal and Electric, of which Electric hits Water hard and Normal hits nothing so.
  expect(ask('>water & !>rock & @electric & @normal & !@fire', PIKACHU)).toBe('yes');
});

test('Mega and Max read the species where the Pokémon itself says nothing', () => {
  expect(ask('megaevolve & mega2', VENUSAUR)).toBe('yes');
  expect(ask('mega1', VENUSAUR)).toBe('no');
  expect(ask('megaevolve', CHARMANDER)).toBe('no');

  // A species with no Mega holds no Mega level at all.
  expect(ask('mega0-', CHARMANDER)).toBe('no');

  // The export says this Charmander is Dynamax, so its species can Dynamax; it cannot say whether Pikachu's can.
  expect(ask('dynamax', CHARMANDER)).toBe('yes');
  expect(ask('gigantamax', PIKACHU)).toBe('unsure');
});

test('a buddy that has walked has a buddy level, and one that has not may still have one', () => {
  expect(ask('buddy1-', MAROWAK)).toBe('yes');
  expect(ask('buddy0', MAROWAK)).toBe('no');
  expect(ask('buddy0', PIKACHU)).toBe('unsure');
});

test('a count is how many of the species the collection holds', () => {
  expect(ask('count2-', PIKACHU)).toBe('yes');
  expect(ask('count2-', MAROWAK)).toBe('no');
});

test('a species the game data does not know is unsure on a name, settled on its nickname', () => {
  expect(ask('pika', UNKNOWN)).toBe('unsure');
  expect(ask('fire', UNKNOWN)).toBe('unsure');
  expect(ask('sparky', byForm('DeoxysAttack'))).toBe('yes');
});

test('a name is folded as the suggestions fold it, and text that folds to nothing is matched as typed', () => {
  const mime: Row = { ...PIKACHU, species: 'Mr. Mime', dex: 122, nickname: 'ミミ', tags: ['My Tag'] };

  expect(ask('mrmime & #mytag', mime)).toBe('yes');
  expect(ask('ミミ', mime)).toBe('yes');
  expect(ask('ピカ', mime)).toBe('no');
});

test('a move the game data does not number is unsure in its own slot and shifts no other', () => {
  // A fast move and a first charged move Niantic added since the game master was vendored, then Discharge.
  const unnamed: Row = { ...PIKACHU, raw: { ...PIKACHU.raw, move1: 99999, move2: 99998, move3: 35 } };

  expect(ask('@3discharge & @electric', unnamed)).toBe('yes');
  expect(ask('@2discharge', unnamed)).toBe('unsure');
  expect(ask('@quick', unnamed)).toBe('unsure');
  expect(ask('!@fire', unnamed)).toBe('unsure');

  // `>type` counts the fast move and the first charged move, both unknown here, and not Discharge.
  expect(ask('>water', unnamed)).toBe('unsure');
});

test('a name pill whose text is a catalogue term reads as that term', () => {
  // `IDS_BY_TERM`'s doc comment has it: a name pill holding `dark` is the Dark type, and the Move box stores
  // `@fire`, `@special`, `@weather` and `@3move` unchanged for the chip it builds. The grid reads each the way a
  // typed query of it does — otherwise the grid disagrees with itself.
  expect(judge(named('electric'), PIKACHU)).toBe('yes');
  expect(judge(named('dark'), PIKACHU)).toBe('no');
  expect(judge(named('@electric'), PIKACHU)).toBe('yes');
  expect(judge(named('@fire'), PIKACHU)).toBe('no');
  expect(judge(named('@special'), PIKACHU)).toBe('unsure');
  expect(judge(named('@weather'), PIKACHU)).toBe('unsure');
  expect(judge(named('@special', true), PIKACHU)).toBe('unsure');

  // The slot wins over the move name where the rest is a type, per the Move panel's help: Pikachu's second
  // charged move is Discharge, Electric. The fast move is Quick Attack, Normal, which is not Electric.
  expect(judge(named('@2electric'), PIKACHU)).toBe('yes');
  expect(judge(named('@1electric'), PIKACHU)).toBe('no');

  // Slot 4 is the Mega extra move, which the export does not record: unsure rather than a definite no.
  expect(judge(named('@4crunch'), PIKACHU)).toBe('unsure');

  // Where the rest is not a type, the name match in the slot still applies.
  expect(judge(named('@1quick'), PIKACHU)).toBe('yes');
  expect(judge(named('@3move'), PIKACHU)).toBe('yes');
});

test('a tag pill the Tag box builds completes the name as the game does', () => {
  // The Tag panel's help has the game completing a tag name, so `#keep` finds a tag called `keepers`.
  expect(judge(named('#keep'), PIKACHU)).toBe('yes');
  expect(judge(named('#keepers'), PIKACHU)).toBe('yes');
  expect(judge(named('#other'), PIKACHU)).toBe('no');
});
