/**
 * The searches that find a group of an organise plan in the game, for the reader to paste there, select what they find
 * and do the one thing the group asks.
 *
 * **They hold whatever else has been done.** The reader works through the groups by hand, in any order and over days,
 * from an export written before any of it. So a group's search goes by nothing that doing another group changes: not by
 * `#hundo` where another puts that tag on or takes it off, nor by `favorite` where one changes the stars. It can go by
 * what its own group changes, which only ever takes the Pokémon already done out of what it finds.
 *
 * **One that is too long for the game is split**, by region, then by halves of what the group has of a region. A
 * Pokémon that no search finds alone, as one of two alike, is left for the reader to find by hand.
 */

import { GENERATIONS, regionsOf } from '../pokemon/generations.js';
import type { Verdict } from '../search/judge.js';
import { tooLong } from '../search/query.js';
import { shownName } from '../search/results.js';
import { goesByAge, nothingAsked, standInSteps, type Asked, type Judge, type StandIn } from '../search/stand-in.js';
import { isGroup, type Node } from '../search/tree.js';
import type { Row } from '../inventory/snapshot.mts';
import type { Group } from './groups.js';

/** Some of a group's Pokémon, with what the page calls them, or null for all of them. */
interface Part {
  name: string | null;
  rows: readonly Row[];
}

/** A search for a part of a group. */
export interface Found extends Part, StandIn {
  /** Whether it goes by how long ago each was caught, and so can find other Pokémon within the hour. */
  aging: boolean;
}

export interface Searches {
  found: readonly Found[];

  /** The Pokémon no search finds alone. */
  byHand: readonly Row[];
}

/** How far to the end trying a part whole counts for, the rest being for its own parts where it has to be split. */
const WHOLE = 1 / 3;

/**
 * `judge` as it answers for `group` whichever of the `others` are done: unsure of a pill where doing them would change
 * its answer. Each Pokémon is judged with the fewest and the most tags and stars they leave it with on the way, since
 * more of either only ever turns a pill's no into a yes. How many of a species there are goes with every transfer, so
 * that is not to go by at all.
 */
export function steady(judge: Judge, others: readonly Group[]): Judge {
  const ends = new Map<Row, readonly [fewest: Row, most: Row]>();

  for (const { change, rows } of others) {
    if (change === undefined) {
      continue;
    }

    const { on, tag } = change;

    const changed = (end: Row): Row =>
      tag === undefined
        ? { ...end, favourite: on }
        : { ...end, tags: on ? [...end.tags, tag] : end.tags.filter((one) => one !== tag) };

    for (const row of rows) {
      const [fewest, most] = ends.get(row) ?? [row, row];

      ends.set(row, on ? [fewest, changed(most)] : [changed(fewest), most]);
    }
  }

  return Object.assign(
    (...[node, row]: Parameters<Judge>) => {
      const verdict = judge(node, row);
      const steadily = isGroup(node) || (ends.get(row) ?? []).every((end) => judge(node, end) === verdict);

      return steadily ? verdict : 'unsure';
    },
    {
      reading: (...[id, row]: Parameters<Judge['reading']>) =>
        id === 'count' ? ([0, Infinity] as const) : judge.reading(id, row),
    },
  );
}

/**
 * The regions of the generation a Pokémon came in, as one name, or what the rest go under. By generation rather than by
 * `regionIn`, which would give Hisui's few and Meltan's line a search each, and every search is one more to paste.
 */
function generationName({ number }: Row): string {
  const generation = GENERATIONS.find(({ first, last }) => number >= first && number <= last);

  return generation === undefined ? 'Other' : regionsOf(generation);
}

/** A part as smaller ones: by region, then by halves of its species, then each Pokémon alone, which has none. */
function partsOf({ name, rows }: Part): Part[] {
  const regions = [...new Set(rows.map(generationName))];

  if (name === null && regions.length > 1) {
    return regions.map((region) => ({ name: region, rows: rows.filter((row) => generationName(row) === region) }));
  }

  const species = [...new Set(rows.map(({ number }) => number))].sort((one, two) => one - two);
  const middle = species[Math.ceil(species.length / 2)];

  if (middle !== undefined) {
    return [rows.filter(({ number }) => number < middle), rows.filter(({ number }) => number >= middle)].map(spanned);
  }

  return rows.length > 1 ? rows.map((row) => ({ name: `${shownName(row)}, CP ${row.cp}`, rows: [row] })) : [];
}

/** `rows` of one region as a part, named by its species, or by the region and its first and last Pokédex numbers. */
function spanned(rows: readonly Row[]): Part {
  const [row] = rows;
  const numbers = rows.map(({ number }) => number);
  const [first, last] = [Math.min(...numbers), Math.max(...numbers)];

  return {
    name: first === last ? (row?.species ?? `${first}`) : `${row && generationName(row)} ${first}–${last}`,
    rows,
  };
}

/**
 * The searches that find `part` among `rows`, a step at a time, each step saying how far it has got from 0 to 1. Every
 * part of a group goes on from what the last ones have `asked`, or a group of many would judge most terms dozens of
 * times over.
 */
function* searching(
  rows: readonly Row[],
  part: Part,
  judge: Judge,
  asked: Asked,
): Generator<number, Searches, undefined> {
  const steps = standInSteps(rows, part.rows, judge, undefined, asked);
  let step = steps.next();

  while (step.done !== true) {
    yield step.value * WHOLE;
    step = steps.next();
  }

  if (step.value !== null && !tooLong(step.value.query)) {
    return { found: [{ ...part, ...step.value, aging: goesByAge(step.value.tree) }], byHand: [] };
  }

  const parts = partsOf(part);
  const all: Searches[] = [];
  let done = 0;

  for (const one of parts) {
    const inner = searching(rows, one, judge, asked);
    let next = inner.next();

    while (next.done !== true) {
      yield WHOLE + ((1 - WHOLE) * (done + next.value * one.rows.length)) / part.rows.length;
      next = inner.next();
    }

    all.push(next.value);
    done += one.rows.length;
  }

  return parts.length === 0
    ? { found: [], byHand: part.rows }
    : { found: all.flatMap(({ found }) => found), byHand: all.flatMap(({ byHand }) => byHand) };
}

/** The searches that find `group` among `rows`, whichever of `others` are done, worked out as `searching` is. */
export const searchesFor = (rows: readonly Row[], group: Group, others: readonly Group[], judge: Judge) =>
  searching(
    rows,
    { name: null, rows: group.rows.toSorted((one, two) => one.number - two.number) },
    steady(judge, others),
    nothingAsked(),
  );

/**
 * Whether `searches`, worked out for `group` by an earlier judge, still find it by `judge`, whichever of `others` are
 * done. A search by `age` can find other Pokémon as the days go by, and the group can have others by then too. Each is
 * told by its place in the export, since the same export read again has other rows.
 *
 * It goes by what each pill answers whichever of `others` are done, since what a whole search finds before any and
 * after them all is not all it finds between: `#a & !#b` finds a Pokémon that two of them tag `a` and `b` only while
 * the first is done and the second is not.
 */
export function stillFind(
  { found, byHand }: Searches,
  rows: readonly Row[],
  group: Group,
  others: readonly Group[],
  judge: Judge,
): boolean {
  const steadied = steady(judge, others);

  const surely = (node: Node, row: Row, answer: Exclude<Verdict, 'unsure'>): boolean => {
    if (!isGroup(node)) {
      return steadied(node, row) === answer;
    }

    // An `all` is a yes by every part and a no by any one, and an `any` the other way round.
    return (node.junction === 'all') === (answer === 'yes')
      ? node.parts.every((part) => surely(part, row, answer))
      : node.parts.some((part) => surely(part, row, answer));
  };

  const places = (some: readonly Row[]) => new Set(some.map(({ index }) => index));
  const [listed, covered] = [places(group.rows), places([...found.flatMap((one) => one.rows), ...byHand])];

  return (
    listed.size === covered.size &&
    [...listed].every((place) => covered.has(place)) &&
    found.every((one) => {
      const wanted = places(one.rows);

      return rows.every((row) => surely(one.tree, row, wanted.has(row.index) ? 'yes' : 'no'));
    })
  );
}
