/** What more than one of the battle tests builds its cases from. */

import type { Point } from '../../core/layout.mts';
import type { Meta } from './meta.mts';
import type { Card } from './party.mts';

/** A party of cards whose silhouettes named `species`, and of which nothing else was read. */
export const cards = (species: readonly (string | null)[]): Card[] =>
  species.map((name) => ({ species: name, cp: null }));

/** A meta in which `species` is run with `chargedMoves` alone. */
export const metaOf = (species: string, chargedMoves: string[]): Meta => ({
  cup: 'all',
  cap: 2500,
  movesets: new Map([[species, { fast: '', fastMoves: [], chargedMoves }]]),
});

/** Whether a swipe passes through a box, sampled along its length. */
export const crosses = ([from, to]: readonly [Point, Point], [left, top, right, bottom]: readonly number[]) =>
  Array.from({ length: 21 }, (_, i) => i / 20).some((t) => {
    const x = from[0] + (to[0] - from[0]) * t;
    const y = from[1] + (to[1] - from[1]) * t;

    return x >= (left ?? 0) && x <= (right ?? 1) && y >= (top ?? 0) && y <= (bottom ?? 1);
  });
