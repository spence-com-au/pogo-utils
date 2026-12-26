/**
 * What the Pokédex says of a species in its entry, read off the page as it is drawn for a link to it, and what marking
 * from the grid leaves on it.
 */

import { h } from 'preact';
import { beforeEach, expect, test, vi } from 'vitest';

import PokedexPage from './pokedex.js';
import { MARK_KEYS } from '../pokedex/marks.js';
import { drawn, press } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';

// A press would run the page's, which want a browser.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useEffect() {} }));

beforeEach(() => {
  installFakeStorage();
});

/** The entry the page opens on for `query`. */
function entry(query: string) {
  const dialogs = [...drawn(h(PokedexPage, { query })).getElementsByTagName('dialog')];

  return dialogs.find((dialog) => dialog.getAttribute('class') === 'detail') as Element;
}

/** What an entry says beside each name in its table, a switch as its own name in brackets with a star if it is on. */
function facts(query: string) {
  const [table] = entry(query).getElementsByTagName('dl');
  const names = [...(table?.getElementsByTagName('dt') ?? [])].map((name) => name.textContent);

  const values = [...(table?.getElementsByTagName('dd') ?? [])].map((value) => {
    const said = [...value.getElementsByTagName('p')].map((line) => line.textContent);
    const switches = [...value.getElementsByTagName('button')].map(
      (one) => `[${one.textContent}${one.getAttribute('aria-pressed') === 'true' ? '*' : ''}]`,
    );

    return [...said, ...switches].join(' ');
  });

  return new Map(names.map((name, at) => [name, values[at]]));
}

test('an entry with nothing registered says so beside its switches', () => {
  expect(facts('n=25').get('Registered')).toBe('None yet [Shiny] [XXL] [XXS] [100%]');
  expect(facts('n=52').get('Shiny forms')).toBe('None yet [Meowth] [Alolan Meowth] [Galarian Meowth]');
});

test('an entry says how many of each row are registered, and marks which', () => {
  localStorage.setItem(MARK_KEYS.xxl, JSON.stringify(['25', '52']));
  localStorage.setItem(MARK_KEYS.shiny, JSON.stringify(['52']));

  expect(facts('n=25').get('Registered')).toBe('1 of 4 [Shiny] [XXL*] [XXS] [100%]');
  expect(facts('n=52').get('Registered')).toBe('1 of 3 [XXL*] [XXS] [100%]');
  expect(facts('n=52').get('Shiny forms')).toBe('1 of 3 [Meowth*] [Alolan Meowth] [Galarian Meowth]');
});

/** What each button in `box` is called, by its label where it has one and by its words otherwise. */
const buttons = (box: Element) =>
  [...box.getElementsByTagName('button')].map((button) => button.getAttribute('aria-label') ?? button.textContent);

test('only the mark in an entry is called Shiny, and the button on the picture is named for what it does', () => {
  const names = buttons(entry('m=shiny&n=6'));

  expect(names.filter((name) => name === 'Shiny')).toHaveLength(1);
  expect(names).toContain('Show the shiny picture');
});

/** The page for `query`: its tiles by number, those on the grid with a star after the marked ones, and its buttons. */
function grid(query: string) {
  const page = drawn(h(PokedexPage, { query }));
  const [list] = [...page.getElementsByTagName('ul')].filter((one) => one.getAttribute('class') === 'grid');
  const items = [...(list?.getElementsByTagName('li') ?? [])];
  const numberOf = (item: Element) => item.getElementsByTagName('button')[0]?.textContent.slice(-4) ?? '';

  return {
    tile: (number: string) => items.find((item) => numberOf(item) === number)?.firstChild as Element,
    button: (text: string) =>
      [...page.getElementsByTagName('button')].find((one) => one.textContent === text) as Element,
    shown: () =>
      items
        .filter((item) => !item.hasAttribute('hidden'))
        .map((item) => numberOf(item) + ((item.firstChild as Element).getAttribute('class') === 'tile' ? '*' : '')),
  };
}

const marked = () => JSON.parse(localStorage.getItem(MARK_KEYS.xxl) ?? '[]');

test('a tile marked among the missing ones keeps its place until Done', () => {
  const { tile, button, shown } = grid('m=xxl&q=saur&f=hunt-xxl');

  press(button('Mark what you have'));
  press(tile('0001'));
  expect(shown()).toEqual(['0001*', '0002', '0003']);

  press(tile('0002'));
  expect(shown()).toEqual(['0001*', '0002*', '0003']);

  press(tile('0001'));
  expect(shown()).toEqual(['0001', '0002*', '0003']);
  expect(marked()).toEqual(['2']);

  press(button('Done'));
  expect(shown()).toEqual(['0001', '0003']);
});

test('a marked tile goes once the reader changes what the grid shows', () => {
  const { tile, button, shown } = grid('m=xxl&q=saur&f=hunt-xxl');

  press(button('Mark what you have'));
  press(tile('0001'));
  press(button('✨ Has a shiny'));
  expect(shown()).toEqual(['0002', '0003']);

  press(button('✨ Has a shiny'));
  expect(shown()).toEqual(['0002', '0003']);
});

test('a double tap marks one tile and leaves it marked, and as quick a tap on the next marks that', () => {
  const { tile, button } = grid('m=xxl&q=saur&f=hunt-xxl');

  press(button('Mark what you have'));
  press(tile('0001'));
  press(tile('0001'), 2);
  expect(marked()).toEqual(['1']);

  press(tile('0002'), 2);
  expect(marked()).toEqual(['1', '2']);
});
