/**
 * Which of ours a shield is worth more to, raced against the tests' game master: a CP 2495 Charizard at 70% out against
 * a CP 1826 Magmar at 79%, which beats it even with a shield spent on it, and a CP 2400 Venusaur on the bench.
 */

import { expect, test } from 'vitest';
import { DATA } from '../../testing/game-master.mts';
import { keptFor, type Offer, type Racer } from './race.mts';

const CHARIZARD: Racer = {
  side: { species: 'Charizard', cp: 2495 },
  fast: 'Dragon Breath',
  charged: ['Dragon Claw', 'Blast Burn'],
  hp: 0.7,
  energy: 0,
};
const VENUSAUR: Racer = {
  side: { species: 'Venusaur', cp: 2400 },
  fast: 'Razor Leaf',
  charged: ['Sludge Bomb', 'Petal Blizzard'],
  hp: 1,
  energy: 0,
};
const MAGMAR: Racer = {
  side: { species: 'Magmar', cp: 1826 },
  fast: 'Ember',
  charged: ['Fire Punch', 'Fire Blast'],
  hp: 0.79,
  energy: 0,
};
const VENUSAUR_NEEDS_IT = 'Venusaur beats Magmar with it and not without';

const kept = (changed: Partial<Offer> = {}) =>
  keptFor(DATA, {
    out: CHARIZARD,
    bench: [VENUSAUR],
    opponent: MAGMAR,
    shields: { ours: 2, theirs: 2 },
    cap: 2500,
    ...changed,
  });

test('a shield is kept for one of the bench that beats the opponent only with it', () => {
  const ivysaur = { ...VENUSAUR, side: { species: 'Ivysaur', cp: 1500 }, charged: ['Sludge Bomb', 'Solar Beam'] };

  expect(kept()).toBe(VENUSAUR_NEEDS_IT);
  expect(kept({ bench: [ivysaur, VENUSAUR] }), 'whichever of them it is').toBe(VENUSAUR_NEEDS_IT);
});

test.each<[string, Partial<Offer>]>([
  ['loses with it too', { bench: [{ ...VENUSAUR, hp: 0.3 }] }],
  ['wins without it', { opponent: { ...MAGMAR, hp: 0.3 } }],
  ['is not there to send in', { bench: [] }],
])('a shield is not kept where the bench %s', (_, changed) => {
  expect(kept(changed)).toBe(undefined);
});

test('a shield is not kept where the one out wins with it, and the bench never meets the opponent', () => {
  expect(kept({ out: { ...CHARIZARD, hp: 1 } })).toBe(undefined);
});

/** Ancient Power costs 45 and Flamethrower 55, which `bestButton` does not bait for, 10 being all it would save. */
test('a racer baits only where the bot would', () => {
  const togekiss = {
    side: { species: 'Togekiss', cp: 2400 },
    fast: 'Charm',
    charged: ['Ancient Power', 'Flamethrower'],
    hp: 1,
    energy: 0,
  };
  const scizor = {
    side: { species: 'Scizor', cp: 1500 },
    fast: 'Bullet Punch',
    charged: ['Iron Head', 'X-Scissor'],
    hp: 0.8,
    energy: 0,
  };

  expect(
    kept({
      out: { ...CHARIZARD, hp: 0.2 },
      bench: [togekiss],
      opponent: scizor,
      shields: { ours: 1, theirs: 1 },
    }),
  ).toBe('Togekiss beats Scizor with it and not without');
});

/** Genesect's drives share their stats and types, and differ in the type of Techno Blast, so some win and some lose. */
test('a shield is not kept where the forms of one on the bench disagree', () => {
  const genesect = {
    side: { species: 'Genesect', cp: 2000 },
    fast: 'Fury Cutter',
    charged: ['X-Scissor', 'Techno Blast'],
    hp: 1,
    energy: 0,
  };

  expect(kept({ bench: [genesect], opponent: { ...MAGMAR, hp: 1 }, shields: { ours: 1, theirs: 1 } })).toBe(undefined);
});

test.each<[string, Partial<Offer>]>([
  ['the CP of the one on the bench', { bench: [{ ...VENUSAUR, side: { species: 'Venusaur', cp: null } }] }],
  ['the opponent’s charged moves', { opponent: { ...MAGMAR, charged: [] } }],
  ['the fast move of the one out', { out: { ...CHARIZARD, fast: '' } }],
])('a shield is not kept with %s unknown', (_, changed) => {
  expect(kept(changed)).toBe(undefined);
});
