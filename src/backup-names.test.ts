/**
 * What an import says it brought back, for a backup of what the pages themselves save: each thing of the reader's by
 * its name, and none of what the site notes for itself.
 */

import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, expect, test, vi } from 'vitest';

import { restoreBackup, writeBackup } from './backup.js';
import { KEYS } from './event-prefs.js';
import { replaceDatabase } from './indexed-db.js';
import { loadFolded, storeFolded } from './organise/saved.js';
import { saveFilter } from './pgsharp/own-filters.js';
import { changeMarks, toggleMark } from './pokedex/marks.js';
import { storeOwnFilters } from './search/filters.js';
import { storeChoice } from './stored-choice.js';
import { installFakeStorage } from './testing/storage.js';

/** Empties the browser, as a new one is. */
function newBrowser() {
  installFakeStorage();
  vi.stubGlobal('indexedDB', new IDBFactory());
}

beforeEach(newBrowser);

/** What the backup of what is stored now brings back in another browser, and what is stored there then. */
async function elsewhere() {
  const text = await writeBackup();

  newBrowser();

  return { names: await restoreBackup(text, () => {}), stored: localStorage.length };
}

/** What the site keeps on a first visit: the events and releases there are. */
function visit() {
  storeChoice(KEYS.seen, { 'a-raid-hour': 1 });
  storeChoice('coin-bag:acknowledged', 'r9');
  storeChoice('pgsharp:acknowledged', '1.200.0');
}

const NONE = { shiny: [], xxl: [], xxs: [], perfect: [], tiles: [] };

test('what came back is named once each, in one order, and the rest is the settings', async () => {
  visit();
  storeChoice(KEYS.hiddenTypes, ['raid-hour']);
  saveFilter({ name: 'Mine', search: 'q=1' });
  storeOwnFilters([{ label: 'Mine', fragment: 'q=1' }]);
  changeMarks({ ...NONE, shiny: ['1'], perfect: ['1'] }, 'Ash');
  await replaceDatabase('inventory', { export: { latest: { text: '{}', at: 1 } } });

  expect((await elsewhere()).names).toEqual(['Pokémon', 'Pokédex marks', 'filters', 'PGSharp filters', 'settings']);
});

test('a list with nothing left in it is not named', async () => {
  storeOwnFilters([]);
  changeMarks({ ...NONE, xxl: ['1'] }, null);
  expect((await elsewhere()).names).toEqual(['Pokédex marks']);

  newBrowser();
  toggleMark('xxl', '1');
  expect((await elsewhere()).names).toEqual(['Pokédex marks']);
});

test('export marks all taken off are not named, nor whose they were', async () => {
  storeFolded(false);
  changeMarks({ ...NONE, xxl: ['1'] }, 'Ash');
  changeMarks(NONE, null, { ...NONE, xxl: ['1'] });

  expect((await elsewhere()).names).toEqual(['settings']);
});

test('a backup made on a first visit has nothing of the reader’s, and changes nothing', async () => {
  visit();

  expect(await elsewhere()).toEqual({ names: null, stored: 0 });
});

test('the Organise settings left open are the reader’s, and come back', async () => {
  visit();
  storeFolded(false);

  expect((await elsewhere()).names).toEqual(['settings']);
  expect(loadFolded()).toBe(false);
});
