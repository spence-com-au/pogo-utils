/**
 * What a Pokédex mark does between the press and the filters: which Pokédex slot it is stored for, what a load trusts,
 * the refusal the page has to say out loud, and which species it leaves for PGSharp and Live PokeMap to watch.
 */

import { beforeEach, expect, test } from 'vitest';

import { ENTRIES, isLeftOut, type Entry } from './entries.js';
import {
  changeMarks,
  EXPORT_MARK_KEYS,
  loadExportMarks,
  loadMarks,
  MARK_KEYS,
  missingOf,
  NO_MARKS,
  toggleMark,
  watchedFor,
} from './marks.js';
import { applyBackup, parseBackup } from '../backup.js';
import { allMarked, marksOf } from '../testing/marks.js';
import { installFakeStorage, type FakeStorage } from '../testing/storage.js';

let storage: FakeStorage;

beforeEach(() => {
  storage = installFakeStorage();
});

function entry(name: string): Entry {
  const found = ENTRIES.find((row) => row.name === name);

  if (!found) {
    throw new Error(`\`entries.js\` carries no row named ${name}`);
  }

  return found;
}

const names = (species: Entry, marks = loadMarks()) => missingOf(species, 'shiny', marks).map(({ name }) => name);

test('nothing stored, and storage that will not answer, both read as nothing marked', () => {
  expect(loadMarks()).toEqual(marksOf());

  storage.throws = true;

  expect(loadMarks()).toEqual(marksOf());
});

/** Storage is anyone's to write, a hand-edited site backup among them, so only keys are kept. */
test('a stored list keeps its keys and drops anything else', () => {
  storage.setItem(MARK_KEYS.xxl, JSON.stringify(['25', 25, null, { key: '25' }]));
  storage.setItem(MARK_KEYS.xxs, '{"not": "a list"}');

  expect(loadMarks()).toEqual(marksOf({ xxl: ['25'] }));
});

test('a press marks a slot in its own hunt, and a second takes the mark off', () => {
  expect(toggleMark('xxl', '25')).toEqual(marksOf({ xxl: ['25'] }));
  expect(loadMarks()).toEqual(marksOf({ xxl: ['25'] }));

  expect(toggleMark('xxl', '25')).toEqual(marksOf());
  expect(loadMarks()).toEqual(marksOf());
});

/** An import from Settings lands while the page is open, and the next press must add to it rather than undo it. */
test('a press builds on what storage holds now', () => {
  storage.setItem(MARK_KEYS.perfect, JSON.stringify(['133']));

  expect(toggleMark('perfect', '25')).toEqual(marksOf({ perfect: ['133', '25'] }));
});

test('a mark for what the export holds stays on, though the reader had made it first', () => {
  const inExport = { ...NO_MARKS, xxl: ['25', '1'] };

  toggleMark('xxl', '25');
  toggleMark('xxl', '133');
  changeMarks(inExport);

  expect(toggleMark('xxl', '25', inExport)).toBe('in-export');
  expect(toggleMark('xxl', '1', inExport)).toBe('in-export');
  expect(loadMarks()).toEqual(marksOf({ xxl: ['25', '133', '1'] }));
  expect(toggleMark('xxl', '133', inExport)).toEqual(marksOf({ xxl: ['25', '1'] }));

  // Another hunt's, for the same species, is its own.
  expect(toggleMark('xxs', '25', inExport)).toEqual(marksOf({ xxl: ['25', '1'], xxs: ['25'] }));
});

/** As one is once the export that made it is replaced or forgotten, which can have been another trainer's. */
test('a press takes off an export mark the export does not hold, with the one made by hand, and no other', () => {
  storage.setItem(MARK_KEYS.shiny, JSON.stringify(['7', '25', '25/RENAMED']));
  storage.setItem(EXPORT_MARK_KEYS.shiny, JSON.stringify(['1', '7', '25']));
  storage.setItem(EXPORT_MARK_KEYS.xxl, JSON.stringify(['7']));

  expect(toggleMark('shiny', '7', { ...NO_MARKS, shiny: ['1'] })).toEqual(
    marksOf({ shiny: ['25', '25/RENAMED', '1'], xxl: ['7'] }),
  );
  expect(loadExportMarks()).toEqual(marksOf({ shiny: ['1', '25'], xxl: ['7'] }));

  // Made again by hand, it is the reader's own.
  expect(toggleMark('shiny', '7')).toEqual(marksOf({ shiny: ['25', '25/RENAMED', '7', '1'], xxl: ['7'] }));
  expect(loadExportMarks()).toEqual(marksOf({ shiny: ['1', '25'], xxl: ['7'] }));

  storage.refusesWrites = true;
  expect(toggleMark('shiny', '1')).toBe('unsaved');
  expect(loadExportMarks()).toEqual(marksOf({ shiny: ['1', '25'], xxl: ['7'] }));
});

/** Written out as a file a reader has kept holds them, so that the next change to the marks goes on reading it. */
test('a site backup brings the marks of both kinds back, and the export’s come off as before', () => {
  const text = JSON.stringify({
    namespace: 'pogo-utils',
    version: 4,
    keys: { pokedex: { 'marks': { shiny: ['1'] }, 'export-marks': { shiny: ['25'], tiles: ['25/lucky'] } } },
    databases: {},
  });

  applyBackup(parseBackup(text).keys);
  expect(loadMarks()).toEqual(marksOf({ shiny: ['1', '25'], tiles: ['25/lucky'] }));
  expect(loadExportMarks()).toEqual(marksOf({ shiny: ['25'], tiles: ['25/lucky'] }));
  expect(toggleMark('shiny', '25')).toEqual(marksOf({ shiny: ['1'], tiles: ['25/lucky'] }));
});

/** A mark the filters would not see is worse than none, so a refused write changes nothing and says so. */
test('a refused write is said and leaves what was stored', () => {
  storage.setItem(MARK_KEYS.xxl, JSON.stringify(['25']));
  storage.refusesWrites = true;

  expect(toggleMark('xxl', '133')).toBe('unsaved');
  expect(loadMarks()).toEqual(marksOf({ xxl: ['25'] }));
});

/** A form renamed in `pokedex.ts` leaves a key nothing answers to, which must not be lost to the next press. */
test('a key no slot has marks nothing and outlives a press', () => {
  storage.setItem(MARK_KEYS.shiny, JSON.stringify(['25/RENAMED']));

  expect(names(entry('Pikachu'))).toEqual(['Pikachu']);
  expect(toggleMark('shiny', '1')).toEqual(marksOf({ shiny: ['25/RENAMED', '1'] }));
});

/**
 * Every form of a species carries its dex number, so a mark stored by number would mark the lot. Slowpoke is the pair
 * the wild does tell apart, and Unown the species with most to fold.
 */
test('a mark on one form leaves the others missing', () => {
  toggleMark('shiny', '79/Galarian');

  expect(names(entry('Slowpoke'))).toEqual(['Slowpoke']);

  const letters = entry('Unown').slots.shiny;

  expect(letters.length).toBeGreaterThan(20);
  expect(new Set(letters.map(({ key }) => key)).size).toBe(letters.length);

  toggleMark('shiny', '201/A');

  expect(names(entry('Unown'))).toEqual(letters.filter(({ key }) => key !== '201/A').map(({ name }) => name));
});

/** PGSharp and Live PokeMap are asked for a number, so the first form marked must not stop them watching the next. */
test('a species is watched until every form of it that spawns is marked', () => {
  const [first, ...rest] = entry('Shellos').slots.shiny.map(({ key }) => key);

  expect(rest.length).toBeGreaterThan(0);
  expect(watchedFor('shiny', marksOf({ shiny: [first as string] }))).toContain(422);
  expect(watchedFor('shiny', marksOf({ shiny: [first as string, ...rest] }))).not.toContain(422);

  // Galarian Weezing never spawns, so once the ordinary one is marked there is nothing for a scanner to turn up, though
  // the page goes on showing the other as missing.
  const weezing = marksOf({ shiny: ['110'] });

  expect(names(entry('Weezing'), weezing)).toEqual(['Galarian Weezing']);
  expect(watchedFor('shiny', weezing)).not.toContain(110);

  // Nor do Furfrou's trims or Aegislash's Blade Forme, which are made of the one caught.
  const caught = marksOf({ shiny: ['676/NATURAL_FORM', '681/SHIELD_FORME'] });

  expect(names(entry('Aegislash'), caught)).toEqual(['Aegislash (Blade Forme)']);
  expect(watchedFor('shiny', caught)).not.toContain(676);
  expect(watchedFor('shiny', caught)).not.toContain(681);
});

test('with nothing marked every species that spawns is watched, and with everything marked none is', () => {
  const spawning = ENTRIES.filter(({ spawns }) => spawns).map(({ dex }) => dex);

  expect(spawning.length).toBeGreaterThan(0);
  expect(watchedFor('xxl', marksOf())).toEqual(spawning);
  expect(watchedFor('xxl', allMarked('xxl'))).toEqual([]);
});

test('of the species the game leaves out of a hunt only Meltan, which spawns, is missing there', () => {
  const leftOut = ENTRIES.filter((one) => isLeftOut(one, 'xxl') && one.slots.xxl.length > 0);
  const missing = (marks = marksOf()) => leftOut.filter((one) => missingOf(one, 'xxl', marks).length > 0);

  expect(leftOut.map(({ name }) => name)).toEqual(expect.arrayContaining(['Mew', 'Melmetal', 'Eternatus']));
  expect(missing().map(({ name }) => name)).toEqual(['Meltan']);
  expect(missing(marksOf({ xxl: ['808'] }))).toEqual([]);
});
