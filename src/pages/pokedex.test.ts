/**
 * What an entry of the Pokédex says of a species, read off the page as it is drawn for a link to it.
 */

import { h } from 'preact';
import { beforeEach, expect, test } from 'vitest';

import PokedexPage from './pokedex.js';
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

/** What each button in `box` is called, by its label where it has one and by its words otherwise. */
const buttons = (box: Element) =>
  [...box.getElementsByTagName('button')].map((button) => button.getAttribute('aria-label') ?? button.textContent);

test('only the mark in an entry is called Shiny, and the button on the picture is named for what it does', () => {
  const names = buttons(entry('m=shiny&n=6'));

  expect(names.filter((name) => name === 'Shiny')).toHaveLength(1);
  expect(names).toContain('Show the shiny picture');
});
