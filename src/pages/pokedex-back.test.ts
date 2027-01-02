/** What Back and the Pokédex's own buttons do with a sheet open over the grid, and the history entry each sheet has. */

import { Element as XmlElement } from '@xmldom/xmldom';
import { h, render } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { saveFilter } from '../pgsharp/own-filters.js';
import { readFragment } from '../router.js';
import { drawn, fill, press, send } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';
import PokedexPage from './pokedex.js';

/** The history's entries, and which of them the reader is at. */
let entries: { hash: string; state: unknown }[];
let at: number;

let page: Element;
let browser: EventTarget;

/** The dialogs shut since the page last heard of any, which a browser tells it of a moment later. */
let shut: Element[];

/** What the page asks of an element, which has nothing laid out. */
const LAID_OUT = {
  open: false,
  querySelector: () => null,
  querySelectorAll: () => [],
  showModal(this: HTMLDialogElement) {
    this.open = true;
  },
  close(this: HTMLDialogElement) {
    if (this.open) {
      this.open = false;
      shut.push(this);
    }
  },
};

const address = {
  get hash() {
    return entries[at]?.hash ?? '';
  },

  set hash(hash) {
    history.pushState(null, '', hash);
  },
};

/** Draws the page for the address the shell reads, twice, as each drawing runs the effects of the one before. */
function redraw() {
  readFragment();

  for (const query of Array(2).fill(location.hash.slice('#/pokedex?'.length))) {
    render(h(PokedexPage, { query }), page);
  }
}

/** Opens the page in a new document, at the entry the reader is at. */
function load() {
  page = drawn(h(PokedexPage, { query: '' }));
  vi.stubGlobal('location', address);
  redraw();
}

/** Lets the page hear of the dialogs that were shut. */
function settle() {
  shut.splice(0).forEach((dialog) => send(dialog, { type: 'close' }));
  redraw();
}

/** Goes `by` so many entries, as Back and Forward do. */
function go(by: number) {
  at += by;
  browser.dispatchEvent(new Event('popstate'));
  redraw();
  settle();
}

/** Presses the first button whose name starts with `name`. */
function choose(name: string) {
  const button = [...page.getElementsByTagName('button')].find((one) =>
    (one.getAttribute('aria-label') ?? one.textContent).startsWith(name),
  );

  press(button as Element);
  settle();
}

const open = () => [...page.getElementsByTagName('dialog')].filter((dialog) => dialog.open);

/** Where the reader is, and how many sheets are open there. */
const where = () => ({ at, hash: location.hash, sheets: open().length });

const GRID = { at: 1, hash: '#/pokedex', sheets: 0 };

beforeEach(() => {
  installFakeStorage();
  browser = new EventTarget();
  shut = [];
  entries = ['#/pokedex?g=2', '#/pokedex'].map((hash) => ({ hash, state: null }));
  at = 1;

  Object.assign(XmlElement.prototype, LAID_OUT);
  vi.stubGlobal('addEventListener', browser.addEventListener.bind(browser));
  vi.stubGlobal('removeEventListener', browser.removeEventListener.bind(browser));
  vi.stubGlobal('window', { scrollTo() {} });
  vi.stubGlobal('document', { activeElement: null, querySelector: () => null });
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('history', {
    get state() {
      return entries[at]?.state;
    },
    pushState(state: unknown, _: string, hash = location.hash) {
      at += 1;
      entries.splice(at, Infinity, { hash, state });
    },
    replaceState(state: unknown, _: string, hash = location.hash) {
      entries[at] = { hash, state };
    },
    back: () => go(-1),
  });

  load();
});

afterEach(() => {
  render(null, page);
  vi.unstubAllGlobals();
});

test.each(['Search and filter', 'Regions', 'PGSharp filters'])(
  'Back closes the sheet of %s, as do its own ways out, and neither leaves an entry behind',
  (name) => {
    choose(name);
    expect(where()).toMatchObject({ at: 2, sheets: 1 });

    go(-1);
    expect(where()).toEqual(GRID);

    go(1);
    expect(where()).toMatchObject({ at: 2, sheets: 1 });

    open()[0]?.close();
    settle();
    expect(where()).toEqual(GRID);
  },
);

test('what was typed in the search sheet stays as Back closes it, Forward having opened it again or not', () => {
  choose('Search and filter');

  for (const search of ['pika', 'char']) {
    fill(page.getElementsByTagName('input')[0] as Element, search);
    expect(at).toBe(2);

    go(-1);
    expect(where()).toEqual({ ...GRID, hash: `#/pokedex?q=${search}` });

    go(1);
  }
});

test('a region or a saved filter picked in a sheet is on the grid that was under it', () => {
  saveFilter({ name: 'Hoenn', search: 'g=3' });

  choose('Regions');
  choose('Kanto');
  expect(where()).toEqual({ ...GRID, hash: '#/pokedex?g=1' });

  choose('PGSharp filters');
  choose('Open Hoenn');
  expect(where()).toEqual({ ...GRID, hash: '#/pokedex?g=3' });
});

test('going past the grid under a sheet leaves the address there as it was', () => {
  choose('Search and filter');
  fill(page.getElementsByTagName('input')[0] as Element, 'pika');

  go(-2);
  expect(where()).toEqual({ at: 0, hash: '#/pokedex?g=2', sheets: 0 });
});

test('a sheet is still open after a reload, and closes as it did', () => {
  choose('Regions');
  render(null, page);
  load();
  expect(where()).toEqual({ ...GRID, at: 2, sheets: 1 });

  choose('Close');
  expect(where()).toEqual(GRID);
});
