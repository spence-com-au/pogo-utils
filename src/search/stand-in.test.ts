/**
 * The search the game can read that stands in for one it cannot, over the made-up export: what it finds is read back
 * from the string as the game would be handed it, so a stand-in that only agrees with itself fails here.
 */

import { JUDGE as judge, NOW, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { treeOf } from '../testing/search.js';
import type { Row } from '../inventory/snapshot.mts';
import { groupsOf } from './groups.js';
import { judging } from './judge.js';
import { resultsOf } from './results.js';
import { goesByAge, standIn, standInBySlices, standInSteps } from './stand-in.js';
import { leafText } from './tree.js';
import { GROUP_FIELDS } from './view.js';
import { expect, test } from 'vitest';

/** The Pokémon a typed search finds, failing loudly where it leaves any unsure. */
function found(query: string, rows: readonly Row[] = ROWS, by = judge) {
  const results = resultsOf(treeOf(query), rows, by);

  if (!('matches' in results)) {
    throw new Error(`\`${query}\` leaves ${results.unchecked.map(leafText).join(', ')} unsure`);
  }

  return results.matches;
}

/** A value the test has made sure of, failing loudly where it has not. */
function only<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error('the fixture has nothing to test this on');
  }

  return value;
}

/** The stand-in for a typed search, as Copy writes it. */
const written = (query: string, rows: readonly Row[] = ROWS, by = judge) =>
  standIn(rows, found(query, rows, by), by)?.query ?? null;

test('a costume the game cannot name is the species and `costume`', () => {
  expect(written('costume(gofest)')).toBe('25&costume');
});

test('Pokémon of two species are found by a clause naming both', () => {
  expect(written('costume(gofest),costume(halloween)')).toBe('costume&25,854');
});

test('the species is reached for before anything that only happens to tell them apart', () => {
  // A 1 ★ search finds the costumed Pikachu alone in one term, but says nothing of what was asked.
  expect(found('1*').map(({ index }) => index)).toEqual(found('costume(gofest)').map(({ index }) => index));
  expect(written('costume(november)')).toBe('700');
});

test('CP, HP and age are taken only where nothing that lasts will do', () => {
  // Two costumed Pikachu, told apart by nothing but one of what moves: the first of each pair is the one wanted.
  const [pikachu] = found('costume(gofest)').map((row) => ({ ...row, index: ROWS.length }));
  const twin = only(pikachu);
  const age = Math.floor((NOW - twin.caught) / 86_400_000);

  const cases = [
    [{ cp: twin.cp + 40 }, `cp${twin.cp}`],
    [{ hp: twin.hp + 1 }, `hp${twin.hp}`],
    [{ caught: twin.caught - 86_400_000 }, `age${age}`],
  ] as const;

  for (const [apart, term] of cases) {
    const rows = [...ROWS, { ...twin, ...apart }];
    const by = judging({ rows, data: DATA, now: NOW });

    expect(written(term, rows, by)).toBe(`25&${term}`);
  }
});

test('a search with an `age` span goes by age, wherever in it the span is, and any other does not', () => {
  for (const [query, ages] of [
    ['age3', true],
    ['25&costume&age-9', true],
    ['costume&25,age3-9', true],
    ['25&costume', false],
    ['25&cp764&hp60', false],
  ] as const) {
    expect(goesByAge(treeOf(query)), query).toBe(ages);
  }
});

test('a Pokémon in a Gym is told apart by what lasts rather than by the Gym it can leave at any time', () => {
  // A lucky costumed Pikachu in a Gym, beside a costumed one and a lucky one: only the Gym rules out both in one term.
  const costumed = only(found('costume(gofest)')[0]);
  const wanted = { ...costumed, lucky: true, defender: true };
  const rows = [
    ...ROWS.map((row) => (row.index === costumed.index ? wanted : row.dex === 25 ? { ...row, lucky: true } : row)),
    { ...costumed, index: ROWS.length },
  ];
  const by = judging({ rows, data: DATA, now: NOW });

  expect(standIn(rows, [wanted], by)?.query).toBe('25&lucky&costume');
});

test('what a stand-in finds, read back as the game reads it, is what the search found', () => {
  const searches = [
    'costume(gofest)',
    'costume(halloween)',
    'costume(gofest),costume(november)',
    'attack(14)',
    'attack(13)',
    'defense(15)',
    'iv(40-44)',
    'caught(2026)',
    'tag(keep),costume(gofest)',
  ];

  for (const search of searches) {
    const wanted = found(search);
    const query = only(standIn(ROWS, wanted, judge)?.query);

    expect(found(query), `${search} as ${query}`).toEqual(wanted);
  }
});

/** What Copy writes for the results group of a species, by dex number, under a typed search. */
const ofSpecies = (dex: number, search: string) =>
  standIn(
    ROWS,
    found(search).filter((row) => row.dex === dex),
    judge,
    treeOf(search),
  )?.query;

test('no region is used that would keep out the form of a Pokémon wanted', () => {
  const as = (dex: number, form: string | null, tags: string[] = []): Row => ({ ...only(ROWS[0]), dex, form, tags });
  const wanted = [as(37, 'Alola'), as(19, null)];
  const rows = [...wanted, as(37, null), as(19, 'Alola', ['trade'])];

  // `37,kanto` is plainer than a tag and leaves the Alolan Rattata out, but keeps the Alolan Vulpix out with it.
  expect(standIn(rows, wanted, judging({ rows, data: DATA, now: NOW }))?.query).toBe('!#&19,alola');
});

test('a results group keeps the search it is in, beside its species', () => {
  expect(ofSpecies(4, '!shiny & !favorite & !costume & !#')).toBe('4&!shiny&!favorite&!costume&!#');
  expect(ofSpecies(4, '(shiny, !costume) & cp500-')).toBe('4&shiny,!costume&cp500-');
  expect(ofSpecies(4, 'charmander, mew')).toBe('4&charmander,mew');
});

test('a results group keeps only what the game reads as the search means it', () => {
  // The game answers a ruled-out Mega level with less than it asks for, and a buddy level right once it has loaded.
  expect(ofSpecies(149, '!mega1- & !shiny')).toBe('149&!shiny');
  expect(ofSpecies(4, '!buddy5 & !shiny')).toBe('4&!buddy5&!shiny');

  // Copy is off for the whole of a search with a function only the export answers.
  expect(ofSpecies(4, 'attack(0-15) & !costume(gofest) & !shiny')).toBe('4');
});

test('a results group is found by what is copied for it and nothing else is', () => {
  for (const search of ['!shiny & !favorite', 'cp500-', 'male, costume', '!4* & !shadow', 'year2016-']) {
    for (const { id } of GROUP_FIELDS) {
      for (const { rows } of groupsOf(found(search), [id], [])) {
        const query = standIn(ROWS, rows, judge, treeOf(search))?.query;

        if (query === undefined) {
          expect(standIn(ROWS, rows, judge), `${search} by ${id}`).toBeNull();
        } else {
          expect(new Set(found(query)), `${search} by ${id} as ${query}`).toEqual(new Set(rows));
        }
      }
    }
  }
});

test('no clause is kept that the others make unnecessary', () => {
  // Over every set of one to three Pokémon of the export: dropping any clause but the species leaves a search finding
  // more than was wanted, so none was left in that the clauses after it made redundant.
  const species = /^[\d,-]+$/;
  const sets = ROWS.flatMap((first, at) => [
    [first],
    ...ROWS.slice(at + 1).flatMap((second, after) => [
      [first, second],
      ...ROWS.slice(at + after + 2).map((third) => [first, second, third]),
    ]),
  ]);

  for (const wanted of sets) {
    const query = standIn(ROWS, wanted, judge)?.query;

    if (query === undefined) {
      continue;
    }

    const clauses = query.split('&');

    for (const [at, clause] of clauses.entries()) {
      const rest = clauses.filter((_, other) => other !== at).join('&');

      if (!species.test(clause) && rest !== '') {
        expect(found(rest).length, `${clauses.join('&')} without ${clause}`).toBeGreaterThan(wanted.length);
      }
    }
  }
});

test('nothing stands in for no Pokémon or for every one', () => {
  expect(standIn(ROWS, [], judge)).toBeNull();
  expect(standIn(ROWS, ROWS, judge)).toBeNull();
});

test('nothing stands in where the export cannot tell a Pokémon left out from one wanted', () => {
  const first = only(ROWS[0]);
  const rows = [...ROWS, { ...first, index: ROWS.length }];
  const by = judging({ rows, data: DATA, now: NOW });

  expect(standIn(rows, [first], by)).toBeNull();
});

test('the judge gives a range what it reads, one value only where the export settles it', () => {
  const row = only(ROWS.find(({ bestBuddy, max }) => !bestBuddy && max === null));

  expect(judge.reading('cp', row)).toEqual([row.cp, row.cp]);
  expect(judge.reading('buddylevel', row)).toEqual([0, 4]);
  expect(judge.reading('dynamaxmoves', row)).toBeNull();
  expect(judge.reading('megalevel', row)).toEqual([-Infinity, Infinity]);
  expect(judge.reading('distance', row)).toEqual([-Infinity, Infinity]);
});

test('worked out a step at a time, it tells how far it has got and finds what it finds at once', () => {
  const wanted = found('costume(gofest),costume(november)');
  const steps = standInSteps(ROWS, wanted, judge);
  const shares: number[] = [];

  for (let step = steps.next(); ; step = steps.next()) {
    if (step.done === true) {
      expect(step.value?.query).toBe(standIn(ROWS, wanted, judge)?.query);
      break;
    }

    shares.push(step.value);
  }

  expect(shares.length).toBeGreaterThan(0);
  expect(shares.every((share, at) => share >= 0 && share <= 1 && share >= (shares[at - 1] ?? 0))).toBe(true);
});

test('worked out a slice at a time, it says how far it has got between slices', async () => {
  const wanted = found('attack(14)');
  const shares: number[] = [];
  const sliced = await standInBySlices(ROWS, wanted, judge, { onShare: (share) => shares.push(share), slice: 0 });

  expect(sliced?.query).toBe(standIn(ROWS, wanted, judge)?.query);
  expect(shares.length).toBeGreaterThan(0);
});

test('a search stopped part way finds nothing', async () => {
  const stop = new AbortController();
  const wanted = found('attack(14)');

  const sliced = standInBySlices(ROWS, wanted, judge, {
    onShare: () => stop.abort(new Error('stopped')),
    signal: stop.signal,
    slice: 0,
  });

  await expect(sliced).rejects.toThrow('stopped');
});
