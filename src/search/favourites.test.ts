/**
 * The saved favourites and what is hidden as storage holds them: what a load trusts, what a save replaces, the refusal
 * a reader has to be told about, and the order the panel draws them in beside the presets. The fragment itself is
 * `query.test.js`'s, so the round trip here is only the one that proves a favourite is that fragment and nothing of its
 * own.
 */

import { beforeEach, expect, test } from 'vitest';

import { installFakeStorage, type FakeStorage } from '../testing/storage.js';
import {
  COLLAPSED_KEY,
  FAVOURITES_KEY,
  HIDDEN_KEY,
  loadCollapsed,
  loadFavourites,
  loadHidden,
  shelved,
  storeCollapsed,
  storeFavourites,
  storeHidden,
  toggled,
  withFavourite,
  withoutFavourite,
  withToggledFavourite,
  type Favourite,
} from './favourites.js';
import { compose, emptyState, fromFragment, presetTree, toFragment } from './query.js';
import { PRESETS, type Preset } from './terms.js';

let storage: FakeStorage;

beforeEach(() => {
  storage = installFakeStorage();
});

const shiny = { label: 'Shinies', fragment: 'q=A1_Tshiny' };
const lucky = { label: 'Luckies', fragment: 'q=A1_Tlucky' };

test('nothing saved, and storage that will not answer, both read as no favourites', () => {
  expect(loadFavourites()).toEqual([]);

  storage.throws = true;

  expect(loadFavourites()).toEqual([]);
});

test('a save is what the next load reads, under the namespace a backup sweeps', () => {
  expect(storeFavourites([shiny, lucky])).toBe(true);
  expect(loadFavourites()).toEqual([shiny, lucky]);
  expect(FAVOURITES_KEY.startsWith('pogo-utils:')).toBe(true);
});

test('a description is kept with its favourite, and one saved without a description loads without one', () => {
  const described = { ...lucky, description: 'For trades' };

  storeFavourites([shiny, described]);

  expect(loadFavourites()).toEqual([shiny, described]);

  storeFavourites([{ ...shiny, description: undefined }]);

  expect(storage.getItem(FAVOURITES_KEY)).toBe(JSON.stringify([shiny]));
});

test('a refused write says so rather than passing for a save', () => {
  storage.refusesWrites = true;

  expect(storeFavourites([shiny])).toBe(false);
  expect(loadFavourites()).toEqual([]);
});

test('whatever storage holds that is not a favourite is dropped', () => {
  storage.setItem(
    FAVOURITES_KEY,
    JSON.stringify([
      shiny,
      null,
      'q=A0',
      { label: 'no fragment' },
      { fragment: 'q=A0' },
      { label: 'not text', fragment: 'q=A0', description: 7 },
    ]),
  );

  expect(loadFavourites()).toEqual([shiny]);

  storage.setItem(FAVOURITES_KEY, '{"label":"not a list"}');

  expect(loadFavourites()).toEqual([]);

  storage.setItem(FAVOURITES_KEY, 'not json');

  expect(loadFavourites()).toEqual([]);
});

test('saving under a name already taken replaces that favourite where it stands', () => {
  const brighter = { label: 'Shinies', fragment: 'q=A2_Tshiny_Tlucky' };

  expect(withFavourite([shiny, lucky], brighter)).toEqual([brighter, lucky]);
  expect(withFavourite([lucky], shiny)).toEqual([lucky, shiny]);
});

test('removing a favourite leaves the rest in order', () => {
  expect(withoutFavourite([shiny, lucky], 'Shinies')).toEqual([lucky]);
  expect(withoutFavourite([shiny, lucky], 'Nothing by that name')).toEqual([shiny, lucky]);
});

test('a favourite hidden is shown again by the same press, and stored as it was before', () => {
  const hidden = withToggledFavourite([shiny, lucky], 'Luckies');

  expect(hidden).toEqual([shiny, { ...lucky, hidden: true }]);
  expect(storeFavourites(hidden)).toBe(true);
  expect(loadFavourites()).toEqual(hidden);

  expect(withToggledFavourite(hidden, 'Luckies')).toEqual([shiny, lucky]);
  expect(withToggledFavourite(hidden, 'Nothing by that name')).toEqual(hidden);
});

test('a hidden favourite goes with its flag when removed, and shows when saved over', () => {
  const hidden = withToggledFavourite([shiny, lucky], 'Shinies');

  expect(withoutFavourite(hidden, 'Shinies')).toEqual([lucky]);
  expect(withFavourite(hidden, shiny)).toEqual([shiny, lucky]);
});

test('a favourite whose hidden flag is not a boolean is dropped', () => {
  const kept = [
    { ...shiny, hidden: true },
    { ...lucky, hidden: false },
  ];

  storage.setItem(FAVOURITES_KEY, JSON.stringify([...kept, { ...lucky, hidden: 'yes' }, { ...lucky, hidden: 1 }]));

  expect(loadFavourites()).toEqual(kept);
  expect(withToggledFavourite(kept, 'Luckies')).toEqual([kept[0], { ...lucky, hidden: true }]);
});

test('hidden presets are kept by id beside the favourites, and a refusal says so', () => {
  expect(loadHidden()).toEqual([]);
  expect(storeHidden(['nundo', 'apex'])).toBe(true);
  expect(loadHidden()).toEqual(['nundo', 'apex']);
  expect(loadFavourites()).toEqual([]);
  expect(HIDDEN_KEY.startsWith('pogo-utils:')).toBe(true);

  storage.setItem(HIDDEN_KEY, JSON.stringify(['nundo', 7, null, { id: 'apex' }]));

  expect(loadHidden()).toEqual(['nundo']);

  storage.refusesWrites = true;

  expect(storeHidden([])).toBe(false);
  expect(loadHidden()).toEqual(['nundo']);
});

test('a preset hidden under an id since renamed stays hidden under the one it became', () => {
  storage.setItem(HIDDEN_KEY, JSON.stringify(['legacymovesets', 'nundo']));

  expect(loadHidden()).toEqual(['legacymoves', 'nundo']);
  expect(PRESETS.map(({ id }) => id)).toContain('legacymoves');
  expect(toggled(loadHidden(), 'legacymoves')).toEqual(['nundo']);
});

test('a preset hidden is shown again by the same press', () => {
  expect(toggled([], 'nundo')).toEqual(['nundo']);
  expect(toggled(['apex', 'nundo'], 'nundo')).toEqual(['apex']);
  expect(toggled(toggled(['apex'], 'nundo'), 'nundo')).toEqual(['apex']);
});

test('folded panels are kept by id beside the favourites, and a refusal says so', () => {
  // A first visit has nothing stored at all, which `null` tells from a stored empty list (= reader opened everything).
  expect(loadCollapsed()).toBeNull();
  expect(storeCollapsed([])).toBe(true);
  expect(loadCollapsed()).toEqual([]);

  expect(storeCollapsed(['results', 'favourites'])).toBe(true);
  expect(loadCollapsed()).toEqual(['results', 'favourites']);
  expect(COLLAPSED_KEY.startsWith('pogo-utils:')).toBe(true);

  storage.setItem(COLLAPSED_KEY, JSON.stringify(['results', 7, null, { id: 'favourites' }]));

  expect(loadCollapsed()).toEqual(['results']);

  storage.refusesWrites = true;

  expect(storeCollapsed([])).toBe(false);
  expect(loadCollapsed()).toEqual(['results']);
});

test('a storage that cannot be read reads as a first visit', () => {
  storage.throws = true;

  expect(loadCollapsed()).toBeNull();
});

test('corrupt storage reads as a first visit rather than as the reader opening everything', () => {
  storage.setItem(COLLAPSED_KEY, 'not json');

  expect(loadCollapsed()).toBeNull();

  storage.setItem(COLLAPSED_KEY, JSON.stringify({ query: true }));

  expect(loadCollapsed()).toBeNull();
});

test('presets and saved favourites are one list by name, whatever the case of the names', () => {
  const preset = (label: string): Preset => ({ id: label, label, note: '', exclude: [] });
  const saved = (label: string): Favourite => ({ label, fragment: '' });
  const labels = (presets: readonly Preset[], favourites: readonly Favourite[]) =>
    shelved(presets, favourites).map(({ label }) => label);

  expect(labels([preset('Nundo'), preset('Apex')], [saved('my shinies'), saved('Zygarde cells')])).toEqual([
    'Apex',
    'my shinies',
    'Nundo',
    'Zygarde cells',
  ]);

  // A favourite saved under a preset's name sits after that preset rather than taking its place.
  expect(shelved([preset('Apex')], [saved('Apex')]).map((one) => 'preset' in one)).toEqual([true, false]);
});

test('a favourite saved from an arrangement composes the string that arrangement did', () => {
  for (const preset of PRESETS) {
    const tree = presetTree(preset);
    const fragment = toFragment({ ...emptyState(), tree });

    storeFavourites([{ label: preset.label, fragment }]);

    const [loaded] = loadFavourites();

    expect(compose({ tree: fromFragment(loaded?.fragment ?? '').tree, optimise: false }).query).toBe(
      compose({ tree, optimise: false }).query,
    );
  }
});
