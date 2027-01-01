/**
 * The … on a `filter(…)` pill, which opens it up into the pills it stands for, and **Collapse**, which puts them back.
 * A press goes to the button and then to the box, as a browser sends it, with the page drawn again in between.
 */

import { Element as XmlElement } from '@xmldom/xmldom';
import { h } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { AGAIN } from '../press.js';
import { storeOwnFilters } from '../search/filters.js';
import { emptyState, toFragment } from '../search/link.js';
import type { View } from '../search/view.js';
import { drawn, press, send } from '../testing/drawn.js';
import { windowHeld } from '../testing/presses.js';
import { keys, treeOf } from '../testing/search.js';
import { installFakeStorage } from '../testing/storage.js';
import type { TypeaheadInputs } from './search-typeahead.js';
import SearchPage from './search.js';

/** Stands for the box opening for typing, which wants more of a browser than the tree the page is drawn into. */
const startTyping = vi.hoisted(() => vi.fn());

vi.mock('./search-typeahead.js', async (original) => {
  const { useTypeahead } = await original<typeof import('./search-typeahead.js')>();

  return { useTypeahead: (inputs: TypeaheadInputs) => ({ ...useTypeahead(inputs), startTyping }) };
});

// The panels below the box want more of a browser too.
vi.mock('./search-filters.js', async (original) => ({ ...(await original<object>()), FiltersPanel: () => null }));
vi.mock('./search-results.js', () => ({ Results: () => null }));

// Drawing the page again runs its effects, which listen to a document and a window there are none of here.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useEffect() {} }));

beforeEach(() => {
  installFakeStorage();
  startTyping.mockClear();

  // What the page asks of an element that a press went through, and xmldom's has not got.
  Object.assign(XmlElement.prototype, {
    matches(this: Element, classes: string) {
      const own = this.getAttribute('class')?.split(' ') ?? [];

      return classes.split(', ').some((one) => own.includes(one.slice(1)));
    },
  });
  vi.stubGlobal('Element', XmlElement);
  vi.stubGlobal('document', { activeElement: null, querySelectorAll: () => [] });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The link to the search `typed`, sorted by `said` where its text or a filter it names sorts it. */
const linkTo = (typed: string, said: Partial<View> = {}) => toFragment({ ...emptyState(), tree: treeOf(typed), said });

/** The page opened on `query`, and a press on what in its box has the class `pressed`. */
function box(query: string) {
  const pressedAgain = windowHeld();
  const page = drawn(h(SearchPage, { query }));

  const all = (kind: string) =>
    [...page.getElementsByTagName('*')].filter((one) => one.getAttribute('class')?.split(' ').includes(kind));

  return {
    pressedAgain,
    pills: () => all('pill').length,
    faces: () => all('face').map((face) => face.textContent),
    collapses: () => all('collapse').map((button) => button.textContent),

    press(pressed: string) {
      const [target] = all(pressed);
      const path: Element[] = [];

      for (let at = target ?? null; at !== null; at = at.parentElement) {
        path.push(at);
      }

      press(target as Element, 1, { clientX: 100, clientY: 200 });
      send(all('pills')[0] as Element, { type: 'click', target, composedPath: () => path });
    },
  };
}

test('… shows the pills of a filter that starts with a single one, which takes the place of the pill pressed', () => {
  const nundo = box(linkTo('filter(Nundo)'));

  expect(nundo.pills()).toBe(1);
  nundo.press('open');
  expect(nundo.pills()).toBeGreaterThan(1);
  expect(startTyping).not.toHaveBeenCalled();
});

test('a word between two pills opens the box for typing', () => {
  const nundo = box(linkTo('filter(Nundo)'));

  nundo.press('open');
  nundo.press('joint');
  expect(startTyping).toHaveBeenCalledOnce();
});

test('Collapse puts the pills of a filter opened up back into its pill, and goes with them', () => {
  const nundo = box(linkTo('filter(Nundo) & shiny'));
  const before = nundo.faces();

  expect(nundo.collapses()).toEqual([]);
  nundo.press('open');
  expect(nundo.collapses()).toEqual(['Collapse Nundo']);
  nundo.press('collapse');
  expect(nundo.faces()).toEqual(before);
  expect(nundo.collapses()).toEqual([]);
  expect(startTyping).not.toHaveBeenCalled();
});

test('Collapse goes once a pill is changed and comes back once it is changed back', () => {
  const nundo = box(linkTo('filter(Nundo)'));

  nundo.press('open');
  nundo.press('face');
  expect(nundo.collapses()).toEqual([]);
  nundo.press('face');
  expect(nundo.collapses()).toEqual(['Collapse Nundo']);
});

test('Collapse takes off the sort that opening the filter up put in the box', () => {
  const byCp = { sort: keys('cp') };

  storeOwnFilters([{ label: 'Best', fragment: linkTo('4*', byCp) }]);

  const best = box(linkTo('filter(Best)', byCp));
  const before = best.faces();

  best.press('open');
  expect(best.faces()).toContain('sort by !cp');
  best.press('collapse');
  expect(best.faces()).toEqual(before);
  expect(before).not.toContain('sort by !cp');
});

test('the second press of a double click on … or Collapse does nothing to what has moved under it', () => {
  const nundo = box(linkTo('filter(Nundo)'));

  nundo.press('open');
  expect(nundo.pressedAgain(100, 200, 2)).toBe(false);
  vi.advanceTimersByTime(AGAIN);
  nundo.press('collapse');
  expect(nundo.pressedAgain(100, 200, 2)).toBe(false);
});
