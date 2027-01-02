/**
 * What the PGSharp filters sheet says, read off the Pokédex as it is drawn for a link to the sheet, what its controls
 * save, what deleting a filter leaves in it and what it does as it is closed with a name typed in it.
 */

import { h } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { loadChoices, saveFilter } from '../pgsharp/own-filters.js';
import { UNSAVED } from '../stored-list.js';
import { drawn, fill, press as pressLink, send } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';
import PokedexPage from './pokedex.js';

// Typing or a press would run the page's, which want a browser.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useEffect() {} }));

beforeEach(() => {
  installFakeStorage();
  vi.stubGlobal('document', { activeElement: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function sheet(query = 's=pgsharp') {
  const dialogs = [...drawn(h(PokedexPage, { query })).getElementsByTagName('dialog')];
  const open = dialogs.find((dialog) => dialog.getAttribute('class') === 'sheet pgsharp') as Element;

  // All the sheet looks for is a name that is not saved.
  return Object.assign(open, {
    querySelector: () =>
      [...open.getElementsByTagName('form')].find((form) => form.hasAttribute('data-unsaved')) ?? null,
  });
}

/** What the sheet says beside Done. */
const saying = (open: Element) =>
  [...open.getElementsByTagName('p')].findLast((one) => one.getAttribute('role') === 'status')?.textContent;

/** Asks the sheet to close, as Escape, Done and a press beside it do, answering whether it does and what it says. */
function close(open: Element) {
  const preventDefault = vi.fn();

  send(open, { type: 'cancel', currentTarget: open, preventDefault });

  return { closes: preventDefault.mock.calls.length === 0, says: saying(open) };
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

test('a saved filter is known whatever order its toggles are kept in', () => {
  saveFilter({ name: 'Shiny legends', search: 'f=legendary.shiny' });

  for (const toggles of ['shiny.legendary', 'legendary.shiny']) {
    expect(sheet(`f=${toggles}&s=pgsharp`).textContent).toContain('What the Pokédex shows is saved as Shiny legends.');
  }

  expect(sheet('f=shiny&s=pgsharp').textContent).not.toContain('is saved as');
});

/**
 * Saves a filter for each of three regions and draws the sheet, answering it, what presses one of its buttons and what
 * flips the switch of a filter.
 */
function regions(query?: string) {
  for (const region of [1, 2, 3]) {
    saveFilter({ name: `Region ${region}`, search: `g=${region}` });
  }

  const from = sheet(query);

  const press = (name: string, detail = 1) => {
    const button = [...from.getElementsByTagName('button')].find((one) => nameOf(one) === name) as Element;

    send(button, { type: 'click', detail, currentTarget: { closest: () => ({ offsetHeight: 80 }) } });
  };

  const flip = (name: string) => {
    const label = [...from.getElementsByTagName('label')].find((one) => one.textContent === name);

    send(label?.getElementsByTagName('input')[0] as Element, { type: 'change' });
  };

  return { from, press, flip };
}

const kept = () => loadChoices().own.map(({ name }) => name);

/** Types a name in the sheet's first box for one, which is that of the filter being renamed where one is. */
function typing(name: string, from = sheet('g=2&s=pgsharp')) {
  const [box] = [...from.getElementsByTagName('input')].filter((one) => one.getAttribute('type') === 'text');

  fill(box as Element, name);

  return from;
}

/** Presses Save beside that box, or the Replace it turns into. */
const save = (from: Element) =>
  send(from.getElementsByTagName('form')[0] as Element, { type: 'submit', preventDefault() {} });

test('a tab the nearby feed cannot look for is left out of the filter offered from it', () => {
  const offered = (query: string) => {
    const [form] = [...sheet(query).getElementsByTagName('form')];

    return form?.getElementsByTagName('input')[0]?.getAttribute('value');
  };

  expect(offered('m=xxl&g=1&s=pgsharp')).toBe('XXL · Kanto');
  expect(offered('m=lucky&g=1&s=pgsharp')).toBe('Kanto');

  // So it is one already saved from the Pokémon tab.
  saveFilter({ name: 'Mine', search: 'g=1' });
  expect(sheet('m=lucky&g=1&s=pgsharp').textContent).toContain('What the Pokédex shows is saved as Mine.');
});

test('a switch turns its own filter off and on again, a built-in one or one of the reader’s', () => {
  const { flip } = regions();
  const [first, second, third] = loadChoices().own;

  flip('XXL');
  expect(loadChoices()).toEqual({ off: new Set(['xxl']), own: [first, second, third] });

  flip('Region 2');
  expect(loadChoices()).toEqual({ off: new Set(['xxl']), own: [first, { ...second, off: true }, third] });

  flip('XXL');
  expect(loadChoices()).toEqual({ off: new Set(), own: [first, { ...second, off: true }, third] });

  flip('Region 2');
  expect(loadChoices()).toEqual({ off: new Set(), own: [first, second, third] });
});

test('Open puts the search of its filter on the Pokédex and shuts the sheet', () => {
  const { from, press } = regions();
  const page = from.ownerDocument.documentElement;
  const shut = vi.fn();

  Object.assign(from, { close: shut });
  vi.stubGlobal('window', { scrollTo() {} });

  press('Open Region 2');

  expect(page.getElementsByTagName('h1')[0]?.textContent).toBe('Pokédex: Johto');
  expect(shut).toHaveBeenCalledOnce();
  expect(from.parentNode).toBeNull();
});

test('Replace writes over the filter of that name, whether a new one or a renamed one takes it', () => {
  const { from, press } = regions('g=4&s=pgsharp');
  const [first, second, third] = loadChoices().own;

  typing('Region 2', from);
  save(from);
  expect(buttons(from)).toContain('Replace');
  expect(loadChoices().own).toEqual([first, second, third]);

  save(from);
  expect(loadChoices().own).toEqual([first, { name: 'Region 2', search: 'g=4' }, third]);

  press('Rename Region 1');
  typing('Region 3', from);
  save(from);
  expect(buttons(from)).toContain('Replace');

  save(from);
  expect(loadChoices().own).toEqual([
    { name: 'Region 3', search: 'g=1' },
    { name: 'Region 2', search: 'g=4' },
  ]);
});

test('a renamed filter keeps its search, its place and whether it is on', () => {
  const { from, press, flip } = regions();

  flip('Region 2');

  for (const [name, next] of [
    ['Region 2', 'Johto'],
    ['Region 3', 'Hoenn'],
  ] as const) {
    press(`Rename ${name}`);
    typing(next, from);
    save(from);
  }

  expect(loadChoices().own).toEqual([
    { name: 'Region 1', search: 'g=1' },
    { name: 'Johto', search: 'g=2', off: true },
    { name: 'Hoenn', search: 'g=3' },
  ]);
});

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
  save(from);

  expect(from.textContent).not.toContain('Replace it?');
  expect(buttons(from)).toContain('Rename Region 2');
  expect(kept()).toEqual(['Region 2', 'Region 3']);
});

/** What is in each box for a name, and none where no filter is being renamed. */
const typedIn = (from: Element) =>
  [...from.getElementsByTagName('input')]
    .filter((one) => one.getAttribute('type') === 'text')
    .map((one) => one.getAttribute('value'));

test('a name being typed is kept through whatever else is pressed in the sheet', () => {
  const { from, press, flip } = regions();

  press('Rename Region 1');
  typing('My hunt', from);

  for (const change of [
    () => flip('XXL'),
    () => flip('Region 2'),
    () => press('Delete Region 2'),
    () => press('Undo deleting Region 2'),
  ]) {
    change();
    expect(typedIn(from)).toEqual(['My hunt']);
  }

  // Another has a box of its own, which Cancel takes away alone.
  press('Rename Region 2');
  expect(typedIn(from)).toEqual(['My hunt', 'Region 2']);

  const [, second] = [...from.getElementsByTagName('form')];

  send([...(second as Element).getElementsByTagName('button')].at(-1) as Element, { type: 'click' });
  expect(typedIn(from)).toEqual(['My hunt']);

  save(from);
  expect(typedIn(from)).toEqual([]);
  expect(kept()).toEqual(['My hunt', 'Region 2', 'Region 3']);

  // A save that the browser refused keeps it as well.
  press('Rename Region 2');
  typing('Johto', from);
  Object.assign(localStorage, { refusesWrites: true });
  save(from);
  expect(typedIn(from)).toEqual(['Johto']);
  expect(saying(from)).toBe(UNSAVED);
});

test('a filter that is replaced while it is being renamed is no longer being renamed', () => {
  const { from, press } = regions();

  press('Rename Region 2');
  press('Rename Region 1');
  typing('Region 2', from);
  save(from);
  save(from);

  expect(loadChoices().own).toEqual([
    { name: 'Region 2', search: 'g=1' },
    { name: 'Region 3', search: 'g=3' },
  ]);
  expect(typedIn(from)).toEqual([]);
});

test('Open asks once before it leaves a new name unsaved, and not by the second press of a double one', () => {
  const { from, press } = regions();
  const shut = vi.fn();

  Object.assign(from, { close: shut });
  vi.stubGlobal('window', { scrollTo() {} });

  press('Rename Region 1');
  typing('My hunt', from);

  press('Open Region 2');
  press('Open Region 2', 2);
  expect(saying(from)).toBe('Press Save to keep the new name, or Open again to leave without it.');
  expect(shut).not.toHaveBeenCalled();

  press('Open Region 2');
  expect(shut).toHaveBeenCalledOnce();
});

test('the Integrations link asks once before it leaves a new name unsaved, and not where it opens in a new tab', () => {
  const linkIn = (from: Element) => from.getElementsByTagName('a')[0] as Element;

  expect(pressLink(linkIn(sheet()))).toBe(true);

  const offered = typing('My hunt');
  const { from: renamed, press } = regions();

  press('Rename Region 1');
  typing('My hunt', renamed);

  for (const from of [offered, renamed]) {
    expect(pressLink(linkIn(from), 1, { ctrlKey: true })).toBe(true);
    expect(saying(from)).toBe('');

    expect(pressLink(linkIn(from))).toBe(false);
    expect(pressLink(linkIn(from), 2)).toBe(false);
    expect(saying(from)).toBe('Press Save to keep the new name, or Integrations again to leave without it.');

    expect(pressLink(linkIn(from))).toBe(true);
  }
});

test('the sheet stays open once to say that a new name is not saved, and closes where it has nothing to say', () => {
  saveFilter({ name: 'Kanto', search: 'g=1' });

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

  const refused = typing('My hunt');

  save(refused);
  expect(saying(refused)).toBe(UNSAVED);
  expect(close(refused)).toEqual({ closes: false, says: expect.stringMatching(/^Press Save/) });
});
