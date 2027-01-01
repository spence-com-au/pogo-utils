/**
 * Text the Search box could not read, back in it once the reader is back on the page. The page is drawn with the text
 * already kept, since typing it wants more of a browser.
 */

import { h, render } from 'preact';
import { beforeEach, expect, test, vi } from 'vitest';

import { lastQuery, readFragment, toHash } from '../router.js';
import { nameFragment } from '../search/link.js';
import { keepUnread, keptUnread } from '../search/unread.js';
import { type SortKey } from '../search/view.js';
import { drawn, press } from '../testing/drawn.js';
import { FakeStorage, installFakeStorage } from '../testing/storage.js';
import SearchPage from './search.js';

// The panels below the box want more of a browser than the tree the page is drawn into.
vi.mock('./search-filters.js', async (original) => ({ ...(await original<object>()), FiltersPanel: () => null }));
vi.mock('./search-results.js', () => ({ Results: () => null }));

// Of the sort, the one button here changes the search in the address while the text stays in the box.
vi.mock('./search-arrange.js', () => ({
  Arrange: ({ onSort }: { onSort: (change: () => SortKey[]) => void }) =>
    h('button', { class: 'sort', onClick: () => onSort(() => [{ by: 'cp', reversed: false }]) }),
}));

// Drawing the page again runs its effects, which listen to a document and a window there are none of here.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useEffect() {} }));

const TEXT = '(pikachu, eevee';

beforeEach(() => {
  installFakeStorage();
  vi.stubGlobal('sessionStorage', new FakeStorage());
});

/** The page opened on `query`, which is the address by then, and drawn again with what that put in its box. */
function opened(query: string) {
  const page = drawn(h(SearchPage, { query }));
  const location = { hash: toHash('search', query) };

  const write = (_state: unknown, _title: string, hash: string) => {
    location.hash = hash;
  };

  vi.stubGlobal('location', location);
  vi.stubGlobal('history', { state: null, replaceState: write, pushState: write });
  vi.stubGlobal('document', { title: '' });
  readFragment();
  render(h(SearchPage, { query }), page);

  const button = (name: string) =>
    [...page.getElementsByTagName('button')].find((one) => one.getAttribute('class') === name);

  const pressing = (name: string) => () => {
    const found = button(name);

    if (found !== undefined) {
      press(found);
    }
  };

  return {
    refusal: () => [...page.getElementsByTagName('p')].find((one) => one.getAttribute('role') === 'alert')?.textContent,
    canCopy: () => button('copy')?.getAttribute('aria-disabled') === 'false',
    clear: pressing('ghost'),
    sort: pressing('sort'),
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

test('text goes with its search to a new address, and stays with one that Back returns to', () => {
  const mew = nameFragment('mew');

  keepUnread(mew, TEXT);

  const page = opened(mew);

  // Over the entry `mew` had, so only a link could go back to it, and by then the text may be mended.
  page.sort();

  const sorted = lastQuery('search');

  expect(sorted).not.toBe(mew);
  expect(keptUnread(mew)).toBeNull();
  expect(keptUnread(sorted)).toBe(TEXT);

  // Opened again there, the text says nothing of the sort, which is the link's to say.
  expect(opened(sorted).refusal()).toContain(TEXT);
  expect(lastQuery('search')).toBe(sorted);
  expect(keptUnread(sorted)).toBe(TEXT);

  // Cleared over an entry of its own.
  page.clear();
  expect(lastQuery('search')).not.toBe(sorted);
  expect(keptUnread(sorted)).toBe(TEXT);
});

test('the page opens all the same where the browser blocks its storage', () => {
  const blocked = new FakeStorage();

  blocked.throws = true;
  vi.stubGlobal('sessionStorage', blocked);

  expect(opened(nameFragment('mew')).canCopy()).toBe(true);
});
