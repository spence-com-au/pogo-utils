/**
 * The words that change on a page the browser has translated. It puts elements of its own in place of each piece of
 * text, so what is then written into that text is never seen.
 */

import { Element as XmlElement, type Node as XmlNode } from '@xmldom/xmldom';
import { h, render } from 'preact';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { inventoryStore } from '../inventory-store.js';
import type { Node as Search } from '../search/tree.js';
import { drawn, press } from '../testing/drawn.js';
import { JUDGE, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { all, treeOf } from '../testing/search.js';
import { installFakeStorage } from '../testing/storage.js';
import '../translated.js';
import PokedexPage from './pokedex.js';
import { Results } from './search-results.js';
import SearchPage from './search.js';

// What they do wants a browser.
vi.mock('preact/hooks', async (original) => ({
  ...(await original<object>()),
  useEffect() {},
  useLayoutEffect() {},
}));

beforeEach(() => {
  installFakeStorage();
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', { baseURI: 'https://example.invalid/' });
  vi.stubGlobal('history', { state: null });
  Object.assign(XmlElement.prototype, { querySelector: () => null, scrollIntoView() {} });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Puts each piece of text under `node` into two `<font>` elements in its place, as Chrome's translation does. */
function translate(node: XmlNode) {
  for (const child of [...node.childNodes]) {
    if (child.nodeType !== child.TEXT_NODE) {
      translate(child);
    } else if (child.nodeValue !== '' && child.ownerDocument !== null) {
      const outer = child.ownerDocument.createElement('font');
      const inner = child.ownerDocument.createElement('font');

      inner.appendChild(child.ownerDocument.createTextNode(child.nodeValue ?? ''));
      outer.appendChild(inner);
      node.replaceChild(outer, child);
    }
  }
}

const translated = (page: Element) => translate(page as unknown as XmlNode);

/** What the part of `page` called `id` says. */
const said = (page: Element, id: string) =>
  [...page.getElementsByTagName('h2')].find((one) => one.getAttribute('id') === id)?.textContent;

test('the count on Search follows the search', () => {
  inventoryStore.rows = ROWS;

  const results = (tree: Search) =>
    h(Results, {
      query: '',
      tree,
      filters: new Map(),
      view: { group: [], sort: [] },
      onGroup() {},
      onSort() {},
      folded: false,
      onFold() {},
      local: false,
      canCopy: true,
      onPast() {},
      rows: ROWS,
      data: DATA,
      judge: JUDGE,
    });

  const page = drawn(results(all()));

  const search = (tree: Search) => {
    translated(page);
    render(results(tree), page);

    return said(page, 'resultsLabel');
  };

  expect(search(treeOf('pikachu'))).toBe('2 of 12 match');
  expect(search(treeOf('evolve'))).toBe("Can't check Can Evolve Now against your export");
  expect(search(treeOf('@weather'))).toBe("Can't check Weather Boosted against your export");
  expect(search(all())).toBe('12 of 12 match');
});

test('the name in the Pokédex follows the arrows', () => {
  const page = drawn(h(PokedexPage, { query: 'n=1' }));
  const next = [...page.getElementsByTagName('button')].find(
    (one) => one.getAttribute('aria-label') === 'Next species',
  );

  expect(said(page, 'detailName')).toBe('Bulbasaur');
  translated(page);
  press(next as Element);
  expect(said(page, 'detailName')).toBe('Ivysaur');
});

test('the search in the box is not translated', () => {
  // A property of an element in a browser, and one Preact sets as it is given.
  Object.assign(XmlElement.prototype, { translate: true });
  onTestFinished(() => void Reflect.deleteProperty(XmlElement.prototype, 'translate'));

  const left = [...drawn(h(SearchPage, { query: 'q=A2_Tshiny_Tlucky' })).getElementsByTagName('*')]
    .filter((one) => !(one as HTMLElement).translate)
    .map((one) => one.getAttribute('class'));

  expect(left).toEqual(['pill in', 'pill in', 'sr']);
});
