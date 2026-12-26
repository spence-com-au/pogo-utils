/**
 * What tells an open page to read a choice again: another browser tab's save, an import in this one and a clear, for
 * the keys it reads and no others. Node has no window to fire an event at, so an `EventTarget` stands in for it.
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { HIDDEN_KEYS } from './hidden-entries.js';
import { announceImport, announceSave, onSavedElsewhere } from './saved-elsewhere.js';
import { KEY_PREFIX } from './storage-namespace.js';

/** What the browser fires in the tabs that did not write: with the key, or with none where storage was cleared. */
class FakeStorageEvent extends Event {
  readonly key: string | null;

  constructor(type: string, { key = null }: StorageEventInit = {}) {
    super(type);
    this.key = key;
  }
}

/** Another tab saving under `key`, as this one hears it. */
const savedInAnotherTab = (key: string | null) => dispatchEvent(new StorageEvent('storage', { key }));

/** The page being shown: loaded, or `persisted` by the browser from before the reader went to another site. */
const pageShown = (persisted: boolean) => dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));

beforeEach(() => {
  const target = new EventTarget();

  vi.stubGlobal('StorageEvent', FakeStorageEvent);
  vi.stubGlobal('addEventListener', target.addEventListener.bind(target));
  vi.stubGlobal('removeEventListener', target.removeEventListener.bind(target));
  vi.stubGlobal('dispatchEvent', target.dispatchEvent.bind(target));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('a save under one of the keys, there or here, a clear and an import are heard, and another key is not', () => {
  const changed = vi.fn();

  onSavedElsewhere(Object.values(HIDDEN_KEYS), changed);

  savedInAnotherTab(`${KEY_PREFIX}events:dismissed`);
  savedInAnotherTab('another-site:map:hidden-routes');
  expect(changed).not.toHaveBeenCalled();

  savedInAnotherTab(HIDDEN_KEYS.routes);
  savedInAnotherTab(HIDDEN_KEYS.waypoints);
  expect(changed).toHaveBeenCalledTimes(2);

  savedInAnotherTab(null);
  expect(changed).toHaveBeenCalledTimes(3);

  announceImport();
  expect(changed).toHaveBeenCalledTimes(4);

  announceSave(`${KEY_PREFIX}events:dismissed`);
  expect(changed).toHaveBeenCalledTimes(4);

  announceSave(HIDDEN_KEYS.routes);
  expect(changed).toHaveBeenCalledTimes(5);
});

test('a page brought back as it was before another site reads again, and one just loaded does not', () => {
  const changed = vi.fn();

  onSavedElsewhere(Object.values(HIDDEN_KEYS), changed);

  pageShown(false);
  expect(changed).not.toHaveBeenCalled();

  pageShown(true);
  expect(changed).toHaveBeenCalledTimes(1);
});

test('a page that has closed hears nothing more', () => {
  const changed = vi.fn();
  const stop = onSavedElsewhere(Object.values(HIDDEN_KEYS), changed);

  stop();
  savedInAnotherTab(HIDDEN_KEYS.routes);
  announceImport();
  pageShown(true);

  expect(changed).not.toHaveBeenCalled();
});
