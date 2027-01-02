/**
 * How much energy the opponent has, counted off our own HP bar: each fast move of theirs that lands takes a step off
 * it, and gains them its energy. The HUD shows neither their energy nor their fast move, so both come from the steps.
 *
 * How many hits a stretch of the fight held is the HP it took ÷ what one hit takes, and what one hit takes is measured
 * rather than modelled where it can be: the average of the clean steps, a drop between two readings too close together
 * for two hits to fall between them. That needs no IVs and no shadow bonus, which the damage model can only guess.
 * The model says which fast move a step of that size is, among those the opponent's species is allowed for, and so
 * how much energy each one gains; until a hit has been measured it stands in for the step too, at the smallest hit
 * any of its builds would land, which counts the most hits and so errs towards more energy rather than less.
 *
 * Counted per opponent Pokémon, whose energy is kept while it is switched out, and per stretch the same two Pokémon
 * face each other, a step being a fraction of whichever bar of ours it came off. HP lost across anything else — a
 * charged move, a prompt, the minigame, a banner over the HUD — is not counted, the drop across it not being a fast
 * move's, nor is what the bar goes on losing after it until it holds. A hit landing in such a gap goes uncounted with
 * it, which `most` covers. What one hit takes says too whether the next would faint us: `fastFaints`.
 *
 * The count misses hits too small for our bar to show, under a pixel of its 100, and hits landing while the bar goes
 * unread. So a charged move is ruled out by it only where the fight's time since the opponent's last throw could not
 * have paid for it either: `most`, every turn of that time going on its fast move, as a player counts the opponent's
 * energy by its fast moves' rhythm. Some of that time the HUD does not show, which is allowed for. The count goes no
 * higher than `most`, where our bar falls faster than the hits it is priced by.
 *
 * Our own fast moves' hits are measured off the opponent's bar the same way, and with the count they say whether those
 * alone finish it before it can throw, and so whether our charged moves are better kept for the next one: `spare`. And
 * the count says whether a move of ours lowering our defense is better kept until the opponent's throw has landed:
 * `untilTheirsLands`.
 *
 * Our own energy is read off the charged moves' buttons, which fill as it climbs: `OurEnergy`. With what one of their
 * fast moves takes of our bar, it says whether the move we hold for fills before those fast moves faint us: `wornDown`.
 */

import { effectiveness, type GameData } from '../../core/game-master.mts';
import { median } from '../../core/png.mts';
import {
  buildsOf,
  capped,
  hit,
  NO_STAGE_PAIR,
  type Shielding,
  type Side,
  type StagePair,
  type Verdict,
  WANDER,
} from './damage.mts';
import type { Effect } from './effect.mts';
import { JUMP, PIXEL } from './health.mts';
import type { Meta } from './meta.mts';
import type { Card } from './party.mts';
import { chargedOf, formsOf, formsWith, lowersDefense, type Shown, typesOf } from './strategy.mts';

/**
 * How long the fight can have been back before the HUD shows it, in milliseconds. After a charged move or a faint the
 * opponent's fast moves are under way again while the HUD is still to fade in. Told by its first hit after a charged
 * move in the recorded ranked battles this was chosen on: of 95 by a fast move of three turns or more, 91 landed no
 * more than this sooner than one begun as the HUD came back would have.
 */
const UNSEEN_MS = 1_000;

/** As much energy as a Pokémon can hold. */
export const FULL = 100;

/** How long a turn of a trainer battle lasts, in milliseconds, a fast move taking one to five of them. */
const TURN_MS = 500;

/**
 * How close together two readings of a bar must be for the drop between them to be one hit, in milliseconds: a fast
 * move takes at least a turn of 500ms, so two cannot both land in less.
 */
const CLEAN_MS = 500;

/**
 * The least drop of a bar that is counted, as a fraction of it: half a pixel, so that one of a whole pixel is, however
 * it rounds. A 1-power Lock-On can take less than a pixel, and is counted only once the bar has lost one.
 */
const LEAST = PIXEL / 2;

/**
 * How long a bar must hold after a pause before the next drop off it is counted, in milliseconds. A charged move's hit
 * goes on draining the bar for about 2s after the fight is back, its banner still up, a drop every reading of it: in a
 * GO Battle League run on a Pixel 4 XL, Buzzwole's fell from 98% to 38% after Dialga's Iron Head, which counted Dialga
 * 100 energy. A fast move's hit lands in one reading, and even 1-turn moves leave the bar steady longer than this
 * between them.
 */
const SETTLE_MS = 300;

/**
 * How many more hits than a fast move could have landed while the fight went on must be counted for it to be ruled out,
 * as the bar loses a pixel now and again with no hit.
 */
const SPARE_COUNT = 1;

/** How much a hit the game called each effect tells against a fast move it should have called another. */
const AGAINST: Record<Effect, number> = { [-1]: 1, 0: 0.25, 1: 1 };

/**
 * How long a bar must hold within `WANDER` of one reading after a drop before the drop is counted, in milliseconds. A
 * bar shaken with the Pokémon under it as a hit lands can read short for a frame or three before it rests: in a GO
 * Battle League run on a Pixel 4 XL, our Kyogre's read 42%, 35%, 38%, 38% and then 40% a frame apart against Snorlax.
 * Counted at once, such a drop leaves the low short of the bar, and the hits after it uncounted until the bar falls
 * below it.
 */
const REST_MS = 100;

/** The two Pokémon facing each other, and the league's cap their CPs are read against. */
export interface Matchup {
  own: Side;
  opponent: Side;
  cap: number | null;
}

const total = (steps: readonly number[]) => steps.reduce((sum, step) => sum + step, 0);

/** Whether a step is of more than one pixel, a bar being read in whole ones. */
const isLarger = (step: number) => step > 1.5 * PIXEL;

/**
 * One bar's drops as read, outside anything that pauses the fight: how much of it they have taken, and among them the
 * clean steps, each a drop from where the bar rested, coming to rest less than `CLEAN_MS` after it was last read there,
 * and so one hit.
 */
class Steps {
  /** How much of the bar fast moves have taken since this was last settled: of ours, by the opponent's throw. */
  lost = 0;

  /** What they had taken by then. */
  settled = 0;

  /** For how long the fight has gone on, in milliseconds, and for how long it had as the last of their hits counted. */
  fought = 0;
  ms = 0;

  /** Every clean step seen, which outlive a throw: they say what one hit takes. */
  steps: readonly number[] = [];

  /** What the game called each hit counted, where that was read. */
  called: readonly Effect[] = [];

  /** The bar at its lowest yet, which the next drop goes below, and when it was last read without one. */
  #low: number | null = null;
  #at = 0;

  /**
   * The readings since the bar last read as a drop, back to the latest that is `REST_MS` older than the last: where the
   * bar rests, once they run that long.
   */
  #resting: { hp: number; at: number }[] = [];

  /**
   * For each drop counted since the last pause, the reading it was measured from and what had been counted before it,
   * the clean steps and what the hits were called as they were: what taking it back restores. And where the drop was a
   * clean step, or part of one, when the bar was last read before that hit.
   */
  #before: {
    low: number;
    at: number;
    lost: number;
    steps: readonly number[];
    called: readonly Effect[];
    hitAt: number | undefined;
  }[] = [];

  /** Whether the bar is yet to hold for `SETTLE_MS` since a pause, its drops until then no fast move's. */
  #settling = false;

  /**
   * A drop yet to come to rest: the reading the bar has held within `WANDER` of, since when, and the highest it has
   * read meanwhile.
   */
  #landing: { hp: number; since: number; high: number } | undefined;

  /** `effectOf` says what the game calls a hit, and is asked only as one is counted. */
  read(at: number, hp: number, effectOf: () => Effect | undefined = () => undefined): void {
    if (this.#low === null) {
      this.#low = hp;
      this.#at = at;
      return;
    }

    // HP never comes back within a stretch, either side sent in starting another, so a low the bar snaps back from, by
    // more than `JUMP`, was a misread: each drop to it is taken back, and with none left, the bar is measured from this
    // reading. Left as the low, the misread would have no hit counted until the bar fell below it. A smaller rise is
    // left alone, the bar wobbling by 3 points at times after a hit: taken back, the hit would be measured again from
    // above to the wobble's top, and the wobble down counted as a clean step of its own, two slivers for one step.
    while (hp - this.#low > JUMP) {
      const before = this.#before.pop();
      this.#landing = undefined;
      this.#resting = [];

      if (before === undefined) {
        this.#low = hp;
        this.#at = at;
      } else {
        this.#low = before.low;
        this.#at = before.at;
        this.lost = before.lost;
        this.steps = before.steps;
        this.called = before.called;
      }
    }

    let drop = this.#low - hp;

    // Still falling from what the pause was for: the next drop is measured from wherever it comes to rest.
    if (this.#settling) {
      if (drop >= LEAST) {
        this.#low = hp;
        this.#at = at;
      } else if (at - this.#at >= SETTLE_MS) {
        this.#settling = false;
        this.#at = at;
      }

      return;
    }

    // A drop counts once the bar has come to rest, `REST_MS` within `WANDER` of one reading, and is measured to the
    // highest it read meanwhile, every misread seen having read the bar short. Back up to the low before then, it took
    // nothing; further than `WANDER` from that reading, the drop is measured to where it rests next instead, however
    // long the bar went unread between, as a frame read short is never confirmed. The reading that finds the bar rested
    // can be lower already, within `WANDER`, the next hit landed, and is a drop of its own.
    const landing = this.#landing;

    if (landing && drop >= LEAST && Math.abs(hp - landing.hp) <= WANDER) {
      landing.high = Math.max(landing.high, hp);

      if (at - landing.since < REST_MS) {
        return;
      }

      // A low drawn short by a hit as it landed is short of where the bar has rested since, by no more than `JUMP`:
      // this hit is measured from the lowest it read there, and the last, where it was a clean step, to it. From the
      // low, a Dragonite's Dragon Tail measured 5% of our bar rather than 8%, and was taken for its Steel Wing (#3213).
      // What the bar lost still runs from the low, the drop to it having counted the rest, unless none has been counted
      // since the bar was first read.
      const held = (this.#resting.at(-1)?.at ?? 0) - (this.#resting[0]?.at ?? 0) >= REST_MS;
      const from = held ? Math.max(this.#low, Math.min(...this.#resting.map((rested) => rested.hp))) : this.#low;
      const last = this.#before.at(-1);
      const low = last ? this.#low : from;

      const step = from - landing.high;
      const previous = (this.steps.at(-1) ?? 0) - (from - low);
      const clean = landing.since - this.#at < CLEAN_MS;
      const hitAt = last?.hitAt;

      // A pixel lost within a turn of a larger clean step is part of that hit, as no fast move lands twice in a turn.
      const late = hitAt !== undefined && landing.since - hitAt < TURN_MS && isLarger(previous) && !isLarger(step);

      this.#before.push({
        low,
        at: this.#at,
        lost: this.lost,
        steps: this.steps,
        called: this.called,
        hitAt: late ? hitAt : clean ? this.#at : undefined,
      });
      this.lost += low - landing.high;
      this.ms = this.fought;

      const effect = late ? undefined : effectOf();

      if (effect !== undefined) {
        this.called = [...this.called, effect];
      }

      if (hitAt !== undefined) {
        this.steps = this.steps.with(-1, late ? previous + step : previous);
      }

      if (clean && !late) {
        this.steps = [...this.steps, step];
      }

      this.#low = landing.high;
      this.#at = at;
      this.#resting = [];
      drop = this.#low - hp;
    }

    if (drop >= LEAST) {
      this.#landing = { hp, since: at, high: hp };
    } else {
      // Back up from a drop that never came to rest, the bar rests from here at the earliest.
      if (this.#landing) {
        this.#landing = undefined;
        this.#resting = [];
      }

      // Read again without a drop, the next one is measured from this reading's time: a bar read every frame has a step
      // land between two readings a frame apart.
      this.#at = at;
      this.#resting.push({ hp, at });

      while (at - (this.#resting[1]?.at ?? at) >= REST_MS) {
        this.#resting.shift();
      }
    }
  }

  /**
   * Anything the fight pauses for, or the bar unread across: the next drop is measured from afresh, once the bar has
   * held for `SETTLE_MS`.
   */
  pause(): void {
    // A drop yet to rest is counted as it stands, though as no clean step, its size unsettled: the pause clears the
    // low, so a misread counted stalls no hit after it, where a hit landing just before the pause would go uncounted.
    if (this.#low !== null && this.#landing) {
      this.lost += this.#low - this.#landing.high;
      this.ms = this.fought;
    }

    this.#low = null;
    this.#before = [];
    this.#settling = true;
    this.#landing = undefined;
    this.#resting = [];
  }

  settle(): void {
    this.settled += this.lost;
    this.lost = 0;
  }

  /**
   * What one hit takes of the bar: the mean of the clean steps within a pixel of the median. Undefined until there has
   * been a clean step of more than a pixel, or two of one pixel.
   *
   * A bar read in whole pixels has hits of one size read as either of two steps a pixel apart, and the median is one of
   * them, where the mean comes to what lies between: a Dragonite's Dragon Breath takes 2.65% of our Dragonite's bar and
   * reads as 2 or 3 points, and at 3 was taken for its Steel Wing, which takes 3.17% (#3257). A step further off is a
   * misread, or a hit from before a stat moved.
   *
   * A step of one pixel can be a hit, as a Suicune's Water Gun is on our Mega Mewtwo Y, or no hit at all: the bar
   * wavers by one for up to 0.7s, and shaken by a larger hit can come to rest one lower again and again, our
   * Zamazenta's going from 26 to 15 against a Dragonite and then to 14, 13 and 12 over 1.2s. `read` adds one lost
   * within a turn of the hit to it, and a later one cannot be told from a hit. So where the larger steps took most of
   * the HP, they alone are measured: with the rest among them, that Dragonite's hits, of 5 to 11 pixels, were measured
   * at 1 (#3260). And one alone measures nothing: of 300 stretches in recorded battles, 40 lost a pixel before their
   * first larger hit.
   *
   * `lost` keeps the pixels left out here, some of them being hits: without them the count fell short of what the move
   * cost at 73 or more of 136 throws in those battles, rather than 66.
   */
  get step(): number | undefined {
    // One corrected to nothing in `read`, the bar having come back up before the next hit, was no hit.
    const taken = this.steps.filter((step) => step >= LEAST);
    const larger = taken.filter(isLarger);
    const steps = 2 * total(larger) > total(taken) ? larger : taken;

    if (larger.length === 0 && steps.length < 2) {
      return undefined;
    }

    const middle = median(steps);
    const near = steps.filter((step) => Math.abs(step - middle) < 1.5 * PIXEL);

    return near.length > 0 ? total(near) / near.length : undefined;
  }
}

/** A stretch of the fight between the same two Pokémon, and the steps off one of their bars. */
class Stretch extends Steps {
  readonly matchup: Matchup;

  constructor(matchup: Matchup) {
    super();
    this.matchup = matchup;
  }
}

/** One opponent Pokémon's count. */
interface Tally {
  stretches: Stretch[];

  /** The charged moves a banner has named it using, which say which of its species' forms it is. */
  named: Set<string>;

  /** Its energy when it last threw, what was left after the throw. */
  carried: number;

  /** What it had when it last threw, until the banner names the move and so what the throw cost. */
  had?: number;

  /** The same for `most`, with the fight's time it has been out since it last threw, in milliseconds. */
  most: { carried: number; had?: number; ms: number };
}

export interface Estimate {
  /** The energy counted, from 0 to `FULL`. */
  energy: number;

  /** The fast move it is counted by, and what each one gains. */
  fast: string;
  gain: number;
}

const keyOf = ({ own, opponent }: Matchup) =>
  [own, opponent].map(({ species, cp, types }) => `${species}|${cp}|${types?.join('/')}`).join('|');

/** What a charged move costs, as a positive energy, or 0 for a move not known to cost any. */
export const costOf = (data: GameData, move: string) => -(data.combat[move]?.energy ?? 0);

/**
 * What the cheapest charged move `opponent` is allowed for costs: of any `seen`, and those `chargedOf` allows, given
 * them, the forms that can hold them. Infinity where none is known to cost anything.
 */
function cheapestOf(data: GameData, opponent: Side, seen: ReadonlySet<string>, meta?: Meta | null): number {
  const moveset = opponent.species === null ? undefined : meta?.movesets.get(opponent.species);
  const forms = formsWith(formsOf(data, opponent), seen);
  const names = [...seen, ...forms.flatMap((form) => chargedOf(form, moveset, seen))];

  return Math.min(...names.map((name) => costOf(data, name)).filter((cost) => cost > 0));
}

export class Energy {
  readonly #data: GameData;
  readonly #meta: Meta | null | undefined;
  readonly #tallies = new Map<string, Tally>();
  #stretch: Stretch | undefined;

  /** The CP last read for each species of ours, its party card's before any, and the opponent's, for `#withCps`. */
  readonly #cps = { own: new Map<string | null, number>(), opponent: new Map<string | null, number>() };

  /** When `fought` was last told of the fight, and whether it has stood still for anything since. */
  #foughtAt: number | undefined;
  #stood = false;

  /** The fight's time with the opponent out unnamed, which goes to the next one named. */
  #unnamed = 0;

  constructor(data: GameData, meta?: Meta | null, party: readonly Card[] = []) {
    this.#data = data;
    this.#meta = meta;

    for (const { species, cp } of party) {
      if (cp !== null) {
        this.#cps.own.set(species, cp);
      }
    }
  }

  /**
   * Our bar read at `at` milliseconds, outside anything that pauses the fight. A new matchup — either side sent in, or
   * a species or CP read since — starts a stretch of its own, the drop across the change not being a hit. `effectOf`
   * says what the game calls a hit, and is asked only as one is counted, which is while the game still says it.
   */
  read(at: number, hp: number, matchup: Matchup, effectOf: () => Effect | undefined = () => undefined): void {
    const species = matchup.opponent.species;

    // The stretch left behind counts a drop it was still waiting to see rest, as a pause does.
    if (species === null) {
      this.#stretch?.pause();
      this.#stretch = undefined;
      return;
    }

    for (const side of ['own', 'opponent'] as const) {
      const { species: whose, cp } = matchup[side];

      if (cp !== null) {
        this.#cps[side].set(whose, cp);
      }
    }

    const tally = this.#tallyOf(species);

    if (!this.#stretch || keyOf(this.#stretch.matchup) !== keyOf(matchup)) {
      this.#stretch?.pause();
      this.#stretch = new Stretch(matchup);
      tally.stretches.push(this.#stretch);
    }

    this.#stretch.read(at, hp, effectOf);
  }

  /** Anything the fight pauses for, or our bar unread across: the next reading is measured from afresh. */
  pause(): void {
    this.#stretch?.pause();
  }

  /**
   * The fight seen at `at` milliseconds with `matchup`'s two out: the time since it was last seen went on the
   * opponent's fast moves, for `most` and for which they are. Where it has `stood` still since, only what `UNSEEN_MS`
   * allows of that time did, for `most` alone. With the opponent unnamed, it goes to the next one named, the newcomer
   * whose coming in cleared the name.
   */
  fought(at: number, matchup: Matchup): void {
    const species = matchup.opponent.species;
    const since = at - (this.#foughtAt ?? at);
    this.#unnamed += this.#stood ? Math.min(since, UNSEEN_MS) : since;

    // A hit landing before the HUD shows is not counted off our bar, so its time says nothing of which move it was.
    if (this.#stretch && !this.#stood) {
      this.#stretch.fought += since;
    }

    this.#foughtAt = at;
    this.#stood = false;

    if (species !== null) {
      this.#tallyOf(species).most.ms += this.#unnamed;
      this.#unnamed = 0;
    }
  }

  /**
   * `species` switched in and named up to `ms` of the fight later: the time until then went to the one named before it,
   * and may have been its own.
   */
  cameIn(species: string, ms: number): void {
    this.#tallyOf(species).most.ms += ms;
  }

  /** Anything the fight stands still for, a charged move or a prompt: no more than `UNSEEN_MS` of it gains energy. */
  stood(): void {
    this.#stood = true;
  }

  /**
   * The most energy the opponent can hold: what it kept from its last throw by the same reckoning, and a fast move's
   * gain for every one the fight's time since could have held, the time `fought` saw it out, at the fast move the count
   * goes by. Undefined for an opponent not named, or with no fast move known.
   *
   * The count off our bar is short of what the opponent throws far more often than a hit's slack covers. Of the 52
   * shield decisions logged in the runs kept to 2026-11-10 that priced the hit by the moves the count afforded, 40 had
   * the move thrown named by the banner after, and 18 of those cost more than the count with that slack: Melmetal's
   * Dynamic Punch at 45 against 36, twice in one battle and once in another, and Groudon's Solar Beam at 80 against 72
   * and 63. The fight's time off the same logs, taking nothing as kept over a throw, afforded 11 of the 18.
   */
  most(matchup: Matchup): number | undefined {
    const species = matchup.opponent.species;

    if (species === null) {
      return undefined;
    }

    const tally = this.#tallyOf(species);
    const fast = this.#fastOf({ species, types: matchup.opponent.types }, tally);

    return fast === undefined ? undefined : this.#mostBy(fast, tally);
  }

  /** What one of the opponent's fast moves takes of our bar in this stretch, or undefined before one is measured. */
  get step(): number | undefined {
    return this.#stretch?.step;
  }

  /**
   * What one of the opponent's fast moves takes of our bar, measured against the Pokémon out in `matchup`, or undefined
   * where nothing measured says: no step yet in a stretch of these two, or `stages` moved off none. Unlike `step`, a
   * stretch of another pairing says nothing, as at a shield prompt straight after the opponent's switch, the prompt
   * pausing the count before any frame of the fight has started a stretch for the newcomer. And unlike `fastFaints`,
   * the model never stands in, nor a step once the stages have moved: either errs towards a hit that faints us, which
   * is the safe side for throwing early and the wrong side for keeping a shield.
   */
  measured(matchup: Matchup, stages: StagePair): number | undefined {
    return stages.their.attack === 0 && stages.own.defense === 0 ? this.#stepAgainst(matchup) : undefined;
  }

  /**
   * What one of the opponent's fast moves would take of our bar as the damage model has it, measured or not: the fast
   * move the count goes by, at its hardest on any pairing of builds the model has for the two, `stages` moving it as
   * they move a charged move's hit. Undefined where nothing models it: their species unread, no fast move known for
   * it, or no build on either side.
   */
  modelled(matchup: Matchup, stages: StagePair = NO_STAGE_PAIR): { fast: string; share: number } | undefined {
    const { species, types } = matchup.opponent;
    const fast = species === null ? undefined : this.#fastOf({ species, types }, this.#tallyOf(species));
    const share = Math.max(...(fast === undefined ? [] : this.#fractions(fast, { matchup }, stages)));

    return fast !== undefined && Number.isFinite(share) ? { fast, share } : undefined;
  }

  /**
   * Why the opponent's next fast move would faint us, `hp` being the fraction of our bar left, or undefined where it
   * would not or cannot be told: one hit taking at least what is left less the bar's `WANDER`, a hit of 12% counting
   * against 13% left. PvPoke's battle AI throws the charged move it has lit that does the most damage once one more of
   * the opponent's fast moves would faint it, as it does for a charged move the opponent can afford, the energy
   * otherwise going with it (pvpoke/pvpoke@d98f521, `src/js/battle/actions/ActionLogic.js`, the `turnsToLive` queue,
   * lines 125–206). Unlike PvPoke's, the throw is not put off while one of our own fast moves would land before
   * theirs (line 163): that needs how far into its fast move the opponent is, to within a turn (lines 147–161), which
   * nothing on screen places.
   *
   * One hit is the `step` measured in this stretch, and before any the most the fast move the count goes by would take
   * on any pairing of builds the model has for the two, as `wouldFaint` takes the hardest charged move, `stages` moving
   * it as they move that: their attack and our defense. A step is measured off the first hit to land cleanly, so it is
   * missing just where a new stretch starts: the opponent's next Pokémon sent in against ours left low by the last,
   * with energy banked and lit, whose first hit may be the one that faints us. And wrong either way costs unequally:
   * thrown a hit early, the move lit goes in place of a bigger one held for; held a hit too long, all the energy goes.
   * So the model stands in, at its hardest, where the count takes its smallest, erring there towards more energy. A
   * shadow hits a fifth harder than it is modelled, leaving the throw to wait as it would without this.
   *
   * Where the stages have moved the hit, the model's counts too where it is the larger: a stretch does not start again
   * when they move, so the step can be one measured before our Close Combat lowered our defense. Nothing to model it
   * on — our species or CP unread, theirs unread with no cap to take it as, or a CP over the cap — leaves only the
   * step, and with none, undefined, as a charged move feared but not counted throws nothing. Their species unread
   * leaves it undefined outright, a stretch being counted only against an opponent named.
   */
  fastFaints(matchup: Matchup, hp: number | null, stages: StagePair = NO_STAGE_PAIR): string | undefined {
    const { species } = matchup.opponent;

    if (hp === null || species === null) {
      return undefined;
    }

    const step = this.#stepAgainst(matchup);
    const staged = stages.their.attack !== 0 || stages.own.defense !== 0;
    const modelled = step === undefined || staged ? this.modelled(matchup, stages) : undefined;
    const [share, by] =
      modelled && !(step !== undefined && step >= modelled.share)
        ? [modelled.share, `${modelled.fast} modelled at`]
        : [step, 'one taking'];

    return share !== undefined && share >= hp - WANDER
      ? `their next fast move would faint us, ${by} ~${Math.round(share * 100)}% with ${Math.round(hp * 100)}% left`
      : undefined;
  }

  /**
   * The opponent threw a charged move, which until the banner names it with `named` is the cheapest it is allowed for —
   * of the two `seen`, once both have been — the cheapest leaving it the most energy, the safe side to err on. What it
   * had is settled there, at no more than `FULL`, the fast moves it spent at full energy gaining it nothing, and `most`
   * with it, its time counted afresh.
   */
  threw(matchup: Matchup, seen: ReadonlySet<string> = new Set()): void {
    const species = matchup.opponent.species;

    if (species === null) {
      return;
    }

    const had = this.estimate(matchup)?.energy ?? 0;
    const most = this.most(matchup) ?? had;
    const tally = this.#tallyOf(species);
    const cheapest = cheapestOf(this.#data, matchup.opponent, seen, this.#meta);
    const cost = Number.isFinite(cheapest) ? cheapest : 0;

    tally.had = had;
    tally.carried = Math.max(0, had - cost);
    tally.most = { carried: Math.max(0, most - cost), had: most, ms: 0 };

    for (const stretch of tally.stretches) {
      stretch.settle();
    }
  }

  /**
   * The banner named the charged move `species` threw last, which settles what the throw cost: what it had then, less
   * the move's own cost rather than the cheapest it could have been, for `most` as for the count. Had it less than the
   * move costs, the count was short, and nothing is left. A banner for a throw not counted, or already settled, says
   * only which form it is. Whether it settled one.
   */
  named(species: string, move: string): boolean {
    const tally = this.#tallyOf(species);
    const cost = costOf(this.#data, move);

    tally.named.add(move);

    if (tally.had === undefined || cost <= 0) {
      return false;
    }

    tally.carried = Math.max(0, tally.had - cost);
    tally.had = undefined;
    tally.most = { ...tally.most, carried: Math.max(0, (tally.most.had ?? 0) - cost), had: undefined };

    return true;
  }

  /**
   * The opponent's energy as counted, or null where it cannot be: its species unknown, or HP lost that no step or
   * build says how many hits held, as where a CP is still to be read in a league with no cap to take theirs as.
   *
   * No more than `most`: a count over it took each hit for more than one, as a step modelled at the smallest any build
   * lands does of a shadow's, or one measured before our defense fell. In a GO Battle League run on 2026-12-30 a
   * Mewtwo's, no step of its measured, ran to 63 by Psycho Cut where the fight's time allowed 27.
   */
  estimate(matchup: Matchup): Estimate | null {
    const species = matchup.opponent.species;

    if (species === null) {
      return null;
    }

    const tally = this.#tallyOf(species);
    const fast = this.#fastOf({ species, types: matchup.opponent.types }, tally);

    if (fast === undefined) {
      return null;
    }

    const gain = this.#data.combat[fast]?.energy ?? 0;
    let hits = 0;

    for (const stretch of tally.stretches) {
      if (stretch.lost === 0) {
        continue;
      }

      const step = stretch.step ?? Math.min(...this.#fractions(fast, { matchup: this.#withCps(stretch.matchup) }));

      if (!Number.isFinite(step) || step <= 0) {
        return null;
      }

      hits += Math.round(stretch.lost / step);
    }

    return { energy: Math.min(this.#mostBy(fast, tally) ?? FULL, tally.carried + hits * gain), fast, gain };
  }

  /**
   * `matchup` with a CP that went unread in it taken as the last read for that species on that side, to build what a
   * hit took of the bar before it was. A CP read starts a stretch of its own, so one left without a clean step while
   * the CP was unread would otherwise never be priced, and nor would the count. In a GO Battle League run on 2026-12-30
   * our Zamazenta's was read 0.2s after Dragonite's first Dragon Tail landed, and Dragonite's energy went uncounted
   * until it threw 19s later.
   */
  #withCps({ own, opponent, cap }: Matchup): Matchup {
    return {
      own: { ...own, cp: own.cp ?? this.#cps.own.get(own.species) ?? null },
      opponent: { ...opponent, cp: opponent.cp ?? this.#cps.opponent.get(opponent.species) ?? null },
      cap,
    };
  }

  /** The step measured in this stretch, where it is one of `matchup`'s pairing. */
  #stepAgainst(matchup: Matchup): number | undefined {
    return this.#stretch && keyOf(this.#stretch.matchup) === keyOf(matchup) ? this.#stretch.step : undefined;
  }

  /** What `most` answers of `tally`, its fast move being `fast`, or undefined where that move's turns are unknown. */
  #mostBy(fast: string, { most: { carried, ms } }: Tally): number | undefined {
    const move = this.#data.combat[fast];

    return move && move.turns > 0
      ? Math.min(FULL, carried + Math.floor(ms / (move.turns * TURN_MS)) * move.energy)
      : undefined;
  }

  #tallyOf(species: string): Tally {
    const tally = this.#tallies.get(species) ?? {
      stretches: [],
      named: new Set(),
      carried: 0,
      most: { carried: 0, ms: 0 },
    };
    this.#tallies.set(species, tally);

    return tally;
  }

  /**
   * Which fast move the steps are: of those its forms are allowed for, the one whose hit the damage model puts nearest
   * the step measured, by ratio, over every stretch that has one. Of those whose hits are the same size, the first that
   * is not `#tooSlow`: a Suicune's Snarl and Ice Fang take the same of our Mega Mewtwo Y's bar, and gain it 13 energy
   * and 6. Before any step, PvPoke's recommended one where it ranks the species, and otherwise the one gaining energy
   * fastest, which counts the most energy.
   *
   * Its forms are those holding every charged move `named`, where any does: Fusion Flare is White Kyurem's alone, and
   * so rules out Black Kyurem's Shadow Claw, whose hit on our Kyogre is the size of White Kyurem's Ice Fang. And its
   * moves are those `#heard`: Metagross's Bullet Punch and Shadow Claw take within half a pixel of each other of our
   * Mega Mewtwo Y's bar, and only Shadow Claw is called super effective.
   */
  #fastOf(opponent: Shown & { species: string }, tally: Tally): string | undefined {
    const { species } = opponent;
    const shown = formsOf(this.#data, opponent).filter((form) => !form.costume);
    const forms = formsWith(shown, tally.named);
    const pool = [...new Set(forms.flatMap((form) => form.moves.filter((m) => m.fast).map((m) => m.name)))].filter(
      (name) => name in this.#data.combat,
    );
    const moveset = this.#meta?.movesets.get(species);
    const plausible = moveset ? pool.filter((name) => moveset.fastMoves.includes(name)) : [];
    const candidates = this.#heard(plausible.length > 0 ? plausible : pool, tally);

    // Only stretches the model can check: one read before our CP, or theirs with no cap to take it as, has no build to
    // say what a hit takes, and would rule out every move alike rather than any one.
    const measured = tally.stretches.flatMap((stretch) =>
      stretch.step !== undefined && this.#modelled(stretch) ? [{ matchup: stretch.matchup, step: stretch.step }] : [],
    );

    if (measured.length > 0) {
      const misfit = (fast: string) =>
        measured.reduce((sum, { matchup, step }) => {
          const fractions = this.#fractions(fast, { matchup });

          return sum + Math.min(Infinity, ...fractions.map((f) => Math.abs(Math.log(step / f))));
        }, 0);
      const [nearest, ...others] = [...candidates].sort((a, b) => misfit(a) - misfit(b));

      if (nearest !== undefined && Number.isFinite(misfit(nearest))) {
        const tied = [nearest, ...others.filter((fast) => misfit(fast) === misfit(nearest))];

        return tied.find((fast) => !this.#tooSlow(fast, tally)) ?? nearest;
      }
    }

    if (moveset && candidates.includes(moveset.fast)) {
      return moveset.fast;
    }

    const rate = (name: string) => {
      const move = this.#data.combat[name];

      return move ? move.energy / move.turns : 0;
    };

    return [...candidates].sort((a, b) => rate(b) - rate(a))[0];
  }

  /**
   * Those of `fasts` that go with what the game called the hits counted, over every stretch. The hits called something
   * else than a move is on ours tell against it, by `AGAINST`, and it goes where they come to a whole hit more than
   * tell against another: a hit misread is outweighed by those after it.
   */
  #heard(fasts: readonly string[], { stretches }: Tally): string[] {
    const calls = stretches
      .map(({ matchup, called }) => ({ called, typings: typesOf(this.#data, matchup.own) }))
      .filter(({ typings }) => typings.length > 0);

    const against = fasts.map((fast) => {
      const type = this.#data.combat[fast]?.type ?? '';

      return total(
        calls.map(({ called, typings }) =>
          Math.min(
            ...typings.map((types) => {
              const due = Math.sign(effectiveness(this.#data, type, types) - 1);

              return total(called.map((effect) => (effect === due ? 0 : AGAINST[effect])));
            }),
          ),
        ),
      );
    });

    return fasts.filter((_, i) => (against[i] ?? 0) < Math.min(...against) + 1);
  }

  /**
   * Whether more hits have landed than `fast` could have, by `SPARE_COUNT`, over every stretch with a step to count
   * them by. The first hit of each takes none of its time, as it can land just after one of ours comes in. Asked only
   * between moves whose hits are the same size: a count too high, each hit taken for more than one, would rule out the
   * right move too.
   */
  #tooSlow(fast: string, { stretches }: Tally): boolean {
    const turns = this.#data.combat[fast]?.turns ?? 0;
    const over = stretches.map(({ step, settled, lost, ms }) =>
      step === undefined ? 0 : Math.round((settled + lost) / step) - 1 - ms / (turns * TURN_MS),
    );

    return total(over) > SPARE_COUNT;
  }

  /** Whether both sides of a stretch have a build, which what a hit takes is modelled from. */
  #modelled({ matchup }: Stretch): boolean {
    return (
      buildsOf(this.#data, capped(matchup.opponent, matchup.cap), matchup.cap).length > 0 &&
      buildsOf(this.#data, matchup.own, matchup.cap).length > 0
    );
  }

  /**
   * What one hit of `fast` takes of our bar in a matchup, for every pairing of builds whose attacker can hold it, at
   * their attack and our defense `stages`.
   */
  #fractions(fast: string, { matchup }: { matchup: Matchup }, stages: StagePair = NO_STAGE_PAIR): number[] {
    const move = this.#data.combat[fast];
    const attackers = buildsOf(this.#data, capped(matchup.opponent, matchup.cap), matchup.cap).filter((attacker) =>
      attacker.form.moves.some((m) => m.name === fast),
    );
    const defenders = buildsOf(this.#data, matchup.own, matchup.cap);

    return move
      ? attackers.flatMap((attacker) =>
          defenders.map(
            (defender) =>
              hit(this.#data, move, attacker, defender, stages.their.attack, stages.own.defense) / defender.build.hp,
          ),
        )
      : [];
  }
}

/**
 * What one of our fast moves takes of the opponent's bar, measured as `Energy` measures theirs on ours: the average
 * clean step off it, per stretch the same two Pokémon face each other, a newcomer on either side hitting or being hit
 * differently. Nothing is measured while the opponent's species is unread, as after a fuller bar says it was replaced.
 */
export class Hits {
  #stretch: Stretch | undefined;

  /** The opponent's bar read at `at` milliseconds, outside anything that pauses the fight. */
  read(at: number, hp: number, matchup: Matchup): void {
    if (matchup.opponent.species === null) {
      this.#stretch = undefined;
      return;
    }

    if (!this.#stretch || keyOf(this.#stretch.matchup) !== keyOf(matchup)) {
      this.#stretch = new Stretch(matchup);
    }

    this.#stretch.read(at, hp);
  }

  pause(): void {
    this.#stretch?.pause();
  }

  get step(): number | undefined {
    return this.#stretch?.step;
  }
}

/**
 * The most of our fast moves left to finish the opponent for a lit charged move to be held for the next one. Four, for
 * the Ultra League footage that asked for the hold: a Galarian Moltres's Sucker Punch takes 4.3% of a rank-1 Altered
 * Giratina by `hit`, and the 15% that Giratina was left at, with the bar's wander, is four of them. Each hit more is
 * more of the opponent's fast moves landing on a count that allows for only one it missed.
 */
const SPARE_HITS = 4;

/** The fight as it stands, which `spare` weighs. */
export interface Standing {
  matchup: Matchup;

  /** Each side's HP, as the fraction of its bar the HUD shows. */
  hp: { own: number | null; opponent: number | null };

  /** The opponent's shields left, and its Pokémon left by the Poké Balls, the one out among them. */
  shields: number;
  left: number | null;

  /**
   * What one hit takes of the other's bar: ours of theirs, as `Hits` measures it, and theirs of ours, as `Energy` does.
   */
  steps: { ours: number | undefined; theirs: number | undefined };

  /** The opponent's energy as `Energy` counts it, raised to `Energy.most` wherever that is known. */
  estimate: Estimate | null;

  /** The charged moves the opponent has been seen to use. */
  seen?: ReadonlySet<string>;

  /** Our fast move, where its card's panel was read on the selection screen. */
  fast?: string | null;
}

/**
 * Why every charged move of ours should be held for the opponent's next Pokémon, or undefined where a throw should go:
 * our fast moves alone are to finish this one, in `SPARE_HITS` of them at most, before it can throw, and the energy
 * kept lands on the next the moment it is out rather than being spent on a sliver. A player in Ultra League held Brave
 * Bird and Fly while Galarian Moltres's fast moves finished a Giratina at 15% with no shields left, and threw Brave
 * Bird the moment the Mewtwo after it landed, which won the game.
 *
 * Only where all of these hold, anything unknown leaving the throw to go:
 *
 * - The opponent's shields are spent: one left is what a player would draw before anything else.
 * - It has another Pokémon to come. With its last, a finish is a finish however it comes.
 * - Our hits on its bar have been measured, and `SPARE_HITS` of them at most take what it has left and the bar's
 *   wander.
 * - Its energy, as counted or as the fight's time raises it, affords none of its charged moves after the fast moves of
 *   its that land meanwhile and one more for a hit the count missed. Meanwhile is our hits at our fast move where it
 *   was read, and otherwise at the longest of our forms' fast moves, and never counts fewer of its fast moves than of
 *   ours, whatever the turns say.
 * - Those fast moves of its, at what one was measured to take of our bar, leave us standing: a Pokémon fainted carries
 *   no energy on.
 */
export function spare(data: GameData, standing: Standing, meta?: Meta | null): string | undefined {
  const { matchup, hp, shields, left, steps, estimate, seen = new Set<string>(), fast } = standing;
  const { species } = matchup.opponent;

  if (
    shields > 0 ||
    left === null ||
    left <= 1 ||
    species === null ||
    hp.own === null ||
    hp.opponent === null ||
    steps.ours === undefined ||
    steps.theirs === undefined ||
    estimate === null
  ) {
    return undefined;
  }

  const turns = (name: string) => data.combat[name]?.turns ?? 0;
  const ours = Math.ceil((hp.opponent + WANDER) / steps.ours);
  const ourTurns = fast
    ? turns(fast)
    : Math.max(
        ...formsOf(data, matchup.own).flatMap((form) => form.moves.filter((m) => m.fast).map((m) => turns(m.name))),
      );
  const theirTurns = turns(estimate.fast);

  if (ours > SPARE_HITS || !(ourTurns > 0) || !(theirTurns > 0)) {
    return undefined;
  }

  const theirs = Math.max(ours, Math.ceil((ours * ourTurns) / theirTurns)) + 1;
  const cheapest = cheapestOf(data, matchup.opponent, seen, meta);

  if (
    !Number.isFinite(cheapest) ||
    estimate.energy + theirs * estimate.gain >= cheapest ||
    theirs * steps.theirs >= hp.own - WANDER
  ) {
    return undefined;
  }

  return `fast moves finish ${species} at ${Math.round(hp.opponent * 100)}%`;
}

/**
 * How soon ours could have filled its energy from `cost`, in milliseconds: what is left of `FULL` after it, at the rate
 * of whichever fast move its forms can hold gains energy fastest. Not a measure of our energy, which nothing reads, but
 * the soonest it could be full having just afforded `cost`: Xerneas's Geomancy, 13 for 3 turns, fills from Close
 * Combat's 45 in 6.3s, and Galarian Moltres's Wing Attack, 8 for 2, from Brave Bird's 55 in 5.6s. Zero where none of
 * its fast moves is known.
 */
function filling(data: GameData, own: Shown, cost: number): number {
  const rates = formsOf(data, own).flatMap((form) =>
    form.moves
      .filter((move) => move.fast)
      .map(({ name }) => {
        const move = data.combat[name];

        return move && move.turns > 0 ? move.energy / (move.turns * TURN_MS) : 0;
      }),
  );
  const fastest = Math.max(0, ...rates);

  return fastest > 0 ? (FULL - cost) / fastest : 0;
}

/** Whether the move chosen is held and why, or, where this rule would have held it, why it goes. */
export interface Hold {
  held: boolean;
  why: string;
}

/**
 * Whether to hold `move`, the one chosen, until the opponent's charged move has landed. One that always lowers our
 * defense, thrown with none of our `shields` left while the opponent can afford a charged move, has that move land on
 * the lowered defense; held, the hit lands on our defense as it stands, and the move goes after. PvPoke's battle AI
 * defers such a move (pvpoke/pvpoke@d98f521, `src/js/battle/actions/ActionLogic.js` lines 977–983) while the opponent
 * can afford its best charged move and we would not shield it, which with none of our shields left `wouldShield`
 * answers yes to where the hit would faint us or where any charged move the opponent has would take 1/1.4 of the HP
 * left (line 1221).
 *
 * Held only while `verdict`, `wouldFaint`'s on `affordable`, the most energy the opponent can hold, names the hardest
 * move that energy affords, and while `shielding`, `wouldShield`'s answer with none of our shields left, would not take
 * one: PvPoke's test, nothing it allows for taking 1/1.4 of the HP left. With no shield of ours left the throw puts up
 * no prompt, and its banner is read only after it has played, if at all; what says it landed is the count, which
 * `Energy.threw` lowers by the opponent's cheapest allowed charged move once its countdown has shown, and
 * `Energy.named` settles at the move's own cost once its banner is read. Affording none of the opponent's moves, the
 * count lets the throw go, as it lets go one never held, and so does no count at all; still affording one, a second
 * throw may be still to come, and the hold goes on, until the banner, correcting the count to the move's own cost,
 * leaves it affording none, or the time below runs out. A hit that would faint us, charged or fast, leaves no defense
 * to save: the caller lets the throw go on that fear, as `beforeFainting` throws on it, whatever this answers, so a
 * hold it keeps is of a hit we would survive. Anything unread lets the throw go too, as `verdict.why` names it, and so
 * do our fast moves not known, which leave no time to hold for.
 *
 * And only until `waited` reaches `filling`'s time. PvPoke stops waiting at 100 energy of ours, past which our fast
 * moves gain nothing; the bot cannot see ours, so it stops at the soonest it could be full, against an opponent holding
 * its move for longer or a count that is wrong. So `waited` is the time our fast moves have had to gain energy in since
 * the hold first began, in milliseconds: the fight's own, not the opponent's throw playing out, and whether held or
 * released meanwhile, our energy growing either way. It is the soonest from `cost`, where a move lit before the hold
 * began, as one `spare` kept for the next, already has more and fills sooner than this allows.
 *
 * Otherwise unlike PvPoke's: it asks whether the opponent can afford its best move, where this asks whether it can
 * afford any, a cheaper one landing on the lowered defense as surely; it judges a faint by its own model, where this
 * goes by `wouldFaint`'s `FAINTS`, as a shield is judged; and it never lacks its fast moves' measure, where
 * `wouldShield` takes the shield, and so lets the throw go, until one of theirs has been measured off our bar. Nor does
 * it throw at once where our cheapest move raises our own stats, as PvPoke's does: the Xerneas and Galarian Moltres
 * played hold no such move beside Close Combat and Brave Bird. A finish, `finisher`'s, is the caller's to throw at
 * once, as PvPoke's comes ahead of its deferral.
 *
 * Undefined where `move` does not always lower our defense, or where a shield of ours is left to take the hit.
 */
export function untilTheirsLands(
  data: GameData,
  move: string,
  own: Shown,
  opponent: string,
  shields: number,
  verdict: Verdict,
  shielding: Shielding,
  affordable: number | undefined,
  waited: number,
): Hold | undefined {
  if (!lowersDefense(data, move) || shields > 0) {
    return undefined;
  }

  // Something unread, such as a newcomer of theirs not yet named, leaves no hit calculated, and says so.
  if (verdict.hardest === undefined) {
    return { held: false, why: verdict.why };
  }

  if (affordable === undefined) {
    return { held: false, why: `${opponent}'s energy not counted` };
  }

  if (verdict.afforded === undefined) {
    return { held: false, why: `${affordable} energy affords none of ${opponent}'s charged moves` };
  }

  if (shielding.shield) {
    return { held: false, why: shielding.why };
  }

  const cost = costOf(data, move);
  const limit = filling(data, own, cost);
  const whose = own.species === null ? 'our' : `${own.species}'s`;

  if (limit === 0) {
    return { held: false, why: `${whose} fast moves not known` };
  }

  if (waited >= limit) {
    const seconds = (ms: number) => `${(ms / 1000).toFixed(2)}s`;
    const fills = `${whose} energy filling from ${cost} in ${seconds(limit)} at the soonest`;

    return { held: false, why: `${seconds(waited)} of the fight since the hold began, ${fills}` };
  }

  return { held: true, why: `${opponent} can afford ${verdict.afforded}; ${verdict.why}` };
}

/**
 * The hold as it stands this frame, `rule`, let go on any of `fears`, the fears of fainting, charged or fast, that
 * `beforeFainting` throws on: where the move chosen is the lit one worth the most, its throw is the move chosen.
 */
export function holding(rule: Hold | undefined, fears: readonly string[]): Hold | undefined {
  return rule && fears.length > 0 ? { held: false, why: fears.join('; ') } : rule;
}

/** A button of ours on a frame: its move, where known, how full it is, where `buttonFill` tells, and if it is lit. */
export interface Button {
  move: string | undefined;
  fill: number | undefined;
  lit: boolean;
}

/**
 * How far our energy as read may lie from what it is: a row of pixels is 1.8 energy of a move costing 100, and moves
 * costing 45 to 75 read within 1 of it in five recorded battles.
 */
const READ_WITHIN = 2;

/**
 * How long a reading no one fast move of ours can have led to must hold still to be believed, in milliseconds. In those
 * battles a lit button taken for unlit had its second fill read for up to 0.16s, 3 energy for 45, and a button coming
 * back after a throw was drawn draining, 57 to 4, over 0.6s.
 */
const SETTLED_MS = 300;

/**
 * How long the fight must be hidden to have stood still, in milliseconds. A fast move's artwork hides it for less while
 * it goes on: Snarl's rings run down the screen, and a ring painted on a frame reads as `other` across the HUD and as
 * `playing` across our buttons' names. In five recorded battles Snarl's stretches of `playing` were each under 0.2s,
 * and the loop sees the fight come back up to 50ms late. A charged move hides it for seconds.
 */
const HIDDEN_MS = 250;

/**
 * Our own energy, per party slot, read off the charged moves' buttons: each fills from the foot as our energy climbs to
 * its move's cost, and lights there. Kept per slot, a Pokémon keeping its energy on the bench.
 *
 * As `Steady` holds a bar, a reading counts once the next frame's agrees: a rise is drawn over five frames or so, and a
 * flash or our own swipe's trail can cross a button. One lower than the energy held, or higher by more than a fast move
 * gains, waits `SETTLED_MS`. A frame with no fill to read, a button empty among them, leaves the energy as it was held,
 * which each throw of ours settles at what is left after its cost.
 */
export class OurEnergy {
  /** Whether the frame last read shows the energy for a button it reads as unlit, as it can while the HUD fades in. */
  afforded = false;

  /** When a button of ours was first seen again, after the fight stood still or none was for `HIDDEN_MS`. */
  back = -Infinity;

  readonly #data: GameData;
  readonly #fast: readonly (string | null | undefined)[];
  readonly #held = new Map<number, number>();

  // The frame last read, which the loop hands over turn after turn and which would agree with itself, and the first of
  // the readings that agree up to it, and when that was.
  #from: object | undefined;
  #pending: { energy: number; since: number } | undefined;

  // The energy last read since the fight last stood still, and when the fast move under way began: as our energy rose,
  // the one before it landing, or as the fight came back.
  #level: number | undefined;
  #begun: number | undefined;

  // When the one before was due to land, where it was read as landing a turn or more past that.
  #due: number | undefined;

  // What the cheapest move costs whose button was not lit on the frame last read.
  #next: number | undefined;

  // When a button of ours was last seen, lit or by its fill.
  #seen = -Infinity;

  // Since when the fight has been hidden, while it is.
  #hidden: number | undefined;

  // The fast move under way as the fight last stood still, until our energy is next read: whose it was, when it began,
  // when it stopped and whether the opponent's charged move is what stopped it.
  #stopped: { slot: number; begun: number; at: number; cut: boolean } | undefined;

  // The slot last read, and whether the fast move under way is what was left of one cut off.
  #slot = NaN;
  #resumed = false;

  /** `fast` is each slot's fast move, as its card's panel was read, in party order. */
  constructor(data: GameData, fast: readonly (string | null | undefined)[]) {
    this.#data = data;
    this.#fast = fast;
  }

  /**
   * `buttons` as `frame` of the fight shows them at `at` milliseconds, `slot` being out, and the `moves` they throw,
   * which its card can give before their labels say whose each button is.
   */
  read(slot: number, frame: object, at: number, buttons: readonly Button[], moves: readonly string[]): void {
    this.#hidden = undefined;

    if (this.#from === frame) {
      return;
    }

    this.#from = frame;

    this.#slot = slot;

    if (this.#begun === undefined && this.#level === undefined) {
      const played = this.#played(slot);

      this.#begun = at - played * TURN_MS;
      this.#resumed = played > 0;
    }

    const costs = moves
      .map((move) => costOf(this.#data, move))
      .filter((cost) => cost > 0)
      .sort((a, b) => a - b);
    const unlit = buttons.filter((button) => !button.lit);
    const lit = buttons.length - unlit.length;
    const proven = costs[lit - 1] ?? 0;

    // The fuller an unlit button, the cheaper its move, and the lit ones' are cheaper still. So whosever each is, our
    // energy is at least the fullest's fill of the lowest cost past those lit, the next fullest's of the next, and on.
    const fills = unlit.flatMap(({ fill }) => fill ?? []).sort((a, b) => b - a);
    const ranked = Math.max(0, ...fills.map((fill, i) => fill * (costs[lit + i] ?? 0)));

    // The cheapest move's button fills the most for each point of energy, and so tells it the finest.
    const named = unlit
      .map(({ move, fill = 0 }) => ({ fill, cost: move === undefined ? 0 : costOf(this.#data, move) }))
      .sort((a, b) => a.cost - b.cost)
      .map(({ fill, cost }) => fill * cost);

    // The most any shows is our energy: a lit button read as unlit shows no fill, or its second.
    this.#next = costs[lit];
    this.afforded = this.#next !== undefined && this.#next <= Math.max(ranked, ...named);

    if (lit > 0 || fills.length > 0) {
      this.back = at - this.#seen >= HIDDEN_MS ? at : this.back;
      this.#seen = at;
    }

    const read = [...named, ...(fills.length === unlit.length ? [ranked] : [])].find(
      (energy) => energy > 0 && energy >= proven,
    );

    if (read === undefined) {
      this.#held.set(slot, Math.max(proven, this.#held.get(slot) ?? 0));

      // A lit button gainsays what was read off it when taken for unlit.
      if (proven > 0) {
        this.#pending = undefined;
      }

      return;
    }

    if (!this.#pending || Math.abs(read - this.#pending.energy) > READ_WITHIN) {
      this.#pending = { energy: read, since: at };

      return;
    }

    const step = read - (this.#held.get(slot) ?? 0);
    const landed = step >= -READ_WITHIN && step <= (this.estimate(slot)?.gain ?? 0) + READ_WITHIN;

    if (!landed && at - this.#pending.since < SETTLED_MS) {
      return;
    }

    this.#held.set(slot, read);

    if (Math.abs(read - (this.#level ?? read)) > READ_WITHIN) {
      const due = landed && this.#begun !== undefined ? this.#begun + this.#takes(slot) : undefined;

      this.#due = due !== undefined && at - due >= TURN_MS ? due : undefined;
      this.#begun = landed ? at : undefined;
      this.#resumed = false;
      this.#level = read;
    }

    // Risen while the fight stood still, the one cut off did land, and another began as it came back.
    if (this.#level === undefined && this.#resumed && step > READ_WITHIN) {
      this.#begun = this.back;
      this.#resumed = false;
    }

    this.#level ??= read;
    this.#stopped = undefined;
  }

  /**
   * How many turns of `slot`'s fast move had been played as the opponent's charged move cut it off, the one under way
   * among them, or 0 where none was cut off or it had none left. The turn under way is played out and the rest waits
   * for the fight to come back. In five recorded GBL sets our fast moves 0.63s in or more landed during the charged
   * move, and none 0.41s in or less did. Five buttons in two sets then lit 0.44s to 0.7s after the fight came back,
   * each by a fast move of two turns, 0.5s apiece.
   */
  #played(slot: number): number {
    const stopped = this.#stopped;

    if (!stopped?.cut || stopped.slot !== slot) {
      return 0;
    }

    const played = Math.floor((stopped.at - stopped.begun) / TURN_MS) + 1;

    return played * TURN_MS < this.#takes(slot) ? played : 0;
  }

  /** The fight hidden at `at` milliseconds by what may be a fast move's artwork: it stands still past `HIDDEN_MS`. */
  hidden(at: number): void {
    this.#hidden ??= at;

    if (at - this.#hidden >= HIDDEN_MS) {
      this.pause(at);
    }
  }

  /**
   * Anything the fight stands still for, seen at `at` milliseconds: no fast move lands in it, and none is timed across
   * it but one the opponent's charged move cuts off.
   */
  pause(at: number): void {
    if (this.#begun !== undefined) {
      this.#stopped ??= { slot: this.#slot, begun: this.#begun, at: this.#hidden ?? at, cut: false };
    }

    this.#pending = undefined;
    this.#level = undefined;
    this.#begun = undefined;
    this.#due = undefined;
    this.#seen = -Infinity;
  }

  /** What the fight stands still for is the opponent's charged move, told by `at` milliseconds. */
  cut(at: number): void {
    this.pause(at);
    this.#stopped = this.#stopped && { ...this.#stopped, cut: true };
  }

  /** `slot` threw `move`: what it had, less the move's cost. No fast move is under way as one is thrown. */
  threw(slot: number, move: string): void {
    this.#stopped = undefined;
    this.#held.set(slot, Math.max(0, (this.#held.get(slot) ?? 0) - costOf(this.#data, move)));
  }

  /** `slot`'s energy as last read, or null where its card's fast move was not read or is not known. */
  estimate(slot: number): Estimate | null {
    const fast = this.#fast[slot];
    const move = fast ? this.#data.combat[fast] : undefined;

    return fast && move && move.turns > 0
      ? { energy: Math.round(this.#held.get(slot) ?? 0), fast, gain: move.energy }
      : null;
  }

  /**
   * When the fast move under way began and when it lights another button, in milliseconds, or undefined where it will
   * not or cannot be told: one lands each time one takes while we swipe without a break. Our energy can read as the
   * cost, or past it, by `READ_WITHIN` before the button lights. It is timed from the one before being read as landing,
   * and `due` is when that one should have, where it was read a turn or more late. `resumed` is one the opponent's
   * charged move cut off, begun as long before the fight came back as it had been played for.
   */
  lights(slot: number): { begun: number; at: number; due: number | undefined; resumed: boolean } | undefined {
    const estimate = this.estimate(slot);

    return estimate &&
      this.#begun !== undefined &&
      this.#next !== undefined &&
      this.#next - estimate.energy <= estimate.gain + READ_WITHIN
      ? { begun: this.#begun, at: this.#begun + this.#takes(slot), due: this.#due, resumed: this.#resumed }
      : undefined;
  }

  /** How long `slot`'s fast move takes, in milliseconds. */
  #takes(slot: number): number {
    return (this.#data.combat[this.#fast[slot] ?? '']?.turns ?? 0) * TURN_MS;
  }
}

/**
 * Why `move`, the one chosen and not yet lit, will not fill before the opponent's fast moves faint us, or undefined
 * where it will or cannot be told. Thrown now, whatever is lit lands while we stand, and what is left over goes on
 * towards another throw; held, everything goes with the faint, which `fastFaints` sees coming only a hit ahead.
 *
 * It fills after the fast moves of ours that make up what `ours`, our energy as read, is short of its cost, less
 * `READ_WITHIN`, and we faint after the fast moves of theirs that take what is left of our bar, `hp`, at `step` apiece
 * as measured, less the bar's `WANDER`. Each side's are timed in whole turns of its own fast move, `theirs` being the
 * one the opponent's energy is counted by, as if each began now: nothing on screen says how far into its fast move
 * either side is. Filling on the turn we would faint counts as too late, the throw not going before the hit. Anything
 * unread or unmeasured says nothing, and the move is held for as before.
 */
export function wornDown(
  data: GameData,
  move: string,
  ours: Estimate | null,
  hp: number | null,
  step: number | undefined,
  theirs: Estimate | null,
  opponent: string,
): string | undefined {
  if (!ours || !theirs || hp === null || step === undefined || !(step > 0)) {
    return undefined;
  }

  const short = costOf(data, move) - ours.energy;
  const ourTurns = data.combat[ours.fast]?.turns ?? 0;
  const theirTurns = data.combat[theirs.fast]?.turns ?? 0;

  if (short <= 0 || !(ours.gain > 0) || !(ourTurns > 0) || !(theirTurns > 0)) {
    return undefined;
  }

  const fills = Math.max(1, Math.ceil((short - READ_WITHIN) / ours.gain)) * ourTurns;
  const hits = Math.max(1, Math.ceil((hp - WANDER) / step));
  const faints = hits * theirTurns;
  const percent = (fraction: number) => Math.round(fraction * 100);

  return fills >= faints
    ? `${move} fills in ${fills} turns, ${short} energy short; ${hits} of ${opponent}'s fast moves faint us in ${faints}, one taking ~${percent(step)}% with ${percent(hp)}% left`
    : undefined;
}
