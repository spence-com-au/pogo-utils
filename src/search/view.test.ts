/**
 * The search view's helpers the page calls on its own, as **+** does to place a key. How a sort travels in a link, and
 * what a stranger's link is cut down to, is in `query.test.ts`.
 */

import { expect, test } from 'vitest';

import { keys } from '../testing/search.js';
import { DEFAULT_SORT, withKey } from './view.js';

test('a key added takes the place of the default Recent, and otherwise goes last but before a Recent that ends', () => {
  expect(withKey(DEFAULT_SORT, 'number')).toEqual(keys('number'));
  expect(withKey(keys('number'), 'cp')).toEqual(keys('number,cp'));
  expect(withKey(keys('number,-recent'), 'cp')).toEqual(keys('number,cp,-recent'));

  // Oldest first is a sort somebody picked, so it stays, behind the new key.
  expect(withKey(keys('-recent'), 'cp')).toEqual(keys('cp,-recent'));
});
