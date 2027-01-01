/** What the Organise page keeps for the next visit, and what it makes of storage holding anything else. */

import { beforeEach, expect, test } from 'vitest';

import {
  countTicked,
  DONE_KEY,
  exportPrint,
  loadDone,
  loadFolded,
  loadSettings,
  loadSpecies,
  SETTINGS_KEY,
  SPECIES_KEY,
  storeDone,
  storeFolded,
  storeSettings,
  storeSpecies,
  withTick,
} from './saved.js';
import { DEFAULTS } from './settings.js';
import { ROWS } from '../testing/export.js';
import { installFakeStorage } from '../testing/storage.js';
import type { Row } from '../inventory/snapshot.mts';

let storage: ReturnType<typeof installFakeStorage>;

beforeEach(() => {
  storage = installFakeStorage();
});

test('the settings are the defaults until the reader changes any, and then as they left them', () => {
  expect(loadSettings()).toEqual(DEFAULTS);

  const changed = {
    tags: { ...DEFAULTS.tags, perfect: 'Perfect', shadow: '' },
    favourites: { ...DEFAULTS.favourites, maxLevel: false },
    quantities: { ...DEFAULTS.quantities, high: 0 },
  };

  storeSettings(changed);
  expect(loadSettings()).toEqual(changed);
});

test('a setting that storage has none of, or one of the wrong kind for, is its default', () => {
  const stored = {
    tags: { perfect: 'Perfect', shadow: 5, gone: 'Gone' },
    favourites: { maxLevel: 'no' },
    quantities: { high: 7, medium: -1, low: 1.5 },
  };

  storage.setItem(SETTINGS_KEY, JSON.stringify(stored));

  expect(loadSettings()).toEqual({
    tags: { ...DEFAULTS.tags, perfect: 'Perfect' },
    favourites: DEFAULTS.favourites,
    quantities: { ...DEFAULTS.quantities, high: 7 },
  });

  for (const other of ['[]', '"x"', 'null', '{"tags":null}', '{']) {
    storage.setItem(SETTINGS_KEY, other);
    expect(loadSettings(), other).toEqual(DEFAULTS);
  }
});

test('the settings are open on the first visit and folded from the second, or as the reader left them', () => {
  expect(loadFolded()).toBe(false);
  expect(loadFolded()).toBe(true);

  storeFolded(false);
  expect(loadFolded()).toBe(false);
  expect(loadFolded()).toBe(false);
});

test('what is ticked off is kept with the export it is of', () => {
  expect(loadDone()).toBeNull();

  const done = { export: 5, ticked: { 'add Hundo': [1, 9], 'create': ['Hundo'] } };

  storeDone(done);
  expect(loadDone()).toEqual(done);

  for (const other of ['{"export":"5","ticked":{}}', '{"export":5}', '{"export":5,"ticked":{"add Hundo":9}}']) {
    storage.setItem(DONE_KEY, other);
    expect(loadDone(), other).toBeNull();
  }
});

test('a tick is of the items in its box, and leaves the others under its key as they were', () => {
  const box = (...items: number[]) => ({ key: 'add Hundo', items });
  const first = withTick({ favourite: [1] }, box(1, 2), true);
  const both = withTick(first, box(2, 3), true);

  expect([box(1, 2), box(2, 3), box(3)].map((one) => countTicked(first, one))).toEqual([2, 1, 0]);
  expect(countTicked(both, box(1, 2, 3))).toBe(3);

  const left = withTick(both, box(2, 3), false);

  expect(countTicked(left, box(1, 2, 3))).toBe(1);
  expect(left['favourite']).toEqual([1]);
});

test('the species the page is narrowed to are kept, less anything in storage that is no name', () => {
  expect(loadSpecies()).toEqual([]);

  storeSpecies(['Pikachu', 'Eevee']);
  expect(loadSpecies()).toEqual(['Pikachu', 'Eevee']);

  storage.setItem(SPECIES_KEY, '["Pikachu",25,null]');
  expect(loadSpecies()).toEqual(['Pikachu']);
});

test('an export read again has the print it had, and one written after a change has another', () => {
  const print = exportPrint(ROWS);
  const [first, ...rest] = ROWS as [Row, ...Row[]];

  expect(exportPrint(ROWS.map((row) => ({ ...row })))).toBe(print);

  const changed: Partial<Row>[] = [
    { favourite: !first.favourite },
    { tags: [...first.tags, 'Made up'] },
    { nickname: 'Made up' },
    { cp: first.cp + 1 },
  ];

  expect([rest, ...changed.map((change) => [{ ...first, ...change }, ...rest])].map(exportPrint)).not.toContain(print);
});
