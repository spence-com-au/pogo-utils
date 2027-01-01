/**
 * What a shield of ours is worth to each of our Pokémon still standing: the one out and the opponent's fought to a
 * faint by the damage model, one on one, with the shield and without it. `damage.mts` weighs the one hit coming, and
 * this the fight after it, which is what says whether the shield does more on the bench.
 *
 * A race is a guess, and a rough one. It builds both sides as `damage.mts` does, has neither switch out, and has each
 * throw by the same plain rule and shield every charged move it can. So nothing is decided by how narrowly one is won,
 * only by whether the shield changes who wins it.
 */

import type { GameData } from '../../core/game-master.mts';
import { afterThrow, buildsOf, hit, NO_STAGES, type Battler, type Side, type Stages } from './damage.mts';
import { BAIT_SAVES, thrownBy } from './strategy.mts';

/** One side of a race as it starts: who it is, what it throws, and the HP it has left as a fraction of its bar. */
export interface Racer {
  side: Side;
  fast: string;
  charged: readonly string[];
  hp: number;
  energy: number;
  stages?: Stages;
}

/** A charged move a racer holds, and the energy it costs. */
interface Charged {
  name: string;
  cost: number;
}

/** A side of a race under way. */
interface Running {
  battler: Battler;
  fast: { name: string; gain: number; turns: number };
  charged: readonly Charged[];
  hp: number;
  energy: number;
  stages: Stages;
  shields: number;

  /** The turns left of the fast move under way. */
  left: number;
}

/** What `name` takes of `to`'s HP from `from`, at both sides' stages. */
function taken(data: GameData, name: string, from: Running, to: Running): number {
  const hits = thrownBy(data, name, [from.battler.form]).map((move) =>
    hit(data, move, from.battler, to.battler, from.stages.attack, to.stages.defense),
  );

  return Math.max(0, ...hits);
}

/**
 * The charged move `from` throws as soon as it can: the one taking the most for its energy, or while `to` has a shield
 * to draw, the cheapest where that saves `BAIT_SAVES`, as `bestButton` has it.
 */
function chosen(data: GameData, from: Running, to: Running): Charged | undefined {
  const [cheapest] = [...from.charged].sort((a, b) => a.cost - b.cost);
  const value = ({ name, cost }: Charged) => taken(data, name, from, to) / cost;
  const [best] = [...from.charged].sort((a, b) => value(b) - value(a));

  return to.shields > 0 && best && cheapest && best.cost - cheapest.cost >= BAIT_SAVES ? cheapest : best;
}

/** `side` as it starts a race, holding `shields`, or undefined where a move of its is not known. */
function starting(data: GameData, battler: Battler, racer: Racer, shields: number): Running | undefined {
  const fast = data.combat[racer.fast];
  const charged = racer.charged.flatMap((name) => {
    const cost = -(data.combat[name]?.energy ?? 0);

    return cost > 0 ? [{ name, cost }] : [];
  });

  return fast && fast.turns > 0 && charged.length > 0
    ? {
        battler,
        fast: { name: racer.fast, gain: fast.energy, turns: fast.turns },
        charged,
        hp: racer.hp * battler.build.hp,
        energy: racer.energy,
        stages: racer.stages ?? NO_STAGES,
        shields,
        left: fast.turns,
      }
    : undefined;
}

/**
 * Whether `ours` outlasts `theirs`, false too where both faint on one turn. It always ends, as every `hit` takes at
 * least 1 HP.
 */
function outlasts(data: GameData, ours: Running, theirs: Running): boolean {
  const pairs = [
    [ours, theirs],
    [theirs, ours],
  ] as const;

  while (ours.hp > 0 && theirs.hp > 0) {
    // Charged moves go between their own user's fast moves, the higher attack's first where both throw on one turn. The
    // fight stands still for one, so whatever fast move the other has under way goes on after it.
    const throwing = pairs
      .flatMap(([from, to]) => {
        const move = from.left === from.fast.turns ? chosen(data, from, to) : undefined;

        return move && from.energy >= move.cost ? [{ from, to, move }] : [];
      })
      .sort((a, b) => b.from.battler.build.attack - a.from.battler.build.attack);

    for (const { from, to, move } of throwing) {
      if (from.hp <= 0) {
        continue;
      }

      from.energy -= move.cost;

      // A shielded charged move still takes 1 HP.
      if (to.shields > 0) {
        to.shields--;
        to.hp -= 1;
      } else {
        to.hp -= taken(data, move.name, from, to);
      }

      [from.stages, to.stages] = afterThrow(data.combat[move.name], from.stages, to.stages);
    }

    if (throwing.length > 0) {
      continue;
    }

    for (const [from, to] of pairs) {
      from.left--;

      if (from.left === 0) {
        from.left = from.fast.turns;
        from.energy = Math.min(100, from.energy + from.fast.gain);
        to.hp -= taken(data, from.fast.name, from, to);
      }
    }
  }

  return ours.hp > 0 && theirs.hp <= 0;
}

/** Each build `racer` could be, those of forms that fight alike, as a costume's do, taken once. */
function battlersOf(data: GameData, { side }: Racer, cap: number | null): Battler[] {
  const alike = ({ form, build }: Battler) => [build.attack, build.defense, build.hp, ...form.types].join();

  return [...new Map(buildsOf(data, side, cap).map((battler) => [alike(battler), battler])).values()];
}

/** What a shield offered is weighed on. */
export interface Offer {
  /** The one of ours out, whom the shield is offered for, and those on the bench known well enough to race. */
  out: Racer;
  bench: readonly Racer[];

  /** The opponent out, with the energy it has left once it has thrown. */
  opponent: Racer;

  /** How many shields each side holds, ours counting the one offered. */
  shields: { ours: number; theirs: number };

  /** The league's CP cap. */
  cap: number | null;
}

/**
 * Why the shield offered is better kept for the bench, or undefined where it is not: the one out loses to the opponent
 * even with the shield spent on it, and one of the bench beats the opponent with the shield and loses to it without.
 * Where the one out wins, the bench never meets this opponent, and whom it meets instead is mostly not seen yet.
 *
 * Won or lost on every pairing of builds the two could be, and so undefined where anything a race goes by is unknown,
 * the one out's among them, as then nothing says what the shield is worth to it.
 */
export function keptFor(data: GameData, { out, bench, opponent, shields, cap }: Offer): string | undefined {
  const beats = (racer: Racer, ours: number) => {
    const won = battlersOf(data, racer, cap).flatMap((battler) =>
      battlersOf(data, opponent, cap).map((theirs) => {
        const us = starting(data, battler, racer, ours);
        const them = starting(data, theirs, opponent, shields.theirs);

        return us && them && outlasts(data, us, them);
      }),
    );

    return won.length > 0 && won.every((each) => each === won[0]) ? won[0] : undefined;
  };

  if (beats(out, shields.ours - 1) !== false) {
    return undefined;
  }

  const needing = bench.find(
    (racer) => beats(racer, shields.ours) === true && beats(racer, shields.ours - 1) === false,
  );

  return needing && `${needing.side.species} beats ${opponent.side.species} with it and not without`;
}
