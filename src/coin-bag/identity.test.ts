import { beforeEach, expect, test } from 'vitest';

import { installFakeStorage, type FakeStorage } from '../testing/storage.js';
import { applicationId, forgetApplicationId } from './identity.js';

let storage: FakeStorage;

beforeEach(() => {
  storage = installFakeStorage();
  forgetApplicationId();
});

/** The stored value, parsed — it is kept as JSON so a backup carries it, so the test reads it back the same way. */
const theOnlyStoredId = () => {
  const snapshot = storage.snapshot();
  expect(Object.keys(snapshot)).toEqual(['pogo-utils:coin-bag:application-id']);

  return JSON.parse(snapshot['pogo-utils:coin-bag:application-id'] ?? 'null');
};

test('the first call generates an application id and stores it', () => {
  const id = applicationId();

  expect(id).toMatch(/\+titan$/);
  expect(theOnlyStoredId()).toBe(id);
});

test('a later page load reads the stored id rather than making a new one', () => {
  storage.setItem('pogo-utils:coin-bag:application-id', JSON.stringify('kept-uuid+titan'));

  expect(applicationId()).toBe('kept-uuid+titan');
});

test('the id is generated once and reused within the page load', () => {
  expect(applicationId()).toBe(applicationId());
});

test('a storage that throws still yields a usable id for the page load', () => {
  storage.throws = true;

  const id = applicationId();

  expect(id).toMatch(/\+titan$/);
  expect(applicationId()).toBe(id);
});
