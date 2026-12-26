/**
 * What the PGSharp filters sheet says, read off the Pokédex as it is drawn for a link to the sheet.
 */

import { h } from 'preact';
import { beforeEach, expect, test } from 'vitest';

import { saveFilter } from '../pgsharp/own-filters.js';
import PokedexPage from '../pages/pokedex.js';
import { drawn } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';

beforeEach(() => {
  installFakeStorage();
});

/** What each button of the sheet is called, by its label where it has one and by its words otherwise. */
function buttons() {
  const dialogs = [...drawn(h(PokedexPage, { query: 's=pgsharp' })).getElementsByTagName('dialog')];
  const sheet = dialogs.find((dialog) => dialog.getAttribute('class') === 'sheet pgsharp') as Element;

  return [...sheet.getElementsByTagName('button')].map((one) => one.getAttribute('aria-label') ?? one.textContent);
}

test("each of the reader's own filters has its name on its buttons, so a list of buttons tells them apart", () => {
  saveFilter({ name: 'Kanto', search: 'g=1' });
  saveFilter({ name: 'Johto', search: 'g=2' });

  expect(buttons()).toEqual([
    ...['Open Kanto', 'Rename Kanto', 'Delete Kanto'],
    ...['Open Johto', 'Rename Johto', 'Delete Johto'],
    'Done',
  ]);
});
