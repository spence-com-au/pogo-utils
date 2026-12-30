/**
 * What `run` tells of itself: each `event` something done once, as a tap or a battle's start, and its `status`, how the
 * run and the battle stand, sent again on every frame. Apart from `node/report.mts`, which draws them into a terminal,
 * so that the battle's Worker can send them to a page and the page can draw them.
 */

import { type Short, type Tally } from './run.mts';

/** One side of the battle as last read, `null` for what has not been. */
export interface Side {
  species: string | null;
  cp: number | null;
  hp: number | null;
  shields: number;

  /** How many of its party are left able to battle, as its Poké Balls show, or null where they have not been read. */
  left: number | null;
}

/** How many Pokémon each side brings to a battle. */
export const PARTY = 3;

/** The battle under way, or the last one played, and what is to be done in it. */
export interface Fight {
  own: Side;
  opponent: Side;

  /** Our charged moves' names, read under their buttons. */
  moves: readonly string[];

  /** The charged move to be thrown, or `undefined` for whichever lights first. */
  throwing: string | undefined;
  bait: boolean;
  shield: boolean;

  /** The opponent's energy as counted off our bar, and the fast move it is counted by, where it can be counted. */
  energy?: { energy: number; fast: string };

  /** Our energy as counted off the fight's time, and the fast move its card was read with, where it can be counted. */
  ourEnergy?: { energy: number; fast: string };
}

/** How the run stands: its tally so far, which a run stopped or lost never comes to answer, and what it is doing. */
export interface Status extends Tally {
  /** How many battles are to be finished. */
  count: number;

  /** What the screen was last recognised as: a battle's frame kind, a menu, or `other`. */
  screen: string;

  /** How long nothing may still go unrecognised before the run stops, in milliseconds, and how long in all. */
  lostIn: number;
  lostAfter: number;
  fight: Fight | undefined;
}

export interface Reporter {
  /**
   * Something done once: by one `side`, or by the run where none is given, as a battle's start or a menu's tap. `why`
   * is the reasoning behind it, where there is any, which is told after it but drawn as less to read. A line for
   * `debugging` says how the run reads and taps the screen rather than how the battle goes: a terminal shows it and a
   * page does not.
   */
  event(line: string, side?: 'own' | 'opponent', why?: string, debugging?: boolean): void;
  status(status: Status): void;
}

/** Either side's energy as counted, `40 by Counter`. */
export const energyOf = ({ energy, fast }: NonNullable<Fight['energy']>) => `${energy} by ${fast}`;

/**
 * How long nothing must have been recognised before the panel counts down to the run's giving up, in milliseconds. A
 * run with nothing wrong goes 10s at a battle's end, as `LOST_MS` in `run.mts` tells, and has gone 11s between the demo
 * phone's menus, so any sooner would have it look lost where it is not.
 */
const QUIET_MS = 12_000;

const LIST = new Intl.ListFormat('en-AU', { type: 'conjunction' });

/**
 * How the run stands, for the line above the table: once it is `over`, only what it finished, its last status naming a
 * screen no longer watched and a stop no longer coming. The screen is told by the run's own name for it, such as
 * `battle-tab`, unless `named` is false, as it is for a page.
 */
export function summary(status: Status | undefined, over = false, named = true): string {
  const { battles, count, screen, lostIn, lostAfter } = status ?? {};
  const finished = `${battles ?? 0}${count === undefined || count === Infinity ? '' : ` of ${count}`} finished`;
  const quiet = lostIn !== undefined && lostAfter !== undefined && lostAfter - lostIn >= QUIET_MS;
  const lost = quiet ? `; nothing recognised, giving up in ${Math.ceil(Math.max(0, lostIn) / 1000)}s` : '';

  return over ? finished : `${finished}${named ? `; ${screen ?? 'starting'}` : ''}${lost}`;
}

/** How many battles finished and how they went, `3 battles finished: 2 won and 1 lost`. */
export function tallied({ battles, won, lost }: Tally): string {
  const unread = battles - won - lost;
  const outcomes = [`${won} won`, `${lost} lost`, ...(unread > 0 ? [`${unread} unread`] : [])];

  return `${battles} battle${battles === 1 ? '' : 's'} finished: ${LIST.format(outcomes)}`;
}

const SHORT: Readonly<Record<Short, string>> = {
  'reward': 'GO Battle League has no battle to offer until its reward is collected',
  'used-up': 'GO Battle League has no more battles to offer today',
};

/** What a run that ended on its own did, as the lines to tell it in: its tally and, where it stopped short, why. */
export function ending(tally: Tally): string[] {
  return [tallied(tally), ...(tally.short ? [SHORT[tally.short]] : [])];
}
