/** What the Pokédex says where the game master does not load, and when it asks for it again. */

import { Element as XmlElement } from '@xmldom/xmldom';
import { h, options, render } from 'preact';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import PokedexPage from './pokedex.js';
import { inventoryStore } from '../inventory-store.js';
import { drawn, press } from '../testing/drawn.js';
import { ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { installFakeStorage } from '../testing/storage.js';

const gameData = vi.hoisted(() => vi.fn<() => Promise<unknown>>());

vi.mock('../core/browser/fetch.js', async (original) => ({ ...(await original<object>()), gameData }));

// Run as the page is drawn, there being no frame to wait for.
vi.mock('preact/hooks', async (original) => {
  const hooks = await original<typeof import('preact/hooks')>();

  return { ...hooks, useEffect: hooks.useLayoutEffect };
});

// Those of its effects that want it laid out.
vi.mock('../dom.js', async (original) => ({ ...(await original<object>()), showIn() {} }));
vi.mock('../focus.js', async (original) => ({
  ...(await original<object>()),
  isFocusLost: () => false,
  keepFocus() {},
  usePinned() {},
}));
vi.mock('../pokedex/tags.js', () => ({ useRoomForTags() {} }));

const SAYS = 'Could not load the game data. Check your connection and try again.';

let root: Element;

/** The page as a link to `query` opens it. */
async function open(query: string) {
  root = drawn(h(PokedexPage, { query }));
  await settled();
}

/** Waits for what the page last asked for, drawing it again with the answer. */
async function settled() {
  options.debounceRendering = (redraw) => redraw();
  await new Promise((resolve) => setTimeout(resolve));
}

const among = (tag: string, is: (one: Element) => boolean) => [...root.getElementsByTagName(tag)].find(is);

/** Presses the button that says `words`. */
async function pressOn(words: string) {
  press(among('button', (one) => one.textContent === words) as Element);
  await settled();
}

/** What the page says at the top of its tab, over the tabs and where the game master did not load. */
const said = () => ({
  count: among('p', (one) => one.getAttribute('class') === 'count')?.textContent.replace(/.*: /, ''),
  editing: among('p', (one) => one.getAttribute('class') === 'marking')?.textContent,
  unloaded: [...root.getElementsByTagName('div')]
    .filter((one) => one.getAttribute('role') === 'alert')
    .map((one) => one.getElementsByTagName('p')[0]?.textContent),
});

beforeEach(() => {
  installFakeStorage();

  // What the page asks of each dialog, none of which is a sheet left open.
  Object.assign(XmlElement.prototype, { close() {} });

  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('removeEventListener', () => {});
  vi.stubGlobal('history', { state: null });
  vi.spyOn(console, 'error').mockReturnValue();
  gameData.mockReset().mockRejectedValue(new TypeError('Failed to fetch'));
});

afterEach(() => {
  render(null, root);
  options.debounceRendering = () => {};
});

test('a tab that wants the game master says that it did not load, and the next one asks for it again', async () => {
  await open('');
  expect(gameData).not.toHaveBeenCalled();
  expect(said().unloaded).toEqual([]);

  await pressOn('G-Max');
  expect(said()).toEqual({ count: '0 / …', editing: '', unloaded: [SAYS] });

  // No tile there can be pressed.
  await pressOn('Edit');
  expect(said().editing).toBe('You can edit this tab once the game data loads.');

  // One that does without it says nothing of it.
  await pressOn('Lucky');
  expect(said()).toMatchObject({ editing: 'Press each one you have.', unloaded: [] });
  expect(gameData).toHaveBeenCalledTimes(1);

  await pressOn('Shadow');
  expect(said().unloaded).toEqual([SAYS]);
  expect(gameData).toHaveBeenCalledTimes(2);

  gameData.mockResolvedValue(DATA);
  await pressOn('Purified');
  expect(said()).toMatchObject({ count: expect.stringMatching(/^0 \/ \d+$/), unloaded: [] });
  expect(said().editing).toBe('Press each one you have.');
});

test('an export read since asks for it again, having loaded it as well', async () => {
  await open('m=mega');
  expect(said().unloaded).toEqual([SAYS]);

  onTestFinished(() => void Object.assign(inventoryStore, { rows: null }));
  gameData.mockResolvedValue(DATA);
  inventoryStore.rows = ROWS;
  inventoryStore.emit();
  await settled();
  expect(said().unloaded).toEqual([]);
});

test('Try again brings the game master back where the reader is', async () => {
  await open('m=mega');
  await pressOn('Try again');
  expect(said().unloaded).toEqual([SAYS]);

  gameData.mockResolvedValue(DATA);
  await pressOn('Try again');
  expect(said()).toMatchObject({ count: expect.stringMatching(/^0 \/ \d+$/), unloaded: [] });
  expect(gameData).toHaveBeenCalledTimes(3);
});

test('an entry says so in place of the tab under it', async () => {
  // What the page asks of the entry's dialog.
  Object.assign(XmlElement.prototype, { closest: () => null, showModal() {} });

  await open('m=mega&n=6');

  const dialog = among('dialog', (one) => one.getAttribute('class') === 'detail printed') as Element;

  const tiles = () =>
    [...dialog.getElementsByTagName('button')]
      .filter((one) => one.getAttribute('class')?.split(' ')[0] === 'case')
      .map((one) => one.textContent);

  expect(said().unloaded).toEqual([SAYS]);
  expect(dialog.textContent).toContain(SAYS);
  expect(tiles()).not.toContain('Mega X, not registered');

  gameData.mockResolvedValue(DATA);
  await pressOn('Try again');
  expect(said().unloaded).toEqual([]);
  expect(tiles()).toContain('Mega X, not registered');
});
