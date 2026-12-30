/**
 * The searches that find each group of a plan in the game, over the demo phone's Pokémon as the plan for them asks, and
 * over a few made to be hard to tell apart.
 */

import { expect, test } from 'vitest';

import { defaultStrategy } from './default-strategy.js';
import { sectionsOf, transferOf, type Group } from './groups.js';
import { metaOf } from './meta.js';
import { searchesFor, stillFind, type Searches } from './searches.js';
import { DEFAULTS } from './settings.js';
import { tradeValueOf } from './trade-values.js';
import { DEMO_STATS } from '../generated.js';
import { judging } from '../search/judge.js';
import { read as parse } from '../search/parse.js';
import { tooLong } from '../search/query.js';
import type { Judge } from '../search/stand-in.js';
import { JUDGE, NOW, ROWS } from '../testing/export.js';
import { fixture } from '../testing/fixture.mts';
import { DATA } from '../testing/game-master.mts';
import { placed } from '../tools/inventory/country.mts';
import { parseSnapshot, rowsOf, type Row } from '../tools/inventory/snapshot.mts';

const DEMO = parseSnapshot(new TextDecoder().decode(fixture(new URL(`../../${DEMO_STATS}`, import.meta.url))));

/** `steps` to the end, and what share of the way each said it had got. */
function worked(steps: Generator<number, Searches, undefined>) {
  const shares: number[] = [];

  for (;;) {
    const step = steps.next();

    if (step.done === true) {
      return { ...step.value, shares };
    }

    shares.push(step.value);
  }
}

/** The places in storage of what the game would find for `query` in `rows`. */
function finds(query: string, rows: readonly Row[], judge: Judge) {
  const { tree } = parse(query);

  if (tree === null) {
    throw new Error(`the game reads no search in ${query}`);
  }

  return rows.filter((row) => judge(tree, row) === 'yes').map(({ index }) => index);
}

/** `rows` once each of the `groups` is done in the game. */
const once = (rows: readonly Row[], groups: readonly Group[]): Row[] =>
  rows.map((row) =>
    groups
      .filter((group) => group.rows.includes(row))
      .reduce((after, { change }) => {
        if (change === undefined) {
          return after;
        }

        const { on, tag } = change;

        return tag === undefined
          ? { ...after, favourite: on }
          : { ...after, tags: on ? [...after.tags, tag] : after.tags.filter((one) => one !== tag) };
      }, row),
  );

const indices = (rows: readonly Row[]) => rows.map(({ index }) => index).toSorted((one, two) => one - two);

test('each group of the demo phone’s plan is found by its searches, whichever of the others are done', () => {
  const rows = placed(rowsOf(DEMO, DATA));
  const judge = judging({ rows, data: DATA, now: NOW });

  const plan = defaultStrategy({
    rows,
    settings: DEFAULTS,
    tags: DEMO.tags.map(({ name }) => name),
    now: NOW,
    isMeta: metaOf(DATA),
    tradeValue: tradeValueOf(judge),
  });

  const groups = [...sectionsOf(plan).flatMap((section) => section.groups), transferOf(plan)];
  let split = 0;

  for (const group of groups) {
    const others = groups.filter((other) => other !== group);
    const { found, byHand, shares } = worked(searchesFor(rows, group, others, judge));

    split += Number(found.length > 1);
    expect(byHand, group.key).toEqual([]);
    expect(
      found.filter(({ query }) => tooLong(query)),
      group.key,
    ).toEqual([]);

    // Kept by the page for as long as they do, over the same export read again too.
    const again = rows.map((row) => ({ ...row }));

    expect(stillFind({ found, byHand }, again, group, others, judge), group.key).toBe(true);

    // Between them every Pokémon once.
    expect(indices(found.flatMap((one) => one.rows)), group.key).toEqual(indices(group.rows));

    // With nothing done, with every other group done and with one kind of change done but not the other.
    for (const done of [
      [],
      others,
      others.filter(({ change }) => change?.on === true),
      others.filter(({ change }) => change?.on === false),
    ]) {
      const then = done.length === 0 ? rows : once(rows, done);

      for (const one of found) {
        expect(finds(one.query, then, judge), `${group.key}: ${one.query}`).toEqual(indices(one.rows));
      }
    }

    expect(shares.every((share, at) => share >= (shares[at - 1] ?? 0) && share <= 1)).toBe(true);
  }

  // The favourites and what could be transferred, at the least, or none of this has tried one in parts.
  expect(split).toBeGreaterThan(1);
});

const [FIRST] = ROWS as [Row, ...Row[]];
const groupOf = (rows: readonly Row[], rest: Partial<Group> = {}): Group => ({ key: 'a', title: 'A', rows, ...rest });

test('a Pokémon no search tells from another is left to find by hand, and the rest of its group is still found', () => {
  const twins = [
    { ...FIRST, index: 9001 },
    { ...FIRST, index: 9002 },
  ] as const;

  const rows = [...ROWS, ...twins];
  const other = ROWS.find(({ number }) => number !== FIRST.number) as Row;
  const { found, byHand } = worked(searchesFor(rows, groupOf([twins[0], other]), [], JUDGE));

  expect(byHand).toEqual([twins[0]]);
  expect(found.flatMap((one) => one.rows)).toEqual([other]);

  // Which holds until the group has one more or one fewer.
  const holds = (group: readonly Row[]) => stillFind({ found, byHand }, rows, groupOf(group), [], JUDGE);

  expect(holds([twins[0], other])).toBe(true);
  expect(holds([...twins, other])).toBe(false);
  expect(holds([other])).toBe(false);
});

test('a search goes by a tag its own group changes, but by none that another does', () => {
  // Alike but for the tag, so nothing else can tell them apart.
  const [plain, keeper] = [
    { ...FIRST, index: 9001, tags: [] },
    { ...FIRST, index: 9002, tags: ['Keeper'] },
  ];

  const rows = [plain, keeper, ...ROWS.filter(({ number }) => number !== FIRST.number)];
  const group = groupOf([keeper], { change: { on: false, tag: 'Keeper' } });
  const search = (others: readonly Group[]) => worked(searchesFor(rows, group, others, JUDGE));

  // Any tag will do, as it is the one of the two with one.
  const alone = search([]);

  expect(alone.found.map(({ query }) => query)).toEqual([`${FIRST.number}&#`]);
  expect(stillFind(alone, rows, group, [], JUDGE)).toBe(true);

  // Once the other has the tag, that finds it as well.
  const tagging = [groupOf([plain], { change: { on: true, tag: 'Keeper' } })];

  expect(search(tagging)).toMatchObject({ found: [], byHand: [keeper] });
  expect(stillFind(alone, rows, group, tagging, JUDGE)).toBe(false);

  // Nor by a star another group puts on, and by one that nothing changes.
  const starred = [plain, { ...plain, index: 9003, favourite: !plain.favourite }] as const;
  const all = [...starred, ...rows.slice(2)];
  const star = groupOf([starred[1]]);

  expect(worked(searchesFor(all, star, [], JUDGE)).found).toHaveLength(1);
  expect(
    worked(searchesFor(all, star, [groupOf([plain], { change: { on: !plain.favourite } })], JUDGE)).byHand,
  ).toEqual([starred[1]]);
});
