/**
 * What is kept of the work on an export for the next visit to Organise, and that none of it outlasts what it goes by:
 * the export, the game data, the settings, the tags in the account and the time.
 */

import { beforeEach, expect, test, vi } from 'vitest';

import type { Row } from '../inventory/snapshot.mts';
import type { Verdict } from '../search/judge.js';
import { byForm, NOW } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { DEFAULTS, type Settings } from './settings.js';
import { workingsOf } from './workings.js';

const meta = vi.hoisted(() => ({ isMeta: vi.fn<(row: Row) => boolean>() }));

vi.mock('./meta.js', () => ({ metaOf: () => meta.isMeta }));

const DAY = 24 * 60 * 60 * 1000;
const judge = vi.fn<() => Verdict>();

beforeEach(() => {
  meta.isMeta.mockReset().mockReturnValue(false);
  judge.mockReset().mockReturnValue('yes');
});

/** A plain Pokémon that is worth something in trade, by `judge`, caught `days` ago. */
const caught = (index: number, days: number, rest: Partial<Row> = {}): Row => ({
  ...byForm('PikachuNormal'),
  index,
  id: `${index}`,
  tags: [],
  shiny: false,
  shadow: false,
  purified: false,
  favourite: false,
  bestBuddy: false,
  max: null,
  costume: [],
  tradedAt: null,
  caught: NOW - days * DAY,
  iv: { attack: 1, defense: 2, stamina: 3 },
  level: 20,
  unboostedLevel: 20,
  ...rest,
});

const INPUTS = { settings: DEFAULTS, tags: [] as readonly string[], now: NOW };

const TRADE = DEFAULTS.tags.trade;
const tagged = ({ add }: ReturnType<ReturnType<typeof workingsOf>['plan']>, name = TRADE) =>
  add.find(({ tag }) => tag === name)?.rows.map(({ id }) => id) ?? [];

test('the workings of an export are kept, for another judge as well, and its plan with them', () => {
  const rows = [caught(1, 100)];
  const workings = workingsOf(rows, DATA, judge);
  const plan = workings.plan(INPUTS);

  expect(tagged(plan)).toEqual(['1']);
  expect(workingsOf(rows, DATA, vi.fn<() => Verdict>())).toBe(workings);
  expect(workings.plan({ ...INPUTS, now: NOW + DAY })).toBe(plan);

  // As the settings read back from the browser are, and the tags of an export read again.
  expect(workings.plan({ ...INPUTS, settings: structuredClone(DEFAULTS), tags: [] })).toBe(plan);
});

test('every Pokémon is asked about ahead of the plan, and none again by any plan after', () => {
  const rows = [caught(1, 100), caught(2, 100, { shadow: true })];
  const workings = workingsOf(rows, DATA, judge);
  const steps = workings.steps(INPUTS);

  expect(workings.ready).toBe(false);
  expect([...steps]).toEqual([0, 0.5, 1]);
  expect(workings.ready).toBe(true);

  const asked = [meta.isMeta.mock.calls.length, judge.mock.calls.length];

  expect(asked).toEqual([2, 2]);
  expect(tagged(workings.plan({ ...INPUTS, settings: withTag('shadow', '') }))).toEqual(['1']);
  expect([meta.isMeta.mock.calls.length, judge.mock.calls.length]).toEqual(asked);
});

test('work left off part way goes on from there', () => {
  const rows = [caught(1, 100), caught(2, 100), caught(3, 100)];
  const workings = workingsOf(rows, DATA, judge);
  const steps = workings.steps(INPUTS);

  steps.next();
  steps.next();
  expect(workings.ready).toBe(false);
  Array.from(workings.steps(INPUTS));
  expect(workings.ready).toBe(true);
  expect(judge).toHaveBeenCalledTimes(3);
});

/** The default settings with that tag for that rule. */
const withTag = (rule: keyof Settings['tags'], tag: string): Settings => ({
  ...DEFAULTS,
  tags: { ...DEFAULTS.tags, [rule]: tag },
});

test('another export has a plan of its own, though only a tag or a star in it is new', () => {
  const rows = [caught(1, 100)];
  const workings = workingsOf(rows, DATA, judge);

  expect(tagged(workings.plan(INPUTS))).toEqual(['1']);

  const since = workingsOf([{ ...(rows[0] as Row), tags: [TRADE] }], DATA, judge);

  expect(since).not.toBe(workings);
  expect(tagged(since.plan(INPUTS))).toEqual([]);

  const starred = workingsOf([{ ...(rows[0] as Row), favourite: true }], DATA, judge);

  expect(starred.plan(INPUTS).transfer).toEqual([]);
});

test('other game data has every Pokémon asked about again', () => {
  const rows = [caught(1, 100)];
  const workings = workingsOf(rows, DATA, judge);

  expect(tagged(workings.plan(INPUTS))).toEqual(['1']);

  // By the new data, nothing is worth a trade.
  const updated = workingsOf(rows, { ...DATA }, () => 'no');

  expect(updated).not.toBe(workings);
  expect(updated.ready).toBe(false);
  expect(tagged(updated.plan(INPUTS))).toEqual([]);
});

test.each<{ what: string; settings: Settings; tags: string[] }>([
  { what: 'a tag in the settings', settings: withTag('trade', 'Swap'), tags: ['Swap'] },
  {
    what: 'a number to keep in the settings',
    settings: { ...DEFAULTS, quantities: { ...DEFAULTS.quantities, high: 0 } },
    tags: [],
  },
])('$what has the plan worked out again', ({ settings, tags }) => {
  const workings = workingsOf([caught(1, 100)], DATA, judge);

  expect(tagged(workings.plan(INPUTS))).toEqual(['1']);

  const plan = workings.plan({ ...INPUTS, settings });

  expect(tagged(plan)).toEqual([]);
  expect(tagged(plan, tags[0])).toEqual(tags.map(() => '1'));
});

test('a star in the settings has the plan worked out again', () => {
  const perfect = caught(1, 100, { iv: { attack: 15, defense: 15, stamina: 15 } });
  const workings = workingsOf([perfect], DATA, judge);
  const favourites = (perfectToo: boolean) =>
    workings.plan({
      ...INPUTS,
      settings: { ...DEFAULTS, favourites: { ...DEFAULTS.favourites, perfect: perfectToo } },
    }).favourite;

  expect(favourites(true)).toEqual([perfect]);
  expect(favourites(false)).toEqual([]);
});

test('a tag made in the account has the plan worked out again', () => {
  const workings = workingsOf([caught(1, 100, { shadow: true })], DATA, judge);
  const { shadow } = DEFAULTS.tags;

  expect(workings.plan(INPUTS).create).toEqual([shadow]);
  expect(workings.plan({ ...INPUTS, tags: [shadow] }).create).toEqual([]);
});

test('a Pokémon is tagged from the moment it is no longer too new, and the plan is kept until then', () => {
  const workings = workingsOf([caught(1, 29)], DATA, judge);
  const plan = workings.plan(INPUTS);

  expect(tagged(plan)).toEqual([]);
  expect(plan.tooNew).toHaveLength(1);
  expect(workings.plan({ ...INPUTS, now: NOW + DAY - 1 })).toBe(plan);
  expect(tagged(workings.plan({ ...INPUTS, now: NOW + DAY }))).toEqual(['1']);
});
