/**
 * The … on a `filter(…)` pill, which opens it up into the pills it stands for. A press goes to the button and then to
 * the box, as a browser sends it, with the page drawn again in between.
 */

import { Element as XmlElement } from '@xmldom/xmldom';
import { h } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { emptyState, toFragment } from '../search/query.js';
import { drawn, press, send } from '../testing/drawn.js';
import { treeOf } from '../testing/search.js';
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

/** The page opened on the filter `name`, and a press on what in its box has the class `pressed`. */
function box(name: string) {
  const page = drawn(h(SearchPage, { query: toFragment({ ...emptyState(), tree: treeOf(`filter(${name})`) }) }));

  const all = (kind: string) =>
    [...page.getElementsByTagName('*')].filter((one) => one.getAttribute('class')?.split(' ').includes(kind));

  return {
    pills: () => all('pill').length,

    press(pressed: string) {
      const [target] = all(pressed);
      const path: Element[] = [];

      for (let at = target ?? null; at !== null; at = at.parentElement) {
        path.push(at);
      }

      press(target as Element);
      send(all('pills')[0] as Element, { type: 'click', target, composedPath: () => path });
    },
  };
}

test('… shows the pills of a filter that starts with a single one, which takes the place of the pill pressed', () => {
  const nundo = box('Nundo');

  expect(nundo.pills()).toBe(1);
  nundo.press('open');
  expect(nundo.pills()).toBeGreaterThan(1);
  expect(startTyping).not.toHaveBeenCalled();
});

test('a word between two pills opens the box for typing', () => {
  const nundo = box('Nundo');

  nundo.press('open');
  nundo.press('joint');
  expect(startTyping).toHaveBeenCalledOnce();
});
