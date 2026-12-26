/**
 * What the Pokédex says of a species in its entry and of the search that is on, read off the page as it is drawn for a
 * link to it.
 */

import { h } from 'preact';
import { beforeEach, expect, test } from 'vitest';

import PokedexPage from './pokedex.js';
import { MARK_KEYS } from '../pokedex/marks.js';
import { drawn } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';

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

/** The text of the one paragraph with this class, or undefined where the page draws none. */
const textOf = (page: Element, name: string) =>
  [...page.getElementsByTagName('p')].find((one) => one.getAttribute('class') === name)?.textContent.trim();

test('the page names the search and the filters that are on, and not the region or the tab', () => {
  const named = (query: string) => textOf(drawn(h(PokedexPage, { query })), 'narrowed');

  expect(named('q=char')).toBe('Filtered by: char');
  expect(named('m=xxl&g=1&q=char&a=in&f=wild.hunt-xxl')).toBe(
    'Filtered by: char · In Pokémon GO · Spawns in the wild · Missing XXL',
  );
  expect(named('m=xxl&g=1')).toBeUndefined();
});

test('a grid with nothing on it says what was looked for, and in which region', () => {
  const said = (query: string) => textOf(drawn(h(PokedexPage, { query })), 'nomatch');

  expect(said('q=zzz')).toBe('No species match zzz.');
  expect(said('g=1&q=zzz&f=hunt-xxl')).toBe('No species in Kanto match zzz · Missing XXL.');
});
