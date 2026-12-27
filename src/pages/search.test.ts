/**
 * What the Search page says under its box of a search opened from a link, read off the page as it is drawn, and what a
 * second press on a pill's ✕ does.
 */

import { h } from 'preact';
import { beforeEach, expect, test, vi } from 'vitest';

import { toFragment, emptyState } from '../search/query.js';
import { drawn } from '../testing/drawn.js';
import { crossesOf, pressCross, windowHeld } from '../testing/presses.js';
import { treeOf } from '../testing/search.js';
import { installFakeStorage } from '../testing/storage.js';
import SearchPage from './search.js';

// The panels below the box want more of a browser than the tree the page is drawn into.
vi.mock('./search-filters.js', async (original) => ({ ...(await original<object>()), FiltersPanel: () => null }));
vi.mock('./search-results.js', () => ({ Results: () => null }));

beforeEach(() => {
  installFakeStorage();
});

/** What the notes under the box say of `search`, each name they set as code in brackets. */
function notes(search: string) {
  const page = drawn(h(SearchPage, { query: toFragment({ ...emptyState(), tree: treeOf(search) }) }));

  const [box] = page.getElementsByTagName('section');

  return [...(box?.getElementsByTagName('p') ?? [])]
    .filter((line) => ['help', 'broken'].includes(line.getAttribute('class') ?? '') && !line.hasAttribute('hidden'))
    .map((line) =>
      [...line.childNodes]
        .map((part) => (part.nodeName === 'code' ? `[${part.textContent}]` : part.textContent))
        .join(''),
    );
}

test('a note under the box names the first few and counts the rest, but for one alone', () => {
  const named = (count: number) => {
    const search = Array.from({ length: count }, (_, at) => `nickname(${at + 1})`).join(',');

    return /^This search uses (.*), which only work locally/.exec(notes(search)[0] ?? '')?.[1];
  };

  expect(named(4)).toBe('[nickname(1)], [nickname(2)], [nickname(3)] and [nickname(4)]');
  expect(named(5)).toBe('[nickname(1)], [nickname(2)], [nickname(3)] and 2 more');
  expect(named(20)).toBe('[nickname(1)], [nickname(2)], [nickname(3)] and 17 more');
});

test('a backtick in a name leaves the notes under the box whole', () => {
  expect(notes('nickname(a`b) & costume(c),filter(d`e)')).toEqual([
    "This search uses [nickname(a`b)] and [costume(c)], which only work locally, on your PGSharp export, so it can't be " +
      'copied into Pokémon GO. You can still save it.',
    "This browser has no filter named [d`e], so it can't be copied. Save one under that name, or take it out.",
  ]);
});

test('the note on two filters this browser does not have says to save them under those names', () => {
  expect(notes('filter(Raiders) & filter(Trade fodder)')).toEqual([
    "This browser has no filters named [Raiders] and [Trade fodder], so it can't be copied. Save them under those " +
      'names, or take them out.',
  ]);
});

test('a ✕ on a pill pressed again in the same place takes out the next pill, and types nothing after the last', () => {
  const pressed = windowHeld();
  const page = drawn(h(SearchPage, { query: toFragment({ ...emptyState(), tree: treeOf('shiny & 4* & lucky') }) }));
  const crosses = crossesOf(() => page);
  const pills = () => crosses().map((cross) => cross.getAttribute('aria-label'));

  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
    },
  );
  pressCross(crosses()[1] as Element, 100, 200);
  expect(pills()).toEqual(['Remove Shiny', 'Remove Lucky']);
  expect(pressed(104, 210)).toBe(false);
  expect(pills()).toEqual(['Remove Shiny']);

  // Nothing has moved up into its place.
  expect(pressed(100, 200)).toBe(false);
  expect(pills()).toEqual(['Remove Shiny']);
});
