/**
 * What PGSharp's export marks on the Pokédex, read the way the site reads it: a Pokémon as the export writes it,
 * through the converter and the game master, to the marks in storage. Most of it is which form a shiny is taken for,
 * and when the export leaves that open.
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { heldIn, markHeld, unmarkExport } from './held.js';
import { EXPORT_MARK_KEYS, loadExportMarks, loadMarks, MARK_KEYS } from './marks.js';
import { MARKS_TRAINER, marksTrainer } from './marks-trainer.js';
import { SNAPSHOT } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { marksOf } from '../testing/marks.js';
import { installFakeStorage, type FakeStorage } from '../testing/storage.js';
import { rowsOf, type Display, type Mon, type Row } from '../inventory/snapshot.mts';

const PIKACHU = SNAPSHOT.pokemons.find(({ pokemonId }) => pokemonId === 25);

/** An ordinary Pokémon of an ordinary size and IVs, but for what is given, as the export's row of it. */
function rows(...held: readonly (Partial<Mon> & { display?: Partial<Display> })[]) {
  const pokemons = held.map(({ display, ...mon }) => {
    if (!PIKACHU?.pokemonDisplay) {
      throw new Error('the fixture has no Pikachu');
    }

    return { ...PIKACHU, ...mon, pokemonDisplay: { ...PIKACHU.pokemonDisplay, shiny: false, ...display } };
  });

  return rowsOf({ ...SNAPSHOT, pokemons }, DATA);
}

/** The shiny a Pokémon `pokemonId` the export names `formName` marks, as a list of one or none. */
const shinyOf = (pokemonId: number, formName: string, display: Partial<Display> = {}) =>
  heldIn(rows({ pokemonId, display: { formName, shiny: true, ...display } })).shiny;

const NONE = { shiny: [], xxl: [], xxs: [], perfect: [], tiles: [] };
const PERFECT = { individualAttack: 15, individualDefense: 15, individualStamina: 15 };

/** Heights in Pikachu's XXL and XXS bands, whose ordinary height is 0.4 m. */
const XXL = { heightM: 0.65, size: 5 };
const XXS = { heightM: 0.2, size: 1 };

let storage: FakeStorage;
let saved: string[];

beforeEach(() => {
  storage = installFakeStorage();
  saved = [];

  vi.stubGlobal(
    'StorageEvent',
    class extends Event {
      readonly key: string | null;

      constructor(type: string, { key = null }: StorageEventInit = {}) {
        super(type);
        this.key = key;
      }
    },
  );
  vi.stubGlobal('dispatchEvent', ({ key }: StorageEvent) => saved.push(String(key)));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('a shiny, an XXL, an XXS and a 100% each mark their own hunt, and an ordinary Pokémon marks none', () => {
  expect(heldIn(rows({}))).toEqual(NONE);
  expect(heldIn(rows({ display: { shiny: true } }))).toEqual({ ...NONE, shiny: ['25'] });
  expect(heldIn(rows(XXL))).toEqual({ ...NONE, xxl: ['25'] });
  expect(heldIn(rows(XXS))).toEqual({ ...NONE, xxs: ['25'] });
  expect(heldIn(rows(PERFECT))).toEqual({ ...NONE, perfect: ['25'] });
  expect(heldIn(rows({ ...PERFECT, individualStamina: 14 }))).toEqual(NONE);
});

test('a regional variant marks its own shiny, and the species’ 100%', () => {
  const held = heldIn(rows({ pokemonId: 105, ...PERFECT, display: { formName: 'MarowakAlola', shiny: true } }));

  expect(held).toMatchObject({ shiny: ['105/Alolan'], perfect: ['105'] });
  expect(shinyOf(105, 'MarowakNormal')).toEqual(['105']);
});

test('a form the export names marks that form', () => {
  expect(shinyOf(201, 'UnownR')).toEqual(['201/R']);
  expect(shinyOf(386, 'DeoxysNormal')).toEqual(['386/NORMAL']);
  expect(shinyOf(327, 'Spinda00')).toEqual(['327/PATTERN_1']);
});

/** The game's own entry draws a costume with no categories of its own, so its shiny is that of the form under it. */
test('a shiny in a costume marks the form under it', () => {
  expect(shinyOf(25, 'PikachuGofest2026CapRed')).toEqual(['25']);
});

/** The converter fills the form in with the plainest, `A` and Red Striped, which would be a mark on a guess. */
test('a form the export leaves unset marks no shiny where it could be one of several', () => {
  expect(rows({ pokemonId: 201, display: { formName: 'Unset' } })[0]?.form).toBe('A');
  expect(shinyOf(201, 'Unset')).toEqual([]);
  expect(shinyOf(550, 'BasculinUnset')).toEqual([]);

  // Pikachu has no other form for it to be, and Meloetta no other whose shiny is in the game.
  expect(shinyOf(25, 'Unset')).toEqual(['25']);
  expect(shinyOf(648, 'MeloettaUnset')).toEqual(['648/ARIA_FORME']);
});

test('a costume marks the shiny of the form it is named for, or of the only one in the game', () => {
  expect(shinyOf(854, 'SinisteaAHalloween202601')).toEqual(['854/ANTIQUE_FORM']);
  expect(shinyOf(855, 'PolteageistPHalloween202601')).toEqual(['855/PHONY_FORM']);
  expect(shinyOf(999, 'GimmighoulCoinA1')).toEqual(['999/ROAMING_FORM']);
});

test('a form that is worked out from a costume with neither to go by, or is not in the game master, marks none', () => {
  const [sinistea] = rows({ pokemonId: 854, display: { formName: 'SinisteaAHalloween202601', shiny: true } }) as [Row];

  expect(heldIn([{ ...sinistea, costume: ['Halloween 2027'] }]).shiny).toEqual([]);
  expect(shinyOf(25, 'PikachuNotAForm')).toEqual([]);
  expect(shinyOf(999, 'GimmighoulNotAForm')).toEqual([]);
});

test('a Pokémon whose form is unclear still marks its species’ size and 100%', () => {
  expect(heldIn(rows({ pokemonId: 201, ...PERFECT, display: { formName: 'Unset', shiny: true } }))).toMatchObject({
    shiny: [],
    perfect: ['201'],
  });
});

/** The game master has the one Hippopotas, so only the gender says which of the dex's two it is. */
test('a species told apart by gender marks the one held, and neither where the gender is unknown', () => {
  expect(shinyOf(449, 'HippopotasNormal', { gender: 1 })).toEqual(['449/MALE']);
  expect(shinyOf(449, 'HippopotasNormal', { gender: 2 })).toEqual(['449/FEMALE']);
  expect(shinyOf(449, 'HippopotasNormal', { gender: 0 })).toEqual([]);
  expect(shinyOf(678, 'MeowsticFemale', { gender: 2 })).toEqual(['678/FEMALE']);
});

test('a Lucky, Shadow, purified, Gigantamax or Mega Evolved one marks that tile of its species', () => {
  const [ordinary] = rows({}) as unknown as [Row];

  expect(heldIn(rows({ isLucky: true }, { isLucky: true })).tiles).toEqual(['25/lucky']);
  expect(heldIn(rows({ pokemonId: 6, megaEvolvedForms: [2, 3] })).tiles).toEqual(['6/mega-2', '6/mega-3']);
  expect(heldIn([{ ...ordinary, max: 'gigantamax' }]).tiles).toEqual(['25/gigantamax']);
  expect(heldIn([{ ...ordinary, max: 'dynamax' }]).tiles).toEqual([]);

  // A purified one was a Shadow first.
  expect(heldIn([{ ...ordinary, shadow: true }]).tiles).toEqual(['25/shadow']);
  expect(heldIn([{ ...ordinary, purified: true }]).tiles).toEqual(['25/shadow', '25/purified']);
});

test('a species the game master or the dex does not know marks nothing', () => {
  expect(heldIn(rows({ pokemonId: 9999, ...PERFECT, display: { shiny: true } }))).toEqual(NONE);
});

test('what is held is added to the marks, taking none off, and an open page is told of each hunt changed', () => {
  storage.setItem(MARK_KEYS.shiny, JSON.stringify(['1']));
  storage.setItem(EXPORT_MARK_KEYS.shiny, JSON.stringify(['25']));
  storage.setItem(MARK_KEYS.xxl, JSON.stringify(['1']));

  expect(markHeld(rows({ display: { shiny: true } }, XXL, PERFECT))).toBe(true);
  expect(loadMarks()).toEqual(marksOf({ shiny: ['1', '25'], xxl: ['1', '25'], perfect: ['25'] }));
  expect(saved).toEqual([EXPORT_MARK_KEYS.xxl, EXPORT_MARK_KEYS.perfect]);
});

test('what is held and marked by hand already becomes the export’s, and stays so once it is not held', () => {
  storage.setItem(MARK_KEYS.shiny, JSON.stringify(['1', '25']));

  expect(markHeld(rows({ display: { shiny: true } }))).toBe(true);
  expect(loadExportMarks()).toEqual(marksOf({ shiny: ['25'] }));
  expect(saved).toEqual([EXPORT_MARK_KEYS.shiny]);

  markHeld(rows());
  expect(loadExportMarks()).toEqual(marksOf({ shiny: ['25'] }));
  expect(loadMarks()).toEqual(marksOf({ shiny: ['1', '25'] }));
});

test('an export with nothing new to mark writes nothing', () => {
  storage.setItem(EXPORT_MARK_KEYS.shiny, JSON.stringify(['25']));
  storage.refusesWrites = true;

  const refused = vi.spyOn(console, 'error').mockImplementation(() => {});

  expect(markHeld(rows({ display: { shiny: true } }))).toBe(true);
  expect(refused).not.toHaveBeenCalled();
  expect(saved).toEqual([]);
});

test('whose the marks are is kept with them, a new name told to an open page with nothing new to mark', () => {
  const held = rows({ display: { shiny: true } });

  markHeld(held, { name: 'Ash' });
  expect(marksTrainer()).toBe('Ash');
  expect(saved).toEqual([EXPORT_MARK_KEYS.shiny, MARKS_TRAINER]);

  saved = [];
  markHeld(held, { name: 'Ash' });
  expect(saved).toEqual([]);

  // As they change their name in the game.
  markHeld(held, { name: 'Ash2' });
  expect(marksTrainer()).toBe('Ash2');
  expect(saved).toEqual([MARKS_TRAINER]);

  // An export that names nobody.
  markHeld(rows(XXL));
  expect(marksTrainer()).toBe('Ash2');
});

test('every export mark is taken off at once, of a Pokémon transferred since too, and no other', () => {
  storage.setItem(MARK_KEYS.shiny, JSON.stringify(['1', '25']));
  storage.setItem(MARK_KEYS.perfect, JSON.stringify(['150']));
  storage.setItem(MARK_KEYS.tiles, JSON.stringify(['1/lucky', '25/lucky']));

  markHeld(rows(XXL), { name: 'Ash' });
  markHeld(rows({ display: { shiny: true } }, { isLucky: true }), { name: 'Ash' });
  saved = [];

  expect(unmarkExport()).toBe(true);
  expect(loadMarks()).toEqual(marksOf({ shiny: ['1'], perfect: ['150'], tiles: ['1/lucky'] }));
  expect(marksTrainer()).toBeNull();
  expect(saved).toEqual([EXPORT_MARK_KEYS.shiny, EXPORT_MARK_KEYS.xxl, EXPORT_MARK_KEYS.tiles, MARKS_TRAINER]);
});

test('marks the browser will not take off again are said to be there still, and whose they are', () => {
  markHeld(rows({ display: { shiny: true } }), { name: 'Ash' });

  storage.refusesWrites = true;
  saved = [];

  expect(unmarkExport()).toBe(false);
  expect(loadMarks()).toEqual(marksOf({ shiny: ['25'] }));
  expect(marksTrainer()).toBe('Ash');
  expect(saved).toEqual([]);
});

test('marks the browser will not save are left as they were, and only the console told', () => {
  storage.setItem(MARK_KEYS.shiny, JSON.stringify(['1']));
  storage.refusesWrites = true;

  const refused = vi.spyOn(console, 'error').mockImplementation(() => {});

  expect(markHeld(rows({ display: { shiny: true } }))).toBe(false);
  expect(refused).toHaveBeenCalledOnce();
  expect(loadMarks()).toEqual(marksOf({ shiny: ['1'] }));
  expect(saved).toEqual([]);
});
