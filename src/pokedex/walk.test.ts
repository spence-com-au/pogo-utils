/**
 * A Pokédex walk's file against the marks already there: what each of the two choices then changes, what the walk says
 * nothing about and so leaves alone, and the files turned away before any of it is stored.
 */

import { beforeEach, expect, test } from 'vitest';

import { ENTRIES } from './entries.js';
import { changeMarks, loadMarks, MARK_KEYS } from './marks.js';
import { changesFrom, readWalk } from './walk.js';
import { DATA } from '../testing/game-master.mts';
import { marksOf } from '../testing/marks.js';
import { installFakeStorage, type FakeStorage } from '../testing/storage.js';

let storage: FakeStorage;

beforeEach(() => {
  storage = installFakeStorage();
});

const NONE = { shiny: [], xxl: [], xxs: [], perfect: [] };

/** Meowth as README.md shows the walk writing it, cut to what a line is read for. */
const MEOWTH = {
  dex: 52,
  forms: [
    { form: null, caught: true, shiny: true, perfect: false, lucky: true, xxl: false, xxs: true },
    { form: 'Alola', caught: true, shiny: false },
    { form: 'Galarian', caught: true, shiny: false },
  ],
};

const BULBASAUR = {
  dex: 1,
  forms: [{ form: null, caught: true, shiny: false, perfect: true, xxl: false, xxs: false }],
};

const fileOf = (...lines: readonly object[]) => lines.map((line) => `${JSON.stringify(line)}\n`).join('');

/** Marks what is given and nothing else, as if by hand. */
function mark(keys: Parameters<typeof marksOf>[0]) {
  for (const [hunt, marked] of Object.entries(marksOf(keys))) {
    storage.setItem(MARK_KEYS[hunt as keyof typeof MARK_KEYS], JSON.stringify([...marked]));
  }
}

test('what the walk writes is read as each form’s shiny and each species’ sizes and 100%', () => {
  const { adds, removes, unplaced } = changesFrom(readWalk(fileOf(BULBASAUR, MEOWTH)), marksOf());

  expect(adds).toEqual({ ...NONE, shiny: ['52'], xxs: ['52'], perfect: ['1'] });
  expect(removes).toEqual(NONE);
  expect(unplaced).toEqual([]);
});

/** A `--from`/`--to` walk's file holds a few species, and the marks on the rest are the reader's. */
test('Match the game changes only the species in the file, adding and removing', () => {
  mark({ shiny: ['1', '52/Alolan', '133'], xxl: ['52', '133'], perfect: ['25'] });

  const { adds, removes } = changesFrom(readWalk(fileOf(MEOWTH)), loadMarks());

  expect(adds).toEqual({ ...NONE, shiny: ['52'], xxs: ['52'] });
  expect(removes).toEqual({ ...NONE, shiny: ['52/Alolan'], xxl: ['52'] });
  expect(loadMarks()).toEqual(marksOf({ shiny: ['1', '52/Alolan', '133'], xxl: ['52', '133'], perfect: ['25'] }));

  const written = changeMarks(adds, removes);

  expect(written).toEqual(marksOf({ shiny: ['1', '133', '52'], xxl: ['133'], xxs: ['52'], perfect: ['25'] }));
  expect(loadMarks()).toEqual(written);

  // And the file then has nothing left to change.
  expect(changesFrom(readWalk(fileOf(MEOWTH)), loadMarks())).toEqual({ adds: NONE, removes: NONE, unplaced: [] });
});

test('Only add removes nothing', () => {
  mark({ shiny: ['52/Alolan'], xxl: ['52'] });
  changeMarks(changesFrom(readWalk(fileOf(MEOWTH)), loadMarks()).adds);

  expect(loadMarks()).toEqual(marksOf({ shiny: ['52/Alolan', '52'], xxl: ['52'], xxs: ['52'] }));
});

/** A mark for a form `pokedex.ts` has since renamed is kept for the rename to be undone, whatever is imported. */
test('a key no slot has outlives an import', () => {
  mark({ shiny: ['52/RENAMED'] });

  const { adds, removes } = changesFrom(readWalk(fileOf(MEOWTH)), loadMarks());

  expect(changeMarks(adds, removes)?.shiny).toEqual(new Set(['52/RENAMED', '52']));
});

test('a refused write leaves every hunt as it was', () => {
  mark({ xxl: ['52'] });
  storage.refusesWrites = true;

  const { adds, removes } = changesFrom(readWalk(fileOf(MEOWTH)), loadMarks());

  expect(changeMarks(adds, removes)).toBeNull();
  expect(loadMarks()).toEqual(marksOf({ xxl: ['52'] }));
});

test('a form the walk could not name changes no shiny mark and is counted', () => {
  const walk = readWalk(
    fileOf({
      dex: 52,
      forms: [
        { form: { unidentified: 1 }, shiny: true },
        { form: { unidentified: 2 }, shiny: false },
      ],
    }),
  );

  expect(changesFrom(walk, marksOf({ shiny: ['52/Alolan'] }))).toEqual({
    adds: NONE,
    removes: NONE,
    unplaced: ['Meowth', 'Meowth'],
  });
});

test('a form named as what every object inherits is one that could not be matched', () => {
  const forms = ['constructor', 'toString', '__proto__'].map((form) => ({ form, shiny: true }));

  // Unown, whose `Exclamation Point` the Pokédex files under another word.
  expect(changesFrom(readWalk(fileOf({ dex: 201, forms })), marksOf())).toEqual({
    adds: NONE,
    removes: NONE,
    unplaced: ['Unown', 'Unown', 'Unown'],
  });
});

/** The dex has a male and a female Hippopotas where the game master has one form, so its shiny could be either's. */
test('a form that could be several changes no shiny mark, and its sizes and 100% are still the species’', () => {
  const walk = readWalk(fileOf({ dex: 449, forms: [{ form: null, shiny: true, xxl: true }] }));

  expect(changesFrom(walk, marksOf())).toEqual({
    adds: { ...NONE, xxl: ['449'] },
    removes: NONE,
    unplaced: ['Hippopotas'],
  });
});

/** The dex has the one Scatterbug, where the game master has one for each of Vivillon's patterns. */
test('any form of a species the dex keeps whole is that species', () => {
  const forms = [
    { form: 'Archipelago', shiny: false },
    { form: 'Continental', shiny: true },
  ];

  expect(changesFrom(readWalk(fileOf({ dex: 664, forms })), marksOf()).adds.shiny).toEqual(['664']);
});

test('the later of two lines for a species is the one read', () => {
  const later = { dex: 52, forms: [{ form: null, xxl: true }] };

  expect(changesFrom(readWalk(fileOf(MEOWTH, later)), marksOf()).adds).toEqual({ ...NONE, xxl: ['52'] });
});

test('a line that is not a species is refused by its number', () => {
  const line = (text: string) => () => readWalk(`${fileOf(MEOWTH)}\n${text}`);

  for (const bad of [
    '{"dex": 53, "forms": [',
    '[]',
    'null',
    '{"dex": 53}',
    '{"dex": 53, "forms": []}',
    '{"dex": 99999, "forms": [{"form": null}]}',
    '{"dex": 53, "forms": [{"caught": true}]}',
    '{"dex": 53, "forms": [{"form": {}}]}',
    '{"dex": 53, "forms": [{"form": null, "shiny": "yes"}]}',
  ]) {
    expect(line(bad), bad).toThrow('Line 3 does not read as a species.');
  }

  expect(() => readWalk('\n')).toThrow('That file has no species in it.');
});

/**
 * Every form the walk can name of a species with a shiny to mark, put through as a caught shiny, so a form the game
 * master gains that the dex spells otherwise fails here rather than going unmatched. The seven left have a male and a
 * female in the dex, of which the game master names the female at most (#1152).
 */
test('every form with a shiny to mark is placed but the ordinary one of a species the dex splits by gender', () => {
  const walk = ENTRIES.map(({ dex }) => ({
    dex,
    forms: DATA.forms.filter((form) => form.dex === dex && !form.costume).map(({ form }) => ({ form, shiny: true })),
  })).filter(({ forms }) => forms.length > 0);

  expect(changesFrom(walk, marksOf()).unplaced).toEqual([
    'Hippopotas',
    'Hippowdon',
    'Frillish',
    'Jellicent',
    'Pyroar',
    'Meowstic',
    'Oinkologne',
  ]);
});
