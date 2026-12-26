/**
 * What the Search page has a screen reader read out of the search in its box, off the page as a link opens it.
 */

import { h } from 'preact';
import { beforeEach, expect, test, vi } from 'vitest';

import { nameFragment } from '../search/query.js';
import { drawn } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';
import SearchPage from './search.js';

// The panels below the box want more of a browser than the tree the page is drawn into.
vi.mock('./search-filters.js', async (original) => ({ ...(await original<object>()), FiltersPanel: () => null }));
vi.mock('./search-results.js', () => ({ Results: () => null }));

beforeEach(() => {
  installFakeStorage();
});

/** What is read out as the page opens on `query`. */
const said = (query: string) =>
  [...drawn(h(SearchPage, { query })).getElementsByTagName('code')]
    .filter((one) => one.hasAttribute('aria-live'))
    .map((one) => one.textContent);

test('a filter is read out by its name, not by the search it holds', () => {
  expect(said('q=A2_Tshiny_Xfilter.Legacy%2520moves')).toEqual(['shiny & filter(Legacy moves)']);
  expect(said(nameFragment('+pikachu'))).toEqual(['+pikachu']);
});

test('a search too long to write is left to the line that refuses it', () => {
  const pairs = Array.from({ length: 11 }, (_, at) => `A2_Na${at}_Nb${at}`).join('_');

  expect(said(`q=O11_${pairs}`)).toEqual(['']);
});
