/**
 * Text the Search box could not read, back in it once the reader is back on the page. The page is drawn with the text
 * already kept, since typing it wants more of a browser.
 */

import { h, render } from 'preact';
import { beforeEach, expect, test, vi } from 'vitest';

import { nameFragment } from '../search/query.js';
import { keepUnread, keptUnread } from '../search/unread.js';
import { drawn, press } from '../testing/drawn.js';
import { FakeStorage, installFakeStorage } from '../testing/storage.js';
import SearchPage from './search.js';

// The panels below the box want more of a browser than the tree the page is drawn into.
vi.mock('./search-filters.js', async (original) => ({ ...(await original<object>()), FiltersPanel: () => null }));
vi.mock('./search-results.js', () => ({ Results: () => null }));

// Drawing the page again runs its effects, which listen to a document and a window there are none of here.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useEffect() {} }));

const TEXT = '(pikachu, eevee';

beforeEach(() => {
  installFakeStorage();
  vi.stubGlobal('sessionStorage', new FakeStorage());
});

/** The page opened on `query` and drawn again with what that put in its box. */
function opened(query: string) {
  const page = drawn(h(SearchPage, { query }));

  render(h(SearchPage, { query }), page);

  const button = (name: string) =>
    [...page.getElementsByTagName('button')].find((one) => one.getAttribute('class') === name);

  return {
    refusal: () => [...page.getElementsByTagName('p')].find((one) => one.getAttribute('role') === 'alert')?.textContent,
    canCopy: () => button('copy')?.hasAttribute('disabled') === false,
    clear() {
      const clear = button('ghost');

      if (clear !== undefined) {
        press(clear);
      }
    },
  };
}

test('text left unread is back with the search it was left at, and with no other', () => {
  const mew = nameFragment('mew');

  keepUnread(mew, TEXT);

  const back = opened(mew);

  expect(back.refusal()).toBe(`${TEXT} was not read. A ( is never closed`);
  expect(back.canCopy()).toBe(false);

  // Still kept, for the next time.
  expect(keptUnread(mew)).toBe(TEXT);

  const other = opened(nameFragment('eevee'));

  expect(other.refusal()).toBe('');
  expect(other.canCopy()).toBe(true);
  expect(keptUnread(mew)).toBe(TEXT);
});

test('text cleared out of the box does not come back', () => {
  keepUnread('', TEXT);

  const page = opened('');

  expect(page.refusal()).toContain(TEXT);
  page.clear();
  expect(page.refusal()).toBe('');
  expect(keptUnread('')).toBeNull();
});

test('the page opens all the same where the browser blocks its storage', () => {
  const blocked = new FakeStorage();

  blocked.throws = true;
  vi.stubGlobal('sessionStorage', blocked);

  expect(opened(nameFragment('mew')).canCopy()).toBe(true);
});
