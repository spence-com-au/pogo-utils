/** What the Organise page keeps for the next visit, and what it makes of storage holding anything else. */

import { beforeEach, expect, test } from 'vitest';

import {
  DONE_KEY,
  exportPrint,
  loadDone,
  loadFolded,
  loadSettings,
  printOf,
  SETTINGS_KEY,
  storeDone,
  storeFolded,
  storeSettings,
} from './saved.js';
import { DEFAULTS } from './settings.js';
import { ROWS } from '../testing/export.js';
import { installFakeStorage } from '../testing/storage.js';
import type { Row } from '../tools/inventory/snapshot.mts';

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

  storeDone({ export: 5, prints: { 'add Hundo': 9 } });
  expect(loadDone()).toEqual({ export: 5, prints: { 'add Hundo': 9 } });

  storage.setItem(DONE_KEY, '{"export":"5","prints":{}}');
  expect(loadDone()).toBeNull();
});

test('a group’s print tells it from one with other Pokémon', () => {
  const some = ROWS.slice(0, 5);

  expect(printOf({ rows: some })).toBe(printOf({ rows: [...some] }));

  const others = [ROWS.slice(0, 4), ROWS.slice(1, 6), ROWS.slice(0, 6), []];

  expect(others.map((rows) => printOf({ rows }))).not.toContain(printOf({ rows: some }));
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
