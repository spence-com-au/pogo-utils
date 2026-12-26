/**
 * What PGSharp's export marks on the Pokédex, read the way the site reads it: a Pokémon as the export writes it,
 * through the converter and the game master, to the marks in storage. Most of it is which form a shiny is taken for,
 * and when the export leaves that open.
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { heldIn, markHeld } from './held.js';
import { loadMarks, MARK_KEYS } from './marks.js';
import { SNAPSHOT } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { marksOf } from '../testing/marks.js';
import { installFakeStorage, type FakeStorage } from '../testing/storage.js';
import { rowsOf, type Display, type Mon } from '../tools/inventory/snapshot.mts';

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

const NONE = { shiny: [], xxl: [], xxs: [], perfect: [] };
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
test('a form the export leaves unset marks no shiny where the species is its forms', () => {
  expect(rows({ pokemonId: 201, display: { formName: 'Unset' } })[0]?.form).toBe('A');
  expect(shinyOf(201, 'Unset')).toEqual([]);
  expect(shinyOf(550, 'BasculinUnset')).toEqual([]);

  // Pikachu has no other form for it to be.
  expect(shinyOf(25, 'Unset')).toEqual(['25']);
});

test('a form that is worked out from a costume, or is not in the game master, marks no shiny', () => {
  expect(shinyOf(854, 'SinisteaAHalloween202601')).toEqual([]);
  expect(shinyOf(999, 'GimmighoulCoinA1')).toEqual([]);
  expect(shinyOf(25, 'PikachuNotAForm')).toEqual([]);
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

test('a species the game master or the dex does not know marks nothing', () => {
  expect(heldIn(rows({ pokemonId: 9999, ...PERFECT, display: { shiny: true } }))).toEqual(NONE);
});

test('what is held is added to the marks, taking none off, and an open page is told of each hunt changed', () => {
  storage.setItem(MARK_KEYS.shiny, JSON.stringify(['1', '25']));
  storage.setItem(MARK_KEYS.xxl, JSON.stringify(['1']));

  markHeld(rows({ display: { shiny: true } }, XXL, PERFECT));

  expect(loadMarks()).toEqual(marksOf({ shiny: ['1', '25'], xxl: ['1', '25'], perfect: ['25'] }));
  expect(saved).toEqual([MARK_KEYS.xxl, MARK_KEYS.perfect]);
});

test('an export with nothing new to mark writes nothing', () => {
  storage.setItem(MARK_KEYS.shiny, JSON.stringify(['25']));
  storage.refusesWrites = true;

  const refused = vi.spyOn(console, 'error').mockImplementation(() => {});

  markHeld(rows({ display: { shiny: true } }));

  expect(refused).not.toHaveBeenCalled();
  expect(saved).toEqual([]);
});

/** An export that was not the reader's own is forgotten with its marks, and theirs stay. */
test('what is held can be taken off the marks again, and nothing else, and an open page is told', () => {
  storage.setItem(MARK_KEYS.shiny, JSON.stringify(['1']));
  storage.setItem(MARK_KEYS.perfect, JSON.stringify(['150']));

  const unmark = markHeld(rows({ display: { shiny: true } }, XXL, PERFECT));

  // Marked by hand since.
  storage.setItem(MARK_KEYS.xxs, JSON.stringify(['7']));
  saved = [];

  expect(unmark?.()).toBe(true);
  expect(loadMarks()).toEqual(marksOf({ shiny: ['1'], xxs: ['7'], perfect: ['150'] }));
  expect(saved).toEqual([MARK_KEYS.shiny, MARK_KEYS.xxl, MARK_KEYS.perfect]);
});

test('what an earlier read marked can be taken off again, though this one adds nothing', () => {
  storage.setItem(MARK_KEYS.shiny, JSON.stringify(['1', '25']));

  expect(markHeld(rows({ display: { shiny: true } }))?.()).toBe(true);
  expect(loadMarks()).toEqual(marksOf({ shiny: ['1'] }));
});

test('there is nothing to take off where nothing held marks anything, or the browser saved no mark', () => {
  storage.setItem(MARK_KEYS.shiny, JSON.stringify(['1']));

  expect(markHeld(rows({}))).toBeNull();

  storage.refusesWrites = true;
  vi.spyOn(console, 'error').mockImplementation(() => {});

  expect(markHeld(rows({ display: { shiny: true } }))).toBeNull();
});

test('marks the browser will not take off again are said to be there still', () => {
  const unmark = markHeld(rows({ display: { shiny: true } }));

  storage.refusesWrites = true;
  saved = [];

  expect(unmark?.()).toBe(false);
  expect(loadMarks()).toEqual(marksOf({ shiny: ['25'] }));
  expect(saved).toEqual([]);
});

test('marks the browser will not save are left as they were, and only the console told', () => {
  storage.setItem(MARK_KEYS.shiny, JSON.stringify(['1']));
  storage.refusesWrites = true;

  const refused = vi.spyOn(console, 'error').mockImplementation(() => {});

  markHeld(rows({ display: { shiny: true } }));

  expect(refused).toHaveBeenCalledOnce();
  expect(loadMarks()).toEqual(marksOf({ shiny: ['1'] }));
  expect(saved).toEqual([]);
});
