/**
 * `useKept` and `useKeptPlace` against a history that is a fake, the suite having no DOM: what each hands a page that
 * is built again at the same entry, at another one and where the browser has no Navigation API.
 */

import { h } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { useKept, useKeptPlace } from './kept.js';
import { drawn } from './testing/drawn.js';

let entry: { key: string };

beforeEach(() => {
  vi.stubGlobal('window', { navigation: true });
  vi.stubGlobal('navigation', {
    get currentEntry() {
      return entry;
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Build a page that keeps `open` and how far down it is `scrolled`, and answer what it was handed of each. */
function visit(key: string, open: string, scrolled: number) {
  let found: unknown;

  entry = { key };

  drawn(
    h(() => {
      const [value] = useKept('open', open);
      const [left, keep] = useKeptPlace<number>('list');

      found = [value, left];
      keep(scrolled);

      return null;
    }, {}),
  );

  return found;
}

test('a page gone back to is handed what it was left with, and one at another entry starts from the default', () => {
  expect(visit('a', 'Asia', 300)).toEqual(['Asia', undefined]);
  expect(visit('b', 'Europe', 40)).toEqual(['Europe', undefined]);
  expect(visit('a', 'none', 0)).toEqual(['Asia', 300]);
  expect(visit('b', 'none', 0)).toEqual(['Europe', 40]);
});

test('a browser without the Navigation API keeps nothing', () => {
  vi.stubGlobal('window', {});

  expect(visit('c', 'Asia', 300)).toEqual(['Asia', undefined]);
  expect(visit('c', 'none', 0)).toEqual(['none', undefined]);
});
