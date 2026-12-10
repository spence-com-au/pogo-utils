/**
 * The made-up PGSharp export the converter is tested on, `tools/inventory/fixtures/snapshot.json`, read into rows, and
 * the judge the Search tests ask of them.
 *
 * Shared rather than loaded per file because a copy drifts: a `NOW` that differs between two files makes the same
 * relative date answer differently in each.
 */

import { fixture } from './fixture.mts';
import { DATA } from './game-master.mts';
import { parseSnapshot, rowsOf } from '../tools/inventory/snapshot.mts';
import { judging } from '../search/judge.js';
import { read } from '../search/parse.js';
import type { Node } from '../search/tree.js';

const bytes = fixture(new URL('../tools/inventory/fixtures/snapshot.json', import.meta.url));

export const ROWS = rowsOf(parseSnapshot(new TextDecoder().decode(bytes)), DATA);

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

/** A typed query's tree, failing loudly where it does not read. */
export function treeOf(query: string): Node {
  const { tree, error } = read(query);

  if (tree === null) {
    throw new Error(`\`${query}\` ${error === null ? 'read as nothing' : `refused: ${error}`}`);
  }

  return tree;
}
