/**
 * The opponent's energy counted off our bar, on a Great League Medicham against our Registeel: Psycho Cut takes 2 of
 * Registeel's 132 HP a hit and gains 9, Counter takes 6 and gains 6, so the size of the steps says which it has.
 */

import { expect, test } from 'vitest';
import { NO_STAGES, type Verdict, wouldFaint, wouldShield } from './damage.mts';
import type { Effect } from './effect.mts';
import {
  Energy,
  holding,
  Hits,
  OurEnergy,
  spare,
  untilTheirsLands,
  wornDown,
  type Matchup,
  type Standing,
} from './energy.mts';
import type { Meta } from './meta.mts';
import { DATA } from '../../testing/game-master.mts';
import type { Card } from './party.mts';

const MATCHUP: Matchup = {
  own: { species: 'Registeel', cp: 1497 },
  opponent: { species: 'Medicham', cp: 1497 },
  cap: 1500,
};

const PSYCHO_CUT = 2 / 132;
const COUNTER = 6 / 132;

/** `Energy` told the fight's time with each reading of the bar, as `countEnergy` tells it of a frame of the fight. */
class Watched extends Energy {
  override read(...reading: Parameters<Energy['read']>): void {
    const [at, , matchup] = reading;
    super.read(...reading);
    this.fought(at, matchup);
  }

  override pause(): void {
    super.pause();
    this.stood();
  }
}

/** A bar read at `hp` every 100ms for 200ms from `at`: long enough to have come to rest there. */
function rest(energy: Pick<Energy, 'read'>, at: number, hp: number, matchup = MATCHUP, effect?: Effect): void {
  for (let t = 0; t <= 200; t += 100) {
    energy.read(at + t, hp, matchup, () => effect);
  }
}

/**
 * A bar read every `every` ms through `hits` seconds, a hit taking `step` off it each second, from `from`, and read on
 * after the last until it has come to rest, the game calling each `effect`.
 */
function fight(
  energy: Pick<Energy, 'read'>,
  { from = 1, step, hits, start = 0, every = 100, effect }: Fight,
  matchup = MATCHUP,
): number {
  let hp = from;
  let at = start;

  for (let hit = 0; hit < hits; hit++) {
    for (let t = 0; t < 1000; t += every) {
      energy.read(at + t, hp, matchup, () => effect);
    }

    hp -= step;
    at += 1000;
  }

  rest(energy, at, hp, matchup, effect);

  return hp;
}

interface Fight {
  from?: number;
  step: number;
  hits: number;
  start?: number;
  every?: number;
  effect?: Effect | undefined;
}

test('nothing has landed yet: no energy, counted by the fast move gaining it fastest', () => {
  const energy = new Watched(DATA);

  energy.read(0, 1, MATCHUP);

  expect(energy.estimate(MATCHUP)).toStrictEqual({ energy: 0, fast: 'Psycho Cut', gain: 9 });
});

test('or by the one PvPoke recommends, where it ranks the species', () => {
  const meta: Meta = {
    cup: 'all',
    cap: 1500,
    movesets: new Map([['Medicham', { fast: 'Counter', fastMoves: ['Psycho Cut', 'Counter'], chargedMoves: [] }]]),
  };
  const energy = new Watched(DATA, meta);

  energy.read(0, 1, MATCHUP);

  expect(energy.estimate(MATCHUP)?.fast).toBe('Counter');
});

test.each([
  ['Psycho Cut', 9, PSYCHO_CUT, 63],
  ['Counter', 6, COUNTER, 42],
])('seven hits of %s are told by their size and gain %s each', (fast, gain, step, total) => {
  const energy = new Watched(DATA);

  fight(energy, { step, hits: 7 });

  expect(energy.estimate(MATCHUP)).toStrictEqual({ energy: total, fast, gain });
});

test('hits run together between readings are counted by the step measured before them', () => {
  const energy = new Watched(DATA);
  const hp = fight(energy, { step: COUNTER, hits: 3 });

  // Four more, two between each time the bar is read: no clean step among them, but the HP they took is four of the
  // three's.
  rest(energy, 5000, hp - 2 * COUNTER);
  rest(energy, 7000, hp - 4 * COUNTER);

  expect(energy.estimate(MATCHUP)?.energy).toBe(42);
});

test('no more than a full bar of energy, however many hits land', () => {
  const energy = new Watched(DATA);

  fight(energy, { step: PSYCHO_CUT, hits: 15 });

  expect(energy.estimate(MATCHUP)?.energy).toBe(100);
});

test('what is lost across a pause is no fast move’s', () => {
  const energy = new Watched(DATA);
  const hp = fight(energy, { step: COUNTER, hits: 2 });

  energy.pause();
  energy.read(5000, hp - 0.4, MATCHUP);
  energy.read(5100, hp - 0.4, MATCHUP);

  expect(energy.estimate(MATCHUP)?.energy).toBe(12);
});

test('nor is what the bar goes on losing after it, until it holds', () => {
  const energy = new Watched(DATA);
  const hp = fight(energy, { step: COUNTER, hits: 2 });

  // A charged hit draining the bar 3% a frame for 2s after the fight is back, then two more Counters once it has held.
  energy.threw(MATCHUP);
  energy.pause();

  for (let frame = 0; frame <= 20; frame++) {
    energy.read(5000 + frame * 100, hp - 0.03 * frame, MATCHUP);
  }

  fight(energy, { from: hp - 0.6, step: COUNTER, hits: 2, start: 7100 });

  expect(energy.estimate(MATCHUP)?.energy).toBe(12);
  expect(energy.step).toBeCloseTo(COUNTER);
});

test('a low the bar reads back above was a misread, and the hits after it still count', () => {
  const energy = new Watched(DATA);
  const hp = fight(energy, { step: COUNTER, hits: 1 });

  // 22%, as a ring drawn across our bar once had it, for long enough to come to rest, and then what it held.
  rest(energy, 1300, 0.22);
  fight(energy, { from: hp, step: COUNTER, hits: 2, start: 1600 });

  expect(energy.estimate(MATCHUP)?.energy).toBe(18);
  expect(energy.step).toBeCloseTo(COUNTER);
});

test('however many drops took it there, a hit landing meanwhile measured from before them', () => {
  const energy = new Watched(DATA);
  const hp = fight(energy, { step: COUNTER, hits: 1 });

  rest(energy, 1300, 0.4);
  rest(energy, 1600, 0.22);
  rest(energy, 1900, hp - COUNTER);

  expect(energy.estimate(MATCHUP)?.energy).toBe(12);
  expect(energy.step).toBeCloseTo(COUNTER);
});

test('but a bar wobbling back up a few points is no misread, and splits no hit', () => {
  const energy = new Watched(DATA);
  const hp = fight(energy, { step: COUNTER, hits: 1 });

  // 3 points up and back after the hit, as our Kyogre's bar read 74% and 77% in turn against Lugia.
  energy.read(1300, hp + 0.03, MATCHUP);
  energy.read(1400, hp, MATCHUP);
  energy.read(1500, hp + 0.03, MATCHUP);
  energy.read(1600, hp, MATCHUP);
  fight(energy, { from: hp, step: COUNTER, hits: 1, start: 1700 });

  expect(energy.estimate(MATCHUP)?.energy).toBe(12);
  expect(energy.step).toBeCloseTo(COUNTER);
});

test('nor does a misread low as the bar settles stand for what it settled at', () => {
  const energy = new Watched(DATA);
  const hp = fight(energy, { step: COUNTER, hits: 1 });

  energy.pause();
  energy.read(5000, 0.22, MATCHUP);
  energy.read(5100, 0.22, MATCHUP);
  fight(energy, { from: hp, step: COUNTER, hits: 2, start: 5200 });

  expect(energy.estimate(MATCHUP)?.energy).toBe(18);
});

test('a hit read short as it lands is measured to where the bar comes to rest, and the hits after it count', () => {
  const energy = new Watched(DATA);
  const hp = fight(energy, { step: COUNTER, hits: 1 });
  const rested = hp - COUNTER;

  // A frame 5 points short of where the hit leaves the bar and two within `WANDER` of it, a frame apart, as our
  // Kyogre's read 42%, 35%, 38%, 38% and then 40% against Snorlax.
  rest(energy, 1700, hp);
  energy.read(2000, rested - 0.05, MATCHUP);
  energy.read(2033, rested - 0.015, MATCHUP);
  energy.read(2066, rested - 0.015, MATCHUP);
  rest(energy, 2100, rested);
  fight(energy, { from: rested, step: COUNTER, hits: 1, start: 2400 });

  expect(energy.estimate(MATCHUP)?.energy).toBe(18);
  expect(energy.step).toBeCloseTo(COUNTER);
});

const DRAGONITES: Matchup = {
  own: { species: 'Dragonite', cp: 4287 },
  opponent: { species: 'Dragonite', cp: 4200 },
  cap: null,
};

/** How many pixels long our bar's fill is when full, at 360 wide. */
const FILL = 100.08;

/**
 * Our Dragonite against another whose Dragon Tail takes ~8% of our bar and Steel Wing ~3%, 12 energy to 5: at 92% after
 * a hit, drawn 2 points low for the first frames of a stretch, as it was in replays of a battle's video (#3213), then
 * read in whole points, one short now and again, and the next hit landing 1.5s after the last. Measured from the low,
 * it took 5%, nearer Steel Wing's.
 */
test('a hit is measured from where the bar rests, not from a low it was drawn at as the last landed', () => {
  const energy = new Watched(DATA);

  // Each a pixel of the bar's fill.
  const frames = (from: number, to: number, ...points: number[]) => {
    for (let frame = 0; from + frame * 33 < to; frame++) {
      energy.read(from + frame * 33, (points[frame % points.length] ?? NaN) / FILL, DRAGONITES);
    }
  };

  frames(0, 200, 90);
  frames(200, 1500, 92, 92, 91);
  frames(1500, 3000, 85, 84);

  expect(energy.step).toBeCloseTo(0.06);
  expect(energy.estimate(DRAGONITES)).toStrictEqual({ energy: 12, fast: 'Dragon Tail', gain: 12 });
});

test('nor is a hit left measured to a low it was drawn at for long enough to be counted', () => {
  const energy = new Watched(DATA);
  const hp = 1 - COUNTER;

  fight(energy, { step: 0, hits: 1 });
  rest(energy, 1300, hp - 0.02);
  fight(energy, { from: hp, step: COUNTER, hits: 1, start: 1600 });

  expect(energy.step).toBeCloseTo(COUNTER);
  expect(energy.estimate(MATCHUP)?.energy).toBe(12);
});

test('a misread taken back takes back what it corrected of the hit before it, which is corrected once', () => {
  const energy = new Watched(DATA);
  const hp = 1 - COUNTER;

  // The hit drawn 2 points low and then resting, a misread held for long enough to be counted, and the rest again. The
  // next hit lands with the bar unread for a second, no clean step, which leaves the first hit's alone.
  fight(energy, { step: 0, hits: 1 });
  rest(energy, 1300, hp - 0.02);
  rest(energy, 1600, hp);
  rest(energy, 1900, 0.22);
  rest(energy, 2200, hp);
  rest(energy, 3400, hp - COUNTER);

  expect(energy.step).toBeCloseTo(COUNTER);
  expect(energy.estimate(MATCHUP)?.energy).toBe(12);
});

/**
 * Dragon Breath takes 2.65% of our bar and Steel Wing 3.17%, 4 energy to 5: in whole pixels, Dragon Breath's hits read
 * as 2 or 3 of them and Steel Wing's as 3 or 4. At the median, 3, both were taken for Steel Wing, and the count was 25
 * of 44 (#3257).
 */
test.each([
  ['Dragon Breath', 0.0265, 500, 4],
  ['Steel Wing', 0.0317, 1000, 5],
])('hits less than a pixel of our bar from another fast move’s are told as %s', (fast, step, every, gain) => {
  const energy = new Watched(DATA);

  for (let hits = 0, at = 0; hits <= 11; hits++) {
    for (; at < (hits + 1) * every; at += 33) {
      energy.read(at, Math.round((1 - hits * step) * FILL) / FILL, DRAGONITES);
    }

    // One hit alone reads as 3 either way.
    if (hits > 1) {
      expect(energy.estimate(DRAGONITES), `after ${hits}`).toStrictEqual({ energy: hits * gain, fast, gain });
    }
  }
});

/**
 * Suicune's Snarl and Ice Fang take the same of our Mega Mewtwo Y's bar, 13 energy to 6, but Snarl lands every 1.5s and
 * Ice Fang every 1s. Snarl comes first among its moves, and was taken for every Ice Fang of a recorded battle (#3429).
 */
test.each([
  ['Snarl', 1500, 13, Infinity],
  ['Ice Fang', 1000, 6, 7],
])('hits of the same size are told as %s by how often they land', (fast, every, gain, told) => {
  const energy = new Energy(DATA);
  const matchup: Matchup = {
    own: { species: 'Mega Mewtwo Y', cp: 7267 },
    opponent: { species: 'Suicune', cp: 3576 },
    cap: null,
  };
  let at = 0;

  // Our bar with two pixels gone for each of `hits`, read for `ms` while the fight goes on or a charged move plays.
  const read = (hits: number, ms: number, fighting = true) => {
    for (const until = at + ms; at < until; at += 33) {
      energy.read(at, 1 - (2 * hits) / FILL, matchup);

      if (fighting) {
        energy.fought(at, matchup);
      } else {
        energy.stood();
      }
    }
  };

  for (let hits = 0; hits <= 12; hits++) {
    read(hits, every);

    // No fast move lands while the opponent's charged move plays out, our bar in view.
    if (hits === 3) {
      read(hits, 5000, false);
    }

    if (hits > 0) {
      expect(energy.estimate(matchup), `after ${hits}`).toMatchObject(
        hits < told ? { fast: 'Snarl', gain: 13 } : { energy: hits * gain, fast, gain },
      );
    }
  }

  // A throw starts the count of its energy again, and not what its fast move is told by.
  energy.threw(matchup);
  energy.pause();
  expect(energy.estimate(matchup)?.fast).toBe(fast);
});

test.each([
  ['Snarl', 1500],
  ['Ice Fang', 1000],
])('hits of the same size are told as %s over several of our switches, each just before one lands', (fast, every) => {
  const energy = new Watched(DATA);
  const out = (cp: number): Matchup => ({
    own: { species: 'Mega Mewtwo Y', cp },
    opponent: { species: 'Suicune', cp: 3576 },
    cap: null,
  });

  // Each of ours takes three hits, the first 0.2s after it comes in.
  for (let at = every - 200; at < 18 * every; at += 33) {
    const sent = Math.floor((at + 200 - every) / (3 * every));

    energy.read(at, 1 - (2 * Math.floor(at / every)) / FILL, out(sent % 2 === 0 ? 7267 : 7200));
  }

  expect(energy.estimate(out(7267))?.fast).toBe(fast);
});

/**
 * Suicune's Water Gun takes a pixel of our Mega Mewtwo Y's bar, twice a second. Counted only once two of them had made
 * a drop of two pixels, 19 pixels lost were counted as eight hits, each as Snarl's 13 energy to Water Gun's 3 (#3260).
 */
test('hits of a pixel each are counted one by one', () => {
  const energy = new Watched(DATA);
  const matchup: Matchup = {
    own: { species: 'Mega Mewtwo Y', cp: 7267 },
    opponent: { species: 'Suicune', cp: 3576 },
    cap: null,
  };

  for (let hits = 0, at = 0; hits <= 8; hits++) {
    for (; at < (hits + 1) * 500; at += 33) {
      energy.read(at, (100 - hits) / FILL, matchup);
    }
  }

  expect(energy.estimate(matchup)).toStrictEqual({ energy: 24, fast: 'Water Gun', gain: 3 });
});

test('but a pixel lost after a larger hit is not taken for another', () => {
  const energy = new Watched(DATA);

  // Three Dragon Tails of 8 pixels, 1.5s apart, the last two of each coming off the bar later one by one, as our
  // Zamazenta's read 91, 86, 85 and then 84 against a Dragonite. Read on for longer than three take, so that `most`
  // leaves room for one too many.
  for (let at = 0; at < 9000; at += 33) {
    const hits = Math.min(3, Math.floor(at / 1500));
    const late = hits > 0 ? [200, 600].filter((ms) => at - 1500 * hits < ms).length : 0;

    energy.read(at, (100 - 8 * hits + late) / FILL, DRAGONITES);
  }

  // The first late pixel is within a turn of its hit, and so part of it. The second could be a hit of its own.
  expect(energy.step).toBeCloseTo(7 / FILL, 6);
  expect(energy.most(DRAGONITES)).toBeGreaterThan(36);
  expect(energy.estimate(DRAGONITES)).toStrictEqual({ energy: 36, fast: 'Dragon Tail', gain: 12 });
});

test('and one the bar came back from is taken off the hit it was added to', () => {
  const energy = new Watched(DATA);

  // Two Dragon Tails of 8 pixels, the bar reading one lower for a while after the first.
  [100, 92, 91, 92, 84].forEach((pixels, i) => rest(energy, i * 300, pixels / FILL, DRAGONITES));

  expect(energy.step).toBeCloseTo(8 / FILL, 6);
});

test('nor is a pixel lost before any larger hit', () => {
  const energy = new Watched(DATA);

  rest(energy, 0, 100 / FILL, DRAGONITES);
  rest(energy, 300, 99 / FILL, DRAGONITES);

  expect(energy.step).toBe(undefined);
  expect(energy.estimate(DRAGONITES)?.energy).toBe(0);
});

// The second pixel is found to have been no hit once the bar is back up. Left as a step of nothing, it would have a hit
// measured at half a pixel. The drop after it comes too long after the last reading to be a clean step.
test('nor is a pixel lost beside one the bar came back from', () => {
  const energy = new Watched(DATA);

  [100, 99, 98, 99].forEach((pixels, i) => rest(energy, i * 300, pixels / FILL, DRAGONITES));
  rest(energy, 1800, 91 / FILL, DRAGONITES);

  expect(energy.step).toBe(undefined);
});

test('a hit is measured by those of its own size, one far off being no part of it', () => {
  const energy = new Watched(DATA);
  const hp = fight(energy, { step: COUNTER, hits: 3 });

  fight(energy, { from: hp, step: 2 * COUNTER, hits: 1, start: 3300 });

  expect(energy.step).toBeCloseTo(COUNTER, 6);
});

test('a hit yet to rest as the fight pauses is counted all the same', () => {
  const energy = new Watched(DATA);
  const hp = fight(energy, { step: COUNTER, hits: 2 });

  energy.read(3000, hp - COUNTER, MATCHUP);
  energy.pause();

  expect(energy.estimate(MATCHUP)?.energy).toBe(18);
});

test('a throw spends the cheapest charged move it is allowed for, from what it had', () => {
  const energy = new Watched(DATA);
  const hp = fight(energy, { step: PSYCHO_CUT, hits: 10 });

  // 90, less Power-Up Punch's 35, the cheapest of Ice Punch, Psychic, Dynamic Punch and Power-Up Punch.
  energy.threw(MATCHUP);
  expect(energy.estimate(MATCHUP)?.energy).toBe(55);

  fight(energy, { from: hp, step: PSYCHO_CUT, hits: 2, start: 20_000 });
  expect(energy.estimate(MATCHUP)?.energy).toBe(73);
});

test('its energy is kept while it is out, and a drop across our switch is not a hit', () => {
  const energy = new Watched(DATA);
  const azumarill: Matchup = { ...MATCHUP, own: { species: 'Azumarill', cp: 1499 } };

  fight(energy, { step: COUNTER, hits: 3 });
  energy.read(4000, 0.8, azumarill);
  energy.read(4100, 0.8, azumarill);

  expect(energy.estimate(azumarill)?.energy).toBe(18);
  expect(energy.estimate({ ...MATCHUP, opponent: { species: 'Registeel', cp: 1497 } })?.energy, 'a newcomer').toBe(0);
});

test('a hit yet to rest as our switch starts another stretch is counted to the one it landed in', () => {
  const energy = new Watched(DATA);
  const azumarill: Matchup = { ...MATCHUP, own: { species: 'Azumarill', cp: 1499 } };
  const hp = fight(energy, { step: COUNTER, hits: 2 });

  energy.read(3000, hp - COUNTER, MATCHUP);
  rest(energy, 3100, 0.8, azumarill);

  expect(energy.estimate(azumarill)?.energy).toBe(18);
});

test('nothing is counted for an opponent not named, nor HP lost that nothing says how many hits held', () => {
  const energy = new Watched(DATA);
  const unnamed: Matchup = { ...MATCHUP, opponent: { species: null, cp: 1497 } };
  const uncapped: Matchup = { ...MATCHUP, opponent: { species: 'Medicham', cp: null }, cap: null };

  energy.read(0, 1, unnamed);
  expect(energy.estimate(unnamed)).toBe(null);

  // Read 2.5s apart, so no clean step, and with Medicham's CP unread and no cap to take it as, no build to say what a
  // hit takes.
  energy.read(0, 1, uncapped);
  rest(energy, 2500, 0.9, uncapped);
  expect(energy.estimate(uncapped)).toBe(null);
});

test.each(['own', 'opponent'] as const)(
  'HP lost while the %s CP went unread is counted by the build it gives once read',
  (side) => {
    const energy = new Watched(DATA);
    const read: Matchup = { ...MATCHUP, cap: null };
    const unread: Matchup = { ...read, [side]: { ...MATCHUP[side], cp: null } };

    // Two hits with no time to come to rest, and so no clean step: the opponent goes unnamed for a frame after the
    // first, and the CP is read 50ms after the second.
    rest(energy, 0, 1, unread);
    energy.read(1000, 1 - PSYCHO_CUT, unread);
    energy.read(1050, 1 - PSYCHO_CUT, { ...unread, opponent: { species: null, cp: null } });
    energy.read(1100, 1 - PSYCHO_CUT, unread);
    rest(energy, 1200, 1 - PSYCHO_CUT, unread);
    rest(energy, 1500, 1 - PSYCHO_CUT, unread);
    energy.read(2000, 1 - 2 * PSYCHO_CUT, unread);
    expect(energy.estimate(unread), 'with no build to say what a hit takes').toBe(null);

    fight(energy, { from: 1 - 2 * PSYCHO_CUT, step: PSYCHO_CUT, hits: 3, start: 2050 }, read);
    expect(energy.estimate(read)).toStrictEqual({ energy: 45, fast: 'Psycho Cut', gain: 9 });
  },
);

test('the banner settles what a throw cost: the move named rather than the cheapest', () => {
  const energy = new Watched(DATA);
  const hp = fight(energy, { step: PSYCHO_CUT, hits: 10 });

  energy.threw(MATCHUP);
  fight(energy, { from: hp, step: PSYCHO_CUT, hits: 2, start: 20_000 });

  // 90 less Dynamic Punch's 45 rather than Power-Up Punch's 35, and the two hits since.
  energy.named('Medicham', 'Dynamic Punch');
  expect(energy.estimate(MATCHUP)?.energy).toBe(63);

  energy.named('Medicham', 'Psychic');
  expect(energy.estimate(MATCHUP)?.energy, 'a throw is settled once').toBe(63);
});

test('a move named that cost more than was counted leaves nothing: the count was short', () => {
  const energy = new Watched(DATA);

  fight(energy, { step: PSYCHO_CUT, hits: 4 });
  energy.threw(MATCHUP);
  energy.named('Medicham', 'Psychic');

  expect(energy.estimate(MATCHUP)?.energy).toBe(0);
});

test('once both of its moves have been seen, a throw is the cheaper of them', () => {
  const energy = new Watched(DATA);

  fight(energy, { step: PSYCHO_CUT, hits: 10 });
  energy.threw(MATCHUP, new Set(['Ice Punch', 'Psychic']));

  expect(energy.estimate(MATCHUP)?.energy, '90 less Ice Punch’s 40').toBe(50);
});

test('one move seen is the cheapest where it is cheaper than those its players run', () => {
  const meta: Meta = {
    cup: 'all',
    cap: 1500,
    movesets: new Map([
      ['Medicham', { fast: 'Psycho Cut', fastMoves: ['Psycho Cut'], chargedMoves: ['Ice Punch', 'Dynamic Punch'] }],
    ]),
  };
  const energy = new Watched(DATA, meta);

  fight(energy, { step: PSYCHO_CUT, hits: 10 });
  energy.threw(MATCHUP, new Set(['Power-Up Punch']));

  expect(energy.estimate(MATCHUP)?.energy, '90 less Power-Up Punch’s 35, not Ice Punch’s 40').toBe(55);
});

/** The fight seen every 100ms from `from` to `to`, as `run.mts` tells `Energy` of each frame of it. */
function fought(energy: Pick<Energy, 'fought'>, from: number, to: number, matchup = MATCHUP): void {
  for (let at = from; at <= to; at += 100) {
    energy.fought(at, matchup);
  }
}

test('the most it can hold is a fast move for each the fight’s time could have held, whatever our bar shows', () => {
  const energy = new Energy(DATA);
  const azumarill: Matchup = { ...MATCHUP, opponent: { species: 'Azumarill', cp: 1499 } };

  fought(energy, 0, 4500);
  expect(energy.most(MATCHUP), 'four Psycho Cuts of 2 turns, the fifth not yet landed').toBe(36);
  expect(energy.estimate(MATCHUP)?.energy, 'none of them seen on our bar').toBe(0);

  energy.stood();
  fought(energy, 10_000, 10_400);
  expect(energy.most(MATCHUP), 'a second of the time across a stand').toBe(45);
  fought(energy, 10_500, 10_600);
  expect(energy.most(MATCHUP)).toBe(54);

  energy.stood();
  fought(energy, 20_000, 30_000, azumarill);
  expect(energy.most(MATCHUP), 'nothing of the time another is out').toBe(54);

  energy.stood();
  fought(energy, 40_000, 60_000);
  expect(energy.most(MATCHUP), 'capped').toBe(100);
});

/**
 * Medicham throws Ice Punch, 40 energy, the moment its Psycho Cuts have paid for it, and after each throw they go on
 * for 0.9s before the HUD shows the fight. Uncounted, each 0.9s would leave the most a Psycho Cut further short
 * (#3902).
 */
test('the most is never short of what is thrown, however often the fight is back before the HUD shows it', () => {
  const energy = new Energy(DATA);
  let back = 0;
  let held = 0;

  for (const [thrown, unseen] of [0, 900, 900, 900].entries()) {
    const cuts = Math.ceil((40 - held) / 9);
    const at = back + cuts * 1000;

    fought(energy, back + unseen, at);
    held += cuts * 9;
    expect(energy.most(MATCHUP), `throw ${thrown + 1}`).toBeGreaterThanOrEqual(held);

    energy.threw(MATCHUP);
    energy.named('Medicham', 'Ice Punch');
    energy.stood();
    held -= 40;
    back = at + 10_000;
  }
});

test('a newcomer may have had the time before its name was read', () => {
  const energy = new Energy(DATA);

  energy.cameIn('Medicham', 2000);
  fought(energy, 0, 1000);
  expect(energy.most(MATCHUP), 'three Psycho Cuts, two of them unnamed').toBe(27);
});

// Mewtwo's hits on our Dragonite landing once a second, as Psycho Cut does, and each taking 4% of its bar where no
// build of Mewtwo's takes more than 2.7%. The bar goes unread for 800ms as each lands, so none is a clean step to go by
// instead, and uncapped the six counted 81.
test('counts no more than the fight’s time allows, however much our bar falls', () => {
  const matchup: Matchup = {
    own: { species: 'Dragonite', cp: 4287 },
    opponent: { species: 'Mewtwo', cp: 4724 },
    cap: null,
  };
  const energy = new Watched(DATA);

  rest(energy, 0, 1, matchup);

  for (let hit = 1; hit <= 6; hit++) {
    rest(energy, hit * 1000, 1 - 0.04 * hit, matchup);
  }

  expect(energy.step).toBe(undefined);
  expect(energy.most(matchup)).toBe(54);
  expect(energy.estimate(matchup)).toStrictEqual({ energy: 54, fast: 'Psycho Cut', gain: 9 });

  // Settled at what the time allowed, less the move's own cost.
  energy.threw(matchup);
  energy.named('Mewtwo', 'Shadow Ball');
  expect(energy.estimate(matchup)?.energy).toBe(4);
});

test('the time an opponent is out unnamed goes to the next one named', () => {
  const energy = new Energy(DATA);
  const unnamed: Matchup = { ...MATCHUP, opponent: { species: null, cp: 1497 } };

  fought(energy, 0, 2900, unnamed);
  expect(energy.most(unnamed)).toBe(undefined);

  fought(energy, 3000, 3000);
  expect(energy.most(MATCHUP)).toBe(27);
});

test('a throw settles the most it kept by the cheapest move it could be, and the banner by the move named', () => {
  const energy = new Energy(DATA);

  fought(energy, 0, 10_000);
  energy.threw(MATCHUP);
  expect(energy.most(MATCHUP), '90 less Power-Up Punch’s 35').toBe(55);

  energy.named('Medicham', 'Dynamic Punch');
  expect(energy.most(MATCHUP), '90 less Dynamic Punch’s 45').toBe(45);

  energy.stood();
  fought(energy, 20_000, 21_000);
  expect(energy.most(MATCHUP), 'and two Psycho Cuts since, one of them before the HUD was back').toBe(63);
  expect(energy.estimate(MATCHUP)?.energy, 'the count on its own reckoning').toBe(0);
});

test('an opponent CP unread is counted as the cap until it is read', () => {
  const at = (cp: number | null): Matchup => ({ ...MATCHUP, opponent: { species: 'Medicham', cp } });

  const estimate = (matchup: Matchup, then = matchup) => {
    const energy = new Watched(DATA);

    // Read 5s apart, so no clean step: what a hit takes is the model's.
    energy.read(0, 1, matchup);
    rest(energy, 5000, 0.96, matchup);
    energy.read(5300, 0.96, then);

    return energy.estimate(then);
  };

  expect(estimate(at(null))?.energy, 'at the cap, three Psycho Cuts of 2 HP').toBe(27);
  expect(estimate(at(null))).toStrictEqual(estimate(at(1500)));
  expect(estimate(at(null), at(400))?.energy, 'at the CP read, five of 1 HP').toBe(45);
  expect(estimate(at(null), at(400))).toStrictEqual(estimate(at(400)));
});

test('our CP unread is counted as its party card’s, or not at all without one', () => {
  const unread: Matchup = { ...MATCHUP, own: { ...MATCHUP.own, cp: null } };

  const estimate = (party: readonly Card[], matchup: Matchup) => {
    const energy = new Watched(DATA, null, party);

    // Read 5s apart, so no clean step: what a hit takes is the model's.
    energy.read(0, 1, matchup);
    rest(energy, 5000, 0.96, matchup);

    return energy.estimate(matchup);
  };

  expect(estimate([MATCHUP.own], unread)).toStrictEqual(estimate([], MATCHUP));
  expect(estimate([], MATCHUP)?.energy).toBeGreaterThan(0);
  expect(estimate([{ ...MATCHUP.own, cp: null }], unread)).toBe(null);
});

test('steps measured before a CP was read do not stop later ones from telling the fast move', () => {
  const energy = new Watched(DATA);
  const unread: Matchup = { ...MATCHUP, opponent: { species: 'Medicham', cp: null }, cap: null };

  // Counter's steps with Medicham's CP not yet read and no cap to take it as, which no build can check, and then with
  // it read.
  const hp = fight(energy, { step: COUNTER, hits: 3 }, unread);
  fight(energy, { from: hp, step: COUNTER, hits: 3, start: 5000 });

  expect(energy.estimate(MATCHUP)?.fast).toBe('Counter');
});

test('what one hit takes is the median clean step, for this matchup only', () => {
  const energy = new Watched(DATA);
  const hits = new Hits();

  expect([energy.step, hits.step], 'before any step').toEqual([undefined, undefined]);

  fight(energy, { step: COUNTER, hits: 3 });
  fight(hits, { step: PSYCHO_CUT, hits: 3 });

  expect(energy.step).toBeCloseTo(COUNTER);
  expect(hits.step).toBeCloseTo(PSYCHO_CUT);

  const azumarill: Matchup = { ...MATCHUP, own: { species: 'Azumarill', cp: 1499 } };

  energy.read(4000, 0.8, azumarill);
  hits.read(4000, 0.8, azumarill);
  expect([energy.step, hits.step], 'a newcomer of ours').toEqual([undefined, undefined]);

  hits.read(4100, 0.7, { ...MATCHUP, opponent: { species: null, cp: null } });
  expect(hits.step, 'an opponent not named').toBe(undefined);
});

/**
 * Counter measured taking 4.5% of Registeel a hit: within one of it, with the bar's 2 points, the next would faint us,
 * and short of that it would not.
 */
test.each([
  [0.06, 'their next fast move would faint us, one taking ~5% with 6% left'],
  [0.07, undefined],
])('with a hit measured and %f left, the next fast move would faint us: %s', (hp, said) => {
  const energy = new Watched(DATA);

  fight(energy, { step: COUNTER, hits: 3 });

  expect(energy.fastFaints(MATCHUP, hp)).toBe(said);
});

/**
 * A shadow Medicham's Counter, a fifth harder than the model has any Counter, with our defense at −2: 8.2% of Registeel
 * a hit to the model's 6.8%. Where the stages have moved the hit, the larger of the two counts, and that is the step.
 */
test('a hit measured larger than the model outweighs it', () => {
  const meta: Meta = {
    cup: 'all',
    cap: 1500,
    movesets: new Map([['Medicham', { fast: 'Counter', fastMoves: ['Psycho Cut', 'Counter'], chargedMoves: [] }]]),
  };
  const energy = new Watched(DATA, meta);
  const lowered = { own: { attack: 0, defense: -2 }, their: { attack: 0, defense: 0 } };

  fight(energy, { step: (9 / 132) * 1.2, hits: 3 });

  expect(energy.fastFaints(MATCHUP, 0.1, lowered)).toBe(
    'their next fast move would faint us, one taking ~8% with 10% left',
  );
});

/**
 * With no hit measured, the model's for the fast move it is counted by, the one PvPoke recommends: Counter takes 4.5%,
 * and Psycho Cut 1.5%.
 */
test.each([
  ['Counter', 0.06, 'their next fast move would faint us, Counter modelled at ~5% with 6% left'],
  ['Counter', 0.07, undefined],
  ['Psycho Cut', 0.06, undefined],
  ['Psycho Cut', 0.03, 'their next fast move would faint us, Psycho Cut modelled at ~2% with 3% left'],
])('with no hit measured, %s is modelled against %f left: %s', (fast, hp, said) => {
  const meta: Meta = {
    cup: 'all',
    cap: 1500,
    movesets: new Map([['Medicham', { fast, fastMoves: ['Psycho Cut', 'Counter'], chargedMoves: [] }]]),
  };
  const energy = new Watched(DATA, meta);

  energy.read(0, hp, MATCHUP);

  expect(energy.fastFaints(MATCHUP, hp)).toBe(said);
});

/**
 * Our defense at −2, as Close Combat leaves it, takes Counter's hit from 4.5% to 6.8%: modelled so where no hit has
 * been measured, and over a step measured before the drop, which the stretch does not start again for.
 */
test.each([
  ['no hit measured', 0],
  ['a hit measured before our defense fell', 3],
])('with %s, a fast move is weighed at the stages that move it', (_, hits) => {
  const meta: Meta = {
    cup: 'all',
    cap: 1500,
    movesets: new Map([['Medicham', { fast: 'Counter', fastMoves: ['Psycho Cut', 'Counter'], chargedMoves: [] }]]),
  };
  const energy = new Watched(DATA, meta);
  const lowered = { own: { attack: 0, defense: -2 }, their: { attack: 0, defense: 0 } };

  fight(energy, { step: COUNTER, hits });

  expect(energy.fastFaints(MATCHUP, 0.08), 'at no stages').toBe(undefined);
  expect(energy.fastFaints(MATCHUP, 0.08, lowered)).toBe(
    'their next fast move would faint us, Counter modelled at ~7% with 8% left',
  );
});

/**
 * A White Kyurem's Ice Fang takes as much of our Kyogre's bar as a Black Kyurem's Shadow Claw, both in two turns and
 * off the same two types, and gains it 6 energy to 8. Only White Kyurem has Fusion Flare.
 */
const KYUREM: Matchup = {
  own: { species: 'Kyogre', cp: 4107 },
  opponent: { species: 'Kyurem', cp: 4500, types: ['Dragon', 'Ice'] },
  cap: null,
};

test('a charged move named leaves the fast moves of the forms that have it', () => {
  const energy = new Watched(DATA);

  fight(energy, { step: 0.0281, hits: 5 }, KYUREM);
  expect(energy.estimate(KYUREM)).toStrictEqual({ energy: 40, fast: 'Shadow Claw', gain: 8 });

  energy.named('Kyurem', 'Fusion Flare');
  expect(energy.estimate(KYUREM)).toStrictEqual({ energy: 30, fast: 'Ice Fang', gain: 6 });
});

test('a throw spends the cheapest charged move of the forms that have those named', () => {
  const energy = new Watched(DATA);

  energy.named('Kyurem', 'Fusion Flare');
  fight(energy, { step: 0.0281, hits: 10 }, KYUREM);
  energy.threw(KYUREM, new Set(['Fusion Flare']));

  expect(energy.estimate(KYUREM)?.energy, '60 less Fusion Flare’s 45, not Glaciate’s 40').toBe(15);
});

/**
 * Metagross's Bullet Punch takes 2.94% of our Mega Mewtwo Y's bar and its Shadow Claw 3.43%, half a pixel apart and
 * both in two turns, so either can measure as the other (#3765). The game calls Shadow Claw super effective on it, and
 * says nothing of Bullet Punch.
 */
test.each([
  ['is not read', 0.0294, undefined, 'Bullet Punch'],
  ['is not read', 0.0343, undefined, 'Shadow Claw'],
  ['is that they are super effective', 0.0294, 1, 'Shadow Claw'],
  ['is nothing', 0.0343, 0, 'Bullet Punch'],
] as const)('where what the game says of its hits %s, at %f each, with %s: %s', (_, step, effect, fast) => {
  const metagross: Matchup = {
    own: { species: 'Mega Mewtwo Y', cp: 7267 },
    opponent: { species: 'Metagross', cp: 3791 },
    cap: null,
  };
  const fastMoves = ['Shadow Claw', 'Fury Cutter', 'Bullet Punch'];
  const energy = new Watched(DATA, {
    cup: 'mega',
    cap: null,
    movesets: new Map([['Metagross', { fast: 'Shadow Claw', fastMoves, chargedMoves: [] }]]),
  });

  fight(energy, { step, hits: 6, effect }, metagross);

  expect(energy.estimate(metagross)?.fast).toBe(fast);
});

/** One hit's text read wrong, as one still up from a charged move, rules the right move out no longer than that. */
test('a hit the game is misread as calling something else is outweighed by those after it', () => {
  const energy = new Watched(DATA);

  const hp = fight(energy, { step: 0.0281, hits: 1, effect: 0 }, KYUREM);
  expect(energy.estimate(KYUREM)?.fast).toBe('Shadow Claw');

  fight(energy, { from: hp, step: 0.0281, hits: 2, start: 1300, effect: -1 }, KYUREM);
  expect(energy.estimate(KYUREM)?.fast).toBe('Ice Fang');
});

/**
 * A bar shaken by a hit, or by nothing, can rest short for long enough to be counted as one, and be called something.
 * Called −1 twice, the one hit there was would rule Shadow Claw out until five more were called nothing.
 */
test.each([
  ['no hit', 1, undefined],
  ['a hit, which is called once', 1 - 0.0281, 0],
] as const)('a drop taken back as a misread takes its call with it, leaving %s', (_, hp, effect) => {
  const energy = new Watched(DATA);

  rest(energy, 0, 1, KYUREM);
  rest(energy, 300, 0.8, KYUREM, -1);
  rest(energy, 600, hp, KYUREM, -1);
  fight(energy, { from: hp, step: 0.0281, hits: 2, start: 900, effect }, KYUREM);

  expect(energy.estimate(KYUREM)?.fast).toBe('Shadow Claw');
});

/**
 * The hit measured, which keeps a shield, is only ever one measured against the Pokémon out at no stages: never the
 * model, never a step from another pairing, as at a prompt straight after a switch, and never once the stages move.
 */
test('a hit measured is one measured against the Pokémon out, at no stages', () => {
  const energy = new Watched(DATA);
  const none = { own: NO_STAGES, their: NO_STAGES };
  const lowered = { own: { attack: 0, defense: -2 }, their: NO_STAGES };
  const azumarill: Matchup = { ...MATCHUP, opponent: { species: 'Azumarill', cp: 1497 } };

  expect(energy.measured(MATCHUP, none), 'none yet').toBe(undefined);

  fight(energy, { step: COUNTER, hits: 3 });

  expect(energy.measured(MATCHUP, none)).toBeCloseTo(COUNTER);
  expect(energy.measured(azumarill, none), 'another opponent, not yet read').toBe(undefined);
  expect(energy.measured(MATCHUP, lowered), 'our defense since lowered').toBe(undefined);
});

/**
 * The model's hit is the fast move the count goes by, at its hardest, measured or not: PvPoke's Counter where it ranks
 * Medicham, at 4.5% of Registeel, and 6.8% with our defense at −2. Nothing to model it on leaves it undefined.
 */
test('a hit modelled is the fast move counted by, at its hardest, at the stages that move it', () => {
  const meta: Meta = {
    cup: 'all',
    cap: 1500,
    movesets: new Map([['Medicham', { fast: 'Counter', fastMoves: ['Psycho Cut', 'Counter'], chargedMoves: [] }]]),
  };
  const energy = new Watched(DATA, meta);
  const lowered = { own: { attack: 0, defense: -2 }, their: NO_STAGES };
  const uncapped: Matchup = { ...MATCHUP, opponent: { species: 'Medicham', cp: null }, cap: null };

  expect(energy.modelled(MATCHUP)).toEqual({ fast: 'Counter', share: COUNTER });
  expect(energy.modelled(MATCHUP, lowered)?.share).toBeCloseTo(9 / 132);
  expect(energy.modelled({ ...MATCHUP, opponent: { species: null, cp: 1497 } }), 'unnamed').toBe(undefined);
  expect(energy.modelled(uncapped), 'their CP unread, with no cap to take it as').toBe(undefined);
});

/**
 * The GO Battle League battle of 2026-11-10 at 141.7s: Melmetal, CP 4045, threw at our Mewtwo at 98% five seconds
 * after it was sent in, with 27 counted, so Double Iron Bash, 35, the hardest it could afford beside the Dynamic Punch
 * seen, 45. No Thunder Shock had been measured on Mewtwo, and the shield was taken. Live it was a Mega Mewtwo Y, which
 * is built as plain Mewtwo until #1028; a plain one at CP 4724 is built much as it was, and the hit priced the same.
 * Modelled, a Thunder Shock takes 2.1% of it: five before the next Double Iron Bash are 10%, twice that less than the
 * 64% the hit would leave, and the shield is kept.
 */
test('the model keeps a shield where no fast move has been measured on the Pokémon just sent in', () => {
  const meta: Meta = {
    cup: 'all',
    cap: null,
    movesets: new Map([
      [
        'Melmetal',
        { fast: 'Thunder Shock', fastMoves: ['Thunder Shock'], chargedMoves: ['Double Iron Bash', 'Dynamic Punch'] },
      ],
    ]),
  };
  const own = { species: 'Mewtwo', cp: 4724 };
  const opponent = { species: 'Melmetal', cp: 4045 };
  const matchup: Matchup = { own, opponent, cap: null };
  const energy = new Watched(DATA, meta);

  energy.read(0, 0.98, matchup);

  const verdict = wouldFaint(DATA, own, opponent, 0.98, null, {
    meta,
    seen: new Set(['Dynamic Punch']),
    affordable: 36,
  });
  const cycle = { step: energy.step, estimate: { energy: 27, gain: 9 } };

  expect(wouldShield(DATA, verdict, 0.98, 2, cycle), 'as live').toEqual({
    shield: true,
    why: 'Double Iron Bash would take ~34%, with 98% left, the hardest 36 energy affords; their fast moves unmeasured',
  });
  expect(wouldShield(DATA, verdict, 0.98, 2, { ...cycle, modelled: energy.modelled(matchup) })).toEqual({
    shield: false,
    why:
      'Double Iron Bash would take ~34%, with 98% left, the hardest 36 energy affords; leaves ~64%, more than 2 × ' +
      'the ~10% of 5 fast moves before their next charged move, Thunder Shock modelled at ~2% a hit',
  });
});

test('nothing is told of a fast move where our HP or a build to model it on is unknown', () => {
  const energy = new Watched(DATA);
  const uncapped: Matchup = { ...MATCHUP, opponent: { species: 'Medicham', cp: null }, cap: null };

  expect(energy.fastFaints(MATCHUP, null), 'our HP unread').toBe(undefined);
  expect(energy.fastFaints(uncapped, 0.01), 'their CP unread, with no cap to take it as').toBe(undefined);
  expect(energy.fastFaints({ ...MATCHUP, opponent: { species: null, cp: 1497 } }, 0.01), 'unnamed').toBe(undefined);
});

/**
 * The Ultra League footage that asked for the hold: Galarian Moltres with Brave Bird and Fly lit, against a Giratina at
 * 15% with no shields left and Mewtwo to come. Sucker Punch takes 4.3% of a rank-1 Altered Giratina, so four of them
 * finish it, two turns each; Dragon Breath takes 1.3% of Moltres, gaining 4 in one turn. So eight of Giratina's land
 * meanwhile and one for the count, 36 energy, short of the 45 that Ancient Power, its cheapest, costs.
 */
const FOOTAGE: Standing = {
  matchup: {
    own: { species: 'Moltres', cp: 2500, types: ['Dark', 'Flying'] },
    opponent: { species: 'Giratina', cp: 2500 },
    cap: 2500,
  },
  hp: { own: 0.6, opponent: 0.15 },
  shields: 0,
  left: 2,
  steps: { ours: 0.043, theirs: 0.013 },
  estimate: { energy: 0, fast: 'Dragon Breath', gain: 4 },
};

test('holds the charged moves where fast moves finish the opponent before it can throw', () => {
  expect(spare(DATA, FOOTAGE)).toBe('fast moves finish Giratina at 15%');
});

test.each<[string, Partial<Standing>]>([
  ['its shield left', { shields: 1 }],
  ['its last Pokémon', { left: 1 }],
  ['its Poké Balls unread', { left: null }],
  ['no hit of ours measured', { steps: { ours: undefined, theirs: 0.013 } }],
  ['no hit of theirs measured', { steps: { ours: 0.043, theirs: undefined } }],
  ['its energy uncounted', { estimate: null }],
  ['its HP unread', { hp: { own: 0.6, opponent: null } }],
  ['six hits to go', { hp: { own: 0.6, opponent: 0.2 } }],
  ['45 energy by the time they land', { estimate: { energy: 9, fast: 'Dragon Breath', gain: 4 } }],
  ['fast moves that would faint us first', { hp: { own: 0.12, opponent: 0.15 } }],
  ['our species unread', { matchup: { ...FOOTAGE.matchup, own: { species: null, cp: 2500 } } }],
])('throws with %s', (_, change) => {
  expect(spare(DATA, { ...FOOTAGE, ...change })).toBe(undefined);
});

test('counts its fast moves by the turns ours take, never fewer than ours', () => {
  // 10 energy and five Dragon Breaths, one a hit of ours and one for the count, would be 30. By the turns, nine land.
  expect(spare(DATA, { ...FOOTAGE, estimate: { energy: 10, fast: 'Dragon Breath', gain: 4 } })).toBe(undefined);

  // Dragon Tail's three turns land fewer than our four hits, which are counted instead: five of its 12, 60 energy.
  expect(spare(DATA, { ...FOOTAGE, estimate: { energy: 0, fast: 'Dragon Tail', gain: 12 } })).toBe(undefined);
});

/**
 * A Snorlax with the hits of the footage's Moltres. Taken to have Yawn, the longest of its fast moves at four turns,
 * its four hits let 16 Dragon Breaths land, 68 energy with the one for the count. With its Lick read off its card's
 * panel, at one turn, four land, 20 with the one for the count, short of Ancient Power's 45.
 */
test('counts its fast moves by the turns of ours as its card’s panel was read', () => {
  const snorlax: Standing = { ...FOOTAGE, matchup: { ...FOOTAGE.matchup, own: { species: 'Snorlax', cp: 2500 } } };

  expect(spare(DATA, snorlax)).toBe(undefined);
  expect(spare(DATA, { ...snorlax, fast: 'Lick' })).toBe('fast moves finish Giratina at 15%');
});

test('weighs only its two moves once both have been seen', () => {
  const standing: Standing = { ...FOOTAGE, estimate: { energy: 10, fast: 'Dragon Breath', gain: 4 } };

  expect(spare(DATA, { ...standing, seen: new Set(['Dragon Claw', 'Shadow Sneak']) }), '46 short of 50').toBe(
    'fast moves finish Giratina at 15%',
  );
});

test('weighs only the moves of the forms that have those seen', () => {
  const standing: Standing = {
    ...FOOTAGE,
    matchup: { ...FOOTAGE.matchup, opponent: { species: 'Kyurem', cp: 2500 } },
    estimate: { energy: 5, fast: 'Dragon Breath', gain: 4 },
  };

  expect(spare(DATA, standing), '41 affords Glaciate').toBe(undefined);
  expect(spare(DATA, { ...standing, seen: new Set(['Fusion Flare']) }), '41 short of 45').toBe(
    'fast moves finish Kyurem at 15%',
  );
});

/**
 * Xerneas against Garchomp, both at the CPs read in battle 2 of the Pixel 8 Pro's Master League set, 2026-10-29, where
 * Xerneas threw Close Combat with no shield left; the verdict `wouldFaint`'s for them at 50 energy counted. Earth
 * Power, the hardest that affords, would take 41% of a full bar, and Earthquake, the hardest Garchomp has, 54%: held at
 * full HP, and let go at the 55% Xerneas had, where Earthquake would take 1/1.4 of what is left. At 7 energy nothing is
 * afforded.
 */
test('with no shield left, a move lowering our defense waits for a charged move we would survive to land', () => {
  const xerneas = { species: 'Xerneas', types: ['Fairy'] };
  const worst = { name: 'Earthquake', share: 0.543 };
  const survived = {
    faints: false,
    why: 'Earth Power would take ~41%, with 100% left, the hardest 50 energy affords',
    hardest: 'Earth Power',
    afforded: 'Earth Power',
    share: 0.411,
    worst,
  };
  const landed = { faints: false, why: 'Earthquake would take ~54%, with 100% left', hardest: 'Earthquake', worst };
  const unread = { faints: true, why: 'their species unread' };
  const low = { ...survived, why: 'Earth Power would take ~41%, with 55% left, the hardest 50 energy affords' };

  // As `run.mts` asks it, with none of our shields left and one of Garchomp's Mud Shots measured off our bar.
  const shielding = (verdict: Verdict, hp: number) =>
    wouldShield(DATA, verdict, hp, 0, { step: 0.03, estimate: { energy: 41, gain: 9 } });
  const holds = (move: string, shields: number, verdict: Verdict, hp = 1, energy = 50, waited = 0) =>
    untilTheirsLands(DATA, move, xerneas, 'Garchomp', shields, verdict, shielding(verdict, hp), energy, waited);

  expect(holds('Close Combat', 0, survived)).toEqual({
    held: true,
    why: `Garchomp can afford Earth Power; ${survived.why}`,
  });
  expect(holds('Close Combat', 0, low, 0.55), 'Earthquake taking 1/1.4 of what is left').toEqual({
    held: false,
    why: `${low.why}; Earthquake would take at least 1/1.4 of what is left`,
  });
  expect(holds('Close Combat', 0, landed, 1, 7), 'the count lowered by its throw, affording nothing').toEqual({
    held: false,
    why: "7 energy affords none of Garchomp's charged moves",
  });
  expect(
    untilTheirsLands(DATA, 'Close Combat', xerneas, 'Garchomp', 0, landed, shielding(landed, 1), undefined, 0),
  ).toEqual({
    held: false,
    why: "Garchomp's energy not counted",
  });
  expect(holds('Close Combat', 1, survived), 'a shield left to take it').toBe(undefined);
  expect(holds('Moonblast', 0, survived), 'a move leaving our defense alone').toBe(undefined);
  expect(holds('Close Combat', 0, unread), 'a newcomer of theirs not yet named').toEqual({
    held: false,
    why: unread.why,
  });

  // Geomancy, 13 energy for 3 turns, fills 100 from Close Combat's 45 in 6346ms.
  expect(holds('Close Combat', 0, survived, 1, 50, 6300)?.held).toBe(true);
  expect(holds('Close Combat', 0, survived, 1, 50, 6400)).toEqual({
    held: false,
    why: "6.40s of the fight since the hold began, Xerneas's energy filling from 45 in 6.35s at the soonest",
  });

  // Galarian Moltres's Wing Attack, 8 for 2 turns, fills from Brave Bird's 55 in 5625ms.
  const moltres = { species: 'Moltres', types: ['Dark', 'Flying'] };

  expect(
    untilTheirsLands(DATA, 'Brave Bird', moltres, 'Garchomp', 0, survived, shielding(survived, 1), 50, 5600)?.held,
  ).toBe(true);
  expect(
    untilTheirsLands(DATA, 'Brave Bird', moltres, 'Garchomp', 0, survived, shielding(survived, 1), 50, 5700)?.why,
  ).toBe("5.70s of the fight since the hold began, Moltres's energy filling from 55 in 5.63s at the soonest");
  expect(
    untilTheirsLands(DATA, 'Close Combat', { species: null }, 'Garchomp', 0, survived, shielding(survived, 1), 50, 0),
    'none of our fast moves known, so no time to hold for',
  ).toEqual({ held: false, why: 'our fast moves not known' });
});

test('a hold goes on a fear of fainting, whatever weighed it', () => {
  const fear = 'their next fast move would faint us, one taking ~12% with 13% left';
  const weighed = { held: true, why: 'Garchomp can afford Earth Power; Earth Power would take ~41%, with 100% left' };

  expect(holding(weighed, []), 'as weighed').toEqual(weighed);
  expect(holding(weighed, [fear]), 'a fear lets it go').toEqual({ held: false, why: fear });
  expect(holding(undefined, [fear]), 'no hold to let go').toBe(undefined);
  expect(holding({ held: false, why: 'the time' }, [fear, 'Earthquake would faint us'])?.why).toBe(
    `${fear}; Earthquake would faint us`,
  );
});

/**
 * One of ours out first, `fast` and its charged `moves` read off its card, the second card's fast move unread and the
 * third's the same as the first's. Its labels name each button in turn, as far as `labels` go.
 */
function oursOut(fast: string, moves: readonly string[], labels: readonly (string | undefined)[]) {
  const ours = new OurEnergy(DATA, [fast, null, fast]);
  let now = 0;

  return {
    ours,
    at: () => now,

    /** `frames` of the fight at 30 a second, each showing the buttons `fills` full. */
    show: (fills: readonly (number | 'lit' | undefined)[], frames = 2, slot = 0) => {
      for (let i = 0; i < frames; i++) {
        now += 33;
        ours.read(
          slot,
          {},
          now,
          fills.map((fill, button) => ({
            move: labels[button],
            fill: fill === 'lit' ? undefined : fill,
            lit: fill === 'lit',
          })),
          moves,
        );
      }
    },
  };
}

/** Xerneas, Geomancy gaining it 13 energy each 3 turns, with Close Combat's button and then Moonblast's. */
const xerneasOut = (labels: readonly (string | undefined)[] = ['Close Combat', 'Moonblast']) =>
  oursOut('Geomancy', ['Moonblast', 'Close Combat'], labels);

test('reads our energy off how full the buttons are, per slot', () => {
  const { ours, show } = xerneasOut();
  const energy = () => ours.estimate(0)?.energy;

  show([undefined, undefined]);
  expect(energy(), 'both empty, as a battle begins').toBe(0);
  show([13 / 45, 13 / 50]);
  expect(ours.estimate(0)).toEqual({ energy: 13, fast: 'Geomancy', gain: 13 });

  show([39 / 45, 39 / 50], 1);
  expect(energy(), 'one frame alone, as a trail across the button may be').toBe(13);
  show([13 / 45, 13 / 50]);
  expect(energy()).toBe(13);
  show([undefined, 26 / 50]);
  expect(energy(), 'by the one that can be read').toBe(26);
  show([undefined, undefined]);
  expect(energy(), 'neither read, as through a flash').toBe(26);

  show(['lit', undefined]);
  expect(energy(), 'a lit move’s cost at least').toBe(45);
  show(['lit', 10 / 50]);
  expect(energy(), 'no reading short of a lit move’s cost').toBe(45);
  show(['lit', 48 / 50]);
  expect(energy()).toBe(48);

  show([0.5, 0.5], 2, 1);
  expect(ours.estimate(1), 'a card whose fast move went unread').toBe(null);
  expect(energy(), 'kept on the bench').toBe(48);

  ours.threw(0, 'Close Combat');
  expect(energy(), 'what is left after the throw').toBe(3);
});

test('waits for a reading no one fast move can have led to to hold still', () => {
  const { ours, show } = xerneasOut();
  const energy = () => ours.estimate(0)?.energy;
  const at = (read: number) => [read / 45, undefined];

  show(at(13));
  show(['lit', undefined]);
  show(at(3), 5);
  expect(energy(), 'a lit button taken for unlit, its second fill read').toBe(45);
  show(['lit', undefined], 1);
  show(at(3), 5);
  expect(energy(), 'and again, a lit frame between').toBe(45);

  ours.threw(0, 'Close Combat');

  for (let read = 44; read > 14; read--) {
    show(at(read), 1);
  }

  expect(energy(), 'a button drawn draining after a throw').toBe(0);
  show(at(13));
  expect(energy(), 'a fast move’s gain').toBe(13);

  show(at(39), 9);
  expect(energy(), 'two fast moves’, as one hidden by a flash').toBe(13);
  show(at(39), 2);
  expect(energy()).toBe(39);
  expect(ours.lights(0), 'when the second landed not being seen').toBe(undefined);

  show(at(13), 11);
  expect(energy(), 'a throw we did not see go').toBe(13);
});

test('does not take one frame handed over twice to agree with itself', () => {
  const ours = new OurEnergy(DATA, ['Geomancy']);
  const [first, second] = [{}, {}];
  const moves = ['Close Combat'];
  const buttons = [{ move: 'Close Combat', fill: 13 / 45, lit: false }];

  ours.read(0, first, 0, buttons, moves);
  ours.read(0, first, 20, buttons, moves);
  expect(ours.estimate(0)?.energy).toBe(0);
  ours.read(0, second, 33, buttons, moves);
  expect(ours.estimate(0)?.energy).toBe(13);
});

test('tells when the fast move under way began, and when it lights a button', () => {
  const { ours, at, show } = xerneasOut();

  show([26 / 45, 26 / 50], 11);
  expect(ours.lights(0), 'more than one fast move short').toBe(undefined);
  show([39 / 45, 39 / 50]);

  const rose = at();

  show([39 / 45, 39 / 50], 20);
  expect(ours.lights(0), 'from our energy last rising').toEqual({ begun: rose, at: rose + 1500, resumed: false });

  ours.hidden(at() + 33);
  ours.hidden(at() + 200);
  show([39 / 45, 39 / 50]);
  expect(ours.lights(0), 'through a fast move’s artwork').toEqual({ begun: rose, at: rose + 1500, resumed: false });

  ours.hidden(at() + 33);
  ours.hidden(at() + 300);
  expect(ours.lights(0), 'hidden for longer, the fight standing still').toBe(undefined);
  show([undefined, undefined], 1);

  const back = at();

  show([39 / 45, 39 / 50], 20);
  expect(ours.lights(0), 'from the fight coming back').toEqual({ begun: back, at: back + 1500, resumed: false });

  show([undefined, 1]);
  expect(ours.lights(0), 'read as full and yet unlit').toEqual({ begun: at(), at: at() + 1500, resumed: false });
});

/**
 * Geomancy, 3 turns of 0.5s, and Psycho Cut, 2: the turn under way as the opponent's charged move begins is played out,
 * and what is left goes on as the fight comes back.
 */
test.each<[string, string, number, number, number]>([
  ['in its first turn', 'Geomancy', 300, 500, 1000],
  ['in its second', 'Geomancy', 700, 1000, 500],
  ['in its last, which lands', 'Geomancy', 1200, 0, 1500],
  ['in its first turn', 'Psycho Cut', 400, 500, 500],
  ['in its last, which lands', 'Psycho Cut', 600, 0, 1000],
])('a fast move cut off %s goes on from there: %s, %ims in', (_, fast, into, played, left) => {
  const { ours, at, show } = oursOut(fast, ['Moonblast'], ['Moonblast']);

  show([(40 - (DATA.combat[fast]?.energy ?? 0)) / 50], 11);
  show([40 / 50]);
  ours.hidden(at() + into);
  ours.cut(at() + into + 100);
  ours.pause(at() + into + 3000);
  show([40 / 50], 1);

  const back = at();

  expect(ours.lights(0)).toEqual({ begun: back - played, at: back + left, resumed: played > 0 });
});

test.each<[string, (watched: ReturnType<typeof xerneasOut>) => void, number?, number?]>([
  ['the fight stands still for something else', () => {}],
  ['our energy has risen since, the fast move having landed', ({ ours }) => ours.cut(2000), 44],
  ['another of ours is out', ({ ours }) => ours.cut(2000), 39, 2],
])('times a whole fast move from the fight coming back where %s', (_, stopped, energy = 39, slot = 0) => {
  const watched = xerneasOut();
  const { ours, at, show } = watched;

  show([39 / 45, 39 / 50], 11, 2);
  show([26 / 45, 26 / 50], 11);
  show([39 / 45, 39 / 50]);
  ours.pause(at() + 300);
  stopped(watched);
  show([energy / 45, energy / 50], 1, slot);

  const back = at();

  show([energy / 45, energy / 50], 11, slot);
  expect(ours.lights(slot)).toEqual({ begun: back, at: back + 1500, resumed: false });
});

test('times a whole fast move from the fight coming back where ours throws after their charged move', () => {
  const moves = ['Power-Up Punch', 'Close Combat', 'Focus Blast'];
  const { ours, at, show } = oursOut('Geomancy', moves, moves);

  show(['lit', 'lit', 57 / 75], 11);
  show(['lit', 'lit', 70 / 75]);
  ours.cut(at() + 300);
  ours.threw(0, 'Power-Up Punch');
  show(['lit', 35 / 45, 35 / 75], 1);
  expect(ours.lights(0)).toEqual({ begun: at(), at: at() + 1500, resumed: false });
});

test('goes on with a fast move cut off though a frame reads as the fight, and by each charged move afresh', () => {
  const { ours, at, show } = oursOut('Geomancy', ['Moonblast'], ['Moonblast']);

  show([27 / 50], 11);
  show([40 / 50]);
  ours.pause(at() + 700);
  show([40 / 50], 1);
  ours.cut(at() + 33);
  show([40 / 50], 1);

  const back = at();

  show([40 / 50], 1);
  expect(ours.lights(0), 'in its second turn').toEqual({ begun: back - 1000, at: back + 500, resumed: true });

  show([49 / 50]);
  ours.cut(at() + 300);
  show([49 / 50], 1);
  expect(ours.lights(0), 'the next in its first').toEqual({ begun: at() - 500, at: at() + 1000, resumed: true });
});

test.each([
  [10, undefined],
  [20, 1500],
])('tells when a fast move read %i frames late was due: %s', (late, after) => {
  const { ours, at, show } = xerneasOut();

  show([13 / 45, 13 / 50]);
  show([26 / 45, 26 / 50]);

  const rose = at();

  show([26 / 45, 26 / 50], 45 + late);
  show([39 / 45, 39 / 50]);
  expect(ours.lights(0)).toEqual({ begun: at(), at: at() + 1500, due: after && rose + after, resumed: false });

  show([39 / 45, 39 / 50], 45);
  show([44 / 45, 44 / 50]);
  expect(ours.lights(0)?.due, 'the next one on time').toBe(undefined);
});

test.each<[string, (number | 'lit' | undefined)[], boolean]>([
  ['showing no fill', [undefined, 48 / 50], true],
  ['showing the second fill of one lit', [3 / 45, 48 / 50], true],
  ['read as lit', ['lit', 48 / 50], false],
  ['short of its cost', [43 / 45, 43 / 50], false],
])('tells by another a button read as unlit that our energy affords: one %s', (_, fills, afforded) => {
  const { ours, show } = xerneasOut();

  show(fills, 1);
  expect(ours.afforded).toBe(afforded);
});

test('tells when our buttons came back into view, not from a flash that washed them out for less than 0.25s', () => {
  const { ours, at, show } = xerneasOut();

  show([13 / 45, 13 / 50], 1);

  const first = at();

  show([undefined, 26 / 50], 20);
  show([undefined, undefined], 5);
  show(['lit', undefined], 1);
  expect(ours.back).toBe(first);
  show([undefined, undefined], 10);
  show([undefined, 48 / 50], 1);
  expect(ours.back).toBe(at());
});

/**
 * Mega Mewtwo Y as sent back in with 60 energy, Psystrike costing 45, Focus Blast 75 and Future Sight+ 80, its labels
 * not read yet: only its mega move's button is known, by its place in the middle.
 */
test.each<[string, (number | 'lit' | undefined)[], boolean]>([
  ['both dearer moves’ fills', [60 / 75, 60 / 80, undefined], true],
  ['the mega move’s alone', [undefined, 60 / 80, undefined], true],
  ['one it cannot place', [60 / 75, undefined, undefined], false],
  ['all three short of any cost', [42 / 75, 42 / 80, 42 / 45], false],
  ['the cheapest read as lit', [60 / 75, 60 / 80, 'lit'], false],
])('tells a button read as unlit that our energy affords before its label is read, by %s', (_, fills, afforded) => {
  const { ours, show } = oursOut(
    'Psycho Cut',
    ['Focus Blast', 'Psystrike', 'Future Sight+'],
    [undefined, 'Future Sight+', undefined],
  );

  show(fills, 1);
  expect(ours.afforded).toBe(afforded);
});

test('reads our energy and what it lights by which button is the fuller before their labels are read', () => {
  const { ours, at, show } = xerneasOut([]);
  const energy = () => ours.estimate(0)?.energy;

  show([13 / 45, 13 / 50]);
  expect(energy()).toBe(13);
  show([undefined, 26 / 50], 20);
  expect(energy(), 'one not read, so whose the other is not known').toBe(13);
  show([26 / 45, 26 / 50]);
  show([39 / 45, 39 / 50]);
  expect(energy()).toBe(39);
  expect(ours.lights(0)).toEqual({ begun: at(), at: at() + 1500, resumed: false });
  show(['lit', 48 / 50]);
  expect(energy(), 'the cheaper lit').toBe(48);
});

/**
 * Xerneas holding for Moonblast's 50 against Garchomp, whose Mud Shot, 2 turns, takes 2% a hit: from 30 energy it is
 * two Geomancy short, 6 turns, and at 5% two Mud Shots faint it in 4.
 */
test('throws rather than hold for a move our energy fills only after their fast moves faint us', () => {
  const xerneas = (energy: number) => ({ energy, fast: 'Geomancy', gain: 13 });
  const garchomp = { energy: 0, fast: 'Mud Shot', gain: 9 };

  expect(wornDown(DATA, 'Moonblast', xerneas(30), 0.05, 0.02, garchomp, 'Garchomp')).toBe(
    "Moonblast fills in 6 turns, 20 energy short; 2 of Garchomp's fast moves faint us in 4, one taking ~2% with 5% left",
  );
  expect(wornDown(DATA, 'Moonblast', xerneas(30), 0.07, 0.02, garchomp, 'Garchomp'), 'filling as we faint').toMatch(
    /^Moonblast fills in 6 turns, 20 energy short; 3 of Garchomp's fast moves faint us in 6,/,
  );
  expect(wornDown(DATA, 'Moonblast', xerneas(30), 0.09, 0.02, garchomp, 'Garchomp'), 'filling in time').toBe(undefined);
  expect(wornDown(DATA, 'Moonblast', xerneas(50), 0.05, 0.02, garchomp, 'Garchomp'), 'already afforded').toBe(
    undefined,
  );
  expect(wornDown(DATA, 'Moonblast', null, 0.05, 0.02, garchomp, 'Garchomp'), 'our energy uncounted').toBe(undefined);
  expect(wornDown(DATA, 'Moonblast', xerneas(30), 0.05, 0.02, null, 'Garchomp'), 'theirs uncounted').toBe(undefined);
  expect(wornDown(DATA, 'Moonblast', xerneas(30), null, 0.02, garchomp, 'Garchomp'), 'our HP unread').toBe(undefined);
  expect(wornDown(DATA, 'Moonblast', xerneas(30), 0.05, undefined, garchomp, 'Garchomp'), 'no hit measured').toBe(
    undefined,
  );
});
