/** The hits counted off our bar, and when the run takes a shield or keeps it. */

import type { GameData } from '../../core/game-master.mts';
import type { Image } from '../../core/png.mts';
import { DATA } from '../../testing/game-master.mts';
import type { Meta } from './meta.mts';
import type { Card } from './party.mts';
import type { Phone } from './phone.mts';
import {
  battleAndBack,
  charizard,
  CHARIZARD_BUBBLE,
  CHARIZARD_HARD_HIT,
  charizardHit,
  fixture,
  flyingIn,
  OUR_SECOND_SHIELD,
  painted,
  pasted,
  play,
  recorder,
  type Scene,
  scripted,
  sneaking,
  THEIR_BALLS,
  ULTRA,
  withSpecies,
} from './node/test-run.mts';
import { expect, test } from 'vitest';

/**
 * Charizard's bar full, then with the "Go, Magmar!" bubble over its end as `battle-charizard-magmar` shows it, which
 * read the bar 93%, and full again: a 5-point drop that the count took for a fast move of Magmar's. Under the bubble
 * the bar is not read, and nothing is counted off it.
 */
test('counts no hit off our bar while the "Go, X!" bubble dims its end', async () => {
  const bubbled = fixture('battle-charizard-magmar');
  const full = painted(bubbled, [119, 250, 189], CHARIZARD_BUBBLE);
  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      fight: { frame: full, lasts: { ms: 1000, to: 'bubble' } },
      bubble: { frame: bubbled, lasts: { ms: 1000, to: 'after' } },
      after: { frame: full, lasts: { ms: 1000, to: 'won' } },
    },
    'fight',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(new Set(report.fights.flatMap(({ energy }) => (energy ? [energy.energy] : [])))).toEqual(new Set([0]));
});

/** A ring drawn where a touch landed, as the thin near-white line it draws across a bar, over Charizard's at 37%. */
const CHARIZARD_RING = [60 / 360, 242 / 360, 62 / 360, 250 / 360];

/**
 * Charizard's bar full, then with a touch's ring drawn across it, which read the bar 37% to where the ring crosses it,
 * and full again: a drop the count took for Magmar's fast moves. With the fill showing again past the ring, the bar is
 * not read, and nothing is counted off it.
 */
test('counts no hit off our bar while a touch’s ring crosses it', async () => {
  const full = painted(fixture('battle-charizard-magmar'), [119, 250, 189], CHARIZARD_BUBBLE);
  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      fight: { frame: full, lasts: { ms: 1000, to: 'ring' } },
      ring: { frame: painted(full, [240, 248, 245], CHARIZARD_RING), lasts: { ms: 1000, to: 'after' } },
      after: { frame: full, lasts: { ms: 1000, to: 'won' } },
    },
    'fight',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(new Set(report.fights.flatMap(({ energy }) => (energy ? [energy.energy] : [])))).toEqual(new Set([0]));
});

/**
 * Giratina against Mamoswine as `sneaking` paints them, three of Mamoswine's Powder Snow taking 4 points of our bar
 * each from 96%, and each read for a frame 5 points short of where it leaves the bar, as our Kyogre's read 35% for a
 * frame where Snorlax's Lick left it at 40%. Each counts to where the bar rests, 8 energy a Powder Snow; counted to the
 * short frame, the first left the low there, below where the second left the bar.
 */
test('counts each hit off our bar to where it rests, past a frame reading it short as the hit lands', async () => {
  const { scenes, ours } = sneaking([96], {});
  const unlit = (px: number) => painted(ours(px), [107, 105, 112], [140 / 360, 635 / 360, 220 / 360, 676 / 360]);
  const { phone, clock } = scripted(
    {
      ...scenes,
      fight: { frame: unlit(96), lasts: { ms: 1000, to: 'short1' } },
      short1: { frame: unlit(87), lasts: { ms: 100, to: 'hit1' } },
      hit1: { frame: unlit(92), lasts: { ms: 1000, to: 'short2' } },
      short2: { frame: unlit(83), lasts: { ms: 100, to: 'hit2' } },
      hit2: { frame: unlit(88), lasts: { ms: 1000, to: 'short3' } },
      short3: { frame: unlit(79), lasts: { ms: 100, to: 'hit3' } },
      hit3: { frame: unlit(84), lasts: { ms: 1000, to: 'won' } },
    },
    'party',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(report.fights.at(-1)?.energy).toEqual({ energy: 24, fast: 'Powder Snow' });
});

/**
 * Charizard, CP 2495, against Magmar, CP 1826, in the Ultra League, as played live: Magmar's hardest charged move, Fire
 * Blast, takes about half of Charizard, and its fast moves 2 points. Fire Blast's 80 energy is nine of them at 9 apiece
 * and one more for margin, 20% of Charizard. At 87% with both shields, the 39% Fire Blast would leave is less than
 * twice that, and the shield is taken; with one, it is more, and the shield kept. At 10% it is taken against a hit that
 * would faint Charizard, where live it was not and Charizard fainted to it. Each says why.
 */
test.each([
  [
    'shield-charizard-high',
    false,
    ['prompt'],
    'own: took shield: Fire Blast would take ~48%, with 87% left; leaves ~39%, no more than 2 × the ~20% of 10 ' +
      'fast moves before their next charged move',
  ],
  [
    'shield-charizard-high',
    true,
    [],
    'own: kept shield: Fire Blast would take ~48%, with 87% left; leaves ~39%, more than the ~20% of 10 fast moves ' +
      'before their next charged move',
  ],
  ['shield-low', false, ['prompt'], 'own: took shield: Fire Blast would take ~48%, with 10% left; that would faint us'],
])('at %s with one shield spent %s, the shield is tapped in %j', async (prompt, spent, tapped, said) => {
  const { phone, clock, taps } = scripted({ ...battleAndBack(), ...charizardHit(fixture(prompt), spent) }, 'fight');
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(taps.filter((scene) => scene === 'prompt')).toEqual(tapped);
  expect(report.events.filter((line) => line.includes(' shield'))).toEqual([said]);
});

/** Charizard's bar on `shield-charizard-high` from 70% to where it ends, as a box. */
const CHARIZARD_LOWER = [92 / 360, 239 / 360, 110 / 360, 246 / 360];

/** The opponent's side of the HUD on the Pixel 4 XL's frames, its name, CP, types and bar, as a box for `pasted`. */
const THEIR_HUD = [0.52, 0.07, 1, 0.22];

/**
 * The same prompt with Charizard at 70%, Magmar's players running Fire Punch and Fire Blast, and the rest of the party
 * and every move of it known: remembered by the silhouettes and CPs `menu-party-full` shows, which the species stand in
 * for. A Venusaur of `cp` is on the bench, and a CP 400 Swampert, which loses to Magmar whatever it is shielded from.
 * The prompt, let by, goes on to `after`.
 */
async function charizardAtSeventy(cp: number, after: Record<string, Scene> = {}) {
  const prompt = painted(fixture('shield-charizard-high'), [46, 76, 91], CHARIZARD_LOWER);
  const scenes = { ...battleAndBack(), ...charizardHit(prompt), ...after };
  const { phone, clock, taps } = scripted(
    {
      ...scenes,
      party: { frame: fixture('menu-party-full'), tap: { at: [0.5, 0.87], to: 'loading' } },
      prompt: {
        frame: prompt,
        tap: { at: [0.5, 0.82], to: 'won' },
        lasts: { ms: 3000, to: after.back ? 'back' : 'won' },
      },
    },
    'party',
  );
  const report = recorder();
  const remembered = (species: string, shown: number, card: Card) => ({ species, cp: shown, card });
  const known = [
    remembered('Zeraora', 1435, {
      species: 'Charizard',
      cp: 2495,
      moves: { fast: 'Dragon Breath', charged: ['Overheat', 'Air Cutter'] },
    }),
    remembered('Latias', 1451, {
      species: 'Venusaur',
      cp,
      moves: { fast: 'Razor Leaf', charged: ['Sludge Bomb', 'Petal Blizzard'] },
    }),
    remembered('Gyarados', 1444, {
      species: 'Swampert',
      cp: 400,
      moves: { fast: 'Mud Shot', charged: ['Hydro Cannon', 'Earthquake'] },
    }),
  ];
  const meta: Meta = {
    cup: 'all',
    cap: 2500,
    movesets: new Map([
      ['Magmar', { fast: 'Ember', fastMoves: ['Ember'], chargedMoves: ['Fire Punch', 'Fire Blast'] }],
    ]),
  };

  await play(phone, { mode: ULTRA, count: 1, meta, memory: { known, keep: () => undefined } }, clock, report);

  return { taps, events: report.events };
}

/**
 * Charizard loses to Magmar even with the shield spent, and a CP 2400 Venusaur beats the 79% left of it with two
 * shields and not with one, so the shield is kept. A CP 1500 Venusaur loses either way, and it is taken.
 */
test.each([
  [
    2400,
    [],
    'own: kept shield: Fire Blast would take ~48%, with 70% left; leaves ~22%, no more than 2 × the ~20% of 10 fast ' +
      'moves before their next charged move; kept for the bench: Venusaur beats Magmar with it and not without',
  ],
  [
    1500,
    ['prompt'],
    'own: took shield: Fire Blast would take ~48%, with 70% left; leaves ~22%, no more than 2 × the ~20% of 10 fast ' +
      'moves before their next charged move',
  ],
])('with a CP %d Venusaur on the bench, the shield is tapped in %j', async (cp, tapped, said) => {
  const { taps, events } = await charizardAtSeventy(cp);

  expect(taps.filter((scene) => scene === 'prompt')).toEqual(tapped);
  expect(events.filter((line) => line.includes(' shield'))).toEqual([said]);
});

/**
 * The shield kept for Venusaur, and Charizard then fainting. Swampert alone is safe from Magmar's moves and hits it
 * hardest, and goes in where the shield kept does not say otherwise: one spent since, another opponent out (Glaceon off
 * `battle-latias`) or Magmar's own Poké Ball gone grey.
 */
test.each<[string, string, (fight: Image) => Image]>([
  ['Magmar still out', 'Venusaur: beats Magmar with the shield kept for the bench', (fight) => fight],
  [
    'a shield spent since',
    "Swampert: the only one safe from Magmar's moves",
    (fight) => painted(fight, [111, 81, 118], OUR_SECOND_SHIELD),
  ],
  [
    'Glaceon out instead',
    "Swampert: the only one safe from Glaceon's moves",
    (fight) => pasted(fight, fixture('battle-latias'), THEIR_HUD),
  ],
  [
    'Magmar fainting too',
    "Swampert: the only one safe from Magmar's moves",
    (fight) => painted(fight, [100, 76, 78], THEIR_BALLS[0] ?? []),
  ],
])('with a shield kept for one of the bench and %s, sends in after a faint %s', async (_, sent, back) => {
  const { events } = await charizardAtSeventy(2400, {
    back: { frame: back(charizard()), lasts: { ms: 2500, to: 'fainted' } },
    fainted: {
      frame: fixture('switch-glaceon'),
      tap: { at: [0.5, 0.87], to: 'next' },
      lasts: { ms: 3000, to: 'next' },
    },
    next: flyingIn(),
  });

  expect(events.filter((line) => line.includes('kept for the bench: '))).toHaveLength(1);
  expect(events.filter((line) => line.includes('sending in'))).toEqual([expect.stringContaining(`sending in ${sent}`)]);
});

/** The game master with every move at `share` of its power. */
const weakened = (share: number): GameData => ({
  ...DATA,
  combat: Object.fromEntries(
    Object.entries(DATA.combat).map(([name, move]) => [name, { ...move, power: move.power * share }]),
  ),
});

/**
 * Gengar switched out for Latias against Golem as in `run-reads.test.mts`, and Golem's charged move coming before the
 * HUD has said which is out, every move at `share` of its power. Golem's bar on the prompt is painted down to where it
 * was. With `struck`, one of Golem's fast moves first takes our bar from 38% to 17%, where the prompt finds it, and
 * without it the prompt's bar is at 87%. With `named`, the one switched to is Swampert, Latias's icon standing for it,
 * and the HUD names it for 1.2s before the prompt. Answers the scenes tapped and what was said of the shield.
 */
async function betweenTwo(share: number, { struck = false, named = false } = {}) {
  const golem = fixture('battle-gengar-label-short');
  const swampert = pasted(golem, fixture('playing-minigame-swampert'), [0, 0.13, 0.41, 0.19]);
  const prompt = painted(fixture('shield-charizard-high'), [36, 58, 66], [232 / 360, 291 / 360, 300 / 360, 298 / 360]);
  const { phone, clock, taps } = scripted(
    {
      ...battleAndBack(),
      party: { frame: fixture('menu-party-full'), tap: { at: [0.5, 0.87], to: 'loading' } },
      loading: { frame: fixture('other-vs-fade'), lasts: { ms: 4000, to: 'glaceon' } },
      glaceon: { frame: fixture('battle-latias'), swipes: { count: 10, to: 'golem' } },
      golem: { frame: golem, tap: { at: [0.903, 0.608], to: 'coming' } },
      coming: named
        ? { frame: swampert, lasts: { ms: 1200, to: 'prompt' } }
        : { frame: golem, lasts: { ms: 600, to: struck ? 'struck' : 'prompt' } },
      struck: {
        frame: painted(golem, [42, 36, 60], [41 / 360, 455 / 360, 66 / 360, 463 / 360]),
        lasts: { ms: 600, to: 'prompt' },
      },
      prompt: {
        frame: struck ? painted(prompt, [46, 76, 91], [40 / 360, 239 / 360, 110 / 360, 246 / 360]) : prompt,
        tap: { at: [0.5, 0.82], to: 'won' },
        lasts: { ms: 3000, to: 'won' },
      },
    },
    'party',
  );
  const report = recorder();
  const icons = withSpecies({ Zeraora: 'Gengar', ...(named && { Latias: 'Swampert' }) });

  await play(phone, { mode: ULTRA, data: weakened(share), icons, typeIcons: {}, count: 1 }, clock, report);

  return {
    tapped: taps.filter((scene) => scene === 'prompt'),
    said: report.events.filter((line) => line.includes(' shield')),
  };
}

/**
 * At its own power Wild Charge, the hardest move that the most energy Golem can have affords, would faint Gengar,
 * should the switch be undone, and the shield is taken for it. With every move at a tenth of its power, neither needs
 * one, by the CP read before the tap and the one on Latias's card, and it is kept.
 */
test.each([
  [
    1,
    ['prompt'],
    'own: took shield: for Gengar, Wild Charge would take ~81%, with 87% left, the hardest 45 energy affords; that ' +
      'would faint us',
  ],
  [
    0.1,
    [],
    'own: kept shield: for Latias, Wild Charge would take ~6%, with 87% left, the hardest 45 energy affords; leaves ' +
      '~81%, more than the ~6% of 6 fast moves before their next charged move, Mud Shot modelled at ~1% a hit',
  ],
])('weighs a charged move, at %d of its power, on both a switch is between', async (share, tapped, said) => {
  expect(await betweenTwo(share)).toEqual({ tapped, said: [said] });
});

/**
 * Named, it is known to be in, a second before the HUD could say that the switch had not taken, and the hit is weighed
 * on it alone. In a recorded GBL battle a shield went on a Crunch that would have hurt the one it replaced (#3817).
 */
test('weighs a charged move on the one switched to alone once the HUD names it', async () => {
  expect(await betweenTwo(1, { named: true })).toEqual({
    tapped: [],
    said: [
      'own: kept shield: Wild Charge would take ~30%, with 87% left, the hardest 54 energy affords; leaves ~57%, more ' +
        'than the ~10% of 6 fast moves before their next charged move, Mud Shot modelled at ~2% a hit',
    ],
  });
});

/** Nothing says which of the two the hit was measured on, so a faint by the next does not keep the shield. */
test('keeps no shield for a fast move measured while a switch is under way', async () => {
  expect(await betweenTwo(1, { struck: true })).toEqual({
    tapped: ['prompt'],
    said: [
      'own: took shield: for Gengar, Wild Charge would take ~81%, with 18% left, the hardest 54 energy affords; that ' +
        'would faint us',
    ],
  });
});

/**
 * Gengar leading against Glaceon with its CP painted out of the HUD, which names it by a nickname: the hit is weighed
 * by the CP on its card.
 */
test('weighs a charged move by our card’s CP while the HUD’s is unread', async () => {
  const fight = painted(fixture('battle-latias'), [244, 249, 251], [0.27, 0.148, 0.315, 0.185]);
  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      party: { frame: fixture('menu-party-full'), tap: { at: [0.5, 0.87], to: 'loading' } },
      fight: { frame: fight, lasts: { ms: 4000, to: 'prompt' } },
      prompt: { frame: fixture('shield-glaceon'), lasts: { ms: 3000, to: 'won' } },
    },
    'party',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, icons: withSpecies({ Zeraora: 'Gengar' }), count: 1 }, clock, report);

  expect(report.fights.at(-1)?.own.cp).toBe(null);
  expect(report.events.filter((line) => line.includes(' shield'))).toEqual([
    'own: took shield: Avalanche would take ~133%, with 33% left; that would faint us',
  ]);
});

/**
 * The prompt at 10% as above, its shield dimmed under our tap and pink again before it goes, as Zamazenta's was for
 * 64ms against a Mega Metagross's Psychic in a recorded GBL battle: one throw, answered once.
 */
test('takes a prompt whose shield our tap dims for the same one', async () => {
  const prompt = fixture('shield-low');
  const dimmed = painted(prompt, [179, 124, 190], [0.4, 760 / 360 - 0.48, 0.6, 760 / 360 - 0.28]);
  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      ...charizardHit(prompt),
      prompt: { frame: prompt, tap: { at: [0.5, 0.82], to: 'dimmed' } },
      dimmed: { frame: dimmed, lasts: { ms: 64, to: 'going' } },
      going: { frame: prompt, lasts: { ms: 250, to: 'won' } },
    },
    'fight',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(report.events.filter((line) => /threw| shield/.test(line))).toEqual([
    'opponent: Magmar threw a charged move',
    'own: took shield: Fire Blast would take ~48%, with 10% left; that would faint us',
  ]);
});

/**
 * The prompt at 87% with one shield spent as above, but straight after the fight starts, before any of Magmar's fast
 * moves has been measured on Charizard: the model's stands in, and the shield is kept as against one measured.
 */
test('keeps the shield on a fast move modelled where none has been measured', async () => {
  const { phone, clock, taps } = scripted(
    {
      ...battleAndBack(),
      ...charizardHit(fixture('shield-charizard-high'), true),
      fight: {
        frame: painted(charizard(), [111, 81, 118], OUR_SECOND_SHIELD),
        swipes: { count: 10, to: 'prompt' },
      },
    },
    'fight',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(taps.filter((scene) => scene === 'prompt')).toEqual([]);
  expect(report.events.filter((line) => line.includes(' shield'))).toEqual([
    'own: kept shield: Fire Blast would take ~48%, with 87% left; leaves ~39%, more than the ~20% of 10 fast moves ' +
      'before their next charged move, Ember modelled at ~2% a hit',
  ]);
});

/**
 * The prompt at 87% with both shields, after 11s of the fight in which only four of Magmar's fast moves are seen on
 * Charizard's bar, 2 points each: counted, 36 energy and one more for margin afford Fire Punch's 40 alone. The fight's
 * time affords 11 of them at 1s each, 99, so the hit is priced as the hardest of every move, Fire Blast, and the shield
 * taken, as the prompt above has it, where the count alone priced Fire Punch and kept it.
 */
test('prices the hit by every move the fight’s time affords, where the count off our bar affords fewer', async () => {
  const fight = charizard();
  const short = (points: number) =>
    painted(fight, [52, 86, 97], [(116 - points) / 360, 243 / 360, 117 / 360, 248 / 360]);
  const { phone, clock, taps } = scripted(
    {
      ...battleAndBack(),
      fight: { frame: fight, lasts: { ms: 1500, to: 'hit1' } },
      hit1: { frame: short(2), lasts: { ms: 2500, to: 'hit2' } },
      hit2: { frame: short(4), lasts: { ms: 2500, to: 'hit3' } },
      hit3: { frame: short(6), lasts: { ms: 2500, to: 'hit4' } },
      hit4: { frame: short(8), lasts: { ms: 2000, to: 'prompt' } },
      prompt: {
        frame: fixture('shield-charizard-high'),
        tap: { at: [0.5, 0.82], to: 'won' },
        lasts: { ms: 3000, to: 'won' },
      },
    },
    'fight',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(taps.filter((scene) => scene === 'prompt')).toEqual(['prompt']);
  expect(report.events.filter((line) => line.includes(' shield'))).toEqual([
    'own: took shield: Fire Blast would take ~48%, with 87% left; leaves ~39%, no more than 2 × the ~20% of 10 ' +
      'fast moves before their next charged move',
  ]);
});

/**
 * Glaceon, at half its HP, gives way to a full Magmar for 6.5s before the prompt. Its bar says at once that Magmar is
 * in, so Magmar's time is counted from there, and no more of it allowed for: 54 energy, short of the 80 Fire Blast
 * costs.
 */
test('counts a newcomer whose fuller bar gives it away only the time it has been in', async () => {
  const half = [251 / 360, 292 / 360, 303 / 360, 301 / 360];
  const glaceon = painted(pasted(charizard(), fixture('battle-latias'), THEIR_HUD), [52, 86, 97], half);
  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      glaceon: { frame: glaceon, lasts: { ms: 4000, to: 'magmar' } },
      magmar: { frame: charizard(), lasts: { ms: 6500, to: 'prompt' } },
      prompt: {
        frame: fixture('shield-charizard-high'),
        tap: { at: [0.5, 0.82], to: 'won' },
        lasts: { ms: 3000, to: 'won' },
      },
    },
    'glaceon',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(report.events).toContain('opponent: switched to Magmar');
  expect(report.events.filter((line) => line.includes(' shield'))).toEqual([
    'own: kept shield: Scorching Sands would take ~23%, with 87% left, the hardest 54 energy affords; leaves ~64%, ' +
      'more than 2 × the ~14% of 7 fast moves before their next charged move, Ember modelled at ~2% a hit',
  ]);
});

/**
 * The prompt at 10% as above, but with Magmar's fast move measured taking 8 points of Charizard rather than 2: the next
 * faints Charizard whether or not it shields Fire Blast, so the shield is kept for the next Pokémon, as a low Galarian
 * Corsola's was not in the Baltimore 2027 Regional grand final, which shielded Discharge and fainted to the Volt Switch
 * after it.
 */
test('keeps the shield where their next fast move, measured, faints us anyway', async () => {
  const fight = charizard();
  const { phone, clock, taps } = scripted(
    {
      ...battleAndBack(),
      ...charizardHit(fixture('shield-low')),
      hit: { frame: painted(fight, [52, 86, 97], CHARIZARD_HARD_HIT), swipes: { count: 10, to: 'prompt' } },
    },
    'fight',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(taps.filter((scene) => scene === 'prompt')).toEqual([]);
  expect(report.events.filter((line) => line.includes(' shield'))).toEqual([
    'own: kept shield: their next fast move faints us anyway, one taking ~8% with 10% left',
  ]);
});

/**
 * The same prompt at 87% with one shield left, every other frame of it reading as 10%, as Dialga's bar flickered
 * between 64% and 2% live: a misread snapping back is no hit, so the shield is kept, the 39% Fire Blast would leave
 * outlasting Magmar's fast moves before its next.
 */
test('keeps the shield through a prompt whose bar flickers low', async () => {
  const high = fixture('shield-charizard-high');
  const low = fixture('shield-low');
  const { phone, clock, taps } = scripted({ ...battleAndBack(), ...charizardHit(high, true) }, 'fight');
  let frames = 0;
  const flickering: Phone = {
    ...phone,
    frame: () => {
      const frame = phone.frame();

      return frame?.data === high.data && frames++ % 2 === 1 ? low : frame;
    },
  };
  const report = recorder();

  await play(flickering, { mode: ULTRA, count: 1 }, clock, report);

  expect(taps.filter((scene) => scene === 'prompt')).toEqual([]);
  expect(report.events.filter((line) => line.includes(' shield'))).toEqual([
    'own: kept shield: Fire Blast would take ~48%, with 87% left; leaves ~39%, more than the ~20% of 10 fast moves ' +
      'before their next charged move',
  ]);
});

/**
 * The same flicker, but each frame reading 10% stays the latest for two turns of the loop, as a frame does whenever the
 * next takes longer than a turn to come: read again, the misread is no second reading agreeing with it.
 */
test('keeps the shield through a prompt whose low frame is read twice', async () => {
  const high = fixture('shield-charizard-high');
  const low = fixture('shield-low');
  const { phone, clock, taps } = scripted({ ...battleAndBack(), ...charizardHit(high, true) }, 'fight');
  let frames = 0;
  const lingering: Phone = {
    ...phone,
    frame: () => {
      const frame = phone.frame();

      return frame?.data === high.data && frames++ % 4 >= 2 ? low : frame;
    },
  };
  const report = recorder();

  await play(lingering, { mode: ULTRA, count: 1 }, clock, report);

  expect(taps.filter((scene) => scene === 'prompt')).toEqual([]);
  expect(report.events.filter((line) => line.includes(' shield'))).toEqual([
    'own: kept shield: Fire Blast would take ~48%, with 87% left; leaves ~39%, more than the ~20% of 10 fast moves ' +
      'before their next charged move',
  ]);
});

/**
 * The prompt at 87% as above, its shield taken, and then the screen filled with the pink of our own shield as the
 * camera flies out through it. Read as a second prompt, Mega Mewtwo Y's `Future Sight+` was counted as thrown twice
 * live, and its energy as spent twice.
 */
test('counts one throw and takes one shield where our own shield then fills the screen', async () => {
  const prompt = fixture('shield-charizard-high');
  const foot = prompt.height / prompt.width;
  const { phone, clock, taps } = scripted(
    {
      ...battleAndBack(),
      ...charizardHit(prompt),
      prompt: { frame: prompt, tap: { at: [0.5, 0.82], to: 'taken' }, lasts: { ms: 3000, to: 'won' } },
      taken: { frame: painted(prompt, [94, 128, 66], [0, 1.3, 1, foot]), lasts: { ms: 1000, to: 'filled' } },
      filled: { frame: painted(prompt, [226, 159, 240], [0, 0, 1, foot]), lasts: { ms: 500, to: 'won' } },
    },
    'fight',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(taps.filter((scene) => scene === 'prompt' || scene === 'filled')).toEqual(['prompt']);
  expect(report.events.filter((line) => line.includes('threw a charged move'))).toEqual([
    'opponent: Magmar threw a charged move',
  ]);
});

// Charizard against Quaquaval: the banner after the prompt names Quaquaval's move, which is kept for the battle.
test('learns the move the banner after a shield prompt names', async () => {
  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      fight: { frame: fixture('battle-one-shield'), swipes: { count: 10, to: 'prompt' } },
      prompt: { frame: fixture('shield-low'), lasts: { ms: 3000, to: 'banner' } },
      banner: { frame: fixture('playing-banner-quaquaval'), lasts: { ms: 2000, to: 'won' } },
    },
    'fight',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(report.events).toContain('opponent: Quaquaval has Aqua Jet');
});

/**
 * Moltres against Greninja in GO Battle League with none of our shields left, as recorded off a Pixel 8 Pro: Greninja's
 * Hydro Cannon puts up no prompt, only its countdown, which is counted as its throw, once for all its frames, and is
 * followed by the banner naming the move. With our shields still up, as against Typhlosion, a prompt is what a throw
 * shows, and a countdown without one is not counted.
 */
test.each([
  ['battle-pixel8-greninja', ['opponent: Greninja threw a charged move: none of our shields left to prompt for']],
  ['battle-pixel8-moltres-wing', []],
])('after %s, the countdown counts as a throw in %j', async (fight, threw) => {
  const { phone, clock, taps } = scripted(
    {
      ...battleAndBack(),
      fight: { frame: fixture(fight), swipes: { count: 10, to: 'countdown' } },
      countdown: { frame: fixture('other-pixel8-countdown'), lasts: { ms: 3000, to: 'banner' } },
      banner: { frame: fixture('playing-banner-pixel8-greninja'), lasts: { ms: 2000, to: 'won' } },
    },
    'fight',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(report.events.filter((line) => line.includes('threw a charged move'))).toEqual(threw);
  expect(taps.filter((scene) => scene === 'countdown')).toEqual([]);

  if (threw.length > 0) {
    expect(report.events).toContain('opponent: Greninja has Hydro Cannon');
  }
});
