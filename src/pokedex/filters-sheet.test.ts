/**
 * What the PGSharp filters sheet says, read off the Pokédex as it is drawn for a link to the sheet, and what deleting a
 * filter leaves in it.
 */

import { h } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { loadChoices, saveFilter } from '../pgsharp/own-filters.js';
import PokedexPage from '../pages/pokedex.js';
import { drawn, send } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';

// A press would run the page's, which want a browser.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useEffect() {} }));

beforeEach(() => {
  installFakeStorage();
  vi.stubGlobal('document', { activeElement: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function sheet() {
  const dialogs = [...drawn(h(PokedexPage, { query: 's=pgsharp' })).getElementsByTagName('dialog')];

  return dialogs.find((dialog) => dialog.getAttribute('class') === 'sheet pgsharp') as Element;
}

const nameOf = (button: Element) => button.getAttribute('aria-label') ?? button.textContent;

/** What each button of the sheet is called, by its label where it has one and by its words otherwise. */
const buttons = (from = sheet()) => [...from.getElementsByTagName('button')].map(nameOf);

test("each of the reader's own filters has its name on its buttons, so a list of buttons tells them apart", () => {
  saveFilter({ name: 'Kanto', search: 'g=1' });
  saveFilter({ name: 'Johto', search: 'g=2' });

  expect(buttons()).toEqual([
    ...['Open Kanto', 'Rename Kanto', 'Delete Kanto'],
    ...['Open Johto', 'Rename Johto', 'Delete Johto'],
    'Done',
  ]);
});

/** Saves a filter for each of three regions and draws the sheet, answering it and what presses one of its buttons. */
function regions() {
  for (const region of [1, 2, 3]) {
    saveFilter({ name: `Region ${region}`, search: `g=${region}` });
  }

  const from = sheet();

  const press = (name: string) => {
    const button = [...from.getElementsByTagName('button')].find((one) => nameOf(one) === name) as Element;

    send(button, { type: 'click', currentTarget: { closest: () => ({ offsetHeight: 80 }) } });
  };

  return { from, press };
}

const kept = () => loadChoices().own.map(({ name }) => name);

test('a deleted filter leaves Undo in its place, which puts it back where it was, until another is changed', () => {
  const { from, press } = regions();

  press('Delete Region 2');
  expect(kept()).toEqual(['Region 1', 'Region 3']);
  expect(buttons(from).slice(2, 5)).toEqual(['Delete Region 1', 'Undo deleting Region 2', 'Open Region 3']);
  expect(from.textContent).toContain('Deleted Region 2.');

  press('Undo deleting Region 2');
  expect(kept()).toEqual(['Region 1', 'Region 2', 'Region 3']);
  expect(buttons(from)).not.toContain('Undo deleting Region 2');

  press('Delete Region 1');
  press('Delete Region 3');
  expect(buttons(from).slice(0, -1)).toEqual([
    ...['Open Region 2', 'Rename Region 2', 'Delete Region 2'],
    'Undo deleting Region 3',
  ]);
});

test('a filter renamed while another can be put back is not asked about for its own name', () => {
  const { from, press } = regions();

  press('Delete Region 1');
  press('Rename Region 2');
  send(from.getElementsByTagName('form')[0] as Element, { type: 'submit', preventDefault() {} });

  expect(from.textContent).not.toContain('Replace it?');
  expect(buttons(from)).toContain('Rename Region 2');
  expect(kept()).toEqual(['Region 2', 'Region 3']);
});
