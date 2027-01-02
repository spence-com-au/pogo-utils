/**
 * The site backup as a reader has it in Settings: what Export saves and Import brings back, the copy in Google Drive,
 * what the panel says came of each, and what the rest of the page is told once one has written over what it read.
 */

import { IDBFactory } from 'fake-indexeddb';
import { h, options } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { lastUse } from './drive-used.js';
import { KEYS } from './event-prefs.js';
import { eventStore } from './event-store.js';
import { readDatabase, replaceDatabase } from './indexed-db.js';
import { inventoryStore } from './inventory-store.js';
import { onSavedElsewhere } from './saved-elsewhere.js';
import { Settings } from './settings.js';
import { drawn, press, send } from './testing/drawn.js';
import { installFakeGoogle, type FakeGoogle } from './testing/google.js';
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
let google: FakeGoogle;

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
  google = installFakeGoogle();

  // Each sign-in is over as it is given, so that none is left for the next test.
  google.seconds = 0;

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

  /** The line where the panel says what came of a press, with whether that is in the red of a failure. */
  const says = () => {
    const line = [...bar.getElementsByTagName('p')].find((one) => one.getAttribute('aria-live') === 'polite');

    return { said: line?.textContent, failed: line?.getAttribute('class')?.includes('menu-failed') };
  };

  /** What the panel says of when this browser last used Drive, or undefined where it says nothing. */
  const last = () =>
    [...bar.getElementsByTagName('p')].find(({ textContent }) => textContent?.startsWith('This browser last'))
      ?.textContent;

  /** What the buttons that save and restore read, and whether each is greyed out. */
  const reads = () =>
    buttons()
      .slice(1)
      .map((button) => `${button.textContent}${button.getAttribute('aria-disabled') === 'true' ? ' (greyed)' : ''}`);

  // Before the press, so that what the panel does as it opens is done.
  live();
  pressed('⚙️');

  return { pressed, pick, says, last, reads };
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

test('an import that takes another trainer’s Pokémon out says so, and has the page forget them', async () => {
  const forgotten = vi.spyOn(inventoryStore, 'takenOut').mockResolvedValue();
  const { pick, says } = openSettings();

  await replaceDatabase('inventory', { export: { latest: { text: '{}', at: 1, trainer: { name: 'Ash' } } } });
  pick(backupOf({ pokedex: { 'export-marks': { shiny: ['25'], trainer: 'Misty' } } }));

  await vi.waitFor(() =>
    expect(says()).toEqual({
      said: 'Restored your Pokédex marks. Ash’s Pokémon were removed, as this backup is another trainer’s.',
      failed: false,
    }),
  );
  expect(forgotten).toHaveBeenCalledOnce();
  expect(inventoryStore.restored).not.toHaveBeenCalled();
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
  ['a file that is no backup', {}, 'Milk, eggs', 'Could not restore that file: it is not a backup file.'],
  [
    'PGSharp’s export',
    {},
    '{"pokemons":[]}',
    'Could not restore that file: it is PGSharp’s export. Open it with 📱 in the top bar.',
  ],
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
  await vi.waitFor(() => expect(says()).toEqual({ said: 'Could not save a backup: the disk is gone.', failed: true }));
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
  const { pressed, pick, says, reads } = openSettings();
  const held = {
    said: 'Another tab of this site is using its saved data. Close it and this will finish.',
    failed: false,
  };

  expect(reads()).toEqual(['Export', 'Import', 'Save to Drive', 'Restore from Drive']);
  pick(backupOf({}, { inventory: BROUGHT }));
  await vi.waitFor(() =>
    expect(reads()).toEqual(['Export', 'Waiting… (greyed)', 'Save to Drive (greyed)', 'Restore from Drive (greyed)']),
  );
  expect(says()).toEqual(held);

  pressed('⚙️');
  expect(says()).toEqual(held);

  elsewhere.close();
  await vi.waitFor(() => expect(reads()).toEqual(['Export', 'Import', 'Save to Drive', 'Restore from Drive']));
  pressed('⚙️');
  expect(says()).toEqual({ said: 'Restored your Pokémon.', failed: false });
  expect(await readDatabase('inventory')).toEqual(BROUGHT);

  // Read by now, so it goes with the panel.
  pressed('⚙️');
  pressed('⚙️');
  expect(says().said).toBe('');
});

/** When the fake Drive's first copy was saved, as the panel writes it. */
const SAVED = /\b23 Nov 2099\b|\bNov 23, 2099\b/;

test('what one browser saves to Drive another restores, on a second press, and the page is told', async () => {
  storage.setItem(KEYS.filterScope, '"view"');
  storage.setItem(FILTERS, '[{"label":"Mine"}]');
  await replaceDatabase('inventory', KEPT);

  const { pressed, says, reads } = openSettings();
  const saved = storage.snapshot();

  pressed('Save to Drive');
  expect(reads()).toEqual(['Export', 'Import (greyed)', 'Saving… (greyed)', 'Restore from Drive (greyed)']);
  await vi.waitFor(() => expect(says()).toEqual({ said: 'Saved to your Google Drive.', failed: false }));
  expect(reads()).toEqual(['Export', 'Import', 'Save to Drive', 'Restore from Drive']);

  // Another browser, with nothing saved.
  vi.stubGlobal('indexedDB', new IDBFactory());
  storage = installFakeStorage();
  pressed('Restore from Drive');
  await vi.waitFor(() =>
    expect(says().said).toMatch(/Press Restore from Drive again to replace what is saved here\.$/),
  );
  expect(says().said).toMatch(SAVED);
  expect(storage.snapshot()).toEqual({});
  expect(changed).not.toHaveBeenCalled();

  pressed('Restore from Drive');
  await vi.waitFor(() =>
    expect(says()).toEqual({ said: 'Restored your Pokémon, filters and settings.', failed: false }),
  );
  expect(storage.snapshot()).toEqual(saved);
  expect(await readDatabase('inventory')).toEqual(KEPT);
  expect(inventoryStore.restored).toHaveBeenCalledExactlyOnceWith(true);
  expect(changed).toHaveBeenCalledOnce();
});

test('the panel says when this browser last saved to Drive or restored from it, on the next visit too', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2099, 11, 24, 9) });
  storage.setItem(FILTERS, '[{"label":"Mine"}]');

  const { pressed, says, last } = openSettings();

  pressed('Save to Drive');
  await vi.waitFor(() => expect(says().said).toBe('Saved to your Google Drive.'));
  expect(last()).toMatch(/^This browser last saved to Drive on (24 Dec|Dec 24,) 2099,/);
  await vi.waitFor(async () => expect((await lastUse())?.did).toBe('saved'));

  // The next visit, a day later, when finding the copy is not yet restoring it.
  vi.setSystemTime(new Date(2099, 11, 25, 9));

  const next = openSettings();

  await vi.waitFor(() => expect(next.last()).toMatch(/saved to Drive on (24 Dec|Dec 24,) 2099,/));
  next.pressed('Restore from Drive');
  await vi.waitFor(() => expect(next.says().said).toMatch(/again/));
  expect(next.last()).toMatch(/saved to Drive on (24 Dec|Dec 24,) 2099,/);

  next.pressed('Restore from Drive');
  await vi.waitFor(() => expect(next.says().said).toBe('Restored your filters.'));
  expect(next.last()).toMatch(/^This browser last restored from Drive on (25 Dec|Dec 25,) 2099,/);
});

test('a save or a restore that changes nothing is not said to be the last', async () => {
  google.save(backupOf({}));

  const { pressed, says, last } = openSettings();

  pressed('Save to Drive');
  await vi.waitFor(() => expect(says().said).toMatch(/nothing saved yet/));

  storage.setItem(FILTERS, '[{"label":"Mine"}]');
  google.refuses = { window: 'popup_closed' };
  pressed('Save to Drive');
  await vi.waitFor(() => expect(says().failed).toBe(true));
  google.refuses = null;

  pressed('Restore from Drive');
  await vi.waitFor(() => expect(says().said).toMatch(/again/));
  pressed('Restore from Drive');
  await vi.waitFor(() => expect(says().said).toMatch(/so nothing changed/));

  expect(last()).toBeUndefined();
  expect(await lastUse()).toBeNull();
});

test('a copy in Drive is asked about again once the panel has been shut', async () => {
  google.save(backupOf({ search: { favourites: [{ label: 'Theirs' }] } }));

  const { pressed, says } = openSettings();

  pressed('Restore from Drive');
  await vi.waitFor(() => expect(says().said).toMatch(/again/));
  pressed('⚙️');
  pressed('⚙️');
  expect(says().said).toBe('');

  pressed('Restore from Drive');
  await vi.waitFor(() => expect(says().said).toMatch(/again/));
  expect(storage.snapshot()).toEqual({});
});

test('a save says which copy in Drive it replaced', async () => {
  google.save(backupOf({}));
  storage.setItem(FILTERS, '[{"label":"Mine"}]');

  const { pressed, says } = openSettings();

  pressed('Save to Drive');
  await vi.waitFor(() => expect(says().said).toMatch(/^Saved to your Google Drive, replacing the backup from /));
  expect(says().said).toMatch(SAVED);
  expect([...google.copies.values()].map(({ text }) => JSON.parse(text).keys)).toEqual([
    { search: { favourites: [{ label: 'Mine' }] } },
  ]);
});

test('an export the browser would not keep is in what Export saves and in the copy in Drive', async () => {
  vi.spyOn(inventoryStore, 'unsaved', 'get').mockReturnValue(new Map([['inventory', BROUGHT]]));
  google.save(backupOf({}, { inventory: KEPT }));

  const { pressed, says } = openSettings();

  pressed('Export');
  await vi.waitFor(() => expect(mocks.download).toHaveBeenCalledOnce());
  expect(JSON.parse(mocks.download.mock.lastCall?.[0] ?? '').databases).toEqual({ inventory: BROUGHT });

  pressed('Save to Drive');
  await vi.waitFor(() => expect(says().said).toMatch(/^Saved to your Google Drive, replacing the backup from /));
  expect([...google.copies.values()].map(({ text }) => JSON.parse(text).databases)).toEqual([{ inventory: BROUGHT }]);
});

test('a copy in Drive with Pokémon is saved over from a browser with none only on a second press', async () => {
  const theirs = backupOf({}, { inventory: KEPT });
  const copies = () => [...google.copies.values()].map(({ text }) => text);

  google.save(theirs);
  storage.setItem(FILTERS, '[{"label":"Mine"}]');

  const { pressed, says, last } = openSettings();
  const asks = () =>
    vi.waitFor(() =>
      expect(says()).toEqual({
        said: expect.stringMatching(
          /with Pokémon in it, and this browser has none saved\. Press Save to Drive again to replace it\.$/,
        ),
        failed: false,
      }),
    );

  pressed('Save to Drive');
  await asks();
  expect(says().said).toMatch(SAVED);
  expect(last()).toBeUndefined();

  // Asked again once the panel has been shut, or Restore from Drive pressed in between.
  pressed('⚙️');
  pressed('⚙️');
  pressed('Save to Drive');
  await asks();
  pressed('Restore from Drive');
  await vi.waitFor(() => expect(says().said).toMatch(/Press Restore from Drive again/));
  pressed('Save to Drive');
  await asks();
  expect(copies()).toEqual([theirs]);

  pressed('Save to Drive');
  await vi.waitFor(() => expect(says().said).toMatch(/^Saved to your Google Drive, replacing the backup from /));
  expect(JSON.parse(copies()[0] ?? '')).toMatchObject({ keys: { search: { favourites: [{ label: 'Mine' }] } } });
});

/** Something of the reader's that a new device has after one press there, by its key. */
const PRESSED = { [KEYS.view]: '"calendar"' };
const PGSHARP = { 'pgsharp:filters': '[{"label":"Mine"}]' };

test.each([
  ['Pokédex marks and filters', PRESSED, {}],
  ['Pokémon, Pokédex marks and filters', PRESSED, { inventory: KEPT }],
  ['Pokédex marks, filters and settings', PGSHARP, {}],
])('a save that would lose the %s in Drive names them, and waits for a second press', async (lost, here, databases) => {
  const theirs = backupOf(
    {
      events: { view: 'cards' },
      pokedex: { marks: { shiny: ['BULBASAUR'] } },
      search: { favourites: [{ label: 'Theirs' }] },
    },
    databases,
  );

  google.save(theirs);
  Object.entries(here).forEach(([key, value]) => storage.setItem(key, value));

  const { pressed, says } = openSettings();

  pressed('Save to Drive');
  await vi.waitFor(() => expect(says().said).toMatch(/Press Save to Drive again to replace it\.$/));
  expect(says().said).toContain(` with ${lost} in it, and this browser has none saved.`);
  expect(google.copies.get('copy-1')?.text).toBe(theirs);

  pressed('Save to Drive');
  await vi.waitFor(() => expect(says().said).toMatch(/^Saved to your Google Drive, replacing the backup from /));
  expect(google.copies.get('copy-1')?.text).not.toBe(theirs);
});

test('a copy in Drive with nothing this browser has none of is saved over on one press', async () => {
  google.save(backupOf({ search: { favourites: [{ label: 'Theirs' }] }, pgsharp: { filters: [] } }));
  storage.setItem(FILTERS, '[{"label":"Mine"}]');

  const { pressed, says } = openSettings();

  pressed('Save to Drive');
  await vi.waitFor(() => expect(says().said).toMatch(/^Saved to your Google Drive, replacing the backup from /));
});

test('a copy another device saves to Drive before the second press is asked about as well', async () => {
  google.save(backupOf({}, { inventory: KEPT }));
  storage.setItem(FILTERS, '[{"label":"Mine"}]');

  const { pressed, says } = openSettings();

  pressed('Save to Drive');
  await vi.waitFor(() => expect(says().said).toMatch(SAVED));

  const newer = backupOf({}, { inventory: BROUGHT });

  google.save(newer, 'copy-1');
  pressed('Save to Drive');
  await vi.waitFor(() => expect(says().said).toMatch(/\b24 Nov 2099\b|\bNov 24, 2099\b/));
  expect(says().said).toMatch(/Press Save to Drive again to replace it\.$/);
  expect(google.copies.get('copy-1')?.text).toBe(newer);

  pressed('Save to Drive');
  await vi.waitFor(() => expect(says().said).toMatch(/^Saved to your Google Drive, replacing the backup from /));
});

test('a save over a copy in Drive that is no backup is not asked about', async () => {
  google.save('Milk, eggs');
  storage.setItem(FILTERS, '[{"label":"Mine"}]');

  const { pressed, says } = openSettings();

  pressed('Save to Drive');
  await vi.waitFor(() => expect(says().said).toMatch(/^Saved to your Google Drive, replacing the backup from /));
});

test.each([
  ['a later version', { ...JSON.parse(backupOf({})), version: 5 }],
  ['a database this version does not know', JSON.parse(backupOf({}, { later: KEPT }))],
])('a save over a backup in Drive with %s says to reload, and waits for a second press', async (_, newer) => {
  const theirs = JSON.stringify(newer);

  google.save(theirs);
  storage.setItem(FILTERS, '[{"label":"Mine"}]');

  const asked = vi.fn(google.fetch);
  const main = 'https://pogo-utils.com/src/main.js';

  vi.stubGlobal('fetch', asked);
  Object.assign(document, {
    querySelectorAll: (selector: string) => (selector.startsWith('script') ? [{ src: main }] : []),
  });

  const { pressed, says } = openSettings();

  pressed('Save to Drive');
  await vi.waitFor(() =>
    expect(says()).toEqual({
      said: expect.stringMatching(
        /, saved by a newer version of this site\. Reload this page to update it, or press Save to Drive again to replace the backup\.$/,
      ),
      failed: false,
    }),
  );
  expect(says().said).toMatch(SAVED);
  expect(google.copies.get('copy-1')?.text).toBe(theirs);

  // Past the browser's cache, from which the reload would otherwise take the version that is open.
  expect(asked).toHaveBeenCalledWith(main, expect.objectContaining({ cache: 'reload' }));

  pressed('Save to Drive');
  await vi.waitFor(() => expect(says().said).toMatch(/^Saved to your Google Drive, replacing the backup from /));
  expect(google.copies.get('copy-1')?.text).not.toBe(theirs);
});

test('a browser with nothing of the reader’s saved leaves the copy in Drive alone', async () => {
  google.save('theirs');

  // What the site notes for itself on a first visit.
  storage.setItem(KEYS.seen, '{}');

  const { pressed, says } = openSettings();

  pressed('Save to Drive');
  await vi.waitFor(() =>
    expect(says()).toEqual({
      said: 'This browser has nothing saved yet, so your Google Drive was left as it was.',
      failed: false,
    }),
  );
  expect([...google.copies.values()].map(({ text }) => text)).toEqual(['theirs']);
  expect(google.signIns).toBe(0);
});

test('a Drive with no copy in it says so', async () => {
  const { pressed, says } = openSettings();

  pressed('Restore from Drive');
  await vi.waitFor(() =>
    expect(says()).toEqual({ said: 'Your Google Drive has no backup from this site yet.', failed: false }),
  );
});

test('a save or a restore that fails says why, and can be pressed again', async () => {
  storage.setItem(FILTERS, '[{"label":"Mine"}]');

  const { pressed, says, reads } = openSettings();

  google.refuses = { window: 'popup_closed' };
  pressed('Save to Drive');
  await vi.waitFor(() =>
    expect(says()).toEqual({
      said: 'Could not save to Google Drive: the Google sign-in was not finished.',
      failed: true,
    }),
  );
  pressed('Restore from Drive');
  await vi.waitFor(() =>
    expect(says()).toEqual({
      said: 'Could not restore from Google Drive: the Google sign-in was not finished.',
      failed: true,
    }),
  );
  expect(reads()).toEqual(['Export', 'Import', 'Save to Drive', 'Restore from Drive']);

  google.refuses = null;
  google.save('Milk, eggs');
  pressed('Restore from Drive');
  await vi.waitFor(() => expect(says().said).toMatch(/again/));
  pressed('Restore from Drive');
  await vi.waitFor(() =>
    expect(says()).toEqual({ said: 'Could not restore from Google Drive: it is not a backup file.', failed: true }),
  );
  expect(storage.snapshot()).toEqual({ [FILTERS]: '[{"label":"Mine"}]' });
});
