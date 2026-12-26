/**
 * What the Search page has to be true of without a DOM around it.
 *
 * A span pill's boxes are the one thing here with a reader at the far end of it: what a box shows and what the tree
 * takes from it are two answers rather than one, which `boxText` carries and the keystrokes below walk.
 */

import { expect, test } from 'vitest';

import { leafText } from './tree.js';
import { type Range } from './terms.js';
import { range } from '../testing/search.js';
import {
  boxText,
  digitsIn,
  entered,
  isShut,
  outlives,
  pick,
  pickable,
  readBound,
  written,
  type Held,
} from './controls.js';

/**
 * A number typed into one of a span pill's boxes, a character at a time: what the box shows while the caret is in it,
 * what the tree took from the last keystroke, and what the box shows once the caret has left.
 *
 * Each character lands at the end of whatever the box is showing, which is where a controlled box just rewritten puts
 * the caret. What this cannot hold is that the page hands the digits in only for the box the caret is in — the render
 * is what does that, and a browser is where it was checked.
 */
function typing(typed: string, which: Range) {
  const path = [0];
  let text = '';
  let bound: number | null = null;

  for (const character of typed) {
    text = digitsIn(boxText({ path, edge: 'from', text }, path, 'from', bound) + character);
    bound = readBound(text, which);
  }

  return {
    shown: boxText({ path, edge: 'from', text }, path, 'from', bound),
    bound,
    left: boxText(null, path, 'from', bound),
  };
}

test('a box takes the digits of a bound its own floor is wider than', () => {
  const year = range('year');
  const cp = range('cp');

  expect([year.min, year.max]).toEqual([2016, 2099]);
  expect([cp.min ?? 0, cp.max]).toEqual([0, 99999]);

  /*
   * Every prefix of a year is below the floor, which is what a box showing its own clamp could not survive: `2`
   * clamped up to 2016, the clamp landed in the box with the caret behind it, `20160` clamped down to the ceiling,
   * and every further digit stayed there. 2016 and 2099 were the only two years the boxes could reach.
   */
  expect(typing('2019', year)).toEqual({ shown: '2019', bound: 2019, left: '2019' });

  // The clamp is still what the tree takes, and what the box shows as soon as the caret leaves it.
  expect(typing('20', year)).toEqual({ shown: '20', bound: 2016, left: '2016' });

  // The ceiling never had the same trouble: no prefix of a number inside a range is above it, only the number itself.
  expect(typing('600', cp)).toEqual({ shown: '600', bound: 600, left: '600' });
  expect(typing('600000', cp)).toEqual({ shown: '600000', bound: 99999, left: '99999' });
});

test('a box shows and reads a number written with a comma, a space or a full stop as the number', () => {
  const cp = range('cp');

  for (const typed of ['1,500', '1 500', '1.500', '-1500']) {
    expect(typing(typed, cp)).toEqual({ shown: '1500', bound: 1500, left: '1500' });
  }

  // With no digit in it there is no limit, and the box shows none.
  expect(typing('any', cp)).toEqual({ shown: '', bound: null, left: '' });
});

test('the digits stay in the box they were typed into', () => {
  const typed = { path: [0], edge: 'from', text: '20' } as const;

  expect(boxText(typed, [0], 'from', 2019)).toBe('20');

  // The pill beside it and this pill's other end are both boxes the caret is not in, so both show the bound.
  expect(boxText(typed, [1], 'from', 2019)).toBe('2019');
  expect(boxText(typed, [0], 'to', 2019)).toBe('2019');

  // A bound the reader has not filled in is an empty box rather than the floor, which the placeholder says instead.
  expect(boxText(null, [0], 'from', null)).toBe('');
});

/** What a pair composes, through the writer rather than a second model of it. */
const write = (which: Range, [from, to]: readonly [number | null, number | null]) =>
  leafText({ kind: 'range', id: which.id, from, to, negated: false });

/*
 * Every pair the two named ends can reach, against the *set* each denotes rather than against one spelling of it.
 *
 * Three picks write a span covering the whole range: the floor as the lowest end with the other open, the ceiling as
 * the highest with the lowest open, and those two the other way round, which `leafText` swaps into order. A filter
 * looking for one of the three strings would pass while the other two sat in the swept data — so what is held here is
 * the span's coverage, which is what "says nothing" means however it is written.
 *
 * Both orders of picking, because each end narrows the other and a reader may start at either. The pair with neither
 * end set is left out: it writes nothing at all, which is the pill asking nothing rather than a clause matching
 * everything.
 */

test('no pick takes a span that says something to one that says nothing', () => {
  const which = range('buddylevel');
  const floor = which.min ?? 0;
  const bounds = [null, ...Array.from({ length: which.max - floor + 1 }, (_, step) => floor + step)];

  /*
   * A span covers the range when the ends it denotes reach both limits, which is how `leafText` reads a pair: an open
   * bottom is the floor and an open top the ceiling. Both ends open is left out — that writes nothing at all, which is
   * the pill asking nothing rather than a clause matching everything.
   */
  const covers = (from: number | null, to: number | null) => {
    const ends = [from ?? floor, to ?? which.max];

    return (from !== null || to !== null) && Math.min(...ends) <= floor && Math.max(...ends) >= which.max;
  };

  /*
   * Every state against every pick either end offers from it, the blank included. A state is not only what the control
   * can build: `buddy0` and `buddy5` are documented spellings, so the top input and a link both hand over pairs with
   * both ends set, and the question is what the *next* pick does from there.
   */
  const opened = bounds.flatMap((from) =>
    bounds.flatMap((to) =>
      (['from', 'to'] as const).flatMap((edge) =>
        pickable(which, edge, edge === 'from' ? from : to, edge === 'from' ? to : from)
          .map(({ level }) => ({ level, next: pick(edge, level, from, to) }))
          .filter(({ next }) => covers(...next) && !covers(from, to))
          .map(({ level, next }) => ({ from, to, picked: `${edge}=${level}`, wrote: write(which, next) })),
      ),
    ),
  );

  /*
   * The refusals above are one direction only, and a `pickable` answering just the blank and the bound would satisfy
   * every one of them while making a span impossible to move. So the levels are asserted too, from `buddy4`, both ends
   * on four: each end offers every level, the far side of the other end and the limits included, since with the other
   * end on four neither limit covers the range, and a pick over there carries that end along rather than turning the
   * span round.
   */
  const levels = (edge: 'from' | 'to') =>
    pickable(which, edge, 4, 4)
      .map(({ level }) => level)
      .filter((level) => level !== null);

  const moved = { up: write(which, pick('from', 5, 4, 4)), down: write(which, pick('to', 2, 4, 4)) };

  expect({
    opened,
    lowest: levels('from'),
    highest: levels('to'),
    moved,
    anyLevel: pickable(which, 'from', null, null).some(({ level }) => level === null),
    floorAtHighest: pickable(which, 'to', null, null).some(({ level }) => level === floor),
    ceilingAtLowest: pickable(which, 'from', null, null).some(({ level }) => level === which.max),
    states: bounds.length ** 2,
  }).toEqual({
    opened: [],
    lowest: [0, 1, 2, 3, 4, 5],
    highest: [0, 1, 2, 3, 4, 5],
    moved: { up: write(which, [5, 5]), down: write(which, [2, 2]) },
    anyLevel: true,
    floorAtHighest: true,
    ceilingAtLowest: true,
    states: 49,
  });
});

/*
 * Every state can be emptied, which is the other half of refusing a pick: a rule that stops a span saying nothing
 * could as easily leave a pill no sequence of picks can clear, and a reader cannot drag their way out of one end's
 * options. Walked as a breadth-first search over the real transitions rather than argued, because the count is the
 * part a sentence gets wrong.
 *
 * Three is the worst of the 49, and `(5, null)` and `(null, 0)` take one, as the docblock on `pickable` says.
 */

test('every state the ends can hold empties, in no more than three picks', () => {
  const which = range('buddylevel');
  const bounds = [null, ...Array.from({ length: which.max - (which.min ?? 0) + 1 }, (_, step) => step)];
  const seen = (pair: readonly [number | null, number | null]) => `${pair[0]},${pair[1]}`;

  const picks = (start: readonly [number | null, number | null]) => {
    const depths = new Map([[seen(start), 0]]);
    const queue = [start];

    for (const state of queue) {
      const [from, to] = state;
      const depth = depths.get(seen(state)) ?? 0;

      if (from === null && to === null) {
        return depth;
      }

      for (const edge of ['from', 'to'] as const) {
        for (const { level } of pickable(which, edge, edge === 'from' ? from : to, edge === 'from' ? to : from)) {
          const next = pick(edge, level, from, to);

          if (!depths.has(seen(next))) {
            depths.set(seen(next), depth + 1);
            queue.push(next);
          }
        }
      }
    }

    return Infinity;
  };

  const walked = bounds.flatMap((from) => bounds.map((to) => picks([from, to] as const)));

  expect({
    stuck: walked.filter((depth) => depth === Infinity).length,
    worst: Math.max(...walked),
    floorAndCeiling: picks([which.min ?? 0, which.max]),
    ceilingAtLowest: picks([which.max, null]),
    floorAtHighest: picks([null, which.min ?? 0]),
  }).toEqual({ stuck: 0, worst: 3, floorAndCeiling: 3, ceilingAtLowest: 1, floorAtHighest: 1 });
});

/*
 * And a bound the control would not offer is still offered while it is set, which is the difference between a level a
 * reader cannot pick and one the end cannot show. A tree arrives holding a `from` of nought from the top input or a
 * link — `buddy0` is the documented spelling of *Not a Buddy* — and a `select` whose value matches none of its
 * options selects nothing, rendering the end blank over a query matching the whole of storage.
 */

test('a bound already set is offered at the end showing it', () => {
  const which = range('buddylevel');
  const floor = which.min ?? 0;
  const has = (edge: 'from' | 'to', level: number, bound: number | null) =>
    pickable(which, edge, bound, null).some((option) => option.level === level);

  expect({
    floorSet: has('from', floor, floor),
    floorUnset: has('from', floor, null),
    floorElsewhere: has('from', floor, floor + 1),
    ceilingSet: has('to', which.max, which.max),
    ceilingUnset: has('to', which.max, null),
  }).toEqual({ floorSet: true, floorUnset: false, floorElsewhere: false, ceilingSet: true, ceilingUnset: false });
});

test('a span of one number stays one box while the reader edits it', () => {
  const key = '0';
  let held: Held | null = null;
  let [from, to]: readonly [number | null, number | null] = [2020, 2020];

  // `year2020` says its one year, and clicking into it leaves it saying one year rather than `2020 – 2020`.
  expect(isShut(held, key, from, to)).toBe(true);
  held = entered(held, key, 'from', from, to, false).held;
  expect(isShut(held, key, from, to)).toBe(true);

  // Emptying the box on the way to another year leaves both ends blank, and the box still moves both.
  [from, to] = written('from', null, from, to, isShut(held, key, from, to));
  expect([from, to]).toEqual([null, null]);
  expect(isShut(held, key, from, to)).toBe(true);
  [from, to] = written('from', 2021, from, to, isShut(held, key, from, to));
  expect(write(range('year'), [from, to])).toBe('year2021');

  // Once the focus leaves, a span of one number is shut and any other is open.
  expect(isShut(null, key, 2021, 2021)).toBe(true);
  expect(isShut(null, key, 2020, 2022)).toBe(false);
  expect(isShut(null, key, null, null)).toBe(false);
});

test("a span's second end opens it, and it stays open until the focus leaves", () => {
  const key = '0';
  let held = entered(null, key, 'from', 2020, 2020, false).held;

  held = entered(held, key, 'to', 2020, 2020, true).held;
  expect(isShut(held, key, 2020, 2020)).toBe(false);
  expect(written('to', 2022, 2020, 2020, false)).toEqual([2020, 2022]);

  // Narrowed back to one number and back in the first box, it is still open, so that box writes its own end alone.
  held = entered(held, key, 'from', 2020, 2020, false).held;
  expect(isShut(held, key, 2020, 2020)).toBe(false);
  expect(written('from', 2018, 2020, 2020, false)).toEqual([2018, 2020]);

  // Another pill is read off its own ends.
  expect(isShut(held, '1', 2020, 2020)).toBe(true);
});

test("a shut span's one end offers every level and the blank", () => {
  const buddy = range('buddylevel');
  const levels = buddy.levels ?? [];

  for (const level of levels.keys()) {
    const offered = pickable(buddy, 'from', level, level, true).map((option) => option.level);

    expect(offered).toEqual([null, ...levels.keys()]);
  }
});

test("a shut span's second end, reached without asking, hands the focus to its first", () => {
  // Shift+Tab from after the pill lands on the hidden second end, which moves the focus on and leaves the span shut.
  expect(entered(null, '0', 'to', 2020, 2020, false)).toEqual({ held: { key: '0', open: false }, redirect: true });

  // Tab from the first end, or the dash, asks for it.
  expect(entered({ key: '0', open: false }, '0', 'to', 2020, 2020, true)).toEqual({
    held: { key: '0', open: true },
    redirect: false,
  });

  // An open span's second end is an end like any other, however the focus got there.
  expect(entered(null, '0', 'to', 2020, 2022, false)).toEqual({ held: { key: '0', open: true }, redirect: false });
});

test("a pick on a shut span's one end moves both", () => {
  const buddy = range('buddylevel');

  expect(write(buddy, pick('from', 4, 2, 2, true))).toBe('buddy4');
  expect(write(buddy, pick('from', 0, 2, 2, true))).toBe('buddy0');
  expect(pick('from', null, 2, 2, true)).toEqual([null, null]);

  // Open, the same pick moves its own end alone.
  expect(write(buddy, pick('from', 1, 2, 2))).toBe('buddy1-2');
});

test('a shut span stays shut while the window is away', () => {
  // The focus leaving for another app, with the box emptied on the way to a new year, keeps the span shut.
  expect(outlives(false, false)).toBe(true);

  // To the span's other end, it is kept; anywhere else on the page, it is let go.
  expect(outlives(true, true)).toBe(true);
  expect(outlives(false, true)).toBe(false);
});
