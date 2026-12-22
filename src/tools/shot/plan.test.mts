/**
 * What `pnpm shot` works out before a browser opens: the address a fragment route is shot at, file names that keep a
 * before and an after apart and stay inside the directory they are written to, and the button that opens a panel.
 */

import { DEPLOYED, fileOf, foldOf, plan, urlOf } from './plan.mts';
import { expect, test } from 'vitest';

test('a route is taken with or without its #/, and with its query string', () => {
  expect(urlOf('http://127.0.0.1:8000/', 'search')).toBe('http://127.0.0.1:8000/#/search');
  expect(urlOf(DEPLOYED, '#/pokedex?q=pika')).toBe('https://spence.com.au/pogo-utils/#/pokedex?q=pika');
  expect(urlOf(DEPLOYED, '/map')).toBe('https://spence.com.au/pogo-utils/#/map');
});

test('no route is the home page', () => {
  expect(urlOf(DEPLOYED, '')).toBe('https://spence.com.au/pogo-utils/#/events');
});

test('a page the site does not have is refused rather than shot as the home page', () => {
  expect(() => urlOf(DEPLOYED, 'serach')).toThrow('no page is called "serach"');
});

test('a file is named for its state and size, so a before and an after never share one', () => {
  expect(fileOf('search', 'before', 'phone')).toBe('search-before-phone.png');
  expect(fileOf('search', 'after', 'desktop', true)).toBe('search-after-desktop-dark.png');
});

test('a name that could climb out of the directory, or is empty, is refused', () => {
  for (const name of ['../search', 'a/b', '', '-x', 'a b']) {
    expect(() => fileOf(name, 'after', 'phone')).toThrow('a name is letters, digits and dashes');
  }
});

test('a run is a desktop and a phone of one route, named for the page unless named otherwise', () => {
  expect(plan({ base: DEPLOYED, route: 'pokedex?q=pika', state: 'before' })).toStrictEqual([
    { size: 'desktop', url: `${DEPLOYED}#/pokedex?q=pika`, file: 'pokedex-before-desktop.png' },
    { size: 'phone', url: `${DEPLOYED}#/pokedex?q=pika`, file: 'pokedex-before-phone.png' },
  ]);

  expect(plan({ base: DEPLOYED, route: '', name: 'feed', state: 'after' }).map(({ file }) => file)).toStrictEqual([
    'feed-after-desktop.png',
    'feed-after-phone.png',
  ]);
});

test('a panel to open is found by the fold button that controls its body', () => {
  expect(foldOf('filters')).toBe('button.fold[aria-controls="filtersBody"]');
});

test('a panel name that could break out of the selector, or is empty, is refused', () => {
  for (const panel of ['filters"]', 'a b', '', '-x', 'a,b']) {
    expect(() => foldOf(panel)).toThrow('a panel is named in letters, digits and dashes');
  }
});
