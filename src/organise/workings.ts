/**
 * What Organise works out from an export, kept for as long as the export is open, so that coming back to the page does
 * not work it all out again.
 *
 * Whether a Pokémon is meta-relevant and what it is worth in trade go by the Pokémon and the game data alone, so those
 * answers are kept with the two. They are most of the work, and `steps` finds them ahead of the plan, for the page to
 * have a slice at a time. Every Pokémon is asked about, since a change of settings can have a plan go by more of them.
 *
 * A plan goes by the settings, the tags in the account and the time as well, and is kept until one of those would
 * change it. What is ticked off is no part of it.
 */

import type { GameData } from '../core/game-master.mts';
import type { Row } from '../inventory/snapshot.mts';
import { remembered } from '../remembered.js';
import type { Verdict } from '../search/judge.js';
import type { Node } from '../search/tree.js';
import { defaultStrategy, type Inputs, type Plan } from './default-strategy.js';
import { metaOf } from './meta.js';
import { tradeValueOf } from './trade-values.js';

type Judge = (node: Node, row: Row) => Verdict;

type PlanFor = Pick<Inputs, 'settings' | 'tags' | 'now'>;

export interface Workings {
  plan: (inputs: PlanFor) => Plan;

  /** Whether every Pokémon has been asked about, so that a plan is quick to work out. */
  ready: boolean;

  /** Asks about every Pokémon and then for the plan, for `bySlices`: each step is how far it has got. */
  steps: (inputs: PlanFor) => Generator<number, void, undefined>;
}

/** The workings of each export, by its Pokémon, and the game data they were made by. An export that is let go goes. */
const kept = new WeakMap<readonly Row[], { data: GameData; workings: Workings }>();

/** The workings for `rows` by `data`, kept since the last time where there are any. `judge` is one over the two. */
export function workingsOf(rows: readonly Row[], data: GameData, judge: Judge): Workings {
  const last = kept.get(rows);

  if (last?.data === data) {
    return last.workings;
  }

  const workings = workingsBy(rows, data, judge);

  kept.set(rows, { data, workings });

  return workings;
}

function workingsBy(rows: readonly Row[], data: GameData, judge: Judge): Workings {
  const isMeta = remembered(metaOf(data));
  const tradeValue = remembered(tradeValueOf(judge));
  let last: { plan: Plan; by: string } | null = null;

  const workings: Workings = {
    ready: false,

    *steps(inputs) {
      for (const [index, row] of rows.entries()) {
        isMeta(row);
        tradeValue(row);
        yield index / rows.length;
      }

      // A step of its own, for the page to have its thread back before it draws the plan.
      workings.plan(inputs);
      yield 1;

      workings.ready = true;
    },

    plan({ settings, tags, now }) {
      const by = JSON.stringify([settings, tags]);

      // A plan goes by the time only for the Pokémon too new to tag, and is another once one of them no longer is.
      if (last?.by !== by || last.plan.tooNew.some(({ from }) => from <= now)) {
        last = { plan: defaultStrategy({ rows, settings, tags, now, isMeta, tradeValue }), by };
      }

      return last.plan;
    },
  };

  return workings;
}
