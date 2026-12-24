/**
 * Where the dex divides. A bound that is wrong is a search quietly returning the wrong species, or a card filed under
 * the wrong generation, and neither says anything.
 *
 * `entries.test.ts` and `optimise.test.ts` already reach this table through their own consumers. What neither of them
 * pins is that the nine spans cover the dex without a gap or an overlap, which is the property both readings stand on.
 */

import { expect, test } from 'vitest';

import POKEMON from './pokedex.js';
import { GENERATIONS, regionOf, regionsOf, SUB_REGIONS } from './generations.js';

test('the generations tile the dex: no gap, no overlap, none of them empty', () => {
  // Each generation begins one past the end of the one before, so every dex number falls in exactly one span. A gap is
  // invisible to anything reading `last` alone, which would file the missing numbers under the next generation; but the
  // builder reads `first` to write the span, so the same gap becomes a search that silently drops species.
  expect(GENERATIONS.map(({ first }) => first)).toEqual([1, ...GENERATIONS.slice(0, -1).map(({ last }) => last + 1)]);
  expect(GENERATIONS[0]?.first).toBe(1);

  // And none of them is inverted, which would render as a `494-386` the in-game search box accepts and matches nothing
  // with. The assertion above already reaches a single row edited on its own, since moving one `last` moves the `first`
  // the next row is checked against; what this adds is the pair edited together, where the chain stays consistent and
  // the span is backwards anyway.
  expect(GENERATIONS.filter(({ first, last }) => first > last)).toEqual([]);

  // Numbered 1 to 9 in order, which is what lets a consumer read the table as a list rather than looking a number up.
  expect(GENERATIONS.map(({ number }) => number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('the last generation ends where the dex itself ends, which is the one bound that moves', () => {
  // Derived from the dex itself rather than transcribed, because 1025 being the largest number in this table says only
  // that it was typed twice. A generation extended here without the species arriving leaves the builder writing a span
  // naming dex numbers nothing holds, and a species added there without this moving leaves it in no generation at all.
  expect(GENERATIONS.at(-1)?.last).toBe(Object.keys(POKEMON).length);
  expect(Object.keys(POKEMON)).toHaveLength(1025);
});

/**
 * A region shared within a generation sits wholly inside it, so a species is from one region and the generation's name
 * lists both. Hisui is the case there is: the seven from Wyrdeer to Enamorus, at the end of Galar's generation.
 */
test('a sub-region sits inside one generation, and names its species and that generation', () => {
  for (const { first, last } of SUB_REGIONS) {
    expect(GENERATIONS.filter((g) => first >= g.first && last <= g.last)).toHaveLength(1);
  }

  expect([898, 899, 905, 906].map(regionOf)).toEqual(['Galar', 'Hisui', 'Hisui', 'Paldea']);
  expect(GENERATIONS.map(regionsOf)).toEqual([
    'Kanto',
    'Johto',
    'Hoenn',
    'Sinnoh',
    'Unova',
    'Kalos',
    'Alola',
    'Galar & Hisui',
    'Paldea',
  ]);
  expect(regionOf(1026)).toBe(null);
});

/**
 * Each region's starters are its own, and three dex numbers apart from each other. Written out rather than counted
 * from `first` because Unova opens on Victini: counting would put Victini, Serperior and Emboar on its card.
 */
test("a generation's starters sit inside it, and Unova's are Snivy, Tepig and Oshawott", () => {
  for (const { first, last, starters } of GENERATIONS) {
    expect(starters.every((dex) => dex >= first && dex <= last)).toBe(true);
    expect(starters.slice(1).map((dex, at) => dex - (starters[at] ?? 0))).toEqual([3, 3]);
  }

  expect(GENERATIONS.find(({ number }) => number === 5)?.starters).toEqual([495, 498, 501]);
});
