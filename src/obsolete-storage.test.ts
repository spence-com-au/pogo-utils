import { beforeEach, expect, test } from 'vitest';

import { dropObsoleteStorage, OBSOLETE_KEYS } from './obsolete-storage.js';
import { installFakeStorage, type FakeStorage } from './testing/storage.js';

let storage: FakeStorage;

beforeEach(() => {
  storage = installFakeStorage();
});

test('an obsolete key is removed and a current one is left alone', () => {
  for (const key of OBSOLETE_KEYS) {
    storage.setItem(key, '"whatever"');
  }

  storage.setItem('pogo-utils:coin-bag:application-id', '"kept+titan"');

  dropObsoleteStorage();

  expect(Object.keys(storage.snapshot())).toEqual(['pogo-utils:coin-bag:application-id']);
});

test('a storage that will not answer is survived', () => {
  storage.throws = true;

  expect(() => dropObsoleteStorage()).not.toThrow();
});
