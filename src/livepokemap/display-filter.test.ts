import { expect, test } from 'vitest';

import { displayFilterText, shinyHuntFilter } from './display-filter.js';
import { FILTER_DEFAULTS, readDisplayFilter } from './filter-format.js';
import { watchedFor } from '../pokedex/marks.js';
import { allMarked, marksOf } from '../testing/marks.js';

const NONE = marksOf();

test("the shiny hunt reads back, through the watcher's own reader, as the filter it was written to be", () => {
  /*
   * `readDisplayFilter` is what `parseQuery` runs on a query file, so this is the writer fed to the reader. A field the
   * writer names that the reader does not know is dropped on the way in, as Live PokeMap drops it, and so fails here
   * rather than leaving the watcher on a default while both suites pass.
   */
  const written = shinyHuntFilter(NONE);

  expect(readDisplayFilter(displayFilterText(written))).toStrictEqual({ ...FILTER_DEFAULTS, ...written.config });
});

test('the allowlist is every species missing a shiny the wild turns up, a whole dex number each', () => {
  const marks = marksOf({ shiny: ['25'] });
  const list = shinyHuntFilter(marks).config.speciesFilterList;

  expect(list).toEqual(watchedFor('shiny', marks));
  expect(list).toContain(133);
  expect(list).not.toContain(25);

  // Unown is 28 forms of one number, and Live PokeMap stores the number alone.
  expect(new Set(list).size).toBe(list.length);
  expect(list.every((dex) => Number.isInteger(dex) && dex > 0)).toBe(true);
});

/** The page copies nothing for an empty list, so it has to be able to tell that there is one. */
test('the allowlist is empty once every shiny is marked', () => {
  expect(shinyHuntFilter(allMarked('shiny')).config.speciesFilterList).toEqual([]);
});

test('the config says only what this collection has an opinion about', () => {
  /*
   * Pinned as a list because the importer spreads `config` over Live PokeMap's defaults rather than over the reader's
   * own values: a field added here stops being theirs to set, and `shinyOnly` in particular would hide every species
   * the hunt is for.
   */
  expect(Object.keys(shinyHuntFilter(NONE).config)).toEqual(['speciesFilterMode', 'speciesFilterList']);
  expect(shinyHuntFilter(NONE).config.speciesFilterMode).toBe('allowlist');
});

test('the clock is the only thing that moves between two exports', () => {
  const at = new Date('2026-01-02T03:04:05.678Z');

  expect(shinyHuntFilter(NONE, at).exported_at).toBe('2026-01-02T03:04:05.678Z');

  /*
   * Two exports at *different* instants, since comparing one instant against itself is `f(x)` against `f(x)` on a pure
   * function and can never go red. What is being pinned is that the timestamp is the whole of the difference — which is
   * what lets one export be diffed against the last.
   */
  const later = new Date('2026-03-04T05:06:07.890Z');
  const lines = (date: Date) => displayFilterText(shinyHuntFilter(NONE, date)).split('\n');
  const differing = lines(at)
    .map((line, index) => [line, lines(later)[index]])
    .filter(([before, after]) => before !== after);

  expect(differing).toEqual([
    ['  "exported_at": "2026-01-02T03:04:05.678Z"', '  "exported_at": "2026-03-04T05:06:07.890Z"'],
  ]);
});
