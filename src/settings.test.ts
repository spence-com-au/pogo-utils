/**
 * The site backup as a reader has it in Settings: what Export saves and Import brings back, what the panel says came of
 * either, and what the rest of the page is told once an import has written over what it read.
 */

import { IDBFactory } from 'fake-indexeddb';
import { h, options } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { KEYS } from './event-prefs.js';
import { eventStore } from './event-store.js';
import { readDatabase, replaceDatabase } from './indexed-db.js';
import { inventoryStore } from './inventory-store.js';
import { onSavedElsewhere } from './saved-elsewhere.js';
import { Settings } from './settings.js';
import { drawn, press, send } from './testing/drawn.js';
import { installFakeStorage, type FakeStorage } from './testing/storage.js';

const mocks = vi.hoisted(() => ({ download: vi.fn<(text: string, name: string, type: string) => void>() }));

vi.mock('./dom.js', async (original) => ({ ...(await original<object>()), download: mocks.download }));

// Nowhere else on the page to press, which would close the panel.
vi.mock('./popover.js', async (original) => ({ ...(await original<object>()), useDismiss() {} }));

/** A reader's filters, as the Search page keeps them. */
const FILTERS = 'search:favourites';

/** The database of the reader's Pokémon, as it is here before an import and as one brings it. */
const KEPT = { export: { latest: 'kept' } };
const BROUGHT = { export: { latest: 'brought' } };

let storage: FakeStorage;

/** What goes by the reader's filters on the open page, told once they may have changed. */
let changed: () => void;

beforeEach(() => {
  const page = new EventTarget();

  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
  vi.stubGlobal('dispatchEvent', page.dispatchEvent.bind(page));
  vi.stubGlobal(
    'StorageEvent',
    class extends Event {
      readonly key = null;
    },
  );
  vi.stubGlobal('indexedDB', new IDBFactory());
  storage = installFakeStorage();
  eventStore.reloadPrefs();
  mocks.download.mockReset();
  changed = vi.fn();
  onSavedElsewhere([FILTERS], changed);

  // Has the page and the site's other tabs read the Pokémon again, which `inventory-store.test.ts` is for.
  vi.spyOn(inventoryStore, 'restored').mockResolvedValue();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A backup file with these keys and databases in it. */
const backupOf = (keys: object, databases: object = {}) =>
  JSON.stringify({ version: 4, namespace: 'pogo-utils', keys, databases });

/** Settings, opened, with what presses a button in it or picks a file to import, and what it then shows. */
function openSettings() {
  const bar = drawn(h(Settings, null));
  const buttons = () => [...bar.getElementsByTagName('button')];

  /** Draws it again for whatever comes of a press later, which `send` stops, and runs its effects as a browser does. */
  const live = () => {
    options.debounceRendering = (redraw) => redraw();
    options.requestAnimationFrame = (run) => run();
  };

  const pressed = (name: string) => {
    press(buttons().find(({ textContent }) => textContent === name) as Element);
    live();
  };

  const pick = (text: string) => {
    send(bar.getElementsByTagName('input')[0] as Element, {
      type: 'change',
      currentTarget: { files: [new File([text], 'backup.json')], value: 'backup.json' },
    });
    live();
  };

  /** The panel's last line, where it says what came of a press, with whether that is in the red of a failure. */
  const says = () => {
    const line = [...bar.getElementsByTagName('p')].at(-1);

    return { said: line?.textContent, failed: line?.getAttribute('class')?.includes('menu-failed') };
  };

  /** The button to import, by what it reads and whether it is greyed out. */
  const importing = () => {
    const button = buttons().at(-1);

    return { reads: button?.textContent, greyed: button?.getAttribute('aria-disabled') === 'true' };
  };

  pressed('⚙️');

  return { pressed, pick, says, importing };
}

test('what Export saves Import brings back, and the page is told to read it again', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2099, 10, 23, 9) });
  storage.setItem(KEYS.filterScope, '"view"');
  storage.setItem(FILTERS, '[{"label":"Mine"}]');
  await replaceDatabase('inventory', KEPT);

  const { pressed, pick, says } = openSettings();
  const saved = storage.snapshot();

  pressed('Export');
  await vi.waitFor(() => expect(mocks.download).toHaveBeenCalledOnce());

  const [text = '', ...named] = mocks.download.mock.lastCall ?? [];

  expect(named).toEqual(['pogo-utils-backup-2099-11-23.json', 'application/json']);
  expect(says().said).toBe('');

  // A browser with nothing saved, as one whose site data was cleared.
  vi.stubGlobal('indexedDB', new IDBFactory());
  storage = installFakeStorage();
  pick(text);
  await vi.waitFor(() =>
    expect(says()).toEqual({ said: 'Restored your Pokémon, filters and settings.', failed: false }),
  );
  expect(storage.snapshot()).toEqual(saved);
  expect(await readDatabase('inventory')).toEqual(KEPT);

  expect(eventStore.prefs.filterScope).toBe('view');
  expect(inventoryStore.restored).toHaveBeenCalledExactlyOnceWith(true);
  expect(changed).toHaveBeenCalledOnce();
});

test('an import with no Pokémon in it is told as one without, so those read off a phone stay', async () => {
  const { pick, says } = openSettings();

  pick(backupOf({ events: { 'filter-scope': 'view' } }));
  await vi.waitFor(() => expect(says().said).toBe('Restored your settings.'));
  expect(eventStore.prefs.filterScope).toBe('view');
  expect(inventoryStore.restored).toHaveBeenCalledExactlyOnceWith(false);
  expect(changed).toHaveBeenCalledOnce();
});

test('a file with nothing saved in it changes nothing, and the panel says so', async () => {
  const { pick, says } = openSettings();

  pick(backupOf({}));
  await vi.waitFor(() =>
    expect(says()).toEqual({ said: 'That backup has nothing saved, so nothing changed.', failed: false }),
  );
  expect(inventoryStore.restored).not.toHaveBeenCalled();
  expect(changed).not.toHaveBeenCalled();
});

test.each([
  ['a browser with no room', { refusesWrites: true }, backupOf({ x: 1 }), 'This browser has no room to save that.'],
  [
    'a browser that blocks storage',
    { throws: true },
    backupOf({ x: 1 }),
    'This browser is not letting the site save anything.',
  ],
  ['a file that is no backup', {}, 'Milk, eggs', 'Could not restore that file: it is not a backup file'],
])('an import that fails on %s says so, and tells the page nothing', async (_, refusing, file, said) => {
  const { pick, says } = openSettings();

  Object.assign(storage, refusing);
  pick(file);
  await vi.waitFor(() => expect(says()).toEqual({ said, failed: true }));
  expect(inventoryStore.restored).not.toHaveBeenCalled();
  expect(changed).not.toHaveBeenCalled();
});

test('an export that fails says why, until one works', async () => {
  const { pressed, says } = openSettings();

  storage.throws = true;
  pressed('Export');
  await vi.waitFor(() =>
    expect(says()).toEqual({ said: 'This browser is not letting the site save anything.', failed: true }),
  );

  storage.throws = false;
  vi.spyOn(indexedDB, 'databases').mockRejectedValueOnce(new Error('the disk is gone'));
  pressed('Export');
  await vi.waitFor(() => expect(says()).toEqual({ said: 'Could not save a backup: the disk is gone', failed: true }));
  expect(mocks.download).not.toHaveBeenCalled();

  pressed('Export');
  await vi.waitFor(() => expect(says()).toEqual({ said: '', failed: false }));
  expect(mocks.download).toHaveBeenCalledOnce();
});

test('an import another tab holds up says what to close, and what came of it though the panel was shut', async () => {
  vi.spyOn(console, 'warn').mockReturnValue();

  // A store the backup has none of, so the database has to go before it is made again, which a tab with it open stops.
  await replaceDatabase('inventory', { ...KEPT, dropped: {} });

  const opening = indexedDB.open('inventory');
  const elsewhere = await new Promise<IDBDatabase>((resolve) => (opening.onsuccess = () => resolve(opening.result)));
  const { pressed, pick, says, importing } = openSettings();
  const held = {
    said: 'Another tab of this site is using its saved data. Close it and the import will finish.',
    failed: false,
  };

  expect(importing()).toEqual({ reads: 'Import', greyed: false });
  pick(backupOf({}, { inventory: BROUGHT }));
  await vi.waitFor(() => expect(importing()).toEqual({ reads: 'Waiting…', greyed: true }));
  expect(says()).toEqual(held);

  pressed('⚙️');
  expect(says()).toEqual(held);

  elsewhere.close();
  await vi.waitFor(() => expect(importing()).toEqual({ reads: 'Import', greyed: false }));
  pressed('⚙️');
  expect(says()).toEqual({ said: 'Restored your Pokémon.', failed: false });
  expect(await readDatabase('inventory')).toEqual(BROUGHT);

  // Read by now, so it goes with the panel.
  pressed('⚙️');
  pressed('⚙️');
  expect(says().said).toBe('');
});
