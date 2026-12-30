/**
 * The made-up PGSharp export the converter is tested on, `tools/inventory/fixtures/snapshot.json`, read into rows, and
 * the judge the Search tests ask of them.
 *
 * Shared rather than loaded per file because a copy drifts: a `NOW` that differs between two files makes the same
 * relative date answer differently in each.
 */

import { fixture } from './fixture.mts';
import { DATA } from './game-master.mts';
import { placed } from '../tools/inventory/country.mts';
import { parseSnapshot, rowsOf, slotsOf, type Row } from '../tools/inventory/snapshot.mts';
import { judging } from '../search/judge.js';

const bytes = fixture(new URL('../tools/inventory/fixtures/snapshot.json', import.meta.url));

/** The export itself, for a test that makes rows of its own from a Pokémon in it. */
export const SNAPSHOT = parseSnapshot(new TextDecoder().decode(bytes));

/** Its rows as the Search page has them, each with its country. */
export const ROWS = placed(rowsOf(SNAPSHOT, DATA));

/** Noon on 1 December 2026, where the suite runs. */
export const NOW = new Date(2026, 11, 1, 12).getTime();

/** The judge over the fixture's rows, at `NOW`. */
export const JUDGE = judging({ rows: ROWS, data: DATA, now: NOW });

/** The fixture's row for a form the export names, failing loudly rather than testing nothing where it has none. */
export function byForm(formName: string) {
  const row = ROWS.find((one) => one.raw.formName === formName);

  if (!row) {
    throw new Error(`the fixture has no ${formName}`);
  }

  return row;
}

/** The first number the game data gives each move's name. */
const NUMBERS = new Map(
  Object.entries(DATA.moveNumbers)
    .reverse()
    .map(([number, name]) => [name, Number(number)]),
);

/** A move by the game's number for it, given that or its name. */
function numberOf(move: string | number): number {
  const number = typeof move === 'number' ? move : NUMBERS.get(move);

  if (number === undefined) {
    throw new Error(`the game data numbers no ${move}`);
  }

  return number;
}

/**
 * `row` holding these moves instead, a fast one and one or two charged ones, each by its name or the game's number for
 * it, and named in `slots` and typed in `slotTypes` as an export's row is. A name is the first move the game numbers by
 * it, and a number the game data lacks is a move it has neither a name nor a type for.
 */
export function holding(row: Row, fast: string | number, charged: string | number, second: string | number = 0): Row {
  const mon = { move1: numberOf(fast), move2: numberOf(charged), move3: numberOf(second) };

  return { ...row, slots: slotsOf(DATA.moveNumbers, mon), slotTypes: slotsOf(DATA.moveTypes, mon) };
}
