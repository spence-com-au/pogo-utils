/**
 * What writes a search, handed the built-in filters, as on a page whose reader has saved none of their own.
 *
 * The functions themselves have no default for the filters, so that the type checker finds a caller that forgot them.
 * Most tests ask nothing of the filters, and take a function from here to say so once rather than in every call. One
 * that has filters of its own hands them over as the page does.
 */

import * as clauses from '../search/clauses.js';
import * as layout from '../search/layout.js';
import * as optimiser from '../search/optimise.js';
import * as query from '../search/query.js';
import * as references from '../search/references.js';
import type { Lookup } from '../search/tree.js';

const BUILT_INS = references.lookup([]);

const handed =
  <Asked, Answer>(write: (asked: Asked, filters: Lookup) => Answer) =>
  (asked: Asked, filters: Lookup = BUILT_INS) =>
    write(asked, filters);

export const asLayout = handed(layout.asLayout);
export const clausesOf = handed(clauses.clausesOf);
export const compose = handed(query.compose);
export const copiesAs = handed(query.copiesAs);
export const current = handed(optimiser.current);
export const expanded = handed(references.expanded);
export const layoutOf = handed(layout.layoutOf);
export const optimise = handed(optimiser.optimise);
export const readsAsSpecies = handed(clauses.readsAsSpecies);
