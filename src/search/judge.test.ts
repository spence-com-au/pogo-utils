/**
 * Searches asked of the made-up PGSharp export the converter is tested on, `fixtures/snapshot.json`, typed the way a
 * reader types them and read through `parse.js` into the tree the page holds.
 */

import { all, any, assignments, holds, named, no, treeOf, yes } from '../testing/search.js';
import { byForm, holding, JUDGE as judge, NOW, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import POKEMON from '../pokemon/pokedex.js';
import { nameOf } from '../pokemon/species.js';
import type { Row } from '../inventory/snapshot.mts';
import { judging, type Verdict } from './judge.js';
import { read } from './parse.js';
import { builtInTree } from './references.js';
import { dexOf } from './species.js';
import { LEGACY_MOVES, BUILT_IN_FILTERS } from './terms.js';
import { isGroup, update, type Leaf, type Node, type Path } from './tree.js';
import { testEveryZone } from '../testing/zones.js';
import { compose, layoutOf } from '../testing/with-built-ins.js';
import { expect, onTestFinished, test, vi } from 'vitest';

const PIKACHU = byForm('PikachuNormal');
const MAROWAK = byForm('MarowakAlola');
const VENUSAUR = byForm('VenusaurNormal');
const CHARMANDER = byForm('CharmanderNormal');
const UNKNOWN = byForm('MysterymonNormal');
const DRAGONITE = byForm('DragoniteNormal');
const SYLVEON = byForm('Unset');

/** A typed search's verdict on one Pokémon. */
const ask = (query: string, row: Row): Verdict => judge(treeOf(query), row);

test('a pill nothing here can judge is unsure, and turning it round leaves it unsure', () => {
  // `evolve` and `evolvenew` lean on candy counts and the reader's Pokédex, neither of which the export carries; a
  // `+<family>` or Evolution term on a species the game master has no form of is unsure the same way.
  expect(ask('evolve', PIKACHU)).toBe('unsure');
  expect(ask('!evolve', PIKACHU)).toBe('unsure');
  expect(ask('evolvenew', PIKACHU)).toBe('unsure');
  expect(ask('+pikachu', UNKNOWN)).toBe('unsure');
  expect(ask('item', UNKNOWN)).toBe('unsure');
});

test('a family picks out a Pokémon by the vended family id its species belongs to', () => {
  // Pikachu is in `FAMILY_PIKACHU`, which Pichu and Raichu also are: `+pikachu` reads the family as `pikachu` picks the
  // species, and a form in another family reads the same text as `no` rather than unsure.
  expect(ask('+pikachu', PIKACHU)).toBe('yes');
  expect(ask('+raichu', PIKACHU)).toBe('yes');
  expect(ask('+charmander', PIKACHU)).toBe('no');

  // A prefix — Charmander, Charmeleon, Charizard — picks the one family the three species share, which Charmander's
  // form is in. A regional form (Alolan Marowak) stays in its species' family, Cubone's.
  expect(ask('+char', CHARMANDER)).toBe('yes');
  expect(ask('+marowak', MAROWAK)).toBe('yes');
  expect(ask('+cubone', MAROWAK)).toBe('yes');
  expect(ask('+char', MAROWAK)).toBe('no');

  // A prefix matching no vended species is unsure: the game may still know an unreleased one that would answer it.
  expect(ask('+zzz', PIKACHU)).toBe('unsure');
});

test('item, trade and buddy-task evolutions are read off the form’s branches', () => {
  // Pikachu's one branch (Raichu) asks for candy alone; Marowak's Alolan form is terminal. Neither has an item, a
  // trade or a buddy task.
  expect(ask('item, tradeevolve, evolvequest', PIKACHU)).toBe('no');
  expect(ask('item, tradeevolve, evolvequest', MAROWAK)).toBe('no');

  // Haunter is the free-after-trade line, Slowpoke's Slowking branch asks for a King's Rock, and Eevee's Espeon,
  // Umbreon and Sylveon branches are all behind buddy tasks. The form is picked by dex alone, since every one of the
  // three lives in its species' ordinary form.
  const haunter: Row = { ...PIKACHU, dex: 93, form: null };
  const slowpoke: Row = { ...PIKACHU, dex: 79, form: null };
  const eevee: Row = { ...PIKACHU, dex: 133, form: null };

  expect(ask('tradeevolve & !item & !evolvequest', haunter)).toBe('yes');
  expect(ask('evolvequest & !item & !tradeevolve', eevee)).toBe('yes');

  // The King's Rock costs candy as well, which the export does not carry, so Slowpoke's `item` is left to the game.
  expect(ask('item', slowpoke)).toBe('unsure');
  expect(ask('tradeevolve, evolvequest', slowpoke)).toBe('no');

  // One already traded cannot be traded again, so the game leaves it out of `tradeevolve` though its Gengar is free.
  expect(ask('tradeevolve', { ...haunter, tradedAt: 1650000000000 })).toBe('no');

  // A form-costume Eevee carries its own (empty) branches: the Mtiara costume evolves nowhere, so `evolvequest` is
  // `no` where the ordinary form's three Eeveelutions would read `yes`.
  const tiaraEevee: Row = { ...eevee, costume: ['Gofest 2024 Mtiara'] };
  expect(ask('item, tradeevolve, evolvequest', tiaraEevee)).toBe('no');

  // A non-form costume splits two ways. A `_NOEVOLVE` variant evolves nowhere, just like a form-costume with empty
  // branches — Jan 2020's icon carries the suffix. An evolvable variant follows the base form's chain, so Holiday
  // 2022's Eevee can still buddy-task into an Espeon.
  const janEevee: Row = { ...eevee, costume: ['Jan 2020'] };
  const holidayEevee: Row = { ...eevee, costume: ['Holiday 2022'] };
  expect(ask('item, tradeevolve, evolvequest', janEevee)).toBe('no');
  expect(ask('evolvequest & !item & !tradeevolve', holidayEevee)).toBe('yes');

  // The multi-candidate path hands the row every non-form candidate for the dex — Eevee's are Holiday 2022, Jan
  // 2020, November 2018 and Spring 2023, one of them `_NOEVOLVE` and the others evolvable. `item` and `tradeevolve`
  // settle to `no` either way: a `_NOEVOLVE` variant cannot evolve, and an evolvable one follows a base with no
  // item or trade branch. `evolvequest` stays unsure — an evolvable variant reads `yes` off Espeon or Umbreon and
  // the `_NOEVOLVE` variant reads `no`, and the export does not say which the Pokémon wears.
  const multiEevee: Row = { ...eevee, costume: ['Holiday 2022', 'Jan 2020', 'November 2018', 'Spring 2023'] };
  expect(ask('item, tradeevolve', multiEevee)).toBe('no');
  expect(ask('evolvequest', multiEevee)).toBe('unsure');

  // A costume the export gives by its number is exact, whichever variants the icons draw: the game's enum says whether
  // it can evolve. No Eevee icon draws Fall 2022, so its name alone settles nothing.
  const fallEevee = (costumeEvolves: boolean): Row => ({ ...eevee, costume: ['Fall 2022'], costumeEvolves });
  expect(ask('evolvequest', { ...eevee, costume: ['Fall 2022'] })).toBe('unsure');
  expect(ask('evolvequest & !item & !tradeevolve', fallEevee(true))).toBe('yes');
  expect(ask('item, tradeevolve, evolvequest', fallEevee(false))).toBe('no');

  // An enum-only null row — `formName` named no form-costume and the game master had no non-form name to
  // enumerate — is a costume the data does not describe. Nothing can be said about where it evolves, so every
  // branch stays unsure.
  const enumEevee: Row = { ...eevee, costume: null };
  expect(ask('item', enumEevee)).toBe('unsure');
  expect(ask('tradeevolve', enumEevee)).toBe('unsure');
  expect(ask('evolvequest', enumEevee)).toBe('unsure');

  // The family is the same for every form of the species, costume included, so `+eevee` is still `yes` where
  // `evolvequest` is unsure.
  expect(ask('+eevee', multiEevee)).toBe('yes');
});

test('an evolution kept to one gender is one only that gender takes', () => {
  // Only a female Snorunt becomes Froslass, by a Sinnoh Stone, and only a male Kirlia becomes Gallade. A Pokémon whose
  // gender the export leaves unset could be either. The one that can is still unsure, for the candy the stone needs.
  const snorunt: Row = { ...PIKACHU, dex: 361, form: null };
  const kirlia: Row = { ...PIKACHU, dex: 281, form: null };

  expect(ask('item', { ...snorunt, gender: 'female' })).toBe('unsure');
  expect(ask('item', { ...snorunt, gender: 'male' })).toBe('no');
  expect(ask('item', { ...snorunt, gender: null })).toBe('unsure');
  expect(ask('item', { ...kirlia, gender: 'male' })).toBe('unsure');
  expect(ask('item', { ...kirlia, gender: 'female' })).toBe('no');
});

test('`item` settles only an evolution that costs no candy, the candy being left to the game', () => {
  // Pansear's Unova Stone costs 50 candy too, which the export does not say it has. Zygarde's Zygarde Cells and
  // Gimmighoul's Gimmighoul Coins cost none, so they settle, and a Pokémon with no item branch is a `no` as before.
  expect(ask('item', { ...PIKACHU, dex: 513, form: null })).toBe('unsure');
  expect(ask('item', { ...PIKACHU, dex: 718, form: 'Ten Percent' })).toBe('yes');
  expect(ask('item', { ...PIKACHU, dex: 999, form: null })).toBe('yes');
  expect(ask('item', { ...PIKACHU, dex: 718, form: 'Complete' })).toBe('no');
});

test('a `_NOEVOLVE` costume the game master lets a species evolve in follows the ordinary form', () => {
  // Togetic's flower crown is `APRIL_2020_NOEVOLVE`, which Togetic's `allowNoevolveEvolution` names, and Kirlia's Fall
  // 2020 costume is `FALL_2020_NOEVOLVE`, which Kirlia's does not: one evolves by a Sinnoh Stone and the other cannot.
  const togetic: Row = { ...PIKACHU, dex: 176, form: null, costume: ['April 2020'], costumeEvolves: false };
  const kirlia: Row = {
    ...PIKACHU,
    dex: 281,
    form: null,
    gender: 'male',
    costume: ['Fall 2020'],
    costumeEvolves: false,
  };

  // The Togetic is unsure rather than `yes` only for the candy its stone costs.
  expect(ask('item', togetic)).toBe('unsure');
  expect(ask('item', kirlia)).toBe('no');

  // The same by the costume's name alone, where the export numbers it past the vended enum.
  expect(ask('item', { ...togetic, costumeEvolves: null })).toBe('unsure');
  expect(ask('item', { ...kirlia, costumeEvolves: null })).toBe('no');
});

test('fusion finds Kyurem and Necrozma, fused or not, and not what they fuse with', () => {
  const kyurem: Row = { ...PIKACHU, dex: 646, form: null };
  const blackKyurem: Row = { ...kyurem, form: 'Black' };
  const duskManeNecrozma: Row = { ...PIKACHU, dex: 800, form: 'Dusk Mane' };
  const zekrom: Row = { ...PIKACHU, dex: 644, form: null };
  const solgaleo: Row = { ...PIKACHU, dex: 791, form: null };

  expect(ask('fusion', kyurem)).toBe('yes');
  expect(ask('fusion', blackKyurem)).toBe('yes');
  expect(ask('fusion', duskManeNecrozma)).toBe('yes');
  expect(ask('fusion', zekrom)).toBe('no');
  expect(ask('fusion', solgaleo)).toBe('no');
  expect(ask('!fusion', PIKACHU)).toBe('yes');

  // A species the game master has no form of may fuse for all this can say.
  expect(ask('fusion', UNKNOWN)).toBe('unsure');
});

test('a species’ category is the Pokédex’s', () => {
  expect(ask('mythical & !legendary & !ultrabeast', byForm('DeoxysAttack'))).toBe('yes');
  expect(ask('legendary, mythical, ultrabeast, eggsonly', PIKACHU)).toBe('no');
  expect(ask('legendary', UNKNOWN)).toBe('unsure');

  // Toxel is a baby too: the game's `eggsonly&810-905` found all 5 held, checked in the game on 2026-12-11 (#1606).
  expect(ask('eggsonly', { ...PIKACHU, dex: 848, form: null })).toBe('yes');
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

test('the appraisal’s stars begin at 23, 30, 37 and 45 points', () => {
  // The last total under each rating and the first at it, ending on the ceiling.
  const appraised: [attack: number, defense: number, stamina: number, stars: number][] = [
    [0, 0, 0, 0],
    [7, 7, 8, 0],
    [7, 8, 8, 1],
    [9, 10, 10, 1],
    [10, 10, 10, 2],
    [12, 12, 12, 2],
    [12, 12, 13, 3],
    [15, 15, 14, 3],
    [15, 15, 15, 4],
  ];

  for (const [attack, defense, stamina, stars] of appraised) {
    const row: Row = { ...PIKACHU, iv: { attack, defense, stamina } };

    for (const star of [0, 1, 2, 3, 4]) {
      expect(ask(`${star}*`, row), `${attack}/${defense}/${stamina} at ${star}*`).toBe(star === stars ? 'yes' : 'no');
    }
  }
});

test('shadow, purified and costume are the export’s own flags', () => {
  expect(ask('shadow & !purified & !costume', CHARMANDER)).toBe('yes');
  expect(ask('purified & !shadow & costume', SYLVEON)).toBe('yes');
  expect(ask('shadow, purified, costume', PIKACHU)).toBe('no');

  // The export names some costumes by their enum alone, which leaves nothing to list and is a costume all the same.
  expect(ask('costume', { ...PIKACHU, costume: null })).toBe('yes');
});

test('over level 40 starts at 40.5, and level 40 itself is not over it', () => {
  const at = (level: number): Row => ({ ...PIKACHU, level, unboostedLevel: level });

  expect(ask('candyxl', at(40.5))).toBe('yes');
  expect(ask('candyxl', at(40))).toBe('no');
  expect(ask('candyxl', PIKACHU)).toBe('no');
});

test('over level 40 leaves out a Best Buddy at 40 boosted to 41 as the buddy, as the game does (#1586)', () => {
  const buddy: Row = { ...DRAGONITE, level: 41, unboostedLevel: 40 };

  expect(ask('candyxl', buddy)).toBe('no');
  expect(ask('level(41)', buddy)).toBe('yes');
});

test('over level 40 counts the power-ups the export keeps apart from the rest of the multiplier', () => {
  // The fixture's Dragonite is at 20 on its `cpMultiplier` alone and at 50 with `additionalCpMultiplier` added (#1351).
  expect(DRAGONITE.raw.cpMultiplier).toBeLessThan(DATA.cpm.find(([level]) => level === 40)?.[1] ?? NaN);
  expect(DRAGONITE.level).toBe(50);
  expect(ask('candyxl', DRAGONITE)).toBe('yes');
});

test('a size is the band its badge draws, and the ordinary size draws none', () => {
  expect(ask('xxs & !xs & !xl', SYLVEON)).toBe('yes');
  expect(ask('xl & !xxl & !xs', MAROWAK)).toBe('yes');
  expect(ask('xxl & !xl', VENUSAUR)).toBe('yes');
  expect(ask('xxs, xs, xl, xxl', PIKACHU)).toBe('no');
  expect(ask('!xxs & !xs & !xl & !xxl', PIKACHU)).toBe('yes');

  // A size the export cannot settle could be any of the four, or none.
  expect(ask('xs', { ...PIKACHU, size: null })).toBe('unsure');
  expect(ask('!xs', { ...PIKACHU, size: null })).toBe('unsure');
});

test('gender and tags are the export’s own', () => {
  expect(ask('female & !male & !genderunknown', MAROWAK)).toBe('yes');
  expect(ask('genderunknown & !female', byForm('UnownR'))).toBe('yes');
  expect(ask('female, genderunknown', PIKACHU)).toBe('no');
  expect(ask('male, female, genderunknown', { ...PIKACHU, gender: null })).toBe('unsure');

  // The Eternatus the export leaves without a gender is none of the three, as in-game search has it.
  const eternatus = { ...byForm('UnownR'), gender: 'none' as const };

  expect(ask('male, female, genderunknown', eternatus)).toBe('no');
  expect(ask('!male & !female & !genderunknown', eternatus)).toBe('yes');

  expect(ask('#', PIKACHU)).toBe('yes');
  expect(ask('#', CHARMANDER)).toBe('no');
});

test('a generation is the dex numbers it spans, both ends in it', () => {
  const as = (dex: number): Row => ({ ...PIKACHU, dex });

  expect(judge(all(yes('gen1'), no('gen2')), as(1))).toBe('yes');
  expect(judge(all(yes('gen1'), no('gen2')), as(151))).toBe('yes');
  expect(judge(all(no('gen1'), yes('gen2')), as(152))).toBe('yes');

  // A species the game master lacks is placed by the number the export gives it, which is all a span reads: the
  // fixture's 9999 is past every generation, and the same species numbered 152 would be in the second.
  expect(judge(any(yes('gen1'), yes('gen9')), UNKNOWN)).toBe('no');
  expect(judge(all(no('gen1'), yes('gen2')), { ...UNKNOWN, number: 152 })).toBe('yes');
});

test('a span is read open at either end and the same whichever way round its ends are written', () => {
  // Pikachu has 764 CP and 86 HP, and is dex number 25.
  expect(ask('cp700-800 & hp80-90 & 24-26', PIKACHU)).toBe('yes');
  expect(ask('cp-800 & hp-86 & 25', PIKACHU)).toBe('yes');
  expect(ask('cp-700, hp-85, 26', PIKACHU)).toBe('no');
  expect(ask('hp90-, !cp700-800', PIKACHU)).toBe('no');

  // A species the game master lacks is spanned by the number the export gives it, the fixture's 9999.
  expect(ask('25', UNKNOWN)).toBe('no');
  expect(ask('1000-', UNKNOWN)).toBe('yes');

  // A span pill's two boxes can hold the higher number first, which `tree.js` reads as the span it swaps them into.
  const backwards: Leaf = { kind: 'range', id: 'cp', from: 800, to: 700, negated: false };

  expect(judge(backwards, PIKACHU)).toBe('yes');
});

test('a Max move’s level, and how many of the three are unlocked, are read off the export’s `breadMoves`', () => {
  // This Charmander has its attack at level 2 and Max Spirit at 1, and Max Guard still locked.
  expect(ask('maxmove2 & maxspirit1', CHARMANDER)).toBe('yes');
  expect(ask('maxmove3, maxspirit2-', CHARMANDER)).toBe('no');
  expect(ask('maxguard1-', CHARMANDER)).toBe('no');
  expect(ask('!maxguard1-', CHARMANDER)).toBe('yes');

  // A locked move holds no level, so a span open below finds it no more than the `maxguard1` the page writes it as.
  expect(ask('maxguard-1', CHARMANDER)).toBe('no');
  expect(ask('maxguard1', CHARMANDER)).toBe('no');
  expect(ask('maxspirit-1', CHARMANDER)).toBe('yes');

  // So two of its three are unlocked.
  expect(ask('dynamax2', CHARMANDER)).toBe('yes');
  expect(ask('dynamax1, dynamax3', CHARMANDER)).toBe('no');

  // `dynamax{N}` is "only dynamax species", per the community phrase list, and `gigantamax{N}` only Gigantamax ones.
  const gigantamax: Row = { ...CHARMANDER, max: 'gigantamax', maxMoves: { attack: 3, guard: 1, spirit: 2 } };

  expect(ask('gigantamax3 & maxmove3 & maxguard1 & maxspirit2', gigantamax)).toBe('yes');
  expect(ask('dynamax1-', gigantamax)).toBe('no');
  expect(ask('gigantamax1-', CHARMANDER)).toBe('no');

  // Every Max Pokémon has its attack from the start, so one the export leaves out is level 1.
  const untrained: Row = { ...CHARMANDER, maxMoves: { attack: 0, guard: 0, spirit: 0 } };

  expect(ask('maxmove1 & dynamax1', untrained)).toBe('yes');

  // The export does not mark an Eternatus as able to Dynamax, but does list its Max attack, so `maxmove1-` finds it as
  // the phrase list says it does. Neither `dynamax1-` nor `gigantamax1-` does.
  const eternatus: Row = {
    ...PIKACHU,
    maxMoves: { attack: 3, guard: 0, spirit: 0 },
    raw: { ...PIKACHU.raw, breadMode: 4 },
  };

  expect(ask('maxmove3', eternatus)).toBe('yes');
  expect(ask('dynamax1-, gigantamax1-', eternatus)).toBe('no');

  // Pikachu has no Max moves, so it holds no Max level at any span.
  for (const phrase of ['maxmove1-', 'maxguard1-', 'maxspirit1-', 'dynamax1-', 'gigantamax1-']) {
    expect(ask(phrase, PIKACHU), phrase).toBe('no');
    expect(ask(`!${phrase}`, PIKACHU), phrase).toBe('yes');
  }
});

test('every Max level is yes or no, since the export lists every Max Pokémon’s moves', () => {
  // This Venusaur can Gigantamax, with its attack at 1 and Max Guard and Max Spirit still locked.
  expect(ask('maxmove1 & gigantamax1', VENUSAUR)).toBe('yes');
  expect(ask('maxmove2-, maxguard1-, maxspirit1-, gigantamax2-', VENUSAUR)).toBe('no');

  // It is Gigantamax all the same, so no count of Dynamax moves finds it.
  expect(ask('dynamax1-', VENUSAUR)).toBe('no');
});

test('Can Dynamax and Can Gigantamax are the export’s own mark, as the shortcuts for the Max level spans', () => {
  // Each answers for its own kind alone: Venusaur is Gigantamax, and Charmander is Dynamax.
  expect(ask('gigantamax & !dynamax', VENUSAUR)).toBe('yes');
  expect(ask('dynamax & !gigantamax', CHARMANDER)).toBe('yes');

  // This Pikachu is unmarked, so it can do neither, whatever its species can.
  expect(ask('dynamax, gigantamax', PIKACHU)).toBe('no');

  // The term and the span it is short for agree on every Pokémon.
  for (const row of ROWS) {
    expect(ask('dynamax', row)).toBe(ask('dynamax1-', row));
    expect(ask('gigantamax', row)).toBe(ask('gigantamax1-', row));
  }
});

test('how it was got and what it shows are the export’s own fields', () => {
  expect(ask('traded & party & #trade', MAROWAK)).toBe('yes');
  expect(ask('hatched & defender', VENUSAUR)).toBe('yes');

  // A background is a location's or an event's by its card, which the game master names the kind of.
  expect(ask('background & locationbackground & !specialbackground', MAROWAK)).toBe('yes');
  expect(ask('background & specialbackground & !locationbackground', DRAGONITE)).toBe('yes');
  expect(ask('locationbackground, specialbackground, profilebackground', PIKACHU)).toBe('no');

  // A card newer than the game master is a background of a kind not known yet.
  const newer: Row = { ...MAROWAK, background: null, profileBackground: null };

  expect(ask('background', newer)).toBe('yes');
  expect(ask('locationbackground', newer)).toBe('unsure');
  expect(ask('specialbackground', newer)).toBe('unsure');

  // The game master marks which cards the trainer profile can show too: Marowak’s card 7 is one, and Dragonite’s
  // card 108 is not. One newer than the game master is unsure.
  expect(ask('profilebackground', MAROWAK)).toBe('yes');
  expect(ask('profilebackground', DRAGONITE)).toBe('no');
  expect(ask('profilebackground', newer)).toBe('unsure');
});

test('Hyper Training is the export’s own flag, so every Pokémon is yes or no', () => {
  // The fixture's Deoxys is the one in training.
  expect(ROWS.map((row) => ask('hypertraining', row))).toEqual(
    ROWS.map((row) => (row.raw.formName === 'DeoxysAttack' ? 'yes' : 'no')),
  );
  expect(ask('!hypertraining', PIKACHU)).toBe('yes');
});

test('the origin terms read off the export’s `originDetailCase`', () => {
  // Case 1 is a wild catch, 2 hatched, 3 raid, 4 a Research reward, 5 GBL, 6 Rocket, 7 photobomb and 13 a Max
  // Battle, which no pill names. The fixture has Pikachu case 1, MarowakAlola case 3, SinisteaAHalloween202601 case
  // 4, DeoxysAttack case 5, Charmander (shadow) case 6, PikachuGofest2026CapRed case 7 and DragoniteNormal case 13.
  const PIKACHU_COSTUME = byForm('PikachuGofest2026CapRed');
  const DEOXYS = byForm('DeoxysAttack');
  const SINISTEA = byForm('SinisteaAHalloween202601');

  // Each term holds where its case matches and reads `no` where the case is one of the other placed origins.
  expect(ask('!raid & !research & !rocket & !gbl & !snapshot', PIKACHU)).toBe('yes');
  expect(ask('raid & !rocket & !gbl & !snapshot & !research', MAROWAK)).toBe('yes');
  expect(ask('research & !raid & !rocket & !gbl & !snapshot', SINISTEA)).toBe('yes');
  expect(ask('gbl & !raid & !rocket & !snapshot & !research', DEOXYS)).toBe('yes');
  expect(ask('rocket & !raid & !gbl & !snapshot & !research', CHARMANDER)).toBe('yes');
  expect(ask('snapshot & !raid & !rocket & !gbl & !research', PIKACHU_COSTUME)).toBe('yes');

  // A sub-raid term is `no` where the Pokémon is not from a raid at all, and `unsure` on a raid catch since the case
  // does not say which kind of raid.
  expect(ask('remoteraid, exraid, megaraid, primalraid', PIKACHU)).toBe('no');
  expect(ask('remoteraid, exraid, megaraid, primalraid', MAROWAK)).toBe('unsure');
  expect(ask('remoteraid, exraid, megaraid, primalraid', SINISTEA)).toBe('no');

  // A case no pill names reads `no` for every origin term, so an origin exclusion like `!raid & !research & ...` holds:
  // the tutorial starter (8), a Power Spot catch (10), an Incense (11) or Lure (12) encounter, a Max Battle (13). So
  // does a stamp rally's reward, which has no case.
  expect(ask('!raid & !research & !rocket & !gbl & !snapshot', DRAGONITE)).toBe('yes');
  expect(ask('raid, research, rocket, gbl, snapshot', DRAGONITE)).toBe('no');
  expect(ask('remoteraid, exraid, megaraid, primalraid', DRAGONITE)).toBe('no');

  for (const origin of ['tutorial', 'station', 'incense', 'disk', 'stampcollection'] as const) {
    const row: Row = { ...PIKACHU, origin };

    expect(ask('raid, research, rocket, gbl, snapshot', row)).toBe('no');
    expect(ask('remoteraid, exraid, megaraid, primalraid', row)).toBe('no');
  }

  // No origin recorded, as an export that leaves `originDetail` out is, which UnownR stands in for. The game's own
  // search finds none of these under any origin term, so every one reads `no`.
  const NO_ORIGIN: Row = { ...PIKACHU, origin: 'none' };

  for (const row of [NO_ORIGIN, byForm('UnownR')]) {
    expect(ask('raid, research, rocket, gbl, snapshot', row)).toBe('no');
    expect(ask('remoteraid, exraid, megaraid, primalraid', row)).toBe('no');
  }

  // A case past the game's enum is a kind of catch newer than this reader, which the game might count under a pill.
  const NEWER: Row = { ...PIKACHU, origin: null };
  expect(ask('raid, research, rocket, gbl, snapshot', NEWER)).toBe('unsure');
});

test('the catch date is counted in days since the catch, and in the year it fell in', () => {
  // Caught on 14 November 2023 (UTC), which is 1,113 days or so before the clock above, depending on the zone.
  expect(ask('age1000-1200 & year2023', PIKACHU)).toBe('yes');
  expect(ask('age0', PIKACHU)).toBe('no');

  // The export dates every Pokémon, so a catch with no origin recorded, as Unown's from 2019, still has a year.
  expect(ask('year2019 & !age0', byForm('UnownR'))).toBe('yes');
});

/**
 * The game's reading of a catch date, which is the same wherever the reader is: `age` counts whole 24-hour periods
 * since the catch and `year` is the year in UTC. Checked in the game on 2026-12-11 (#1606), where `age0`, `age0-7` and
 * `year2020` found 37, 213 and 917, and calendar days and years in Sydney gave 5, 196 and 916. Each moment is built
 * inside the swept body, because a date built at module scope is in whatever zone the machine is in.
 */
testEveryZone('the catch date is counted in 24-hour periods and its year in UTC, whatever the zone', () => {
  const askAt = (query: string, caught: number, now: number) =>
    judging({ rows: ROWS, data: DATA, now })(read(query).tree as Node, { ...PIKACHU, caught });
  const hours = (count: number) => count * 3_600_000;

  // An hour across midnight, the reader's or UTC's, is no day at all, and a day is 24 hours to the moment.
  for (const caught of [new Date(2026, 5, 10, 23, 30).getTime(), Date.UTC(2026, 5, 10, 23, 30)]) {
    expect(askAt('age0', caught, caught + hours(1))).toBe('yes');
    expect(askAt('age0', caught, caught + hours(24) - 1)).toBe('yes');
    expect(askAt('age1', caught, caught + hours(24))).toBe('yes');
  }

  // The last moment of 2020 in UTC is 2020 though it is 2021 in Sydney, and the first of 2021 is 2021 though it is
  // still 2020 in New York.
  expect(askAt('year2020', Date.UTC(2020, 11, 31, 23, 59, 59, 999), NOW)).toBe('yes');
  expect(askAt('year2021', Date.UTC(2021, 0, 1), NOW)).toBe('yes');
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

  // The game files Meltan and Melmetal under no region, so no region finds them: `alola` found 1,191 in the game on
  // 2026-12-11 (#1606), where keeping in the 22 Meltan and Melmetal held made it 1,213. Zeraora and Grookey, either
  // side of them, keep their regions.
  const everyRegion = 'kanto, johto, hoenn, sinnoh, unova, kalos, alola, galar, hisui, paldea';

  expect([807, 808, 809, 810].map((dex) => ask(everyRegion, as(dex)))).toEqual(['yes', 'no', 'no', 'yes']);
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

  // Kalos is not in the community list's range — Kanto through Unova — but the game drops regional forms from `kalos`
  // as well (#3846): Hisuian Avalugg is Hisui's and not Kalos'.
  expect(ask('hisui & !kalos', as(713, 'Hisuian'))).toBe('yes');
});

/** What the game found of each on 2027-01-02 (#3846), by the counts `excludedBy` gives and others like them. */
test('a region term keeps regional forms out of all that is searched for with it', () => {
  const as = (dex: number, form: string | null = null): Row => ({ ...PIKACHU, dex, form });
  const held = {
    'Vulpix': as(37),
    'Alolan Vulpix': as(37, 'Alola'),
    'Galarian Meowth': as(52, 'Galarian'),
    'Totodile': as(158),
    'Rowlet': as(722),
    'Hisuian Decidueye': as(724, 'Hisuian'),
  };

  const found = (query: string) =>
    Object.entries(held).flatMap(([name, row]) => (ask(query, row) === 'yes' ? [name] : []));

  const every = Object.keys(held);
  const without = (...names: string[]) => every.filter((name) => !names.includes(name));

  // Ruled out, a region with variants keeps its own out, whichever comes first, and not its native species.
  for (const query of ['!alola, 37', '37, !alola']) {
    expect(found(query), query).toEqual(['Vulpix', 'Galarian Meowth', 'Totodile']);
  }

  expect(found('!alola, 722-724')).toEqual(without('Alolan Vulpix'));
  expect(found('!alola, !galar')).toEqual(without('Alolan Vulpix', 'Galarian Meowth'));
  expect(found('!hisui, 724')).toEqual(without('Hisuian Decidueye'));

  // An early region keeps every one out, and none where it is ruled out.
  for (const query of ['johto, 37', '37, johto']) {
    expect(found(query), query).toEqual(['Vulpix', 'Totodile']);
  }

  expect(found('kanto, alola')).toEqual(['Vulpix', 'Rowlet']);
  expect(found('!kanto, !johto')).toEqual(every);
  expect(found('!johto, alola')).toEqual(without('Totodile'));

  // Each clause has to hold, so it is out of the search however deep the term is.
  expect(found('37, (!alola & 158)')).toEqual(['Vulpix', 'Totodile']);
  expect(found('(37, !alola) & (37, 52)')).toEqual(['Vulpix', 'Galarian Meowth']);
});

test('a region term that is not in what Copy writes keeps nothing out', () => {
  const alolan = { ...PIKACHU, dex: 37, form: 'Alola' };

  for (const [query, writes] of [
    ['37 & (37, !alola)', '37'],
    ['37 & (alola, !alola)', '37'],
    ['37 & (shiny, !alola)', '37 & shiny,!alola'],
  ] as const) {
    const verdict = writes === '37' ? 'yes' : 'no';

    expect({ query: compose({ tree: treeOf(query), optimise: false }).query, verdict: ask(query, alolan) }).toEqual({
      query: writes,
      verdict,
    });
  }
});

test('a form the game data does not know may be one that a region term keeps out', () => {
  const unknown: Row = { ...PIKACHU, form: null, unknownForm: true };

  expect(ask('25, shiny', unknown)).toBe('yes');
  expect(ask('25, !alola', unknown)).toBe('unsure');
  expect(ask('25, johto', unknown)).toBe('unsure');
  expect(ask('25, !johto', unknown)).toBe('yes');
});

test('a form the game data does not know leaves unsure each region it could put the Pokémon in or out of', () => {
  const as = (dex: number): Row => ({ ...PIKACHU, dex, form: null, unknownForm: true });
  const found = (terms: string, row: Row) => terms.split(', ').map((term) => [term, ask(term, row)]);

  // Tyranitar is Johto's in a costume and another region's in a regional form, and never Kanto's.
  expect(found('johto, !johto, paldea, !paldea, kanto, !kanto', as(248))).toEqual([
    ['johto', 'unsure'],
    ['!johto', 'unsure'],
    ['paldea', 'unsure'],
    ['!paldea', 'unsure'],
    ['kanto', 'no'],
    ['!kanto', 'yes'],
  ]);

  // Decidueye stays Alola's in a regional form.
  expect(found('alola, hisui, kalos', as(724))).toEqual([
    ['alola', 'yes'],
    ['hisui', 'unsure'],
    ['kalos', 'no'],
  ]);
});

test('types, what hurts them and what the moves hit are read off the game data', () => {
  // Marowak's Alolan form is Fire and Ghost: Water hurts the Fire and leaves the Ghost alone, Fighting cannot touch it.
  expect(ask('fire & ghost & <water & !<fighting', MAROWAK)).toBe('yes');

  // Quick Attack and Discharge, Normal and Electric, of which Electric hits Water hard and Normal hits nothing so.
  expect(ask('>water & !>rock & @electric & @normal & !@fire', PIKACHU)).toBe('yes');
});

test('a Hidden Power is any type but Normal and Fairy, the export not saying which', () => {
  const hidden = holding(PIKACHU, 'Hidden Power', 'Discharge');

  expect(ask('!@normal & !@fairy & !@1normal', hidden)).toBe('yes');
  expect(ask('@fire', hidden)).toBe('unsure');
  expect(ask('!@fire', hidden)).toBe('unsure');
  expect(ask('@1electric', hidden)).toBe('unsure');

  // Discharge settles what it can: it is Electric, and Electric hits Water hard. Rock it leaves to the Hidden Power.
  expect(ask('@electric & >water', hidden)).toBe('yes');
  expect(ask('>rock', hidden)).toBe('unsure');
});

test('Mega reads the level the export gives and the species where the Pokémon itself says nothing', () => {
  expect(ask('mega2', VENUSAUR)).toBe('yes');
  expect(ask('mega1', VENUSAUR)).toBe('no');
  expect(ask('megaevolve', CHARMANDER)).toBe('no');

  // Whether it can Mega Evolve now turns on Mega Energy, which the export does not carry.
  expect(ask('megaevolve', VENUSAUR)).toBe('unsure');

  // A species with no Mega holds no Mega level at all.
  expect(ask('mega0-', CHARMANDER)).toBe('no');
});

/**
 * What the game found in #1606's searches: `mega0-` passed over a shadow, an Alolan Raichu and an Armored Mewtwo,
 * whose forms the game master gives no Mega, and kept a purified one and a Goggles 2026 Charizard, whose form it does.
 */
test('a Mega level is held only where the form can take a Mega, and never by a shadow', () => {
  const raichu: Row = { ...PIKACHU, dex: 26, species: 'Raichu' };
  const armoured: Row = { ...PIKACHU, dex: 150, species: 'Mewtwo', costume: ['A'] };
  const goggles: Row = { ...PIKACHU, dex: 6, species: 'Charizard', form: 'Goggles 2026' };

  expect(ask('mega0-', raichu)).toBe('yes');
  expect(ask('mega0-', { ...raichu, purified: true })).toBe('yes');
  expect(ask('mega0-', goggles)).toBe('yes');

  for (const row of [{ ...raichu, form: 'Alola' }, { ...raichu, shadow: true }, armoured]) {
    expect(ask('mega0-', row)).toBe('no');
    expect(ask('megaevolve', row)).toBe('no');
  }
});

/**
 * What the game found on 2027-01-02 (#3786): 896 Pokémon under `!mega1-`, the 1,087 under `mega0-` less the 191 under
 * `mega1-`, and none under `!mega0-`. `!mega1-,!shiny` found `!shiny`'s 9,829 and the 207 shiny ones of the 896.
 */
test('a ruled-out Mega level finds only what can take a Mega, as the note under the box says', () => {
  const mewtwo: Row = { ...PIKACHU, dex: 150, species: 'Mewtwo' };
  const x: Row = { ...mewtwo, megaEvolved: [2], megaLevel: 1 };

  expect(ask('!mega1-', mewtwo)).toBe('yes');
  expect(ask('!mega1-', x)).toBe('no');
  expect(ask('!mega2', x)).toBe('yes');

  for (const row of [CHARMANDER, { ...mewtwo, shadow: true }]) {
    expect(ask('!mega1-', row)).toBe('no');
    expect(ask('!mega1-, shiny', { ...row, shiny: true })).toBe('yes');
  }

  // Each that can take a Mega holds a level, so nothing is left.
  expect(ROWS.filter((row) => ask('!mega0-', row) === 'yes')).toEqual([]);

  // A species the game data does not know may be one that can.
  expect(ask('!mega1-', UNKNOWN)).toBe('unsure');
});

/**
 * What the game found in #1606's searches: of the Mewtwo, `mega1-` found every one that has been Mega Mewtwo X or Y,
 * `mega0` every one that has not been both, and `mega4` one the export gives no level.
 */
test('a Pokémon holds a Mega level for each Mega it can take, and a span finds it by any of them', () => {
  const mewtwo: Row = { ...PIKACHU, dex: 150, species: 'Mewtwo' };
  const x: Row = { ...mewtwo, megaEvolved: [2] };
  const both: Row = { ...mewtwo, megaEvolved: [3, 2] };

  expect(ask('mega0', mewtwo)).toBe('yes');
  expect(ask('mega1-', mewtwo)).toBe('no');

  // Mega Mewtwo X taken at a level the export does not give: anything from 1 up, and Mega Mewtwo Y still at 0.
  expect(ask('mega0', x)).toBe('yes');
  expect(ask('mega1-', x)).toBe('yes');
  expect(ask('mega4', x)).toBe('unsure');
  expect(ask('mega0-4', x)).toBe('yes');

  // Taken alone, it is at the level the export gives.
  expect(ask('mega2', { ...x, megaLevel: 2 })).toBe('yes');
  expect(ask('mega3', { ...x, megaLevel: 2 })).toBe('no');

  // Both taken, no Mega is at 0, and the export does not say which of the two its one level is of.
  expect(ask('mega0', both)).toBe('no');
  expect(ask('mega1-', both)).toBe('yes');
  expect(ask('mega1', { ...both, megaLevel: 1 })).toBe('unsure');
});

test('the buddy candy distance is the game master’s for the species', () => {
  // Pikachu walks 1 km for a candy, Venusaur 3 and Dragonite 5.
  expect(ask('candykm1', PIKACHU)).toBe('yes');
  expect(ask('candykm3', PIKACHU)).toBe('no');
  expect(ask('candykm3-5', VENUSAUR)).toBe('yes');
  expect(ask('candykm-1', VENUSAUR)).toBe('no');
  expect(ask('candykm5-', DRAGONITE)).toBe('yes');
  expect(ask('candykm20', DRAGONITE)).toBe('no');

  // The community phrase list has `candykm20` as `legendary,mythical,ultrabeast`, which the game master no longer bears
  // out for the Paradox Pokémon, none of them released yet. All 20 walk 20 km, but its `pokemonClass` makes Legendary
  // only Walking Wake, Iron Leaves and Gouging Fire through Iron Crown, leaving Great Tusk and the other 13 as none.
  const greatTusk: Row = { ...PIKACHU, dex: 984, species: 'Great Tusk', form: null, costume: [] };
  const walkingWake: Row = { ...PIKACHU, dex: 1009, species: 'Walking Wake', form: null, costume: [] };

  expect(ask('candykm20', greatTusk)).toBe('yes');
  expect(ask('legendary,mythical,ultrabeast', greatTusk)).toBe('no');
  expect(ask('candykm20', walkingWake)).toBe('yes');
  expect(ask('legendary', walkingWake)).toBe('yes');

  // A species the game master does not have has no distance to read.
  expect(ask('candykm5', UNKNOWN)).toBe('unsure');
});

test('a Best Buddy is badged, and any other Pokémon is at some level short of it however far it walked (#1606)', () => {
  // Dragonite carries the Best Buddy badge, which is buddy level 5.
  expect(ask('buddy5', DRAGONITE)).toBe('yes');
  expect(ask('buddy0-4', DRAGONITE)).toBe('no');

  // Marowak has walked 4.2 km as a buddy and carries no badge, and in the game walking puts no floor under the level.
  expect(ask('buddy0', MAROWAK)).toBe('unsure');
  expect(ask('buddy1-', MAROWAK)).toBe('unsure');
  expect(ask('buddy0-4', MAROWAK)).toBe('yes');
  expect(ask('buddy5', MAROWAK)).toBe('no');

  // Pikachu never walked, and that does not hold it at level 0 either.
  expect(ask('buddy0', PIKACHU)).toBe('unsure');
  expect(ask('buddy1-', PIKACHU)).toBe('unsure');
  expect(ask('buddy5', PIKACHU)).toBe('no');
});

test('a count is how many of the species the collection holds', () => {
  expect(ask('count2-', PIKACHU)).toBe('yes');
  expect(ask('count2-', MAROWAK)).toBe('no');

  // A species the game master lacks is counted by the number the export gives it: the fixture holds one 9999.
  expect(ask('count1', UNKNOWN)).toBe('yes');
  expect(ask('count2-', UNKNOWN)).toBe('no');
});

test('a word a shortcut swallows finds what its span does, as the note under the box says', () => {
  const fighter: Row = { ...MAROWAK, nickname: 'Countess', tags: ['counters'], slots: ['Counter', null, null] };

  for (const row of [...ROWS, fighter]) {
    for (const [swallowed, span] of [
      ['counter', 'count2-'],
      ['COUNTESS', 'count2-'],
      ['@counter', 'count2-'],
      ['@count', 'count2-'],
      ['@dynamax cannon', 'dynamax1-'],
      ['gigantamaximum', 'gigantamax1-'],
    ] as const) {
      expect(ask(swallowed, row), swallowed).toBe(ask(span, row));
      expect(ask(`!${swallowed}`, row), swallowed).toBe(ask(`!${span}`, row));
    }
  }

  // A `#` is the way out for a tag, and nothing is recorded of a move behind its slot.
  expect(ask('#counter', fighter)).toBe('yes');
  expect(ask('@1counter', fighter)).toBe('yes');
  expect(ask('@1counter', MAROWAK)).toBe('no');
});

test('a species the game data does not know is unsure on a name, settled on its nickname', () => {
  expect(ask('pika', UNKNOWN)).toBe('unsure');
  expect(ask('fire', UNKNOWN)).toBe('unsure');
  expect(ask('sparky', byForm('DeoxysAttack'))).toBe('yes');
});

test('a list of names finds what each finds alone, however often one judge is asked', () => {
  const rows: Row[] = [...ROWS, { ...PIKACHU, species: 'Flabébé', dex: 669, nickname: 'ミミ', tags: ['Pet Name'] }];
  const names = ['pika', 'flabebe', 'spark', 'ミ', 'pet name', 'fire', '+eevee', '#pet', '@thunder', 'nobody'];
  const asking = judging({ rows, data: DATA, now: NOW });
  const found = (query: string) => rows.map((row) => asking(treeOf(query), row));

  const alone = rows.map((row) => {
    const verdicts = names.map((name) => judging({ rows: [row], data: DATA, now: NOW })(treeOf(name), row));

    return verdicts.includes('yes') ? 'yes' : verdicts.includes('unsure') ? 'unsure' : 'no';
  });

  expect(found(names.join())).toEqual(alone);
  expect(found(names.join())).toEqual(alone);
  expect(new Set(alone)).toEqual(new Set(['yes', 'unsure', 'no']));
});

test('a name only its signs tell from another finds the species Compact writes for it, and no other', () => {
  const of = (species: string, dex: number): Row => ({ ...PIKACHU, species, dex, nickname: null });
  const rows = [of('Nidoran♀', 29), of('Nidoran♂', 32), of('Ho-Oh', 250), of('Hoothoot', 163), PIKACHU];
  const found = (query: string) => rows.filter((row) => ask(query, row) === 'yes').map(({ dex }) => dex);

  for (const name of ['nidoran♀', 'nidoran♂', 'ho-o', 'nidoran']) {
    expect(found(name)).toEqual(dexOf(name));
  }

  expect(found('+nidoran♀')).toEqual([29]);
  expect(found('+nidoran')).toEqual([29, 32]);
  expect(found('hooh')).toEqual([250]);
  expect(found('!nidoran♀')).toEqual([32, 250, 163, 25]);

  for (const name of ['nidoran♀', '"Nidoran♀"', '“nidoran ♀”', 'doran♀', '♀']) {
    expect(found(`species(${name})`), name).toEqual([29]);
  }

  // Each is in a family of its own.
  expect(['family(nidoran♀)', 'family("Nidoran♀")'].map(found)).toEqual([[29], [29]]);
  expect(['species(nidoran)', 'species("nidoran")', 'family("nidoran")'].map(found)).toEqual(Array(3).fill([29, 32]));

  // Only a species is found without its sign.
  expect(ask('nidoran♀', { ...PIKACHU, nickname: 'Nidoran' })).toBe('no');
});

test('a nickname and a tag are compared as written but for their case, as the game compares them', () => {
  // Each search and what it found in the game on 2026-12-29 (#2575).
  const names = ['Keep', '★Keep', 'José', '★Maybe', 'My Tag'];
  const rows = names.map((name, at): Row => ({
    ...PIKACHU,
    nickname: null,
    tags: [],
    ...(at < 3 ? { nickname: name } : { tags: [name] }),
  }));
  const found = (query: string) => names.filter((_, at) => ask(query, rows[at] ?? PIKACHU) === 'yes');

  expect(found('keep')).toEqual(['Keep']);
  expect(found('★keep')).toEqual(['★Keep']);
  expect(found('!keep')).toEqual(['★Keep', 'José', '★Maybe', 'My Tag']);
  expect(found('jose')).toEqual([]);
  expect(found('#maybe')).toEqual([]);
  expect(found('#mytag')).toEqual([]);

  expect(found('JOSÉ')).toEqual(['José']);
  expect(found('#★may, #my t')).toEqual(['★Maybe', 'My Tag']);
});

test('a species is folded as the suggestions fold it, and text that folds to nothing is matched as typed', () => {
  const mime: Row = { ...PIKACHU, species: 'Mr. Mime', dex: 122, nickname: 'ミミ' };

  expect(ask('mrmime', mime)).toBe('yes');
  expect(ask('ミミ', mime)).toBe('yes');
  expect(ask('ピカ', mime)).toBe('no');
});

test('a name finds a species by a later word in its name, but not a nickname or a family', () => {
  const of = (species: string, dex: number): Row => ({ ...PIKACHU, species, dex, nickname: null });

  const rows = [
    of('Tapu Koko', 785),
    of('Ho-Oh', 250),
    of('Mr. Mime', 122),
    of('Mime Jr.', 439),
    of('Bulbasaur', 1),
    { ...PIKACHU, nickname: 'Big Koko' },
    { ...PIKACHU, nickname: 'Mr. Mime' },
  ];
  const found = (query: string) => rows.filter((row) => ask(query, row) === 'yes').map(({ dex }) => dex);

  expect(found('koko')).toEqual([785]);
  expect(found('kok')).toEqual([785]);
  expect(found('oh')).toEqual([250]);
  expect(found('jr')).toEqual([439]);
  expect(found('mime')).toEqual([122, 439]);
  expect(found('!mime')).toEqual([785, 250, 1, 25, 25]);
  expect(found('mr. mime')).toEqual([122, 25]);

  // Not from the middle of a word.
  expect(found('saur')).toEqual([]);
  expect(found('oko')).toEqual([]);
  expect(found('+koko')).toEqual([]);
});

test('a type half typed after `<` or `>` finds no species whose name starts with it', () => {
  const watchog: Row = { ...PIKACHU, species: 'Watchog', dex: 505 };
  const steelix: Row = { ...PIKACHU, species: 'Steelix', dex: 208 };

  expect(ask('wat', watchog)).toBe('yes');
  expect(ask('>wat', watchog)).toBe('no');
  expect(ask('!>wat', watchog)).toBe('yes');
  expect(ask('<ste', steelix)).toBe('no');
  expect(ask('>wat', UNKNOWN)).toBe('no');

  // The whole type is its term, which Pikachu's Electric moves answer.
  expect(ask('>water', watchog)).toBe('yes');

  // A nickname or a tag can hold the mark, so either is still found by it, and only by it.
  expect(ask('>wat', { ...watchog, nickname: '>Watt' })).toBe('yes');
  expect(ask('>wat', { ...watchog, nickname: 'Watt' })).toBe('no');
  expect(ask('>wat', { ...watchog, tags: ['>wat'] })).toBe('yes');
});

test('a move the game data does not number is unsure in its own slot and shifts no other', () => {
  // A fast move and a first charged move Niantic added since the game master was vendored, then Discharge.
  const unnamed = holding(PIKACHU, 99999, 99998, 'Discharge');

  expect(ask('@3discharge & @electric', unnamed)).toBe('yes');
  expect(ask('@2discharge', unnamed)).toBe('unsure');
  expect(ask('@quick', unnamed)).toBe('unsure');
  expect(ask('!@fire', unnamed)).toBe('unsure');

  // `>type` counts the fast move and the first charged move, both unknown here, and not Discharge.
  expect(ask('>water', unnamed)).toBe('unsure');
});

/*
 * What the game found on 2026-12-11 (#1606): 839 Pokémon under `@2water`, 6 of them holding Techno Blast (Douse) and 1
 * Weather Ball (Water), which by name alone were the first move of each name, Normal and Fire.
 */
test('a move’s type is read by its number, as moves of different types share a name', () => {
  const weatherBall = holding(PIKACHU, 'Thunder Shock', 295);
  const douse = holding(PIKACHU, 'Thunder Shock', 'Discharge', 339);
  const auraWheel = holding(PIKACHU, 'Thunder Shock', 407);

  expect(ask('@2water', weatherBall)).toBe('yes');
  expect(ask('@fire', weatherBall)).toBe('no');
  expect(ask('>fire', weatherBall)).toBe('yes');
  expect(ask('>grass', weatherBall)).toBe('no');
  expect(ask('@3water', douse)).toBe('yes');
  expect(ask('@normal', douse)).toBe('no');
  expect(ask('@2dark', auraWheel)).toBe('yes');
  expect(ask('@2electric', auraWheel)).toBe('no');
});

test('a move typed behind a slot is asked of that slot', () => {
  // Pikachu has Quick Attack and Discharge, and Marowak a Focus Blast in the second charged slot besides.
  expect(ask('@1quick', PIKACHU)).toBe('yes');
  expect(ask('@1disch', PIKACHU)).toBe('no');
  expect(ask('@2disch', PIKACHU)).toBe('yes');
  expect(ask('@3focus', MAROWAK)).toBe('yes');
  expect(ask('@3focus', PIKACHU)).toBe('no');
  expect(ask('@focus blast', MAROWAK)).toBe('yes');
  expect(ask('@focus blast', PIKACHU)).toBe('no');

  // Commas are alternatives in the one clause, any of which will do, and turning the pill round turns it.
  expect(ask('@hydro pump, @disch', PIKACHU)).toBe('yes');
  expect(ask('@hydro pump, @solar beam', PIKACHU)).toBe('no');
  expect(ask('!@1quick', PIKACHU)).toBe('no');

  // A slot holding a move the game data has no name for is unsure, and one beside it is not.
  expect(ask('@2disch', UNKNOWN)).toBe('unsure');
  expect(ask('@1disch', UNKNOWN)).toBe('no');
});

test('a name is folded once for a search of moves, costumes or nicknames, and not again for every Pokémon', () => {
  for (const query of ['@tackle', '@3body', 'costume(holiday)', 'nickname(ace)', 'form(alola)', 'species(saur)']) {
    const tree = treeOf(query);
    const every = () => ROWS.map((row) => judge(tree, row));
    const answers = every();
    const folding = vi.spyOn(String.prototype, 'normalize');

    onTestFinished(() => folding.mockRestore());
    expect(every()).toEqual(answers);
    expect(folding, query).not.toHaveBeenCalled();
    folding.mockRestore();
  }
});

test('a plus in a move’s name counts, as it is all that tells some of them apart', () => {
  const lugia = ['Aeroblast', 'Aeroblast+', 'Aeroblast++'].map((move) => holding(PIKACHU, 'Quick Attack', move));
  const asked = (text: string) => lugia.map((row) => ask(text, row));

  expect(asked('@aeroblast')).toEqual(['yes', 'yes', 'yes']);
  expect(asked('@aeroblast+')).toEqual(['no', 'yes', 'yes']);
  expect(asked('@2aeroblast++')).toEqual(['no', 'no', 'yes']);
  expect(asked('!@aeroblast+')).toEqual(['yes', 'no', 'no']);
});

/*
 * The community phrase list gives `!@3mov` and `!@3move_name_0000` for a Pokémon with a second charged move unlocked,
 * and says to "use at least 'mov' to avoid losing moonblast et al."
 */
test('a second charged slot still locked holds the move the game fills it with', () => {
  const moonblast = holding(PIKACHU, 'Quick Attack', 'Discharge', 'Moonblast');

  for (const text of ['@3mov', '@3move', '@3move_n', '@3move_name_0000']) {
    expect(ask(text, PIKACHU)).toBe('yes');
    expect(ask(`!${text}`, PIKACHU)).toBe('no');
    expect(ask(text, moonblast)).toBe('no');
    expect(ask(`!${text}`, moonblast)).toBe('yes');

    // As a name too, which is how a link can carry it.
    expect(judge(named(text), PIKACHU)).toBe('yes');
    expect(judge(named(text, true), moonblast)).toBe('yes');
  }

  // Shorter than that, it is the start of Moonblast as well, and no other slot is filled so.
  expect([PIKACHU, moonblast, MAROWAK].map((row) => ask('@3mo', row))).toEqual(['yes', 'yes', 'no']);
  expect(ask('@1mov, @2mov', holding(PIKACHU, 0, 0))).toBe('no');

  // A slot typed twice asks for a move whose name starts with the second digit, which none does.
  for (const text of ['@13move', '@23move', '@33move', '@33mov']) {
    expect(ask(text, PIKACHU)).toBe('no');
    expect(ask(`!${text}`, PIKACHU)).toBe('yes');
  }

  // A move the game data does not number may be Moonblast, but fills the slot all the same.
  const unnamed = holding(PIKACHU, 'Quick Attack', 'Discharge', 99999);

  expect(ask('@3mo', unnamed)).toBe('unsure');
  expect(ask('@3mov', unnamed)).toBe('no');
});

test('a special move is one no TM teaches the Pokémon’s form', () => {
  // Pikachu's Quick Attack and Discharge are both taught by a TM, Surf only by an Elite TM, and Grass Knot by nothing
  // any more.
  expect(ask('@special', PIKACHU)).toBe('no');
  expect(ask('!@special', PIKACHU)).toBe('yes');
  expect(ask('@special', holding(PIKACHU, 'Quick Attack', 'Surf'))).toBe('yes');
  expect(ask('@special', holding(PIKACHU, 'Quick Attack', 'Discharge', 'Grass Knot'))).toBe('yes');

  // A shadow's Frustration and a purified one's Return, as Niantic's help gives it.
  expect(ask('@special', holding(CHARMANDER, 'Ember', 'Frustration'))).toBe('yes');
  expect(ask('@special', holding(CHARMANDER, 'Ember', 'Flamethrower'))).toBe('no');

  // What a change of form hands over: Origin Forme Dialga's Roar of Time.
  const dialga: Row = { ...PIKACHU, dex: 483, species: 'Dialga', form: 'Origin', costume: [] };

  expect(ask('@special', holding(dialga, 'Dragon Breath', 'Roar of Time'))).toBe('yes');
  expect(ask('@special', holding(dialga, 'Dragon Breath', 'Draco Meteor'))).toBe('no');
});

test('a special move asked of a slot is asked of that slot alone', () => {
  const surfer = holding(PIKACHU, 'Quick Attack', 'Discharge', 'Surf');

  expect(ask('@3special', surfer)).toBe('yes');
  expect(ask('@2special', surfer)).toBe('no');
  expect(ask('@1special', surfer)).toBe('no');
  expect(judge(named('@3special'), surfer)).toBe('yes');
});

test('a special move is unsure where the move or the form is one the game data does not know', () => {
  const unnamed = holding(PIKACHU, 99999, 'Discharge', 'Surf');

  expect(ask('@special', unnamed)).toBe('yes');
  expect(ask('@1special', unnamed)).toBe('unsure');
  expect(ask('@special', holding(PIKACHU, 99999, 'Discharge'))).toBe('unsure');
  expect(ask('@special', UNKNOWN)).toBe('unsure');
});

test('an Adventure Effect is a move of the Pokémon’s that has one', () => {
  const dialga: Row = { ...PIKACHU, dex: 483, species: 'Dialga', form: 'Origin', costume: [] };

  expect(ask('adventureeffect', holding(dialga, 'Dragon Breath', 'Roar of Time'))).toBe('yes');
  expect(ask('adventureeffect', holding(dialga, 'Dragon Breath', 'Draco Meteor', 'Roar of Time'))).toBe('yes');
  expect(ask('adventureeffect', holding(dialga, 'Dragon Breath', 'Draco Meteor'))).toBe('no');
  expect(ask('adventureeffect', PIKACHU)).toBe('no');
  expect(ask('!adventureeffect', PIKACHU)).toBe('yes');

  // A move the game data has no name for could be a new one with an effect.
  expect(ask('adventureeffect', holding(PIKACHU, 'Quick Attack', 99999))).toBe('unsure');
});

/*
 * What the game found in #1338's searches: every Mewtwo that has been Mega Mewtwo X or Y, whose mega moves have an
 * Adventure Effect, whether or not it is one now, and no Mewtwo that has not.
 */
test('an Adventure Effect is also a mega move of any Mega the Pokémon has taken', () => {
  const mewtwo: Row = holding({ ...PIKACHU, dex: 150, species: 'Mewtwo', costume: [] }, 'Confusion', 'Psystrike');

  expect(ask('adventureeffect', mewtwo)).toBe('no');
  expect(ask('adventureeffect', { ...mewtwo, megaEvolved: [2] })).toBe('yes');
  expect(ask('adventureeffect', { ...mewtwo, megaEvolved: [3, 2] })).toBe('yes');
  expect(ask('!adventureeffect', { ...mewtwo, megaEvolved: [3] })).toBe('no');

  // The fixture's Venusaur has been Mega Venusaur, which has no mega move.
  expect(VENUSAUR.megaEvolved).toEqual([1]);
  expect(ask('adventureeffect', VENUSAUR)).toBe('no');

  // A Mega the game master does not know may have one.
  expect(ask('adventureeffect', { ...VENUSAUR, megaEvolved: [2] })).toBe('unsure');
});

test('a tag typed by its name is one of the Pokémon’s own, whatever its case', () => {
  expect(ask('#keepers', PIKACHU)).toBe('yes');
  expect(ask('#KEEPERS', PIKACHU)).toBe('yes');
  expect(ask('#keepers', MAROWAK)).toBe('no');
  expect(ask('#dupes, #trade', MAROWAK)).toBe('yes');
  expect(ask('#dupes, #trade', PIKACHU)).toBe('no');
});

test('a tag typed bare finds it by its whole name, where `#` completes one', () => {
  // Pikachu is tagged Keepers. The game found a tag by its name but not a letter short of it, though `#` completes one.
  expect(ask('keepers', PIKACHU)).toBe('yes');
  expect(ask('KEEPERS', PIKACHU)).toBe('yes');
  expect(ask('keep', PIKACHU)).toBe('no');
  expect(ask('#keep', PIKACHU)).toBe('yes');
  expect(ask('!keepers', PIKACHU)).toBe('no');
  expect(ask('keepers', MAROWAK)).toBe('no');
  expect(ask('dupes, trade', MAROWAK)).toBe('yes');
  expect(judge(named('keep'), PIKACHU)).toBe('no');

  // A symbol in the name is part of it, as the game left out a tag spelling the word with one after it.
  expect(ask('keepers', { ...PIKACHU, tags: ['Keepers ★'] })).toBe('no');

  // A species the game data does not know is settled by its tag as by its nickname.
  expect(ask('keepers', { ...UNKNOWN, tags: ['Keepers'] })).toBe('yes');
});

test('a term written as a word finds a tag of that name as well', () => {
  // The game found the Pokémon a term is for and the ones with a tag of its name. Pikachu, caught in the wild, is
  // neither shiny nor Fire, holds no exclusive move and has no 4 ★ appraisal.
  const tagged: Row = { ...PIKACHU, tags: ['Research', 'Shiny', 'Fire', 'Raid Boss', '4*', '@special'] };

  expect(ask('research', PIKACHU)).toBe('no');
  expect(ask('research', tagged)).toBe('yes');
  expect(ask('!research', tagged)).toBe('no');
  expect(ask('shiny & fire', tagged)).toBe('yes');
  expect(judge(named('Research'), tagged)).toBe('yes');

  // Only a word: the others the game reads by rules of their own, and a tag has to be named in full.
  expect(ask('4*, @special, raid', tagged)).toBe('no');
  expect(ask('research', { ...PIKACHU, tags: ['Research ★'] })).toBe('no');
});

test('the Remote Trade tag is the tag the game names that, and a tag of the reader’s own called Trade is not it', () => {
  const offered: Row = { ...PIKACHU, tags: ['Keepers', 'Remote Trade'] };

  expect(ask('#remote trade', offered)).toBe('yes');
  expect(ask('remote trade', offered)).toBe('yes');
  expect(ask('!#remote trade', offered)).toBe('no');
  expect(ask('#remote trade', PIKACHU)).toBe('no');
  expect(ask('#remote trade', MAROWAK)).toBe('no');
  expect(ask('#trade', MAROWAK)).toBe('yes');

  // A name pill holding either spelling, as a link can carry one, is the term as well.
  expect(judge(named('remote trade'), offered)).toBe('yes');
  expect(judge(named('#remote trade'), PIKACHU)).toBe('no');
});

test('the Remote Trade tag the export marks is a tag to `#` and to `#remote` as well as to the term', () => {
  // The fixture's Flabébé is the one the export marks `markedRemoteTradable`, and Pikachu and Marowak carry tags of the
  // reader's own.
  const found = (query: string) => ROWS.filter((row) => ask(query, row) === 'yes').map((row) => row.raw.formName);

  expect(found('#')).toEqual(['PikachuNormal', 'MarowakAlola', 'FlabebeBlue']);
  expect(found('#remote trade')).toEqual(['FlabebeBlue']);
  expect(found('#remote')).toEqual(['FlabebeBlue']);
  expect(found('!#')).not.toContain('FlabebeBlue');
});

test('a name pill whose text is a catalogue term reads as that term', () => {
  // `IDS_BY_TERM`'s doc comment has it: a name pill holding `dark` is the Dark type, and a link can carry `@fire`,
  // `@special`, `@weather` and `@3move` as name pills too. The grid reads each the way a typed query of it does —
  // otherwise the grid disagrees with itself.
  expect(judge(named('electric'), PIKACHU)).toBe('yes');
  expect(judge(named('dark'), PIKACHU)).toBe('no');
  expect(judge(named('@electric'), PIKACHU)).toBe('yes');
  expect(judge(named('@fire'), PIKACHU)).toBe('no');
  expect(judge(named('@special'), PIKACHU)).toBe('no');
  expect(judge(named('@weather'), PIKACHU)).toBe('unsure');
  expect(judge(named('@special', true), PIKACHU)).toBe('yes');
  expect(judge(named('@weather', true), PIKACHU)).toBe('unsure');

  // And by a second spelling the game takes: Pikachu here is a favourite, and no Ultra Beast.
  expect(judge(named('favourite'), PIKACHU)).toBe('yes');
  expect(judge(named('ultra beasts'), PIKACHU)).toBe('no');

  // The slot wins over the move name where the rest is a type, as the move slots' help says: Pikachu's second
  // charged move is Discharge, Electric. The fast move is Quick Attack, Normal, which is not Electric.
  expect(judge(named('@2electric'), PIKACHU)).toBe('yes');
  expect(judge(named('@1electric'), PIKACHU)).toBe('no');

  // Slot 4 is the mega move, which a Pikachu never Mega Evolved does not have.
  expect(judge(named('@4crunch'), PIKACHU)).toBe('no');

  // Where the rest is not a type, the name match in the slot still applies.
  expect(judge(named('@1quick'), PIKACHU)).toBe('yes');
  expect(judge(named('@3move'), PIKACHU)).toBe('yes');
});

// The CPs are those of #1593, where the game listed a Mewtwo of CP 4724 at 7441 while it was a Mega Mewtwo Y.
test('a CP is the Mega’s while the Mega Evolution lasts, and the Pokémon’s own once it ends', () => {
  const mewtwo: Row = { ...PIKACHU, dex: 150, species: 'Mewtwo', cp: 4724 };
  const on: Row = { ...mewtwo, tempEvolution: { kind: 3, until: NOW + 1, cp: 7441 } };
  const over: Row = { ...mewtwo, tempEvolution: { kind: 3, until: NOW, cp: 7441 } };

  expect(ask('cp4724', on)).toBe('no');
  expect(ask('cp7441', on)).toBe('yes');
  expect(ask('!cp5000-', on)).toBe('no');

  expect(ask('cp4724', over)).toBe('yes');
  expect(ask('cp7441', over)).toBe('no');

  // An export that leaves the Mega's CP out leaves the search to the game.
  expect(ask('cp4724', { ...mewtwo, tempEvolution: { kind: 3, until: NOW + 1, cp: null } })).toBe('unsure');
});

/*
 * Each answer here is what the game found in the searches #1483 records: two Mewtwo last Mega Evolved into Mega Mewtwo
 * Y, then one of them Mega Evolved again.
 */
test('the fourth slot holds the mega move while the Mega Evolution lasts', () => {
  const hour = 3_600_000;
  const megaY: Row = {
    ...PIKACHU,
    dex: 150,
    species: 'Mewtwo',
    tempEvolution: { kind: 3, until: NOW + hour, cp: 3000 },
  };
  const ended: Row = { ...megaY, tempEvolution: { kind: 3, until: NOW - hour, cp: 3000 } };

  // Mega Mewtwo Y's is Future Sight+, which the game completes as it does any move's name; Mega Mewtwo X's is not it.
  expect(ask('@4future', megaY)).toBe('yes');
  expect(ask('@4future sight+', megaY)).toBe('yes');
  expect(ask('@4dynamic', megaY)).toBe('no');
  expect(ask('!@4future', megaY)).toBe('no');
  expect(ask('@4dynamic', { ...megaY, tempEvolution: { kind: 2, until: NOW + hour, cp: 3000 } })).toBe('yes');

  // A bare `@` asks it too, as `@future&mewtwo` finds it beside those taught Future Sight; slot 3 keeps to its own.
  expect(ask('@future', megaY)).toBe('yes');
  expect(ask('@future sight+', megaY)).toBe('yes');
  expect(ask('@future sight++', megaY)).toBe('no');
  expect(ask('@4future sight++', megaY)).toBe('no');
  expect(ask('@3future', megaY)).toBe('no');

  // But not by its type, which a Mega Clefable showed: `@fairy&clefable` passed over it and its Moonblast+ (#1588).
  expect(ask('@psychic', megaY)).toBe('no');

  // Its Mega Evolution over, the export still names it, and the slot is empty again.
  expect(ask('@4future', ended)).toBe('no');
  expect(ask('@4future', { ...megaY, tempEvolution: { kind: 3, until: NOW, cp: 3000 } })).toBe('no');
  expect(ask('@future', ended)).toBe('no');

  // The fixture's Venusaur was a Mega Venusaur until June, and one still Mega Evolved has no mega move to find.
  expect(ask('@4frenzy', VENUSAUR)).toBe('no');
  expect(ask('@4frenzy', { ...VENUSAUR, tempEvolution: { kind: 1, until: NOW + hour, cp: 3000 } })).toBe('no');

  // A Mega the game master does not know may hold one, and so may a species it does not know.
  expect(ask('@4future', { ...VENUSAUR, tempEvolution: { kind: 2, until: NOW + hour, cp: 3000 } })).toBe('unsure');
  expect(ask('@4future', { ...UNKNOWN, tempEvolution: { kind: 1, until: NOW + hour, cp: 3000 } })).toBe('unsure');
  expect(ask('@zzz', { ...UNKNOWN, tempEvolution: { kind: 1, until: NOW + hour, cp: 3000 } })).toBe('unsure');

  // A type, `special` or `weather` is no more than a move's name in slot 4, which Future Sight+ does not start with.
  expect(ask('@4psychic', megaY)).toBe('no');
  expect(ask('@4special', megaY)).toBe('no');
  expect(ask('@4weather', megaY)).toBe('no');

  // Digits behind it are a dex number, a species the game master lacks having the export's own, as a dex search reads.
  expect(ask('@4150', megaY)).toBe('yes');
  expect(ask('@44', UNKNOWN)).toBe('no');
  expect(ask('@4150', { ...UNKNOWN, number: 150 })).toBe('yes');
});

/*
 * Each answer here is what the game found in the searches #1588 records, among 13,496 Pokémon and 164 Charmander. Each
 * alone left the count at the whole box, and each beside `4` at the 164 Charmander.
 */
test('a slot with nothing after it is left out of the search, and digits after one are a dex number', () => {
  const [fast, charged] = PIKACHU.slots;
  const one: Row = { ...PIKACHU, slots: [fast, charged, null] };
  const two: Row = { ...PIKACHU, slots: [fast, charged, 'Thunderbolt'] };

  // Alone it finds every Pokémon, negated or not: `@3` and `!@3` each find one with a second charged move and one
  // without.
  for (const query of ['@', '@1', '@3', '@4', '@5', '!@3', '!@4']) {
    expect(ask(query, one)).toBe('yes');
    expect(ask(query, two)).toBe('yes');
  }

  // Beside another pill, it is no answer either way.
  for (const query of ['4,@', '4,@1', '4,@3', '4,@4', '4&!@3', '@3,@4&4']) {
    expect(ask(query, CHARMANDER)).toBe('yes');
    expect(ask(query, two)).toBe('no');
  }

  // A slot digit is passed over before a number, even one naming no slot.
  for (const query of ['@14', '@34', '@44', '@54']) {
    expect(ask(query, CHARMANDER)).toBe('yes');
    expect(ask(query, PIKACHU)).toBe('no');
  }

  expect(ask('!@14', CHARMANDER)).toBe('no');
  expect(ask('!@14', PIKACHU)).toBe('yes');
});

test('a `#` name pill completes the tag’s name as the game does', () => {
  // The community phrase list's `#{tag}` row has the game completing a tag name, so `#keep` finds a tag called
  // `keepers`.
  expect(judge(named('#keep'), PIKACHU)).toBe('yes');
  expect(judge(named('#keepers'), PIKACHU)).toBe('yes');
  expect(judge(named('#other'), PIKACHU)).toBe('no');
});

/** A built-in filter by its id, as the tree the page loads when it is picked. */
function builtInOf(id: string): Node {
  const builtIn = BUILT_IN_FILTERS.find((one) => one.id === id);

  if (!builtIn) {
    throw new Error(`\`terms.js\` carries no ${id} built-in filter`);
  }

  return layoutOf(builtInTree(builtIn));
}

/** A tree as the query the page writes for it. */
const written = (tree: Node) => compose({ tree, optimise: false }).query;

/** The path to every pill and group in a tree, below the root. */
function* pathsIn(node: Node, at: Path = []): Generator<Path> {
  if (!isGroup(node)) {
    return;
  }

  for (const [index, part] of node.parts.entries()) {
    yield [...at, index];
    yield* pathsIn(part, [...at, index]);
  }
}

/**
 * Judges a built-in filter against each of these Pokémon, then takes each pill and group out of its query in turn: at
 * least one of the Pokémon must then get another verdict, so a clause the built-in filter loses fails here.
 */
function judgesBuiltIn(id: string, cases: readonly (readonly [label: string, row: Row, verdict: Verdict])[]) {
  const tree = builtInOf(id);
  const faults: string[] = [];

  for (const [label, row, verdict] of cases) {
    const got = judge(tree, row);

    if (got !== verdict) {
      faults.push(`${label}: ${got}, not ${verdict}`);
    }
  }

  for (const path of pathsIn(tree)) {
    const without = update(tree, path, () => null);

    if (cases.every(([, row, verdict]) => judge(without, row) === verdict)) {
      faults.push(`nothing here tells ${written(tree)} from ${written(without)}`);
    }
  }

  expect(faults).toEqual([]);
}

test('the Legacy moves built-in filter finds a species holding its own legacy move and no other pairing', () => {
  const tree = builtInOf('legacymoves');
  const NAMES = new Map(Object.entries(POKEMON).map(([constant, species]) => [Number(species), nameOf(constant)]));

  // The species alone in a slot with the move: `@1` is the fast move and anything else a charged one.
  const holdingOnly = (dex: number, term: string): Row => {
    const [, slot, name] = /^@([123]?)(.+)$/.exec(term) ?? [];
    const move = Object.values(DATA.moveNumbers).find((one) => one.toLowerCase() === name);

    if (move === undefined) {
      throw new Error(`the game data has no ${name ?? term}`);
    }

    // Named as the game names it and nothing else, the built-in filter finding a species by its name.
    return {
      ...PIKACHU,
      dex,
      species: NAMES.get(dex) ?? `#${dex}`,
      nickname: null,
      tags: [],
      form: null,
      costume: [],
      slots: slot === '1' ? [move, null, null] : [null, move, null],
    };
  };

  const faults: string[] = [];

  // The listed species, then some the list leaves out: both ends of the dex, and those inside a merged run's span.
  const dexes = new Set([...LEGACY_MOVES.map(([{ dex }]) => dex), 1, 87, 99, 109, 111, 484, 905]);

  for (const dex of dexes) {
    for (const entry of LEGACY_MOVES) {
      const [, term] = entry;
      const expected = LEGACY_MOVES.some(([{ dex: own }, move]) => own === dex && move === term) ? 'yes' : 'no';
      const got = judge(tree, holdingOnly(dex, term));

      if (got !== expected) {
        faults.push(`#${dex} holding ${term}: ${got}, not ${expected}`);
      }
    }
  }

  expect(faults).toEqual([]);
});

test('the Nundo built-in filter finds a Pokémon with every IV at 0, and not one with any IV at 1', () => {
  const at = (attack: number, defense: number, stamina: number): Row => ({
    ...PIKACHU,
    iv: { attack, defense, stamina },
  });

  judgesBuiltIn('nundo', [
    ['0/0/0', at(0, 0, 0), 'yes'],
    ['1/0/0', at(1, 0, 0), 'no'],
    ['0/1/0', at(0, 1, 0), 'no'],
    ['0/0/1', at(0, 0, 1), 'no'],
  ]);
});

test('the Special moves built-in filter finds a special move, and not Frustration or Return alone or a Smeargle', () => {
  // The game master gives Smeargle no moves at all, so whatever it has sketched is special.
  const smeargle: Row = { ...PIKACHU, dex: 235, species: 'Smeargle', form: null, costume: [], types: ['Normal'] };
  const purified: Row = { ...CHARMANDER, shadow: false, purified: true };
  const tyranitar: Row = { ...purified, dex: 248, species: 'Tyranitar', form: null, types: ['Rock', 'Dark'] };
  const metagross: Row = { ...purified, dex: 376, species: 'Metagross', form: null, types: ['Steel', 'Psychic'] };
  const mewtwo: Row = { ...CHARMANDER, dex: 150, species: 'Mewtwo', form: null, types: ['Psychic'] };

  judgesBuiltIn('specialmoves', [
    ['a Pikachu with Surf', holding(PIKACHU, 'Quick Attack', 'Surf'), 'yes'],
    ['a Pikachu with moves a TM teaches', PIKACHU, 'no'],
    ['a Shadow with Frustration', holding(CHARMANDER, 'Ember', 'Frustration'), 'no'],
    ['a purified Pokémon with Return', holding(purified, 'Ember', 'Return'), 'no'],
    ['one with a move a TM teaches after Return', holding(purified, 'Ember', 'Return', 'Flamethrower'), 'no'],
    ['one with a move a TM teaches before Return', holding(purified, 'Ember', 'Flamethrower', 'Return'), 'no'],
    ['one with one after Frustration', holding(CHARMANDER, 'Ember', 'Frustration', 'Flamethrower'), 'no'],
    ['one with one before Frustration', holding(CHARMANDER, 'Ember', 'Flamethrower', 'Frustration'), 'no'],
    ['a purified Tyranitar with Smack Down and Return', holding(tyranitar, 'Smack Down', 'Return'), 'yes'],
    [
      'a purified Metagross with Return and Meteor Mash',
      holding(metagross, 'Zen Headbutt', 'Return', 'Meteor Mash'),
      'yes',
    ],
    ['a Shadow Mewtwo with Psystrike and Frustration', holding(mewtwo, 'Confusion', 'Psystrike', 'Frustration'), 'yes'],
    ['a Smeargle', holding(smeargle, 'Fire Fang', 'Flamethrower'), 'no'],
  ]);
});

test('the Apex built-in filter finds a Shadow or purified Lugia or Ho-Oh from Research, and nothing short of that', () => {
  const caught = (
    dex: number,
    species: string,
    kind: 'shadow' | 'purified' | null,
    origin: Row['origin'] = 'quest',
  ): Row => ({
    ...PIKACHU,
    dex,
    species,
    form: null,
    costume: [],
    shadow: kind === 'shadow',
    purified: kind === 'purified',
    origin,
  });

  judgesBuiltIn('apex', [
    ['a Shadow Lugia from Research', caught(249, 'Lugia', 'shadow'), 'yes'],
    ['a purified Lugia from Research', caught(249, 'Lugia', 'purified'), 'yes'],
    ['a Shadow Ho-Oh from Research', caught(250, 'Ho-Oh', 'shadow'), 'yes'],
    ['a purified Ho-Oh from Research', caught(250, 'Ho-Oh', 'purified'), 'yes'],
    ['a Lugia from Research', caught(249, 'Lugia', null), 'no'],
    ['a Ho-Oh from Research', caught(250, 'Ho-Oh', null), 'no'],
    ['a Shadow Lugia from a raid', caught(249, 'Lugia', 'shadow', 'raid'), 'no'],
    ['a purified Ho-Oh from a raid', caught(250, 'Ho-Oh', 'purified', 'raid'), 'no'],
    ['a Shadow Tyranitar from Research', caught(248, 'Tyranitar', 'shadow'), 'no'],
    ['a Shadow Celebi from Research', caught(251, 'Celebi', 'shadow'), 'no'],
  ]);
});

test('the Tradeable built-in filter rules out a Shadow, a traded Pokémon and the species the game never trades', () => {
  const as = (dex: number, species: string): Row => ({ ...PIKACHU, dex, species, form: null, costume: [] });

  judgesBuiltIn('tradeable', [
    ['a Pikachu', PIKACHU, 'yes'],
    ['Meltan', as(808, 'Meltan'), 'yes'],
    ['Melmetal', as(809, 'Melmetal'), 'yes'],
    ['a Shadow', { ...PIKACHU, shadow: true }, 'no'],
    ['a traded Pikachu', { ...PIKACHU, tradedAt: 1650000000000 }, 'no'],

    // Every Lucky came by a trade, which the export marks it with as well.
    ['a Lucky', { ...PIKACHU, lucky: true, tradedAt: 1650000000000 }, 'no'],
    ['Mew', as(151, 'Mew'), 'no'],
    ['Zygarde', as(718, 'Zygarde'), 'no'],
    ['Eternatus', as(890, 'Eternatus'), 'no'],
  ]);
});
