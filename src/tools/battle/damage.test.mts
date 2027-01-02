/**
 * The damage model against the tests' game master, on the pairing that asked for it: a CP 2495 Charizard of ours
 * against a CP 1826 Magmar in Ultra League.
 */

import { expect, test } from 'vitest';
import { cpOf, type Form } from '../../core/game-master.mts';
import {
  afterThrow,
  buildsOf,
  chargePriority,
  finisher,
  hit,
  NO_STAGES,
  rankOne,
  wouldFaint,
  wouldShield,
  type Cycle,
  type Priority,
  type Shielding,
  type Side,
  type Stages,
} from './damage.mts';
import { DATA } from '../../testing/game-master.mts';
import { metaOf } from './test-helpers.mts';

const ULTRA = 2500;
const CHARIZARD = { species: 'Charizard', cp: 2495 };
const MAGMAR = { species: 'Magmar', cp: 1826 };

function formOf(species: string): Form {
  const form = DATA.forms.find((f) => f.species === species && !f.costume);

  if (!form) {
    throw new Error(`no ${species}`);
  }

  return form;
}

test('a Great League Azumarill at its rank-1 CP is the published rank-1 build', () => {
  // DittoBase's Azumarill PvP page (dittobase.com/pokemon-go/pokedex/azumarill/pvp) gives Great League rank 1 as
  // 0/15/15 at level 45.5, CP 1499: attack 91.59, defense 136.57, HP 196, stat product 2,451,821.
  const build = rankOne(DATA, formOf('Azumarill'), 1499);

  expect(build).toMatchObject({ iv: { attack: 0, defense: 15, stamina: 15 }, level: 45.5, hp: 196 });
  expect(build?.attack).toBeCloseTo(91.59, 2);
  expect(build?.defense).toBeCloseTo(136.57, 2);
  expect(Math.round((build?.attack ?? 0) * (build?.defense ?? 0) * (build?.hp ?? 0))).toBe(2451821);
});

test('a CP read is matched exactly where some spread shows it, rank 1 among those', () => {
  const azumarill = formOf('Azumarill');
  const build = rankOne(DATA, azumarill, 1500);

  expect(build?.iv, 'rank 1 shows 1499, so a 1500 is something weaker').not.toEqual({
    attack: 0,
    defense: 15,
    stamina: 15,
  });
  expect(build && cpOf(azumarill, build.iv, DATA.cpm.find(([level]) => level === build.level)?.[1] ?? 0)).toBe(1500);
  expect(rankOne(DATA, azumarill, 9), 'below the floor of 10').toBe(null);
});

test('every form of a species is built, none where the read cannot be one', () => {
  expect(buildsOf(DATA, CHARIZARD, ULTRA).map(({ form }) => form.form)).toEqual(['Copy 2019', 'Goggles 2026', null]);
  expect(buildsOf(DATA, { species: 'Charizard', cp: 2501 }, ULTRA), 'over the cap is a misread').toEqual([]);
  expect(buildsOf(DATA, { species: 'Charizard', cp: 2501 }, null), 'Master League has none').toHaveLength(3);
  expect(buildsOf(DATA, { species: 'Charizard', cp: null }, ULTRA)).toEqual([]);
  expect(buildsOf(DATA, { species: null, cp: 2495 }, ULTRA)).toEqual([]);
  expect(
    buildsOf(DATA, { species: 'Moltres', cp: 2500, types: ['Dark', 'Flying'] }, ULTRA).map(({ form }) => form.form),
    'the form its type icons show',
  ).toEqual(['Galarian']);
});

/**
 * Both sides' Mega Mewtwo Y in a GO Battle League run on a Pixel 8 Pro showed CP 7267, a level 50 hundo of the Mega's
 * own stats. Built as Mewtwo, it was a level 51 hundo at an attack of 266.
 */
test('a Mega is built from its own stats, and apart from its base form', () => {
  const [mega, ...more] = buildsOf(DATA, { species: 'Mega Mewtwo Y', cp: 7267 }, null);

  expect(more).toEqual([]);
  expect(mega?.build).toMatchObject({ iv: { attack: 15, defense: 15, stamina: 15 }, level: 50, hp: 204 });
  expect(mega?.build.attack).toBeCloseTo(359.65, 2);
  expect(mega?.build.defense).toBeCloseTo(199.99, 2);
  expect(buildsOf(DATA, { species: 'Mewtwo', cp: 7267 }, null).map(({ form }) => form.species)).toEqual(['Mewtwo']);
});

/**
 * A Mega always holds its mega move beside its other two, so two seen are all it has but that. Against Dragonite, Mega
 * Mewtwo Y's Future Sight+ is the hardest of the three, and its Ice Beam, which it does not hold, is left out.
 */
test("a Mega's mega move is allowed for beside the two of its others seen", () => {
  const dragonite = { species: 'Dragonite', cp: 4000 };
  const mega = { species: 'Mega Mewtwo Y', cp: 7267 };
  const seen = new Set(['Psystrike', 'Shadow Ball']);

  expect(wouldFaint(DATA, dragonite, mega, 1, null, { seen }).hardest).toBe('Future Sight+');
  expect(wouldFaint(DATA, dragonite, { species: 'Mewtwo', cp: 4000 }, 1, null, { seen }).hardest).toBe('Psystrike');
});

test('Magmar’s Fire Blast takes 71 of a CP 2495 Charizard’s 149 HP', () => {
  const [charizard] = buildsOf(DATA, CHARIZARD, ULTRA);
  const [magmar] = buildsOf(DATA, MAGMAR, ULTRA);
  const fireBlast = DATA.combat['Fire Blast'];

  // Magmar 1/15/15 at level 28.5 has attack 147.626; Charizard 0/15/9 at 35.5 defense 143.723 and 149 HP. Fire Blast
  // is 140 power with STAB, and Fire into Fire and Flying is 0.625 × 1:
  // floor(0.5 × 140 × 147.626 / 143.723 × 1.2 × 0.625 × 1.3) + 1 = floor(70.10) + 1 = 71.
  expect(magmar?.build).toMatchObject({ iv: { attack: 1, defense: 15, stamina: 15 }, level: 28.5 });
  expect(charizard?.build).toMatchObject({ iv: { attack: 0, defense: 15, stamina: 9 }, level: 35.5, hp: 149 });
  expect(magmar && charizard && fireBlast && hit(DATA, fireBlast, magmar, charizard)).toBe(71);
});

test.each<[number, boolean, string]>([
  [0.3, true, 'Fire Blast’s 71 is more than the 45 left'],
  [0.5, true, '71 is past nine tenths of the 74 left'],
  [0.6, false, 'nor 71 of 89'],
  [0.9, false, 'still less of 134'],
])('a CP 2495 Charizard at %s HP would faint to a CP 1826 Magmar: %s, %s', (hp, faints) => {
  expect(wouldFaint(DATA, CHARIZARD, MAGMAR, hp, ULTRA).faints).toBe(faints);
});

test('Frustration and Return are left out, which only a shadow or a purified Magmar has', () => {
  // Return, 130 power and neutral on Charizard without STAB, would take floor(0.5 × 130 × 147.626 / 143.723 × 1.3) + 1
  // = 87, past nine tenths of the 89 HP left at 0.6.
  expect(wouldFaint(DATA, CHARIZARD, MAGMAR, 0.6, ULTRA).faints).toBe(false);
});

test('in a league PvPoke ranks, only the charged moves the opponent’s players run are allowed for', () => {
  expect(
    wouldFaint(DATA, CHARIZARD, MAGMAR, 0.5, ULTRA, { meta: metaOf('Magmar', ['Fire Punch']) }).faints,
    'not Fire Blast',
  ).toBe(false);
  expect(
    wouldFaint(DATA, CHARIZARD, MAGMAR, 0.2, ULTRA, { meta: metaOf('Magmar', ['Fire Punch']) }).faints,
    'Fire Punch',
  ).toBe(true);
  expect(
    wouldFaint(DATA, CHARIZARD, MAGMAR, 0.6, ULTRA, { meta: metaOf('Magmar', ['Return']) }).faints,
    'Return, run',
  ).toBe(true);
  expect(
    wouldFaint(DATA, CHARIZARD, MAGMAR, 0.5, ULTRA, { meta: metaOf('Charizard', []) }).faints,
    'Magmar unranked',
  ).toBe(true);
  expect(
    wouldFaint(DATA, CHARIZARD, MAGMAR, 0.5, ULTRA, {
      meta: metaOf('Magmar', ['Fire Punch']),
      seen: new Set(['Fire Blast']),
    }).faints,
    'Fire Blast seen, however few run it',
  ).toBe(true);
});

/** White and Black Kyurem have the same types, and only the one Fusion Flare and the other Fusion Bolt. */
test.each([
  [[], true, 'Fusion Bolt'],
  [['Blizzard'], true, 'Fusion Bolt'],
  [['Fusion Flare'], false, 'Dragon Pulse'],
])('with %j named, the hardest move a Kyurem can afford into Kyogre would faint it: %s', (named, faints, hardest) => {
  const kyogre = { species: 'Kyogre', cp: 4107 };
  const kyurem = { species: 'Kyurem', cp: 4500, types: ['Dragon', 'Ice'] };

  expect(wouldFaint(DATA, kyogre, kyurem, 0.6, null, { seen: new Set(named), affordable: 60 })).toMatchObject({
    faints,
    hardest,
  });
});

test('only the charged moves the opponent can afford are allowed for, where its energy is counted', () => {
  // At 50%, Fire Blast's 71 of the 74 left faints; Flamethrower, Scorching Sands and Fire Punch do not.
  expect(wouldFaint(DATA, CHARIZARD, MAGMAR, 0.5, ULTRA, { affordable: 60 }).faints, 'short of Fire Blast’s 80').toBe(
    false,
  );
  expect(wouldFaint(DATA, CHARIZARD, MAGMAR, 0.5, ULTRA, { affordable: 80 }).faints).toBe(true);
  expect(
    wouldFaint(DATA, CHARIZARD, MAGMAR, 0.5, ULTRA, { affordable: 10 }).faints,
    'too little for anything: the count is short',
  ).toBe(true);

  // Both of its moves seen, Fire Blast among them, and 60 energy: only Fire Punch is left to fear.
  const both = new Set(['Fire Blast', 'Fire Punch']);

  expect(
    wouldFaint(DATA, CHARIZARD, MAGMAR, 0.5, ULTRA, { seen: both, affordable: 60 }).faints,
    'the moves seen, then what it can afford',
  ).toBe(false);
  expect(wouldFaint(DATA, CHARIZARD, MAGMAR, 0.5, ULTRA, { seen: both, affordable: 80 }).faints).toBe(true);
  expect(
    wouldFaint(DATA, CHARIZARD, MAGMAR, 0.5, ULTRA, { affordable: 60 }).why,
    'says the energy narrowed it',
  ).toMatch(/^Flamethrower would take ~\d+%, with 50% left, the hardest 60 energy affords$/);
});

test('the hardest move is named as afforded only where the counted energy affords it', () => {
  expect(wouldFaint(DATA, CHARIZARD, MAGMAR, 0.5, ULTRA, { affordable: 80 })).toMatchObject({
    faints: true,
    afforded: 'Fire Blast',
  });
  expect(
    wouldFaint(DATA, CHARIZARD, MAGMAR, 0.5, ULTRA, { affordable: 60 }),
    'Flamethrower, short of faint',
  ).toMatchObject({ faints: false, afforded: 'Flamethrower' });
  expect(wouldFaint(DATA, CHARIZARD, MAGMAR, 0.5, ULTRA).afforded, 'no energy counted').toBe(undefined);
  expect(
    wouldFaint(DATA, CHARIZARD, MAGMAR, 0.5, ULTRA, { affordable: 10 }).afforded,
    'too little for anything, every move feared',
  ).toBe(undefined);
  expect(wouldFaint(DATA, CHARIZARD, MAGMAR, null, ULTRA, { affordable: 80 }).afforded, 'our HP unread').toBe(
    undefined,
  );
});

test('anything unknown counts as fainting', () => {
  expect(wouldFaint(DATA, { species: null, cp: 2495 }, MAGMAR, 0.9, ULTRA).faints, 'our species').toBe(true);
  expect(wouldFaint(DATA, CHARIZARD, { species: null, cp: 1826 }, 0.9, ULTRA).faints, 'theirs').toBe(true);
  expect(wouldFaint(DATA, { species: 'Charizard', cp: null }, MAGMAR, 0.9, ULTRA).faints, 'our CP').toBe(true);
  expect(wouldFaint(DATA, CHARIZARD, { species: 'Magmar', cp: null }, 0.9, null).faints, 'theirs, no cap').toBe(true);
  expect(wouldFaint(DATA, CHARIZARD, { species: 'Magmar', cp: 2826 }, 0.9, ULTRA).faints, 'over the cap').toBe(true);
  expect(wouldFaint(DATA, CHARIZARD, MAGMAR, null, ULTRA).faints, 'the HP left').toBe(true);
  expect(wouldFaint(DATA, CHARIZARD, { species: 'Not A Pokémon', cp: 1826 }, 0.9, ULTRA).faints).toBe(true);
});

/** Which a doomed Pokémon of ours, staying in rather than switch, is told by: a faint guessed is no sign of one. */
test('names the hardest move only where its hit was calculated', () => {
  expect(wouldFaint(DATA, CHARIZARD, MAGMAR, 0.5, ULTRA).hardest).toBe('Fire Blast');
  expect(wouldFaint(DATA, CHARIZARD, MAGMAR, null, ULTRA).hardest, 'the HP left').toBe(undefined);
  expect(wouldFaint(DATA, CHARIZARD, { species: null, cp: 1826 }, 0.9, ULTRA).hardest, 'their species').toBe(undefined);
  expect(wouldFaint(DATA, { species: 'Charizard', cp: null }, MAGMAR, 0.9, ULTRA).hardest, 'our CP').toBe(undefined);
});

test('their CP unread is taken as the cap, and says so', () => {
  const unread = { species: 'Magmar', cp: null };
  const atCap = wouldFaint(DATA, CHARIZARD, { species: 'Magmar', cp: ULTRA }, 0.9, ULTRA);

  expect(wouldFaint(DATA, CHARIZARD, unread, 0.9, ULTRA)).toEqual({
    ...atCap,
    why: `${atCap.why} (their CP unread, taken as the 2500 cap)`,
  });
  expect(atCap.faints, 'a hit it survives').toBe(false);
  expect(wouldFaint(DATA, { species: 'Charizard', cp: null }, MAGMAR, 0.9, ULTRA).why, 'ours is not').toBe(
    'our CP unread',
  );
});

test('says which hit it judged by, and how much of us it takes against what is left', () => {
  expect(wouldFaint(DATA, CHARIZARD, MAGMAR, 0.5, ULTRA)).toEqual({
    faints: true,
    why: 'Fire Blast would take ~48%, with 50% left',
    hardest: 'Fire Blast',
    share: 71 / 149,
    worst: { name: 'Fire Blast', share: 71 / 149 },
  });
  expect(wouldFaint(DATA, CHARIZARD, MAGMAR, 0.6, ULTRA).why).toBe('Fire Blast would take ~48%, with 60% left');
});

test('names what it did not know, where that is why it shields', () => {
  const why = (own: Side, opponent: Side, hp: number | null = 0.9) => wouldFaint(DATA, own, opponent, hp, ULTRA).why;

  expect(why({ species: null, cp: 2495 }, MAGMAR)).toBe('our species unread');
  expect(wouldFaint(DATA, CHARIZARD, { species: 'Magmar', cp: null }, 0.9, null).why).toBe('their CP unread');
  expect(why(CHARIZARD, { species: 'Magmar', cp: 2826 })).toBe('their CP 2826 is over the 2500 cap, so misread');
  expect(why(CHARIZARD, MAGMAR, null)).toBe('our HP unread');
  expect(why(CHARIZARD, { species: 'Not A Pokémon', cp: 1826 })).toBe('no Not A Pokémon at CP 1826');

  // Two seen are all it has, which the game data must know to weigh.
  expect(wouldFaint(DATA, CHARIZARD, MAGMAR, 0.5, ULTRA, { seen: new Set(['Not A Move', 'Nor This']) }).why).toBe(
    'no charged move known for Magmar',
  );
});

/**
 * Dialga, CP 2289, at 58% against Tyranitar, CP 2256, as in a live GO Battle League battle: Tyranitar's Fire Blast
 * takes about 80% of Dialga, Crunch about 48% and Stone Edge 43%. One move seen leaves Fire Blast possible as the
 * other; both seen, it is not.
 */
test.each<[string[], boolean]>([
  [[], true],
  [['Crunch'], true],
  [['Crunch', 'Stone Edge'], false],
  [['Crunch', 'Fire Blast'], true],
])('with %j seen, Tyranitar would faint Dialga at 58%: %s', (seen, faints) => {
  const own = { species: 'Dialga', cp: 2289 };
  const opponent = { species: 'Tyranitar', cp: 2256 };

  expect(wouldFaint(DATA, own, opponent, 0.58, 2500, { seen: new Set(seen) }).faints).toBe(faints);
});

test('a stage up on the attacker’s attack or down on the defender’s defense moves the hit by `stage`', () => {
  const [charizard] = buildsOf(DATA, CHARIZARD, ULTRA);
  const [magmar] = buildsOf(DATA, MAGMAR, ULTRA);
  const fireBlast = DATA.combat['Fire Blast'];
  const fire = (attack?: number, defense?: number) =>
    magmar && charizard && fireBlast && hit(DATA, fireBlast, magmar, charizard, attack, defense);

  // The 70.10 under the 71 above, ×1.25 for +1 attack, ×1.5 for −2 defense and ×0.8 for −1 attack.
  expect(fire(1)).toBe(88);
  expect(fire(0, -2)).toBe(106);
  expect(fire(-1)).toBe(57);
  expect(fire(4, -4), 'twice over on each side').toBe(281);
});

/** Both sides' stages, theirs and ours, as `wouldFaint` takes them. */
const staged = (their: Partial<Stages>, own: Partial<Stages> = {}) => ({
  own: { ...NO_STAGES, ...own },
  their: { ...NO_STAGES, ...their },
});

test.each<[string, number, boolean, ReturnType<typeof staged>, string, number]>([
  [
    'Magmar a stage up on attack',
    0.6,
    true,
    staged({ attack: 1 }),
    'Fire Blast would take ~59%, with 60% left (their attack +1)',
    88,
  ],
  [
    'our defense down two after our Close Combat',
    0.75,
    true,
    staged({}, { defense: -2 }),
    'Fire Blast would take ~71%, with 75% left (our defense -2)',
    106,
  ],
  [
    'Magmar a stage down on attack after our Icy Wind',
    0.5,
    false,
    staged({ attack: -1 }),
    'Fire Blast would take ~38%, with 50% left (their attack -1)',
    57,
  ],
  [
    'our attack and their defense, which do not move its hit',
    0.6,
    false,
    staged({ defense: -2 }, { attack: 2 }),
    'Fire Blast would take ~48%, with 60% left',
    71,
  ],
])('with %s, at %s HP a CP 2495 Charizard would faint: %s', (_, hp, faints, stages, why, taken) => {
  expect(wouldFaint(DATA, CHARIZARD, MAGMAR, hp, ULTRA, { stages })).toEqual({
    faints,
    why,
    hardest: 'Fire Blast',
    share: taken / 149,
    worst: { name: 'Fire Blast', share: taken / 149 },
  });
});

/**
 * Palkia, CP 4679, against Zapdos, CP 3586, as in a live Master League battle of GO Battle League: Zapdos's Thunder
 * Shock took 2 points of Palkia's bar a hit, gaining 9 energy, and 32 were counted when it threw. Drill Peck, 40
 * energy, takes ~34% of Palkia, and is the move its players run here. Its 40 from nothing is five Thunder Shocks, and
 * one more for margin: six, or 12% of Palkia a shield held.
 */
const PALKIA = { species: 'Palkia', cp: 4679 };
const ZAPDOS = { species: 'Zapdos', cp: 3586, types: ['Electric', 'Flying'] };
const THUNDER_SHOCK = { step: 0.02, estimate: { energy: 32, gain: 9 } };
const DRILL_PECK = metaOf('Zapdos', ['Drill Peck']);

const palkia = (hp: number | null, shields = 2, cycle: Cycle = THUNDER_SHOCK, meta = DRILL_PECK) =>
  wouldShield(DATA, wouldFaint(DATA, PALKIA, ZAPDOS, hp, null, { meta, affordable: 41 }), hp, shields, cycle);

test.each<[string, number, number, Shielding]>([
  [
    'at 40%, as live, where Palkia kept it and fainted 2.5s later with both still up',
    0.4,
    2,
    {
      shield: true,
      why: 'Drill Peck would take ~34%, with 40% left; at least 1/1.4 of what is left',
    },
  ],
  [
    'at 50%, leaving 16%',
    0.5,
    2,
    {
      shield: true,
      why:
        'Drill Peck would take ~34%, with 50% left; leaves ~16%, no more than 2 × the ~12% of 6 fast moves before ' +
        'their next charged move',
    },
  ],
  [
    'at 50% with one shield, which the 16% left outlasts',
    0.5,
    1,
    {
      shield: false,
      why:
        'Drill Peck would take ~34%, with 50% left; leaves ~16%, more than the ~12% of 6 fast moves before their ' +
        'next charged move',
    },
  ],
  [
    'at 90%, leaving 56%',
    0.9,
    2,
    {
      shield: false,
      why:
        'Drill Peck would take ~34%, with 90% left; leaves ~56%, more than 2 × the ~12% of 6 fast moves before ' +
        'their next charged move',
    },
  ],
  [
    'at 35%, which it would faint from',
    0.35,
    2,
    { shield: true, why: 'Drill Peck would take ~34%, with 35% left; that would faint us' },
  ],
])('Palkia shields Zapdos’s Drill Peck %s', (_, hp, shields, shielding) => {
  expect(palkia(hp, shields)).toEqual(shielding);
});

/**
 * What is left once Drill Peck is paid for counts only past a whole Drill Peck more, as PvPoke counts it: 80 leaves 40,
 * which still counts six Thunder Shocks from nothing, and 100 leaves 60, 20 short of the next Drill Peck, three Thunder
 * Shocks and one for margin.
 */
test.each<[number, boolean, string]>([
  [80, true, 'no more than 2 × the ~12% of 6 fast moves'],
  [100, false, 'more than 2 × the ~8% of 4 fast moves'],
])('with %s energy counted, Palkia at 55%% shields Drill Peck: %s', (energy, shield, than) => {
  expect(palkia(0.55, 2, { ...THUNDER_SHOCK, estimate: { energy, gain: 9 } })).toEqual({
    shield,
    why: `Drill Peck would take ~34%, with 55% left; leaves ~21%, ${than} before their next charged move`,
  });
});

test('a harder move the count does not yet afford takes the shield against one it does', () => {
  // Thunderbolt, 55 energy, takes ~44% of Palkia: at least 1/1.4 of 60%, where Drill Peck's hit leaves enough.
  const both = metaOf('Zapdos', ['Drill Peck', 'Thunderbolt']);

  expect(palkia(0.6, 2, THUNDER_SHOCK, both)).toEqual({
    shield: true,
    why:
      'Drill Peck would take ~34%, with 60% left, the hardest 41 energy affords; Thunderbolt would take at least ' +
      '1/1.4 of what is left',
  });

  // At 65%, Thunderbolt is short of 1/1.4 of it, and Drill Peck leaves more than its cycle, but Thunderbolt does not.
  expect(palkia(0.65, 2, THUNDER_SHOCK, both)).toEqual({
    shield: true,
    why:
      'Drill Peck would take ~34%, with 65% left, the hardest 41 energy affords; Thunderbolt would leave ~21%, no ' +
      'more than 2 × the ~12% of 6 fast moves before their next charged move',
  });
});

/**
 * Zapdos holding Drill Peck, ~34% of Palkia, and Thunderbolt, ~44%, with 64 energy to throw either. At 65% Palkia
 * shields for Thunderbolt, which leaves less than the fast moves to come. Once Zapdos has thrown Drill Peck that is the
 * move weighed, and what it leaves is enough, but only while Thunderbolt would not faint Palkia, were Zapdos a shadow
 * hitting for 1.2 times as much: ~53%, and the bar's 2 points more.
 */
test.each<[string, string[], number, Shielding]>([
  [
    'at 65% having thrown neither',
    [],
    0.65,
    {
      shield: true,
      why:
        'Thunderbolt would take ~44%, with 65% left; leaves ~21%, no more than 2 × the ~16% of 8 fast moves before ' +
        'their next charged move',
    },
  ],
  [
    'at 65% having thrown Drill Peck',
    ['Drill Peck'],
    0.65,
    {
      shield: false,
      why:
        'Thunderbolt would take ~44%, with 65% left; Drill Peck, which it has thrown, ~34%; leaves ~31%, more than ' +
        '2 × the ~12% of 6 fast moves before their next charged move',
    },
  ],
  [
    'at 65% having thrown Thunderbolt',
    ['Thunderbolt'],
    0.65,
    {
      shield: true,
      why:
        'Thunderbolt would take ~44%, with 65% left; leaves ~21%, no more than 2 × the ~16% of 8 fast moves before ' +
        'their next charged move',
    },
  ],
  [
    'at 54%, where a shadow’s Thunderbolt would faint it',
    ['Drill Peck'],
    0.54,
    { shield: true, why: 'Thunderbolt would take ~44%, with 54% left; at least 1/1.4 of what is left' },
  ],
])('a move Zapdos has thrown is weighed ahead of a harder one it has not: Palkia %s', (_, thrown, hp, shielding) => {
  const meta = metaOf('Zapdos', ['Drill Peck', 'Thunderbolt']);
  const verdict = wouldFaint(DATA, PALKIA, ZAPDOS, hp, null, { meta, affordable: 64, seen: new Set(thrown) });

  expect(wouldShield(DATA, verdict, hp, 2, THUNDER_SHOCK)).toEqual(shielding);
});

/**
 * Palkia's shields against Drill Peck as above, with one on the bench that needs them. At 90% none would be taken
 * anyway; at 40% a shadow's Drill Peck, ~41%, would faint it.
 */
test.each<[string, number, number, boolean, string | undefined]>([
  ['a shield it would take at 50% is kept', 0.5, 2, false, 'Drill Peck'],
  ['one it would keep at 90% anyway is not asked about', 0.9, 2, false, undefined],
  ['one it might faint without at 40% is not', 0.4, 2, true, undefined],
  ['none is, with none left', 0.5, 0, false, undefined],
])('for the bench, %s', (_, hp, shields, shield, asked) => {
  const weighed: string[] = [];
  const verdict = wouldFaint(DATA, PALKIA, ZAPDOS, hp, null, { meta: DRILL_PECK, affordable: 41 });
  const shielding = wouldShield(DATA, verdict, hp, shields, THUNDER_SHOCK, ({ name }) => {
    weighed.push(name);

    return { slots: [1], why: 'Kyogre beats Zapdos with it and not without' };
  });

  expect(shielding.shield).toBe(shield);
  expect(weighed).toEqual(asked === undefined ? [] : [asked]);
  expect(shielding.why.endsWith('; kept for the bench: Kyogre beats Zapdos with it and not without')).toBe(
    asked !== undefined,
  );
  expect(shielding.keptFor).toEqual(asked === undefined ? undefined : [1]);
});

/**
 * Drill Peck would faint Palkia at 3% and at 5% alike. Measured taking 2 points a hit, Thunder Shock faints it at 3%
 * too, within the bar's 2 points of wander, and the shield saves nothing; at 5% the shield buys a Thunder Shock more.
 * Unmeasured, the shield is taken as before.
 */
test.each<[string, number, number | undefined, Shielding]>([
  [
    'at 3%, which the next Thunder Shock measured faints it from anyway',
    0.03,
    0.02,
    { shield: false, why: 'their next fast move faints us anyway, one taking ~2% with 3% left' },
  ],
  [
    'at 5%, which it does not',
    0.05,
    0.02,
    { shield: true, why: 'Drill Peck would take ~34%, with 5% left; that would faint us' },
  ],
  [
    'at 3% with no hit measured against Zapdos',
    0.03,
    undefined,
    { shield: true, why: 'Drill Peck would take ~34%, with 3% left; that would faint us' },
  ],
])('Palkia shields Zapdos’s Drill Peck %s', (_, hp, measured, shielding) => {
  expect(palkia(hp, 2, { ...THUNDER_SHOCK, ...(measured !== undefined && { hit: measured }) })).toEqual(shielding);
});

test('a fast move measured to faint us keeps no shield where our HP is unread or none is left to keep', () => {
  const measured = { ...THUNDER_SHOCK, hit: 0.02 };

  expect(palkia(null, 2, measured), 'our HP unread').toEqual({ shield: true, why: 'our HP unread' });
  expect(palkia(0.03, 0, measured), 'no shield left').toEqual({
    shield: true,
    why: 'Drill Peck would take ~34%, with 3% left; that would faint us',
  });
});

/**
 * With no Thunder Shock measured, the model's stands in: at 2% a hit, as one measured, the shield is kept at 90%; at 5%
 * the six before Zapdos's next Drill Peck take more than the 56% left, and it is taken. A step measured outweighs it.
 */
test.each<[string, Cycle, Shielding]>([
  [
    'modelled at 2%',
    { ...THUNDER_SHOCK, step: undefined, modelled: { fast: 'Thunder Shock', share: 0.02 } },
    {
      shield: false,
      why:
        'Drill Peck would take ~34%, with 90% left; leaves ~56%, more than 2 × the ~12% of 6 fast moves before ' +
        'their next charged move, Thunder Shock modelled at ~2% a hit',
    },
  ],
  [
    'modelled at 5%',
    { ...THUNDER_SHOCK, step: undefined, modelled: { fast: 'Thunder Shock', share: 0.05 } },
    {
      shield: true,
      why:
        'Drill Peck would take ~34%, with 90% left; leaves ~56%, no more than 2 × the ~30% of 6 fast moves before ' +
        'their next charged move, Thunder Shock modelled at ~5% a hit',
    },
  ],
  [
    'measured at 2% and modelled at 5%',
    { ...THUNDER_SHOCK, modelled: { fast: 'Thunder Shock', share: 0.05 } },
    {
      shield: false,
      why:
        'Drill Peck would take ~34%, with 90% left; leaves ~56%, more than 2 × the ~12% of 6 fast moves before ' +
        'their next charged move',
    },
  ],
])('Palkia at 90%% shields Drill Peck with Thunder Shock %s', (_, cycle, shielding) => {
  expect(palkia(0.9, 2, cycle)).toEqual(shielding);
});

test('their fast moves neither measured nor modelled, or their energy uncounted, the shield is taken', () => {
  expect(palkia(0.9, 2, { ...THUNDER_SHOCK, step: undefined })).toEqual({
    shield: true,
    why: 'Drill Peck would take ~34%, with 90% left; their fast moves unmeasured',
  });
  expect(palkia(0.9, 2, { ...THUNDER_SHOCK, estimate: null })).toEqual({
    shield: true,
    why: 'Drill Peck would take ~34%, with 90% left; their energy uncounted',
  });
  expect(palkia(null), 'our HP unread').toEqual({ shield: true, why: 'our HP unread' });
});

test('only a stat change that always happens moves a stage, and no further than ±4', () => {
  const after = (name: string, user: Stages = NO_STAGES) => afterThrow(DATA.combat[name], user, NO_STAGES);

  expect(after('Close Combat')).toEqual([{ attack: 0, defense: -2 }, NO_STAGES]);
  expect(after('Superpower')).toEqual([{ attack: -1, defense: -1 }, NO_STAGES]);
  expect(after('Icy Wind')).toEqual([NO_STAGES, { attack: -1, defense: 0 }]);
  expect(after('Power-Up Punch', { attack: 1, defense: -3 })).toEqual([{ attack: 2, defense: -3 }, NO_STAGES]);
  expect(after('Ancient Power'), 'a tenth of a chance').toEqual([NO_STAGES, NO_STAGES]);
  expect(after('Fire Blast'), 'none at all').toEqual([NO_STAGES, NO_STAGES]);
  expect(afterThrow(undefined, NO_STAGES, NO_STAGES), 'a move not known').toEqual([NO_STAGES, NO_STAGES]);
  expect(after('Close Combat', { attack: 0, defense: -3 })).toEqual([{ attack: 0, defense: -4 }, NO_STAGES]);
  expect(after('Power-Up Punch', { attack: 4, defense: 0 })).toEqual([{ attack: 4, defense: 0 }, NO_STAGES]);
});

/**
 * A CP 2500 Swampert holding Hydro Cannon and Earthquake against a CP 2242 Giratina, as in a live Ultra League battle
 * that held for Earthquake while Hydro Cannon could have finished Giratina at 12%. Hydro Cannon takes 39 of an Altered
 * Giratina's 199 HP, 20%, and 48 of an Origin one's 187, 26%; Earthquake 46% and 61%.
 */
const SWAMPERT = { species: 'Swampert', cp: 2500 };
const GIRATINA = { species: 'Giratina', cp: 2242 };
const HYDRO_CANNON = new Map([[0.31, 'Hydro Cannon']]);
const BOTH = new Map([...HYDRO_CANNON, [0.69, 'Earthquake']]);

test.each<[string, ReadonlyMap<number, string>, number, number, number | undefined]>([
  ['at 12%, Hydro Cannon finishes', HYDRO_CANNON, 0.12, 0, 0.31],
  ['at 17%, which only an Origin Giratina would surely go down from', HYDRO_CANNON, 0.17, 0, undefined],
  ['at 12% with a shield left, which would stop it', HYDRO_CANNON, 0.12, 1, undefined],
  ['at 5%, the cheaper of two that both finish', BOTH, 0.05, 0, 0.31],
  ['at 30%, the one that finishes', BOTH, 0.3, 0, 0.69],
  ['at 45%, neither surely', BOTH, 0.45, 0, undefined],
  ['with nothing lit', new Map(), 0.02, 0, undefined],
  ['with a move not known', new Map([[0.31, 'Not A Move']]), 0.02, 0, undefined],
])('a lit move finishes Giratina %s', (_, lit, hp, shields, x) => {
  expect(finisher(DATA, lit, lit.keys(), SWAMPERT, GIRATINA, hp, shields, ULTRA)?.x).toBe(x);
});

test('only a lit button finishes, a cheaper one not yet lit being no throw', () => {
  expect(finisher(DATA, BOTH, [0.69], SWAMPERT, GIRATINA, 0.05, 0, ULTRA)?.x).toBe(0.69);
});

test('says which opponent it would finish, and from how low', () => {
  expect(finisher(DATA, HYDRO_CANNON, [0.31], SWAMPERT, GIRATINA, 0.12, 0, ULTRA)).toEqual({
    x: 0.31,
    bait: false,
    why: 'would finish Giratina at 12%',
  });
});

test('anything unknown finishes nothing, the move held for being thrown as before', () => {
  const finishes = (own: Side, opponent: Side, hp: number | null = 0.02) =>
    finisher(DATA, BOTH, BOTH.keys(), own, opponent, hp, 0, ULTRA);

  expect(finishes(SWAMPERT, GIRATINA)?.x, 'all of it known').toBe(0.31);
  expect(finishes({ species: null, cp: 2500 }, GIRATINA), 'our species').toBe(undefined);
  expect(finishes({ species: 'Swampert', cp: null }, GIRATINA), 'our CP').toBe(undefined);
  expect(finishes(SWAMPERT, { species: null, cp: 2242 }), 'theirs').toBe(undefined);
  expect(finishes(SWAMPERT, { species: 'Giratina', cp: null }), 'their CP, not taken as the cap').toBe(undefined);
  expect(finishes(SWAMPERT, { species: 'Giratina', cp: 2842 }), 'over the cap').toBe(undefined);
  expect(finishes(SWAMPERT, GIRATINA, null), 'their HP').toBe(undefined);
});

/** Weather Ball is Water from a Politoed, where `combat` has the first move of that name, a Fire one. */
test('a move whose name covers several types hits as the one the form has', () => {
  const politoed = { species: 'Politoed', cp: 2500 };
  const [attacker] = buildsOf(DATA, politoed, ULTRA);
  const [defender] = buildsOf(DATA, CHARIZARD, ULTRA);
  const weatherBall = DATA.combat['Weather Ball'];

  if (!attacker || !defender || !weatherBall) {
    throw new Error('no Politoed, Charizard or Weather Ball');
  }

  const share = hit(DATA, { ...weatherBall, type: 'Water' }, attacker, defender) / defender.build.hp;
  const lit = new Map([[0.31, 'Weather Ball']]);

  expect(share).toBeGreaterThan(3 * (hit(DATA, weatherBall, attacker, defender) / defender.build.hp));
  expect(
    wouldFaint(DATA, CHARIZARD, politoed, 1, ULTRA, { meta: metaOf('Politoed', ['Weather Ball']) }).share,
  ).toBeCloseTo(share);
  expect(finisher(DATA, lit, lit.keys(), politoed, CHARIZARD, share / 2, 0, ULTRA)?.x).toBe(0.31);
});

test('our attack and their defense stages move the hit that finishes', () => {
  const at = (hp: number, stages: ReturnType<typeof staged>) =>
    finisher(DATA, HYDRO_CANNON, [0.31], SWAMPERT, GIRATINA, hp, 0, ULTRA, stages)?.x;

  expect(at(0.12, staged({}, { attack: -2 })), 'our attack down two').toBe(undefined);
  expect(at(0.2, staged({ defense: -2 })), 'their defense down two').toBe(0.31);
  expect(at(0.12, staged({ attack: 4 }, { defense: -4 })), 'their attack and our defense do not').toBe(0.31);
});

/** Giratina at the CP of `charged-shadow-sneak`, its Altered and Origin forms built rank 1 to ~130 and ~149 attack. */
const GIRATINA_SNEAK = { species: 'Giratina', cp: 2392 };

test.each<[string, Side, Side, number | null, Priority]>([
  [
    'every form of ours out-attacking every one of theirs',
    GIRATINA_SNEAK,
    { species: 'Registeel', cp: 2500 },
    ULTRA,
    { wins: true, why: 'Giratina wins CMP (atk ~130–149 v ~121)' },
  ],
  [
    'theirs out-attacking every form of ours',
    GIRATINA_SNEAK,
    { species: 'Mamoswine', cp: 2472 },
    ULTRA,
    { wins: false, why: 'Mamoswine wins CMP (atk ~175 v ~130–149)' },
  ],
  [
    'ours out-attacking every form of theirs',
    { species: 'Mamoswine', cp: 2472 },
    GIRATINA_SNEAK,
    ULTRA,
    { wins: true, why: 'Mamoswine wins CMP (atk ~175 v ~130–149)' },
  ],
  [
    'by the full decimal attack, ~211.87 to ~211.33',
    { species: 'Kyogre', cp: 3813 },
    { species: 'Entei', cp: 4163 },
    null,
    { wins: true, why: 'Kyogre wins CMP (atk ~212 v ~211)' },
  ],
  [
    'an attack between the forms ours could be',
    GIRATINA_SNEAK,
    { species: 'Lapras', cp: 2500 },
    ULTRA,
    { wins: false, why: 'CMP too close to call (atk ~130–149 v ~133)' },
  ],
  [
    'an exact tie, which the game breaks at random',
    CHARIZARD,
    CHARIZARD,
    ULTRA,
    { wins: false, why: 'CMP too close to call (atk ~170 v ~170)' },
  ],
])('charge-move priority: %s', (_, own, opponent, cap, priority) => {
  expect(chargePriority(DATA, own, opponent, cap)).toEqual(priority);
});

test('anything unknown loses charge-move priority, their CP unread not taken as the cap', () => {
  const priority = (own: Side, opponent: Side) => chargePriority(DATA, own, opponent, ULTRA);

  expect(priority({ species: null, cp: 2495 }, MAGMAR)).toEqual({
    wins: false,
    why: 'CMP unknown: our species unread',
  });
  expect(priority({ species: 'Charizard', cp: null }, MAGMAR)).toEqual({
    wins: false,
    why: 'CMP unknown: our CP unread',
  });
  expect(priority(CHARIZARD, { species: null, cp: 1826 })).toEqual({
    wins: false,
    why: 'CMP unknown: their species unread',
  });
  expect(priority(CHARIZARD, { species: 'Magmar', cp: null })).toEqual({
    wins: false,
    why: 'CMP unknown: their CP unread',
  });
  expect(priority(CHARIZARD, { species: 'Magmar', cp: 2600 })).toEqual({
    wins: false,
    why: 'CMP unknown: their CP 2600 is over the 2500 cap, so misread',
  });
});
