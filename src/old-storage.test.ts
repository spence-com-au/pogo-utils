import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { databaseNames, readDatabase, replaceDatabase } from './indexed-db.js';
import { clearOldStorage } from './old-storage.js';
import { FakeStorage, installFakeStorage } from './testing/storage.js';

let local: FakeStorage;
let session: FakeStorage;

beforeEach(() => {
  local = installFakeStorage();
  session = new FakeStorage();
  vi.stubGlobal('sessionStorage', session);
  vi.stubGlobal('indexedDB', new IDBFactory());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Two old keys side by side in each, since removing one moves the next into its place. */
test('everything under an old name goes, and nothing else', async () => {
  const kept = { 'events:seen': '{}', 'pogo-utils': '1', 'search:pogo-utils:x': '2' };

  for (const storage of [local, session]) {
    storage.setItem('pogo-utils:events:seen', '{}');
    storage.setItem('pogo-utils:coin-bag:acknowledged', '"r9"');

    for (const [key, value] of Object.entries(kept)) {
      storage.setItem(key, value);
    }
  }

  const mine = { s: { k: 'mine' } };
  const databases = ['Tango', 'battle', 'export-file', 'inventory', 'keyval-store'];

  for (const name of [
    ...databases,
    'pogo-utils:inventory',
    'pogo-utils-local:battle',
    'pogo-utils-local:export-file',
  ]) {
    await replaceDatabase(name, mine);
  }

  await clearOldStorage();

  expect(local.snapshot()).toEqual(kept);
  expect(session.snapshot()).toEqual(kept);
  expect((await databaseNames()).sort()).toEqual(databases);

  for (const name of databases) {
    expect(await readDatabase(name)).toEqual(mine);
  }
});

test('storage that will not answer is left for a later visit', async () => {
  local.throws = true;

  await expect(clearOldStorage()).resolves.toBeUndefined();
});
