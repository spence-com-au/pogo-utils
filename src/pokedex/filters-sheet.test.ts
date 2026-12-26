/**
 * What the PGSharp filters sheet says, read off the Pokédex as it is drawn for a link to the sheet, and what it does as
 * it is closed with a name typed in it.
 */

import { h } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { saveFilter } from '../pgsharp/own-filters.js';
import PokedexPage from '../pages/pokedex.js';
import { UNSAVED } from '../stored-list.js';
import { drawn, fill, send } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';

// Typing would run the page's, which want a browser.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useEffect() {} }));

beforeEach(() => {
  installFakeStorage();
});

function sheet(query = 's=pgsharp') {
  const dialogs = [...drawn(h(PokedexPage, { query })).getElementsByTagName('dialog')];

  return dialogs.find((dialog) => dialog.getAttribute('class') === 'sheet pgsharp') as Element;
}

/** What each button of the sheet is called, by its label where it has one and by its words otherwise. */
const buttons = () =>
  [...sheet().getElementsByTagName('button')].map((one) => one.getAttribute('aria-label') ?? one.textContent);

/** What the sheet says beside Done. */
const saying = (open: Element) =>
  [...open.getElementsByTagName('p')].findLast((one) => one.getAttribute('role') === 'status')?.textContent;

/** Asks the sheet to close, as Escape, Done and a press beside it do, answering whether it does and what it says. */
function close(open: Element) {
  const preventDefault = vi.fn();
  const querySelector = () =>
    [...open.getElementsByTagName('form')].find((form) => form.hasAttribute('data-unsaved')) ?? null;

  send(open, { type: 'cancel', currentTarget: { querySelector }, preventDefault });

  return { closes: preventDefault.mock.calls.length === 0, says: saying(open) };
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

test('the sheet stays open once to say that a new name is not saved, and closes where it has nothing to say', () => {
  saveFilter({ name: 'Kanto', search: 'g=1' });

  const typing = (name: string, from = sheet('g=2&s=pgsharp')) => {
    const [box] = [...from.getElementsByTagName('input')].filter((one) => one.getAttribute('type') === 'text');

    fill(box as Element, name);

    return from;
  };

  const save = (from: Element) =>
    send(from.getElementsByTagName('form')[0] as Element, { type: 'submit', preventDefault() {} });

  const open = typing('My hunt');

  expect(close(open)).toEqual({ closes: false, says: expect.stringMatching(/^Press Save to keep the new name/) });
  expect(close(open).closes).toBe(true);

  // The name it is offered under, none at all and a built-in filter's, which the box has refused already.
  for (const name of ['Johto', ' ', 'XXL']) {
    expect(close(typing(name)), name).toEqual({ closes: true, says: '' });
  }

  // One of the reader's own, once Save has asked whether to replace it.
  const asked = typing('Kanto');

  save(asked);
  expect(close(asked)).toEqual({ closes: true, says: '' });

  // Said of one name, it is not left beside another, nor beside the question Save asks.
  const told = typing('My hunt');

  expect(close(told).closes).toBe(false);
  expect(saying(typing('XXL', told))).toBe('');
  typing('Kanto', told);
  expect(close(told).closes).toBe(false);
  save(told);
  expect(saying(told)).toBe('');

  // It takes the place of what a write before it had to say, or nothing would tell why the sheet is still open.
  Object.assign(installFakeStorage(), { refusesWrites: true });
  vi.stubGlobal('document', { activeElement: null });
  onTestFinished(() => void vi.unstubAllGlobals());

  const refused = typing('My hunt');

  save(refused);
  expect(saying(refused)).toBe(UNSAVED);
  expect(close(refused)).toEqual({ closes: false, says: expect.stringMatching(/^Press Save/) });
});
