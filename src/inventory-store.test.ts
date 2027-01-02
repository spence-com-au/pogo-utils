/**
 * The inventory store's own wiring: that a read reaches the phone for the export at its path, hands the bytes to the
 * converter and the fetched game master, and lands the rows — that a failed read keeps the underlying reason — and
 * that each phone the phone store comes to hold is read, but not the one a battle hands back, and that the latest read
 * is kept in IndexedDB for the next visit, as is a folder picked where the browser can keep one, its export read again
 * once it has changed. The converter and the game master are stood in for, since `snapshot.test.mts` holds the
 * conversion itself, and so are the browser's folder picker and where the picked folder is kept, a folder handle being
 * no value fake-indexeddb can hold.
 */

import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { restoreBackup, writeBackup } from './backup.js';
import type { Phone } from './core/browser/webusb.js';
import { inStore } from './indexed-db.js';
import { DEMO_SERIAL, PhoneStore } from './phone-store.js';
import { installFakeStorage } from './testing/storage.js';

const mocks = vi.hoisted(() => ({
  loadChunk: vi.fn(),
  gameData: vi.fn(),
  parseSnapshot: vi.fn(),
  rowsOf: vi.fn(),
  pickFolder: vi.fn(),
  keptFolder: vi.fn(),
  keepFolder: vi.fn(),
  markHeld: vi.fn(),
}));

vi.mock('./chunks.js', () => ({ loadChunk: mocks.loadChunk }));
vi.mock('./core/browser/fetch.js', () => ({ gameData: mocks.gameData }));
vi.mock('./export-file.js', async (actual) => ({
  ...(await actual<typeof import('./export-file.js')>()),
  pickFolder: mocks.pickFolder,
  keptFolder: mocks.keptFolder,
  keepFolder: mocks.keepFolder,
}));
vi.mock('./pokedex/held.js', () => ({ markHeld: mocks.markHeld }));
vi.mock('./inventory/snapshot.mts', async (actual) => ({
  ...(await actual<typeof import('./inventory/snapshot.mts')>()),
  parseSnapshot: mocks.parseSnapshot,
  rowsOf: mocks.rowsOf,

  // Most of the snapshots here have no tags.
  tagNamesOf: ({ tags = [] }: { tags?: { name: string }[] }) => tags.map(({ name }) => name),
}));

const { InventoryStore, inventoryStore } = await import('./inventory-store.js');
type KeptChannel = import('./inventory-store.js').KeptChannel;
const EXPORT = '/storage/emulated/0/Download/PGSharp/PGSStats.json';

/** What a read says where the site could not load what it reads with, which is no fault of the export. */
const NOT_LOADED =
  'The site could not load what it needs to read your Pokémon. Check your connection and try again, or load the page ' +
  'again.';

/** A phone whose shell answers each `cat` through `shell`, recording what it was asked to read. */
function phone(shell: (args: readonly string[]) => Promise<Uint8Array>, serial = 'A') {
  const asked: string[][] = [];
  const transport = {
    state: async () => 'device' as const,

    // MediaStore and `stat` find the export where PGSharp writes it by default; what is asked of the export itself is
    // recorded.
    shell: (args: readonly string[]) =>
      args[0] === 'content'
        ? Promise.resolve(bytes(`Row: 0 _data=${EXPORT}\n`))
        : args[0] === 'stat'
          ? Promise.resolve(bytes(`1795785573 ${EXPORT}\n`))
          : (asked.push([...args]), shell(args)),
    screencap: async () => new Uint8Array(),
  };

  const device = {
    name: serial,
    serial,
    transport,
    close: () => Promise.resolve(),
    disconnected: new Promise<void>(() => {}),
  } as unknown as Phone;

  return { asked, phone: device };
}

/** A shell whose one read waits for `release`, for a test to land it when it says. */
function held() {
  let release: (bytes: Uint8Array) => void = () => {};
  const shell = () => new Promise<Uint8Array>((resolve) => (release = resolve));

  return { shell, release: (text: string) => release(bytes(text)) };
}

const bytes = (text: string) => new TextEncoder().encode(text);

/** Until the read under way lands, which a hold starts without handing back to wait on. */
const landed = (store: InstanceType<typeof InventoryStore>) =>
  vi.waitFor(() => expect(store.status.state).not.toBe('reading'));

/** Until `asked` has reached the phone, past the reader module's import, so its read can be released. */
const reached = (asked: readonly unknown[]) => vi.waitFor(() => expect(asked).toHaveLength(1));

let phones: PhoneStore;

/** Until a store started from nothing, as the next visit's is, restores the rows `rows`. */
const kept = (rows: unknown) =>
  vi.waitFor(async () => {
    const next = new InventoryStore(new PhoneStore());

    await next.restore();
    expect(next.rows).toStrictEqual(rows);

    return next;
  });

/** The picked folder kept for the next visit, as `keepFolder` left it. */
let keptPick: unknown = null;

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  phones = new PhoneStore();
  keptPick = null;
  mocks.loadChunk.mockImplementation((load: () => Promise<unknown>) => load());
  mocks.parseSnapshot.mockReturnValue({});
  mocks.gameData.mockResolvedValue({});
  mocks.rowsOf.mockReturnValue([{ dex: 25 }]);
  mocks.keptFolder.mockImplementation(() => Promise.resolve(keptPick));
  mocks.keepFolder.mockImplementation((value: unknown) => {
    keptPick = value;

    return Promise.resolve();
  });
});

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

test('a read reaches the phone for the export, converts it, and lands the rows', async () => {
  const rows = [{ dex: 25 }, { dex: 1 }];
  const snapshot = { box: [], account: { name: 'Alice' } };

  mocks.parseSnapshot.mockReturnValue(snapshot);
  mocks.gameData.mockResolvedValue({ forms: [] });
  mocks.rowsOf.mockReturnValue(rows);

  const store = new InventoryStore(phones);
  const { asked, phone: device } = phone(async () => bytes('the export'));

  await store.read(device);

  expect(asked).toStrictEqual([['cat', `'${EXPORT}'`]]);
  expect(mocks.parseSnapshot).toHaveBeenCalledWith('the export');
  expect(mocks.rowsOf).toHaveBeenCalledWith(snapshot, { forms: [] });
  expect(store.rows).toStrictEqual(rows);

  // The trainer is read off the same parsed snapshot as the rows, through the real `trainerOf`.
  expect(store.trainer).toEqual({ name: 'Alice' });
  expect(store.status).toStrictEqual({ state: 'idle' });
});

test('an export older than the account block lands without a trainer', async () => {
  const store = new InventoryStore(phones);
  await store.read(phone(async () => bytes('the export')).phone);

  expect(store.rows).toStrictEqual([{ dex: 25 }]);
  expect(store.trainer).toBeNull();
});

test('clear forgets the trainer along with the rows', async () => {
  mocks.parseSnapshot.mockReturnValue({ account: { name: 'Alice' } });

  const store = new InventoryStore(phones);
  await store.read(phone(async () => bytes('the export')).phone);

  expect(store.trainer).toEqual({ name: 'Alice' });

  await store.clear();
  expect(store.trainer).toBeNull();
});

test('a read of a held phone that cannot reach the export keeps the reason and offers the export hint', async () => {
  const store = new InventoryStore(phones);
  const { phone: device } = phone(async () => {
    throw new Error('cat: No such file or directory');
  });

  await phones.hold(device);
  await landed(store);

  expect(store.status).toStrictEqual({
    state: 'failed',
    reason:
      'Could not read the export off the phone: cat: No such file or directory. ' +
      'Turn on PGSharp’s inventory export if it is off.',
  });
  expect(mocks.parseSnapshot).not.toHaveBeenCalled();
});

test('a corrupt export or a failed game master fails without the export-off hint', async () => {
  mocks.parseSnapshot.mockImplementation(() => {
    throw new Error('Unexpected token');
  });

  const store = new InventoryStore(phones);
  const { phone: device } = phone(async () => bytes('not json'));

  await phones.hold(device);
  await landed(store);

  expect(store.status).toStrictEqual({ state: 'failed', reason: 'Could not read the inventory: Unexpected token.' });
});

test('a file that cannot be opened fails with the reason', async () => {
  const store = new InventoryStore(phones);
  const file = new Blob(['the export']);

  file.text = () => Promise.reject(new Error('permission denied'));
  await store.open(file);

  expect(store.status).toStrictEqual({ state: 'failed', reason: 'Could not open that file: permission denied.' });
  expect(mocks.parseSnapshot).not.toHaveBeenCalled();
});

test.each([
  ['reader chunk', mocks.loadChunk],
  ['game master', mocks.gameData],
])('a %s that fails to load fails the read in plain words, and tells the console why', async (_, fetched) => {
  const told = vi.spyOn(console, 'error').mockImplementation(() => {});
  fetched.mockRejectedValue(new Error('Failed to fetch dynamically imported module'));

  const store = new InventoryStore(phones);

  await store.open(new Blob(['the export']));

  expect(store.status).toStrictEqual({ state: 'failed', reason: NOT_LOADED });
  expect(told).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Failed to fetch dynamically imported module'));
});

/**
 * Has an update take away what reads an export, as `loadChunk` has it: the page loads itself again once the export is
 * carried, which is when this answers, and the failure is thrown where it is not.
 */
function updated(): Promise<void> {
  vi.spyOn(console, 'error').mockImplementation(() => {});

  return new Promise((reloading) => {
    mocks.loadChunk.mockImplementation(async (_: unknown, carry: () => Promise<boolean>) => {
      if (!(await carry())) {
        throw new Error('Failed to fetch dynamically imported module');
      }

      reloading();

      return new Promise(() => {});
    });
  });
}

/** The next document's store, with what reads an export to be had again. */
async function reloaded() {
  mocks.loadChunk.mockImplementation((load: () => Promise<unknown>) => load());

  const next = new InventoryStore(new PhoneStore());

  await Promise.all([next.restore(), next.resume()]);

  return next;
}

test('an export opened after an update is read once the page has loaded itself again, and only then', async () => {
  numbered();

  const store = new InventoryStore(phones);
  await store.open(new Blob(['1']));

  const reloading = updated();
  void store.open(new Blob(['2']));
  await reloading;

  const next = await reloaded();
  expect(next.rows).toStrictEqual([{ dex: 2 }]);
  expect(next.resumed).toBe(true);
  await kept([{ dex: 2 }]);

  // What is kept by then is a newer one, as another tab reads it.
  await store.open(new Blob(['3']));

  const later = await reloaded();
  expect(later.rows).toStrictEqual([{ dex: 3 }]);
  expect(later.resumed).toBe(false);
});

test('an export the browser would not carry over the reload after an update fails in plain words', async () => {
  const store = new InventoryStore(phones);

  void updated();
  vi.stubGlobal('indexedDB', undefined);
  await store.open(new Blob(['the export']));
  expect(store.status).toStrictEqual({ state: 'failed', reason: NOT_LOADED });
});

test('a Forget before or after an export is carried over a reload keeps it from being opened', async () => {
  const store = new InventoryStore(phones);

  void updated();

  const opening = store.open(new Blob(['the export']));
  await store.clear();
  expect(await opening).toBe(false);
  expect((await reloaded()).resumed).toBe(false);

  void updated();
  void store.open(new Blob(['the export']));
  await vi.waitFor(async () => expect(await inStore('inventory', 'export', 'readonly', (at) => at.count())).toBe(1));
  await store.clear();
  expect((await reloaded()).resumed).toBe(false);
});

test('a failed read keeps the rows the last one landed', async () => {
  const store = new InventoryStore(phones);
  await store.open(new Blob(['the export']));

  const { phone: device } = phone(async () => {
    throw new Error('closed');
  });

  await phones.hold(device);
  await landed(store);

  expect(store.status.state).toBe('failed');
  expect(store.rows).toStrictEqual([{ dex: 25 }]);
});

test('a read already under way is left to finish rather than started again', async () => {
  const store = new InventoryStore(phones);
  const wait = held();
  const { asked, phone: device } = phone(wait.shell);

  const first = store.read(device);
  expect(store.status.state).toBe('reading');

  await store.read(device);
  await reached(asked);
  wait.release('the export');
  await first;

  expect(asked).toHaveLength(1);
  expect(store.rows).toStrictEqual([{ dex: 25 }]);
});

test('clear forgets what was read', async () => {
  const store = new InventoryStore(phones);
  await store.read(phone(async () => bytes('the export')).phone);
  expect(store.rows).not.toBeNull();

  store.clear();
  expect(store.rows).toBeNull();
  expect(store.status).toStrictEqual({ state: 'idle' });
});

/** Holds `next` as the page does the phone a battle hands back, and drives it as Send to phone does. */
async function battleAndSend(next: Phone) {
  phones.lend();
  await phones.hold(next);
  await phones.using(async () => {});
}

test('a phone held or lent as it is forgotten is read again only when asked, and another one is read', async () => {
  const store = new InventoryStore(phones);
  const { asked, phone: device } = phone(async () => bytes('the export'));

  await phones.hold(device);
  await landed(store);
  await store.clear();
  await battleAndSend(device);
  expect(store.status).toStrictEqual({ state: 'idle' });

  // An opened file leaves no phone named as the last one read.
  await store.open(new Blob(['the export']));
  await store.clear();
  await battleAndSend(device);
  expect(store.status).toStrictEqual({ state: 'idle' });

  phones.lend();
  await store.clear();
  await phones.hold(device);
  expect(store.status).toStrictEqual({ state: 'idle' });
  expect(store.rows).toBeNull();
  expect(asked).toHaveLength(1);

  await store.read(device);
  expect(store.rows).toStrictEqual([{ dex: 25 }]);
  await store.clear();

  await phones.hold(phone(async () => bytes('the export'), 'B').phone);
  await landed(store);
  expect(store.rows).toStrictEqual([{ dex: 25 }]);
});

test('a read a clear overtook does not land over the cleared inventory', async () => {
  const store = new InventoryStore(phones);
  const wait = held();

  const { asked, phone: device } = phone(wait.shell);

  const reading = store.read(device);
  await reached(asked);
  store.clear();
  wait.release('the export');
  await reading;

  expect(store.rows).toBeNull();
  expect(store.status).toStrictEqual({ state: 'idle' });
});

test("a newer read lands and an older one it overtook is dropped, the phone's or a file's", async () => {
  mocks.rowsOf.mockReturnValueOnce([{ dex: 1 }]).mockReturnValue([{ dex: 25 }]);

  const store = new InventoryStore(phones);
  const wait = held();

  const { asked, phone: device } = phone(wait.shell);

  const reading = store.read(device);
  await reached(asked);
  await store.open(new Blob(['the export']));
  wait.release('the export');
  await reading;

  expect(store.rows).toStrictEqual([{ dex: 1 }]);
});

test('an opened export converts the same way as a read off a phone', async () => {
  const rows = [{ dex: 25 }];
  const snapshot = { box: [] };

  mocks.parseSnapshot.mockReturnValue(snapshot);
  mocks.gameData.mockResolvedValue({ forms: [] });
  mocks.rowsOf.mockReturnValue(rows);

  const store = new InventoryStore(phones);
  await store.open(new Blob(['the export']));

  expect(mocks.parseSnapshot).toHaveBeenCalledWith('the export');
  expect(mocks.rowsOf).toHaveBeenCalledWith(snapshot, { forms: [] });
  expect(store.rows).toStrictEqual(rows);
});

test('an opened file that is not an export fails without the export-off hint', async () => {
  mocks.parseSnapshot.mockImplementation(() => {
    throw new Error('Unexpected token');
  });

  const store = new InventoryStore(phones);
  await store.open(new Blob(['not json']));

  expect(store.status).toStrictEqual({ state: 'failed', reason: 'Could not read the inventory: Unexpected token.' });
});

test('each phone held is read, without being asked', async () => {
  const store = new InventoryStore(phones);
  const a = phone(async () => bytes('the export'), 'A');
  const b = phone(async () => bytes('the export'), 'B');

  await phones.hold(a.phone);
  await landed(store);
  await phones.hold(b.phone);
  await landed(store);

  expect(a.asked).toStrictEqual([['cat', `'${EXPORT}'`]]);
  expect(b.asked).toStrictEqual([['cat', `'${EXPORT}'`]]);
  expect(store.rows).toStrictEqual([{ dex: 25 }]);
});

test('the phone a battle hands back, the serial last read, is not read again', async () => {
  const store = new InventoryStore(phones);
  const lent = phone(async () => bytes('the export'), 'A');
  const back = phone(async () => bytes('the export'), 'A');

  await phones.hold(lent.phone);
  await landed(store);
  phones.release();
  await phones.hold(back.phone);
  await landed(store);

  expect(lent.asked).toHaveLength(1);
  expect(back.asked).toHaveLength(0);
});

test('a file opened over a phone held or lent stays through a send and a battle, till it is held anew', async () => {
  const store = new InventoryStore(phones);
  const { asked, phone: device } = phone(async () => bytes('off the phone'));

  await phones.hold(device);
  await landed(store);
  mocks.rowsOf.mockReturnValue([{ dex: 150 }]);

  await store.open(new Blob(['a file']));
  await battleAndSend(device);
  expect(store.status).toStrictEqual({ state: 'idle' });

  phones.lend();
  await store.open(new Blob(['a file']));
  await phones.hold(device);
  expect(store.status).toStrictEqual({ state: 'idle' });
  expect(store.rows).toStrictEqual([{ dex: 150 }]);
  expect(asked).toHaveLength(1);

  // Unplugged, say, and plugged in again.
  phones.release();
  await phones.hold(device);
  await landed(store);
  expect(asked).toHaveLength(2);
});

test('a read asked for over an opened file, and cut off by a battle, is made as the phone is handed back', async () => {
  const store = new InventoryStore(phones);
  const { asked, phone: device } = phone(async () => bytes('off the phone'));

  await phones.hold(device);
  await landed(store);
  await store.open(new Blob(['a file']));

  mocks.gameData.mockRejectedValueOnce(new Error('the transport closed'));
  const reading = store.read(device);
  phones.lend();
  await reading;
  await phones.hold(device);
  await landed(store);
  expect(asked).toHaveLength(3);
});

test('a phone connected again through the phone button is read again, and a new one only once', async () => {
  const store = new InventoryStore(phones);
  const first = phone(async () => bytes('the export'), 'A');
  const again = phone(async () => bytes('the export'), 'A');

  // What `connectPhone` does: hold, then read.
  await phones.hold(first.phone);
  await store.read(first.phone);
  await landed(store);
  phones.release();
  await phones.hold(again.phone);
  await store.read(again.phone);
  await landed(store);

  expect(first.asked).toHaveLength(1);
  expect(again.asked).toHaveLength(1);
});

test('a read cut off by the phone being lent says nothing, and the phone handed back is read', async () => {
  const store = new InventoryStore(phones);
  const lent = phone(() => Promise.reject(new Error('the transport closed')), 'A');
  const back = phone(async () => bytes('the export'), 'A');

  // Taken out of the store before the read fails, as `lend` takes it before closing it.
  await store.read(lent.phone);

  expect(store.status).toStrictEqual({ state: 'idle' });
  expect(store.rows).toBeNull();

  await phones.hold(back.phone);
  await landed(store);

  expect(back.asked).toHaveLength(1);
  expect(store.rows).toStrictEqual([{ dex: 25 }]);
});

test('the rows stay once the phone they were read off is let go', async () => {
  const store = new InventoryStore(phones);

  await phones.hold(phone(async () => bytes('the export')).phone);
  await landed(store);
  phones.release();

  expect(store.rows).toStrictEqual([{ dex: 25 }]);
});

test('the demo phone being let go drops its made-up rows, with nothing kept and nothing to restore', async () => {
  const store = new InventoryStore(phones);

  await phones.hold(phone(async () => bytes('the demo export'), DEMO_SERIAL).phone);
  await landed(store);
  expect(store.rows).toStrictEqual([{ dex: 25 }]);

  phones.release();
  await vi.waitFor(() => expect(store.rows).toBeNull());

  const next = new InventoryStore(new PhoneStore());
  await next.restore();
  expect(next.rows).toBeNull();

  // The demo wrote nothing, and dropping it writes nothing either, so the database is not left behind.
  expect(await indexedDB.databases()).toEqual([]);
});

test("the demo phone's rows stay through its battle, and go where it does not come back from one", async () => {
  const store = new InventoryStore(phones);

  await phones.hold(phone(async () => bytes('the demo export'), DEMO_SERIAL).phone);
  await landed(store);
  phones.lend();
  expect(store.rows).toStrictEqual([{ dex: 25 }]);

  phones.returned();
  expect(store.rows).toBeNull();
});

test('a real export kept before the demo is brought back when the demo is let go', async () => {
  mocks.rowsOf
    .mockReturnValueOnce([{ dex: 150 }])
    .mockReturnValueOnce([{ dex: 25 }])
    .mockReturnValue([{ dex: 150 }]);
  const store = new InventoryStore(phones);

  // Opening a file writes the real export to IndexedDB and shows the real rows.
  await store.open(new Blob(['the real export']));
  expect(store.rows).toStrictEqual([{ dex: 150 }]);

  // While the demo is held it covers the real rows in memory, but the kept copy in IndexedDB is left alone.
  await phones.hold(phone(async () => bytes('the demo export'), DEMO_SERIAL).phone);
  await landed(store);
  expect(store.rows).toStrictEqual([{ dex: 25 }]);

  // Letting the demo go restores the real export off IndexedDB, rather than wiping it the way a Forget would.
  phones.release();
  await vi.waitFor(() => expect(store.rows).toStrictEqual([{ dex: 150 }]));

  // And the next visit still finds it.
  const next = new InventoryStore(new PhoneStore());
  await next.restore();
  expect(next.rows).toStrictEqual([{ dex: 150 }]);
});

test('a file opened while the demo is held stays when the demo is let go, with no demo-drop in between', async () => {
  mocks.rowsOf.mockReturnValueOnce([{ dex: 25 }]).mockReturnValue([{ dex: 150 }]);
  const store = new InventoryStore(phones);

  // Hold the demo first — this leaves #serial = DEMO_SERIAL.
  await phones.hold(phone(async () => bytes('the demo export'), DEMO_SERIAL).phone);
  await landed(store);
  expect(store.rows).toStrictEqual([{ dex: 25 }]);

  // Open a file while the demo is still held. The file read must reset #serial off the demo, so that letting the demo
  // go sees #serial as null and does not fire the demo-drop (which would flicker the file's rows to null and back).
  await store.open(new Blob(['the real export']));
  expect(store.rows).toStrictEqual([{ dex: 150 }]);

  phones.release();

  // No flicker: the rows stay as they were between the release and the subscribe handler, since the handler does
  // nothing with #serial reset to null.
  expect(store.rows).toStrictEqual([{ dex: 150 }]);

  // Give any stray async work a tick to settle, then confirm the rows are still the file's.
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(store.rows).toStrictEqual([{ dex: 150 }]);
});

test('a real phone let go after the demo keeps its rows: the demo-clear is tied to the demo serial alone', async () => {
  const store = new InventoryStore(phones);

  await phones.hold(phone(async () => bytes('the demo export'), DEMO_SERIAL).phone);
  await landed(store);

  // The real phone replaces the demo in one step, so the store never sees phone=null with #serial=DEMO_SERIAL.
  await phones.hold(phone(async () => bytes('the real export'), 'A').phone);
  await landed(store);
  phones.release();

  expect(store.rows).toStrictEqual([{ dex: 25 }]);
});

test('a real phone that fails to read over the demo drops the demo rows for the kept copy', async () => {
  mocks.rowsOf
    .mockReturnValueOnce([{ dex: 150 }])
    .mockReturnValueOnce([{ dex: 25 }])
    .mockReturnValue([{ dex: 150 }]);
  const store = new InventoryStore(phones);

  await store.open(new Blob(['the real export']));
  await phones.hold(phone(async () => bytes('the demo export'), DEMO_SERIAL).phone);
  await landed(store);
  expect(store.rows).toStrictEqual([{ dex: 25 }]);

  // The real phone replaces the demo in one step, and its read fails.
  await phones.hold(
    phone(async () => {
      throw new Error('cat: No such file or directory');
    }, 'A').phone,
  );
  await landed(store);

  expect(store.status.state).toBe('failed');
  await vi.waitFor(() => expect(store.rows).toStrictEqual([{ dex: 150 }]));
});

test('a real phone that fails to read over the demo, with nothing kept, leaves no rows', async () => {
  const store = new InventoryStore(phones);

  await phones.hold(phone(async () => bytes('the demo export'), DEMO_SERIAL).phone);
  await landed(store);
  expect(store.rows).toStrictEqual([{ dex: 25 }]);

  await phones.hold(
    phone(async () => {
      throw new Error('cat: No such file or directory');
    }, 'A').phone,
  );
  await landed(store);

  expect(store.rows).toBeNull();
  expect(store.trainer).toBeNull();
  expect(store.readAt).toBeNull();
});

test('the demo phone export is not kept in IndexedDB, even while the demo is still held', async () => {
  const store = new InventoryStore(phones);

  await phones.hold(phone(async () => bytes('the demo export'), DEMO_SERIAL).phone);
  await landed(store);

  const next = new InventoryStore(new PhoneStore());
  await next.restore();
  expect(next.rows).toBeNull();

  // Nothing was ever written, so the database is not left behind either.
  expect(await indexedDB.databases()).toEqual([]);
});

/**
 * Two tabs' stores, each sharing what it keeps with the other over a channel of their own, as the page's do, and
 * everything either has told on it.
 */
function tabs() {
  const name = `inventory-${crypto.randomUUID()}`;
  const listening = new BroadcastChannel(name);
  const channels = [listening];
  const told: unknown[] = [];

  listening.addEventListener('message', ({ data }) => told.push(data));

  const open = (store: InstanceType<typeof InventoryStore>) => {
    const channel = new BroadcastChannel(name);

    channels.push(channel);
    store.share(channel as KeptChannel);
    return store;
  };

  onTestFinished(() => channels.forEach((channel) => channel.close()));

  return { first: open(new InventoryStore(phones)), second: open(new InventoryStore(new PhoneStore())), told };
}

test('a read kept in one tab shows in another, and a Forget in one forgets in the other', async () => {
  const { first, second } = tabs();

  mocks.rowsOf.mockReturnValue([{ dex: 150 }]);
  await first.read(phone(async () => bytes('the export')).phone);

  await vi.waitFor(() => expect(second.rows).toStrictEqual([{ dex: 150 }]));
  expect(second.readAt).toBe(first.readAt);

  await second.clear();

  await vi.waitFor(() => expect(first.rows).toBeNull());
  expect(first.readAt).toBeNull();
  expect(first.folder).toBeNull();
});

test('a Forget in one tab has the tab with the phone leave it unread through a battle and a send', async () => {
  const { first, second } = tabs();
  const { asked, phone: device } = phone(async () => bytes('the export'));

  await phones.hold(device);
  await vi.waitFor(() => expect(second.rows).toStrictEqual([{ dex: 25 }]));
  await second.clear();
  await vi.waitFor(() => expect(first.rows).toBeNull());
  await battleAndSend(device);

  expect(first.status).toStrictEqual({ state: 'idle' });
  expect(asked).toHaveLength(1);
});

test('a file opened in one tab has the tab with the phone leave it unread, and a read off the phone does not', async () => {
  const { first, second } = tabs();
  const { asked, phone: device } = phone(async () => bytes('the export'));

  await phones.hold(device);
  await vi.waitFor(() => expect(second.rows).toStrictEqual([{ dex: 25 }]));

  mocks.rowsOf.mockReturnValue([{ dex: 150 }]);
  await second.open(new Blob(['the file']));
  await vi.waitFor(() => expect(first.rows).toStrictEqual([{ dex: 150 }]));

  // What the phone turn tells the tab the phone goes to next.
  expect(phones.unread).toBe(device.serial);
  expect(asked).toHaveLength(1);

  // Refresh, in the tab with the phone.
  mocks.rowsOf.mockReturnValue([{ dex: 25 }]);
  await first.read(device);
  expect(phones.unread).toBeNull();
  await vi.waitFor(() => expect(second.rows).toStrictEqual([{ dex: 25 }]));

  mocks.rowsOf.mockReturnValue([{ dex: 1 }]);
  await second.read(phone(async () => bytes('the export of another')).phone);
  await vi.waitFor(() => expect(first.rows).toStrictEqual([{ dex: 1 }]));
  expect(phones.unread).toBeNull();
});

test('a phone another tab left unread is not read as it is held here, until asked', async () => {
  const store = new InventoryStore(phones);
  const { asked, phone: device } = phone(async () => bytes('the export'));

  // As the phone turn does, coming here with the phone still in the other tab.
  phones.unread = device.serial;
  await phones.hold(device);
  await battleAndSend(device);
  expect(store.status).toStrictEqual({ state: 'idle' });
  expect(asked).toHaveLength(0);

  await store.read(device);
  expect(phones.unread).toBeNull();
  expect(store.rows).toStrictEqual([{ dex: 25 }]);
});

test('a kept copy a site backup restored in one tab shows in another, which tells nobody in turn', async () => {
  const { first, second, told } = tabs();
  const copy = { text: 'the export in the backup', at: 1_000 };

  await inStore('inventory', 'export', 'readwrite', (store) => store.put(copy, 'latest'));
  await first.restored(true);
  await vi.waitFor(() => expect(second.readAt).toBe(1_000));

  expect(first.readAt).toBe(1_000);
  expect(second.rows).toStrictEqual([{ dex: 25 }]);

  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(told).toStrictEqual([{ type: 'kept', file: true }]);
});

test.each(['first', 'second'] as const)(
  'the tab with the phone leaves it unread for a site backup imported in the %s one, where it has an export in it',
  async (importing) => {
    const both = tabs();
    const { asked, phone: device } = phone(async () => bytes('the export'));

    await phones.hold(device);
    await vi.waitFor(() => expect(both.second.rows).toStrictEqual([{ dex: 25 }]));

    await both[importing].restored(false);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(phones.unread).toBeNull();

    // What the phone turn tells the tab the phone goes to next.
    await both[importing].restored(true);
    await vi.waitFor(() => expect(phones.unread).toBe(device.serial));
    await battleAndSend(device);
    expect(asked).toHaveLength(1);

    // Refresh, in the tab with the phone.
    await both.first.read(device);
    expect(phones.unread).toBeNull();
    await both.first.written;
  },
);

test('a page brought back follows what another tab kept or forgot meanwhile, and else reads nothing', async () => {
  const store = new InventoryStore(phones);
  await store.open(new Blob(['the export']));
  await kept([{ dex: 25 }]);

  mocks.parseSnapshot.mockClear();
  await store.broughtBack();
  expect(mocks.parseSnapshot).not.toHaveBeenCalled();

  // Another tab, which this page has no channel to hear.
  const copy = { text: 'the export opened there', at: 1_000 };
  await inStore('inventory', 'export', 'readwrite', (exports) => exports.put(copy, 'latest'));
  await store.broughtBack();
  await vi.waitFor(() => expect(store.readAt).toBe(1_000));
  expect(mocks.parseSnapshot).toHaveBeenCalledExactlyOnceWith('the export opened there');

  await new InventoryStore(new PhoneStore()).clear();
  await store.broughtBack();
  expect(store.rows).toBeNull();
});

test('a page brought back keeps an export the browser would not, and the one shown if storage is refused', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const store = new InventoryStore(phones);
  await store.open(new Blob(['the export']));
  await kept([{ dex: 25 }]);

  vi.stubGlobal('indexedDB', undefined);
  await store.broughtBack();
  expect(store.rows).toStrictEqual([{ dex: 25 }]);

  mocks.rowsOf.mockReturnValue([{ dex: 1 }]);
  await store.open(new Blob(['the newer export']));
  await vi.waitFor(() => expect(store.unkept).toBe(true));

  vi.stubGlobal('indexedDB', new IDBFactory());
  await store.broughtBack();
  expect(store.rows).toStrictEqual([{ dex: 1 }]);
});

test('a page brought back keeps an export that lands while it looks at the kept copy', async () => {
  const store = new InventoryStore(phones);
  const looked = store.broughtBack();

  await store.open(new Blob(['the export']));
  expect(store.rows).toStrictEqual([{ dex: 25 }]);

  await looked;
  expect(store.rows).toStrictEqual([{ dex: 25 }]);
  await kept([{ dex: 25 }]);
});

test('a tab holding the demo phone keeps its rows, and one partway through a read lets the read land', async () => {
  const { first, second } = tabs();
  const demo = phone(async () => bytes('the demo export'), DEMO_SERIAL).phone;

  await phones.hold(demo);
  await landed(first);
  expect(first.rows).toStrictEqual([{ dex: 25 }]);

  mocks.rowsOf.mockReturnValue([{ dex: 150 }]);
  await second.open(new Blob(['the real export']));
  await second.clear();
  await new Promise((resolve) => setTimeout(resolve, 50));

  expect(first.rows, 'the demo phone’s rows, through a read and a Forget elsewhere').toStrictEqual([{ dex: 25 }]);

  phones.release();
  await vi.waitFor(() => expect(first.rows).toBeNull());

  const slow = held();
  const { asked, phone: device } = phone(slow.shell);
  const reading = first.read(device);

  await reached(asked);
  mocks.rowsOf.mockReturnValue([{ dex: 1 }]);
  await second.open(new Blob(['an export opened meanwhile']));
  await new Promise((resolve) => setTimeout(resolve, 50));

  expect(first.rows, 'nothing read in over the read under way').toBeNull();

  mocks.rowsOf.mockReturnValue([{ dex: 7 }]);
  slow.release('the export off the phone');
  await reading;

  expect(first.rows, 'the read this tab started, not the copy the other kept meanwhile').toStrictEqual([{ dex: 7 }]);

  // Which the other tab then shows in turn.
  await vi.waitFor(() => expect(second.rows).toStrictEqual([{ dex: 7 }]));
});

test('a tab whose own read fails shows what another tab kept meanwhile, but not over the demo phone’s rows', async () => {
  const { first, second } = tabs();

  /** Opens a file in the first tab that fails once the second has kept `rows` and the first has heard of it. */
  const failsAfter = async (rows: object[]) => {
    let fail = () => {};
    const text = new Promise<string>((_, reject) => (fail = () => reject(new Error('permission denied'))));
    const file = new Blob();

    file.text = () => text;

    const opening = first.open(file);

    mocks.rowsOf.mockReturnValue(rows);
    await second.open(new Blob(['a newer export']));
    await new Promise((resolve) => setTimeout(resolve, 50));
    fail();
    await opening;
    expect(first.status).toStrictEqual({ state: 'failed', reason: 'Could not open that file: permission denied.' });
  };

  await first.open(new Blob(['the export']));
  await failsAfter([{ dex: 150 }]);
  await vi.waitFor(() => expect(first.rows).toStrictEqual([{ dex: 150 }]));
  expect(first.readAt).toBe(second.readAt);

  mocks.rowsOf.mockReturnValue([{ dex: 999 }]);
  await phones.hold(phone(async () => bytes('the demo export'), DEMO_SERIAL).phone);
  await landed(first);
  await failsAfter([{ dex: 7 }]);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(first.rows).toStrictEqual([{ dex: 999 }]);

  phones.release();
  await vi.waitFor(() => expect(first.rows).toStrictEqual([{ dex: 7 }]));
});

test('a read that fails over the restore of what another tab kept has it restored again', async () => {
  const { first, second } = tabs();

  await first.open(new Blob(['the export']));
  await vi.waitFor(() => expect(second.rows).not.toBeNull());

  const restoring = new Promise<void>((resolve) => {
    const stop = first.subscribe(() => {
      if (first.restoring) {
        stop();
        resolve();
      }
    });
  });

  mocks.rowsOf.mockReturnValue([{ dex: 150 }]);
  await second.open(new Blob(['a newer export']));
  await restoring;

  const file = new Blob();
  file.text = () => Promise.reject(new Error('permission denied'));
  await first.open(file);

  await vi.waitFor(() => expect(first.rows).toStrictEqual([{ dex: 150 }]));
});

/**
 * Two tabs, as `tabs`, the first asking whether Bob's export replaces Alice's as the second replaces them with
 * Carol's.
 */
async function askedAsReplaced() {
  const { first, second, told } = tabs();

  parsed({ alice: 'Alice', bob: 'Bob', carol: 'Carol' });
  await first.open(new Blob(['alice']));

  const reading = first.open(new Blob(['bob']));
  await prompted(first);

  void second.open(new Blob(['carol']));
  await prompted(second);
  second.answerReplace(true);
  await vi.waitFor(() => expect(told).toHaveLength(2));

  return { first, second, reading };
}

test('Replace asks again where another tab kept somebody else’s meanwhile, the prompt staying open', async () => {
  const { first, second, reading } = await askedAsReplaced();
  const asked: unknown[] = [];

  first.subscribe(() => asked.push(first.pendingReplace));
  first.answerReplace(true);
  await vi.waitFor(() => expect(asked).toHaveLength(1));
  expect(asked).toStrictEqual([{ previous: { name: 'Carol' }, next: { name: 'Bob' } }]);
  expect(first.trainer).toEqual({ name: 'Alice' });

  first.answerReplace(true);
  await reading;
  expect(first.pendingReplace).toBeNull();
  expect(first.trainer).toEqual({ name: 'Bob' });
  await vi.waitFor(() => expect(second.trainer).toEqual({ name: 'Bob' }));
});

test('Keep, once Replace has asked again, shows what the other tab kept', async () => {
  const { first, reading } = await askedAsReplaced();

  first.answerReplace(true);
  await vi.waitFor(() => expect(first.pendingReplace?.previous).toEqual({ name: 'Carol' }));
  first.answerReplace(false);
  await reading;

  expect(first.pendingReplace).toBeNull();
  await vi.waitFor(() => expect(first.trainer).toEqual({ name: 'Carol' }));
});

/** Two tabs, as `tabs`, the first asking whether Bob's export replaces Alice's while it holds the demo phone. */
async function askedOverDemo() {
  const { first, second } = tabs();

  parsed({ alice: 'Alice', bob: 'Bob' });
  mocks.rowsOf.mockImplementation(({ account }: { account?: { name: string } }) => [
    { dex: account === undefined ? 999 : account.name === 'Alice' ? 1 : 25 },
  ]);

  await first.open(new Blob(['alice']));
  await phones.hold(phone(async () => bytes('demo'), DEMO_SERIAL).phone);
  await landed(first);
  expect(first.rows).toStrictEqual([{ dex: 999 }]);

  void first.open(new Blob(['bob']));
  await prompted(first);

  return { first, second };
}

test('a tab back to the reader’s own Pokémon over the demo phone forgets them, and follows a newer export', async () => {
  const { first, second } = await askedOverDemo();

  first.answerReplace(false);
  await vi.waitFor(() => expect(first.rows).toStrictEqual([{ dex: 1 }]));

  mocks.rowsOf.mockReturnValue([{ dex: 2 }]);
  await second.open(new Blob(['alice']));
  await vi.waitFor(() => expect(first.rows).toStrictEqual([{ dex: 2 }]));

  await second.clear();
  await vi.waitFor(() => expect(first.rows).toBeNull());

  mocks.rowsOf.mockReturnValue([{ dex: 3 }]);
  await second.open(new Blob(['alice']));
  await vi.waitFor(() => expect(first.rows).toStrictEqual([{ dex: 3 }]));

  // The demo phone back from a battle is still the one read before, so its rows do not take their place.
  mocks.rowsOf.mockReturnValue([{ dex: 999 }]);
  phones.lend();
  await phones.hold(phone(async () => bytes('demo'), DEMO_SERIAL).phone);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(first.rows).toStrictEqual([{ dex: 3 }]);
});

test('a Forget elsewhere while the reader’s own Pokémon come back over the demo phone keeps them away', async () => {
  const { first, second } = await askedOverDemo();
  const reads = mocks.gameData.mock.calls.length;
  let release: (data: object) => void = () => {};

  mocks.gameData.mockReturnValue(new Promise((resolve) => (release = resolve)));
  first.answerReplace(false);
  await vi.waitFor(() => expect(mocks.gameData.mock.calls.length).toBeGreaterThan(reads));

  await second.clear();
  await vi.waitFor(() => expect(first.restoring).toBe(false));
  release({});
  await new Promise((resolve) => setTimeout(resolve, 50));

  expect(first.rows).toStrictEqual([{ dex: 999 }]);
});

test('a Forget elsewhere while the demo phone is read takes the reader’s own rows and lets the demo’s land', async () => {
  const { first, second } = tabs();
  const slow = held();
  const { asked, phone: demo } = phone(slow.shell, DEMO_SERIAL);

  await first.open(new Blob(['the real export']));
  await phones.hold(demo);
  await reached(asked);
  await second.clear();
  await vi.waitFor(() => expect(first.rows).toBeNull());

  mocks.rowsOf.mockReturnValue([{ dex: 999 }]);
  slow.release('the demo export');
  await vi.waitFor(() => expect(first.rows).toStrictEqual([{ dex: 999 }]));
});

test('the latest read is kept, and the next visit parses it again with when it was read', async () => {
  const store = new InventoryStore(phones);
  await store.read(phone(async () => bytes('the export')).phone);

  mocks.parseSnapshot.mockClear();
  const next = await kept([{ dex: 25 }]);

  expect(mocks.parseSnapshot).toHaveBeenCalledWith('the export');
  expect(next.readAt).toBe(store.readAt);
});

test('the day the export was written lands with its rows, comes back next visit and goes with a clear', async () => {
  mocks.parseSnapshot.mockReturnValue({ time: '2026-11-23 10:00:00 AEDT' });

  const store = new InventoryStore(phones);
  await store.open(new Blob(['the export']));

  expect(store.exportedOn).toEqual(new Date(2026, 10, 23));
  expect((await kept([{ dex: 25 }])).exportedOn).toEqual(new Date(2026, 10, 23));

  // The next export has no `time`, so the day of the one before it does not stay beside its rows.
  mocks.parseSnapshot.mockReturnValue({});
  await store.open(new Blob(['an export with no time']));
  expect(store.exportedOn).toBeNull();

  mocks.parseSnapshot.mockReturnValue({ time: '2026-11-23 10:00:00 AEDT' });
  await store.open(new Blob(['the export']));
  await store.clear();
  expect(store.exportedOn).toBeNull();
});

test('the names of the tags land with their rows, come back next visit and go with a clear', async () => {
  mocks.parseSnapshot.mockReturnValue({ tags: [{ name: 'Keep' }, { name: 'On no Pokémon' }] });

  const store = new InventoryStore(phones);
  await store.open(new Blob(['the export']));

  expect(store.tagNames).toEqual(['Keep', 'On no Pokémon']);
  expect((await kept([{ dex: 25 }])).tagNames).toEqual(['Keep', 'On no Pokémon']);

  await store.clear();
  expect(store.tagNames).toEqual([]);
});

/** A parsed export whose one saved search is `xxl`, named `Big`: field 2, a search, holding fields 1 and 2. */
const SAVED = { account: { playerPreferences: { searchFilterPreferenceBase64: btoa('\x12\n\n\x03Big\x12\x03xxl') } } };

test('what an export says of the phone it was read off lasts until other rows land, a Forget or the next visit', async () => {
  mocks.parseSnapshot.mockReturnValue({
    account: { name: 'Alice', ...SAVED.account },
    time: '2026-11-23 10:00:00 AEDT',
  });

  const store = new InventoryStore(phones);
  const read = () => store.read(phone(async () => bytes('the export'), 'A').phone);

  const said = {
    serial: 'A',
    trainer: { name: 'Alice' },
    exportedOn: new Date(2026, 10, 23),
    gameFavourites: [{ name: 'Big', query: 'xxl' }],
  };

  await read();
  expect(store.onPhone).toEqual(said);

  // Another phone with no export leaves what the first one's said, which is still not of its own game.
  await phones.hold(phone(() => Promise.reject(new Error('no such file')), 'B').phone);
  await landed(store);
  expect(store.status.state).toBe('failed');
  expect(store.onPhone).toEqual(said);

  await store.open(new Blob(['a file']));
  expect(store.onPhone).toBeNull();

  await read();
  expect((await kept([{ dex: 25 }])).onPhone).toBeNull();

  // Put back over itself, and then a site backup's in its place.
  await store.restore();
  expect(store.onPhone).toEqual(said);
  await store.restored(true);
  expect(store.onPhone).toBeNull();

  await read();
  await store.clear();
  expect(store.onPhone).toBeNull();
});

test('a read another tab kept says nothing of the phone read here before it, which it may be a newer one of', async () => {
  const { first, second } = tabs();

  await first.read(phone(async () => bytes('the export'), 'A').phone);
  await vi.waitFor(() => expect(second.rows).not.toBeNull());
  expect(first.onPhone?.serial).toBe('A');

  mocks.rowsOf.mockReturnValue([{ dex: 150 }]);
  await second.read(phone(async () => bytes('a newer export'), 'A').phone);
  await vi.waitFor(() => expect(first.rows).toStrictEqual([{ dex: 150 }]));
  expect(first.onPhone).toBeNull();
});

test('what an export says of its phone stays where another tab restored a site backup with no export in it', async () => {
  const { first, second, told } = tabs();

  await first.read(phone(async () => bytes('the export'), 'A').phone);
  await vi.waitFor(() => expect(second.rows).not.toBeNull());

  const restore = vi.spyOn(first, 'restore');

  await second.restored(false);
  await vi.waitFor(() => expect(told).toContainEqual({ type: 'kept', file: false }));
  await vi.waitFor(() => expect(restore).toHaveBeenCalled());
  await Promise.all(restore.mock.results.map(({ value }) => value as Promise<void>));
  expect(first.onPhone?.serial).toBe('A');
});

test('an opened export is kept the same way', async () => {
  const store = new InventoryStore(phones);
  await store.open(new Blob(['the opened export']));

  mocks.parseSnapshot.mockClear();
  await kept([{ dex: 25 }]);

  expect(mocks.parseSnapshot).toHaveBeenCalledWith('the opened export');
});

test('a clear straight after a read forgets the kept copy too', async () => {
  const store = new InventoryStore(phones);
  await store.read(phone(async () => bytes('the export')).phone);
  await store.clear();

  const next = new InventoryStore(new PhoneStore());
  await next.restore();

  expect(next.rows).toBeNull();
  expect(next.readAt).toBeNull();
});

test('a read that starts while the kept copy is parsed is not overwritten by it', async () => {
  const store = new InventoryStore(phones);
  await store.open(new Blob(['the old export']));
  await kept([{ dex: 25 }]);

  mocks.rowsOf.mockReturnValue([{ dex: 1 }]);

  const next = new InventoryStore(new PhoneStore());
  const restoring = next.restore();
  await next.read(phone(async () => bytes('the new export')).phone);
  await restoring;

  expect(next.rows).toStrictEqual([{ dex: 1 }]);
});

test('a site backup restored during a read does not land over it, so what shows is what is kept', async () => {
  mocks.parseSnapshot.mockImplementation((text: string) => ({ text }));
  mocks.rowsOf.mockImplementation(({ text }: { text: string }) => [{ name: text }]);

  // Each parse waits for the game master, the opened export's first.
  const answers: ((gameMaster: object) => void)[] = [];
  mocks.gameData.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));

  const store = new InventoryStore(phones);
  const opening = store.open(new Blob(['the opened export']));
  await reached(answers);

  const copy = { text: 'the export in the backup', at: 1_000 };
  await inStore('inventory', 'export', 'readwrite', (exports) => exports.put(copy, 'latest'));
  const restoring = store.restored(true);
  await vi.waitFor(() => expect(answers).toHaveLength(2));

  answers[0]?.({});
  await opening;
  expect(store.restoring).toBe(false);
  answers[1]?.({});
  await restoring;

  mocks.gameData.mockResolvedValue({});
  expect(store.rows).toStrictEqual([{ name: 'the opened export' }]);
  await kept(store.rows);
});

test('a read that fails while the kept copy is parsed falls back to the kept copy', async () => {
  const store = new InventoryStore(phones);
  await store.open(new Blob(['the old export']));
  await kept([{ dex: 25 }]);

  const next = new InventoryStore(new PhoneStore());
  const restoring = next.restore();
  await next.read(
    phone(async () => {
      throw new Error('cat: No such file or directory');
    }).phone,
  );
  await restoring;

  await vi.waitFor(() => expect(next.rows).toStrictEqual([{ dex: 25 }]));
});

test('a failed read whose kept export no longer parses keeps its own reason', async () => {
  const store = new InventoryStore(phones);
  await store.open(new Blob(['the export']));
  await kept([{ dex: 25 }]);

  mocks.parseSnapshot.mockImplementation(() => {
    throw new Error('Unexpected token');
  });
  const parses = mocks.parseSnapshot.mock.calls.length;

  // Held rather than only read, as a read off a phone no longer held lands as idle rather than failed.
  const holding = new PhoneStore();
  const next = new InventoryStore(holding);
  await holding.hold(
    phone(async () => {
      throw new Error('cat: No such file or directory');
    }).phone,
  );
  await landed(next);
  const failed = next.status;

  // The fallback parses the kept export after the read lands; once it has, all that is left of it is microtasks.
  await vi.waitFor(() => expect(mocks.parseSnapshot.mock.calls.length).toBeGreaterThan(parses));
  await new Promise((resolve) => setTimeout(resolve));

  expect(failed).toMatchObject({ state: 'failed', reason: expect.stringMatching(/off the phone/) });
  expect(next.status).toStrictEqual(failed);
  expect(next.rows).toBeNull();
});

test('a restore says it is under way until the kept export lands, and tells its readers of both', async () => {
  await new InventoryStore(phones).open(new Blob(['the export']));
  await kept([{ dex: 25 }]);

  const next = new InventoryStore(new PhoneStore());
  const told: [boolean, unknown][] = [];

  next.subscribe(() => told.push([next.restoring, next.rows]));

  expect(next.restoring).toBe(false);
  const restoring = next.restore();
  expect(next.restoring).toBe(true);
  expect(next.status, 'a file can still be opened').toStrictEqual({ state: 'idle' });

  await restoring;
  expect(told).toStrictEqual([
    [true, null],
    [false, [{ dex: 25 }]],
  ]);
});

test('a restore with nothing to show says it is over', async () => {
  const over = async () => {
    const next = new InventoryStore(new PhoneStore());
    const told = vi.fn();
    const restoring = next.restore();

    expect(next.restoring).toBe(true);
    next.subscribe(() => told(next.restoring));
    await restoring;

    expect(next.rows).toBeNull();
    expect(told.mock.lastCall).toStrictEqual([false]);
  };

  // Nothing kept.
  await over();

  await new InventoryStore(phones).open(new Blob(['the export']));
  await kept([{ dex: 25 }]);

  mocks.parseSnapshot.mockImplementation(() => {
    throw new Error('Unexpected token');
  });
  await over();

  vi.stubGlobal('indexedDB', {
    open: () => {
      throw new Error('refused');
    },
  });
  await over();
});

test('a kept record read before 1970, as from an edited site backup, is taken for none', async () => {
  const record = { text: 'the export', at: -1e300 };

  await inStore('inventory', 'export', 'readwrite', (exports) => exports.put(record, 'latest'));

  const store = new InventoryStore(phones);

  await store.restore();
  expect(store.rows).toBeNull();
  expect(store.readAt).toBeNull();
});

test('a Forget during a restore is not left waiting on it', async () => {
  await new InventoryStore(phones).open(new Blob(['the export']));
  await kept([{ dex: 25 }]);

  const next = new InventoryStore(new PhoneStore());
  const restoring = next.restore();
  const clearing = next.clear();

  expect(next.restoring).toBe(false);
  await Promise.all([restoring, clearing]);
  expect(next.rows).toBeNull();
});

test('a kept export that no longer parses says why', async () => {
  const store = new InventoryStore(phones);
  await store.open(new Blob(['the export']));
  await kept([{ dex: 25 }]);

  mocks.parseSnapshot.mockImplementation(() => {
    throw new Error('Unexpected token');
  });

  const next = new InventoryStore(new PhoneStore());
  await next.restore();

  expect(next.rows).toBeNull();
  expect(next.status).toStrictEqual({ state: 'failed', reason: 'Could not read the inventory: Unexpected token.' });
});

test('a restore that parses clears what an earlier one said', async () => {
  const store = new InventoryStore(phones);
  await store.open(new Blob(['the export']));
  await kept([{ dex: 25 }]);

  mocks.parseSnapshot.mockImplementationOnce(() => {
    throw new Error('Unexpected token');
  });

  const next = new InventoryStore(new PhoneStore());
  await next.restore();
  expect(next.status.state).toBe('failed');

  await next.restore();

  expect(next.rows).toStrictEqual([{ dex: 25 }]);
  expect(next.status).toStrictEqual({ state: 'idle' });
});

test('a restore that fails on the game master says the kept export went unread, and another try reads it', async () => {
  await new InventoryStore(phones).open(new Blob(['the export']));
  await kept([{ dex: 25 }]);

  mocks.gameData.mockRejectedValue(new Error('Failed to fetch'));

  const next = new InventoryStore(new PhoneStore());
  await next.restore();
  expect(next.rows).toBeNull();
  expect(next.unread).toBe('failed');

  await next.retry();
  expect(next.unread).toBe('failed');
  expect(next.status).toStrictEqual({ state: 'failed', reason: NOT_LOADED });

  mocks.gameData.mockResolvedValue({});
  await next.retry();

  expect(next.rows).toStrictEqual([{ dex: 25 }]);
  expect(next.unread).toBeNull();
  expect(next.status).toStrictEqual({ state: 'idle' });
});

test('a failed read of a newer export says the kept one went unread too, and another try keeps its reason', async () => {
  await new InventoryStore(phones).open(new Blob(['the export']));
  await kept([{ dex: 25 }]);

  mocks.gameData.mockRejectedValue(new Error('Failed to fetch'));

  const next = new InventoryStore(new PhoneStore());
  await next.open(new Blob(['a newer export']));
  await vi.waitFor(() => expect(next.unread).toBe('failed'));
  const { status } = next;

  await next.retry();
  expect(next.status).toBe(status);

  mocks.gameData.mockResolvedValue({});
  await next.retry();

  expect(next.rows).toStrictEqual([{ dex: 25 }]);
  expect(next.unread).toBeNull();
});

test('a kept export that does not parse is not tried again, and a Forget or a good read is the end of it', async () => {
  await new InventoryStore(phones).open(new Blob(['the export']));
  await kept([{ dex: 25 }]);

  mocks.parseSnapshot.mockImplementation(() => {
    throw new Error('Unexpected token');
  });

  const next = new InventoryStore(new PhoneStore());
  await next.restore();
  expect(next.unread).toBe('corrupt');

  mocks.parseSnapshot.mockReturnValue({});
  await next.retry();
  expect(next.rows).toBeNull();

  await next.open(new Blob(['a good export']));
  expect(next.unread).toBeNull();

  mocks.gameData.mockRejectedValue(new Error('Failed to fetch'));

  const last = new InventoryStore(new PhoneStore());
  await last.restore();
  expect(last.unread).toBe('failed');

  await last.clear();
  expect(last.unread).toBeNull();
});

test('another try leaves a read under way to finish', async () => {
  await new InventoryStore(phones).open(new Blob(['the export']));
  await kept([{ dex: 25 }]);

  mocks.gameData.mockRejectedValue(new Error('Failed to fetch'));

  const next = new InventoryStore(new PhoneStore());
  await next.restore();

  const { shell, release } = held();
  const { asked, phone: device } = phone(shell);
  const reading = next.read(device);
  await reached(asked);

  await next.retry();
  expect(next.status).toStrictEqual({ state: 'reading' });

  mocks.gameData.mockResolvedValue({});
  release('the export');
  await reading;
  expect(next.rows).toStrictEqual([{ dex: 25 }]);
});

test('a phone read that fails with nothing kept leaves no export unread', async () => {
  const store = new InventoryStore(phones);
  await phones.hold(
    phone(async () => {
      throw new Error('cat: No such file or directory');
    }).phone,
  );
  await landed(store);
  await store.restore();

  expect(store.status.state).toBe('failed');
  expect(store.unread).toBeNull();
});

test('a kept export is parsed in a Worker, and the rows it answers with land', async () => {
  const store = new InventoryStore(phones);
  await store.open(new Blob(['the export']));
  await kept([{ dex: 25 }]);

  const answered = vi.fn();
  const terminate = vi.fn();

  // The reader's own code answers for the Worker, as Node has no document either. What passes between the two is cloned
  // as a browser clones it.
  vi.stubGlobal(
    'Worker',
    class {
      onmessage?: (event: { data: unknown }) => void;
      terminate = terminate;

      postMessage(asked: unknown) {
        answered.mockImplementation((answer: unknown) => this.onmessage?.({ data: structuredClone(answer) }));
        vi.stubGlobal('postMessage', answered);
        (globalThis as unknown as Window).onmessage?.(new MessageEvent('message', { data: structuredClone(asked) }));
      }
    },
  );

  mocks.parseSnapshot
    .mockReset()
    .mockReturnValue({ account: { name: 'Alice', ...SAVED.account }, time: '2026-11-23 10:00:00 AEDT' });

  const next = new InventoryStore(new PhoneStore());
  await next.restore();

  const shown = {
    rows: [{ dex: 25 }],
    tagNames: [],
    trainer: { name: 'Alice' },
    exportedOn: new Date(2026, 10, 23),
  };

  expect(answered).toHaveBeenCalledExactlyOnceWith({ ...shown, gameFavourites: [{ name: 'Big', query: 'xxl' }] });
  expect(mocks.parseSnapshot, 'once, in the Worker').toHaveBeenCalledExactlyOnceWith('the export');

  expect(next).toMatchObject(shown);
  expect(terminate).toHaveBeenCalledOnce();
});

test('an export whose Worker fails is parsed on the page, which says why where it does not parse', async () => {
  const terminate = vi.fn();

  vi.stubGlobal(
    'Worker',
    class {
      onerror = () => {};
      postMessage = () => this.onerror();
      terminate = terminate;
    },
  );

  const store = new InventoryStore(phones);
  await store.open(new Blob(['the export']));

  expect(store.rows).toStrictEqual([{ dex: 25 }]);
  expect(store.status).toStrictEqual({ state: 'idle' });
  expect(terminate).toHaveBeenCalledOnce();

  mocks.parseSnapshot.mockImplementation(() => {
    throw new Error('Unexpected token');
  });

  await store.open(new Blob(['not json']));

  expect(store.status).toStrictEqual({ state: 'failed', reason: 'Could not read the inventory: Unexpected token.' });
});

test('an export whose Worker never answers is parsed on the page after a while', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  onTestFinished(() => void vi.useRealTimers());

  const postMessage = vi.fn();

  vi.stubGlobal(
    'Worker',
    class {
      postMessage = postMessage;
      terminate = () => {};
    },
  );

  const store = new InventoryStore(phones);
  const opening = store.open(new Blob(['the export']));
  await vi.waitFor(() => expect(postMessage).toHaveBeenCalled());
  vi.advanceTimersByTime(30_000);
  await opening;

  expect(store.rows).toStrictEqual([{ dex: 25 }]);
});

test('a browser that refuses storage keeps nothing, and the panel says so', async () => {
  vi.stubGlobal('indexedDB', undefined);
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

  const store = new InventoryStore(phones);
  await store.restore();
  await store.read(phone(async () => bytes('the export')).phone);

  expect(store.rows).toStrictEqual([{ dex: 25 }]);
  expect(store.status).toStrictEqual({ state: 'idle' });
  await vi.waitFor(() => expect(store.unkept).toBe(true));
  expect(errors).toHaveBeenCalledOnce();
});

test('a read the browser did not keep is said to be so until one after it is kept, or it is forgotten', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const store = new InventoryStore(phones);
  const storage = indexedDB;

  const open = async (keeps: boolean) => {
    vi.stubGlobal('indexedDB', keeps ? storage : undefined);
    await store.open(new Blob(['the export']));
    await vi.waitFor(() => expect(store.unkept).toBe(!keeps));
  };

  await open(false);
  await open(true);
  await kept([{ dex: 25 }]);
  expect(store.unkept).toBe(false);

  // The delete fails as well, which says nothing of a read.
  await open(false);
  await store.clear();
  expect(store.unkept).toBe(false);
});

/** Each export's text as the dex number of its one Pokémon, for a test to tell which of several is on show. */
function numbered() {
  mocks.parseSnapshot.mockImplementation((text: string) => text);
  mocks.rowsOf.mockImplementation((text: string) => [{ dex: Number(text) }]);
}

/** Opens an export the browser has no room to keep, whatever it keeps after that. */
async function openUnkept(store: InstanceType<typeof InventoryStore>, text: string) {
  const storage = indexedDB;

  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('indexedDB', undefined);
  await store.open(new Blob([text]));
  await vi.waitFor(() => expect(store.unkept).toBe(true));
  vi.stubGlobal('indexedDB', storage);
}

/** Holds the demo phone, whose export is `7`, and lets it go, as Try the demo phone and Disconnect do. */
async function tryDemo(store: InstanceType<typeof InventoryStore>) {
  await phones.hold(phone(async () => bytes('7'), DEMO_SERIAL).phone);
  await landed(store);
  expect(store.rows).toStrictEqual([{ dex: 7 }]);
  phones.release();
  await vi.waitFor(() => expect(store.restoring).toBe(false));
}

test.each([
  ['with an older one kept', ['1']],
  ['with nothing kept', []],
])('an export the browser would not keep comes back after the demo phone, %s', async (_, older) => {
  numbered();

  const store = new InventoryStore(phones);

  for (const text of older) {
    await store.open(new Blob([text]));
    await kept([{ dex: 1 }]);
  }

  await openUnkept(store, '2');
  await tryDemo(store);
  expect(store.rows).toStrictEqual([{ dex: 2 }]);
  expect(store.unkept).toBe(true);

  // One the browser keeps takes its place.
  await store.open(new Blob(['3']));
  await kept([{ dex: 3 }]);
  await tryDemo(store);
  expect(store.rows).toStrictEqual([{ dex: 3 }]);
  expect(store.unkept).toBe(false);
});

test('the reader’s own export is said to be waiting while the demo phone’s is on show, in every tab', async () => {
  numbered();

  const { first, second } = tabs();
  const demo = phone(async () => bytes('7'), DEMO_SERIAL).phone;
  const says = (ownWaiting: boolean) => vi.waitFor(() => expect(first.ownWaiting).toBe(ownWaiting));

  await first.open(new Blob(['1']));
  await kept([{ dex: 1 }]);
  expect(first.ownWaiting).toBe(false);

  await phones.hold(demo);
  await landed(first);
  await says(true);

  await second.clear();
  await says(false);
  await second.open(new Blob(['2']));
  await says(true);

  phones.release();
  await vi.waitFor(() => expect(first.rows).toStrictEqual([{ dex: 2 }]));
  expect(first.ownWaiting).toBe(false);
});

test('no export is said to be waiting after a site backup with none in it is restored in another tab', async () => {
  const { first, second, told } = tabs();

  await phones.hold(phone(async () => bytes('the demo'), DEMO_SERIAL).phone);
  await landed(first);
  await second.restored(false);
  await vi.waitFor(() => expect(told).toStrictEqual([{ type: 'kept', file: false }]));

  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(first.madeUp).toBe(true);
  expect(first.ownWaiting).toBe(false);
});

test('an export read back while the browser is still saving it is not said to be unsaved', async () => {
  numbered();

  const store = new InventoryStore(phones);

  await store.open(new Blob(['1']));
  await store.restore();
  expect(store.rows).toStrictEqual([{ dex: 1 }]);
  expect(store.unkept).toBe(false);
  await kept([{ dex: 1 }]);
  expect(store.unkept).toBe(false);
});

test('an export the browser would not keep goes in a site backup in place of the one it kept', async () => {
  numbered();
  installFakeStorage();

  const store = new InventoryStore(phones);

  await store.open(new Blob(['1']));
  await kept([{ dex: 1 }]);
  expect(store.unsaved.size).toBe(0);

  await openUnkept(store, '2');

  const backup = await writeBackup(store.unsaved);

  // Another browser, with the room.
  vi.stubGlobal('indexedDB', new IDBFactory());
  await restoreBackup(backup, () => {});
  await kept([{ dex: 2 }]);
});

test('an export the browser would not keep comes back once another trainer’s is turned down for it', async () => {
  parsed({ alice: 'Alice', bob: 'Bob' });
  mocks.rowsOf.mockImplementation(({ account }: { account: { name: string } }) => [
    { dex: account.name === 'Alice' ? 1 : 2 },
  ]);

  const store = new InventoryStore(phones);

  await openUnkept(store, 'alice');

  const opening = store.open(new Blob(['bob']));
  await prompted(store);
  expect(store.pendingReplace).toEqual({ previous: { name: 'Alice' }, next: { name: 'Bob' } });

  store.answerReplace(false);
  await opening;
  await vi.waitFor(() => expect(store.restoring).toBe(false));
  expect(store.rows).toStrictEqual([{ dex: 1 }]);
  expect(store.unkept).toBe(true);
});

test('an export the browser would not keep is gone after a Forget, and once another is kept elsewhere', async () => {
  numbered();

  const { first, second } = tabs();

  await openUnkept(first, '2');
  await first.clear();
  await tryDemo(first);
  expect(first.rows).toBeNull();

  await openUnkept(first, '3');
  await second.clear();
  await vi.waitFor(() => expect(first.rows).toBeNull());
  await tryDemo(first);
  expect(first.rows).toBeNull();

  await openUnkept(first, '4');
  await second.open(new Blob(['5']));
  await vi.waitFor(() => expect(first.rows).toStrictEqual([{ dex: 5 }]));
  expect(first.unkept).toBe(false);

  // As a site backup restored in this tab does, once it has replaced what is kept.
  await openUnkept(first, '6');
  await first.restored(true);
  expect(first.rows).toStrictEqual([{ dex: 5 }]);
  expect(first.unkept).toBe(false);
});

test('a kept export that no longer parses can still be forgotten', async () => {
  const store = new InventoryStore(phones);
  await store.open(new Blob(['the export']));
  await kept([{ dex: 25 }]);

  mocks.parseSnapshot.mockImplementation(() => {
    throw new Error('Unexpected token');
  });

  const next = new InventoryStore(new PhoneStore());
  await next.restore();
  expect(next.status.state).toBe('failed');

  await next.clear();
  expect(next.status).toStrictEqual({ state: 'idle' });

  mocks.parseSnapshot.mockClear();
  const after = new InventoryStore(new PhoneStore());
  await after.restore();

  expect(after.status).toStrictEqual({ state: 'idle' });
  expect(mocks.parseSnapshot).not.toHaveBeenCalled();
});

/** A snapshot mock that routes each parsed text to its own trainer, so a restore-reparse sees the right one. */
function parsed(names: Record<string, string>) {
  mocks.parseSnapshot.mockImplementation((text: string) => {
    const name = names[text];
    return name === undefined ? {} : { account: { name } };
  });
}

/** Until a prompt is open over the kept copy, with no more than one read landing to open it. */
const prompted = (store: InstanceType<typeof InventoryStore>) =>
  vi.waitFor(() => expect(store.pendingReplace).not.toBeNull());

test('a read for a different trainer prompts, and declined keeps the old rows and the kept copy', async () => {
  parsed({ alice: 'Alice', bob: 'Bob' });
  mocks.rowsOf.mockImplementation((snapshot: { account?: { name?: string } }) =>
    snapshot.account?.name === 'Alice' ? [{ dex: 1 }] : [{ dex: 25 }],
  );

  const store = new InventoryStore(phones);
  await store.read(phone(async () => bytes('alice')).phone);
  expect(store.rows).toStrictEqual([{ dex: 1 }]);
  expect(store.trainer).toEqual({ name: 'Alice' });

  const opening = store.open(new Blob(['bob']));
  await prompted(store);
  expect(store.pendingReplace).toEqual({ previous: { name: 'Alice' }, next: { name: 'Bob' } });

  store.answerReplace(false);
  await opening;

  expect(store.pendingReplace).toBeNull();
  expect(store.status).toStrictEqual({ state: 'idle' });

  // After the decline the panel is restored from the kept copy, so Alice's rows show again.
  await vi.waitFor(() => expect(store.rows).toStrictEqual([{ dex: 1 }]));
  expect(store.trainer).toEqual({ name: 'Alice' });

  // And the kept copy is still Alice's, so the next visit still shows her.
  const next = new InventoryStore(new PhoneStore());
  await next.restore();
  expect(next.trainer).toEqual({ name: 'Alice' });
  expect(next.rows).toStrictEqual([{ dex: 1 }]);
});

test('an export asked about while a site backup is restored still says what it does of its phone', async () => {
  parsed({ alice: 'Alice', bob: 'Bob' });

  const store = new InventoryStore(phones);
  await store.read(phone(async () => bytes('alice'), 'A').phone);

  const reading = store.read(phone(async () => bytes('bob'), 'A').phone);
  await prompted(store);
  await store.restored(true);
  store.answerReplace(true);
  await reading;

  expect(store.trainer).toEqual({ name: 'Bob' });
  expect(store.onPhone).toMatchObject({ serial: 'A', trainer: { name: 'Bob' } });
});

test('a read for a different trainer prompts, and accepted replaces the rows and the kept copy', async () => {
  parsed({ alice: 'Alice', bob: 'Bob' });
  mocks.rowsOf.mockImplementation((snapshot: { account?: { name?: string } }) =>
    snapshot.account?.name === 'Alice' ? [{ dex: 1 }] : [{ dex: 25 }],
  );

  const store = new InventoryStore(phones);
  await store.read(phone(async () => bytes('alice')).phone);

  const opening = store.open(new Blob(['bob']));
  await prompted(store);

  store.answerReplace(true);
  await opening;

  expect(store.pendingReplace).toBeNull();
  expect(store.rows).toStrictEqual([{ dex: 25 }]);
  expect(store.trainer).toEqual({ name: 'Bob' });

  const next = new InventoryStore(new PhoneStore());
  await next.restore();
  expect(next.trainer).toEqual({ name: 'Bob' });
});

test('the rows of a read off a phone, of an opened file and of the kept copy are told as the reader’s own', async () => {
  const own = vi.fn();
  const store = new InventoryStore(phones, own);

  mocks.rowsOf.mockReturnValueOnce([{ dex: 1 }]).mockReturnValueOnce([{ dex: 2 }]);
  await store.read(phone(async () => bytes('off the phone')).phone);
  await store.open(new Blob(['a file']));
  expect(own.mock.calls).toEqual([[[{ dex: 1 }]], [[{ dex: 2 }]]]);

  const restored = vi.fn();
  mocks.rowsOf.mockReturnValue([{ dex: 2 }]);
  await new InventoryStore(new PhoneStore(), restored).restore();
  expect(restored.mock.calls).toEqual([[[{ dex: 2 }]]]);
});

test('the demo phone’s rows, and a read turned down for its trainer, are not told as the reader’s own', async () => {
  parsed({ alice: 'Alice', bob: 'Bob' });
  mocks.rowsOf.mockImplementation((snapshot: { account?: { name?: string } }) =>
    snapshot.account?.name === 'Alice' ? [{ dex: 1 }] : [{ dex: 25 }],
  );

  const own = vi.fn();
  const store = new InventoryStore(phones, own);

  await phones.hold(phone(async () => bytes('bob'), DEMO_SERIAL).phone);
  await landed(store);
  expect(store.rows).toStrictEqual([{ dex: 25 }]);
  expect(own).not.toHaveBeenCalled();

  await store.open(new Blob(['alice']));
  own.mockClear();

  const opening = store.open(new Blob(['bob']));
  await prompted(store);
  expect(own).not.toHaveBeenCalled();

  // Turned down, the kept copy comes back in its place, and is Alice's own.
  store.answerReplace(false);
  await opening;
  await vi.waitFor(() => expect(own.mock.calls).toEqual([[[{ dex: 1 }]]]));
});

test('the rows are said to be marked once they are, and not where the marks were not saved', async () => {
  let mark: (saved: boolean) => void = () => {};
  const store = new InventoryStore(phones, () => new Promise((resolve) => (mark = resolve)));

  mocks.rowsOf.mockImplementation(() => [{ dex: 25 }]);
  await store.open(new Blob(['the export']));
  expect(store.marked).toBe(false);

  const told = vi.fn();
  store.subscribe(told);
  mark(true);
  await vi.waitFor(() => expect(told).toHaveBeenCalledOnce());
  expect(store.marked).toBe(true);

  // The next read is of rows of its own, whose marks the browser refuses.
  await store.open(new Blob(['the export again']));
  told.mockClear();
  mark(false);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(told).not.toHaveBeenCalled();
  expect(store.marked).toBe(false);
});

test('the page is never reloaded to mark the Pokédex, which nobody waits for', async () => {
  onTestFinished(() => inventoryStore.clear());
  await inventoryStore.open(new Blob(['the export']));

  const [, carry] = mocks.loadChunk.mock.lastCall as [unknown, () => Promise<boolean>];

  expect(await carry()).toBe(false);
});

/** A Forget in another tab may have taken its marks off by then, which would only put them back. */
test('an export forgotten before the Pokédex is marked from it marks nothing', async () => {
  let mark = () => {};
  const marking = new Promise<void>((resolve) => (mark = resolve));

  mocks.loadChunk.mockImplementation(async (load: () => Promise<object>) => {
    const chunk = await load();

    if ('markHeld' in chunk) {
      await marking;
    }

    return chunk;
  });

  await inventoryStore.open(new Blob(['the export']));
  expect(inventoryStore.rows).toStrictEqual([{ dex: 25 }]);

  await inventoryStore.clear();
  mark();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(mocks.markHeld).not.toHaveBeenCalled();

  await inventoryStore.open(new Blob(['the export']));
  await vi.waitFor(() => expect(mocks.markHeld).toHaveBeenCalledExactlyOnceWith([{ dex: 25 }]));
  await inventoryStore.clear();
});

test('a read for the same trainer does not prompt', async () => {
  mocks.parseSnapshot.mockReturnValue({ account: { name: 'Alice' } });

  const store = new InventoryStore(phones);
  await store.read(phone(async () => bytes('one')).phone);
  await store.open(new Blob(['two']));

  expect(store.pendingReplace).toBeNull();
  expect(store.trainer).toEqual({ name: 'Alice' });
});

test('the first read does not prompt — there is no kept copy to overwrite', async () => {
  mocks.parseSnapshot.mockReturnValue({ account: { name: 'Alice' } });

  const store = new InventoryStore(phones);
  await store.read(phone(async () => bytes('the export')).phone);

  expect(store.pendingReplace).toBeNull();
  expect(store.trainer).toEqual({ name: 'Alice' });
});

test('an older export without a name is not compared, in either direction', async () => {
  // A kept copy without a name, replaced by one for Alice: nothing to compare.
  parsed({ alice: 'Alice' });

  const first = new InventoryStore(phones);
  await first.read(phone(async () => bytes('nameless')).phone);
  await first.open(new Blob(['alice']));

  expect(first.pendingReplace).toBeNull();
  expect(first.trainer).toEqual({ name: 'Alice' });

  // And the other way round: Alice kept, a nameless export landing over her.
  mocks.parseSnapshot.mockReset();
  parsed({ alice: 'Alice' });

  const second = new InventoryStore(new PhoneStore());
  await second.read(phone(async () => bytes('alice')).phone);
  await second.open(new Blob(['nameless']));

  expect(second.pendingReplace).toBeNull();
  expect(second.trainer).toBeNull();
});

test('the demo phone does not prompt, its export never replacing the kept copy', async () => {
  parsed({ alice: 'Alice', bob: 'Bob' });

  const store = new InventoryStore(phones);
  await store.read(phone(async () => bytes('alice')).phone);
  await store.read(phone(async () => bytes('bob'), DEMO_SERIAL).phone);

  expect(store.pendingReplace).toBeNull();
});

test('a read that fires before restore has landed still sees the kept trainer and prompts', async () => {
  parsed({ alice: 'Alice', bob: 'Bob' });

  // Seed IndexedDB with Alice from an earlier visit.
  const seed = new InventoryStore(new PhoneStore());
  await seed.read(phone(async () => bytes('alice')).phone);

  // A fresh store opening Bob's file before `restore()` has been called at all: the prompt must still fire.
  const store = new InventoryStore(new PhoneStore());
  const opening = store.open(new Blob(['bob']));
  await prompted(store);

  expect(store.pendingReplace).toEqual({ previous: { name: 'Alice' }, next: { name: 'Bob' } });
  store.answerReplace(false);
  await opening;
});

test.each([
  ['saved before the trainer field', {}],
  ['whose trainer’s name is not text, as from an edited site backup,', { trainer: { name: {} } }],
])('a kept record %s still prompts, re-parsed to find the name', async (_which, more) => {
  parsed({ alice: 'Alice', bob: 'Bob' });

  const record = { text: 'alice', at: 123, ...more };

  await inStore('inventory', 'export', 'readwrite', (exports) => exports.put(record, 'latest'));

  const store = new InventoryStore(new PhoneStore());
  const opening = store.open(new Blob(['bob']));
  await prompted(store);

  expect(store.pendingReplace).toEqual({ previous: { name: 'Alice' }, next: { name: 'Bob' } });
  store.answerReplace(false);
  await opening;
});

test('declining over demo rows restores the kept copy rather than leaving the demo rows on screen', async () => {
  // Alice kept, the demo takes the panel over without clearing the kept copy, and Bob takes the panel over straight
  // from the demo, as a phone connected during the demo's battle does. The declined Bob read must fall back to Alice's
  // rows, not leave the demo's on screen.
  parsed({ alice: 'Alice', bob: 'Bob' });
  mocks.rowsOf.mockImplementation((snapshot: { account?: { name?: string } }) => {
    const name = snapshot.account?.name;

    if (name === 'Alice') {
      return [{ dex: 1 }];
    }

    if (name === 'Bob') {
      return [{ dex: 25 }];
    }

    return [{ dex: 999 }];
  });

  const store = new InventoryStore(phones);
  await store.read(phone(async () => bytes('alice')).phone);
  expect(store.rows).toStrictEqual([{ dex: 1 }]);

  await store.read(phone(async () => bytes('demo'), DEMO_SERIAL).phone);
  expect(store.rows).toStrictEqual([{ dex: 999 }]);
  expect(store.madeUp).toBe(true);

  const reading = store.read(phone(async () => bytes('bob'), 'bob-serial').phone);
  await prompted(store);
  store.answerReplace(false);
  await reading;

  await vi.waitFor(() => expect(store.rows).toStrictEqual([{ dex: 1 }]));
  expect(store.madeUp).toBe(false);
  expect(store.trainer).toEqual({ name: 'Alice' });
});

test('a restore does not prompt, the kept copy being its own trainer', async () => {
  mocks.parseSnapshot.mockReturnValue({ account: { name: 'Alice' } });

  const store = new InventoryStore(phones);
  await store.read(phone(async () => bytes('the export')).phone);

  const next = new InventoryStore(new PhoneStore());
  await next.restore();

  expect(next.pendingReplace).toBeNull();
  expect(next.trainer).toEqual({ name: 'Alice' });
});

/** Rows told apart by the account they came from, the demo's having none. */
function rowsByAccount() {
  mocks.rowsOf.mockImplementation((snapshot: { account?: { name?: string } }) => {
    const name = snapshot.account?.name;
    return [{ dex: name === 'Alice' ? 1 : name === 'Bob' ? 25 : 999 }];
  });
}

test('a newer read supersedes an open prompt, so no stale prompt is left over', async () => {
  parsed({ alice: 'Alice', bob: 'Bob' });
  rowsByAccount();

  const store = new InventoryStore(phones);
  await store.read(phone(async () => bytes('alice')).phone);

  // Alice is kept. A prompt opens over Bob's file.
  const opening = store.open(new Blob(['bob']));
  await prompted(store);
  expect(store.pendingReplace).toEqual({ previous: { name: 'Alice' }, next: { name: 'Bob' } });

  // Demo takes over before the user has answered: its read supersedes the prompt rather than letting it sit. Watched
  // from here, since the stranded Bob read gives up as the prompt is dropped, inside this read.
  const restoring = vi.spyOn(store, 'restore');
  await store.read(phone(async () => bytes('demo'), DEMO_SERIAL).phone);

  expect(store.pendingReplace).toBeNull();

  // And the stranded Bob read discards itself once its own resolve returns, rather than restoring Alice's rows over
  // the demo's or landing Bob's.
  await opening;

  expect(restoring).not.toHaveBeenCalled();
  expect(store.rows).toStrictEqual([{ dex: 999 }]);
  expect(store.trainer).toBeNull();
  expect(store.status).toStrictEqual({ state: 'idle' });
});

test('a Forget as Replace looks again at whose copy is kept drops the prompt and the read', async () => {
  parsed({ alice: 'Alice', bob: 'Bob' });

  const store = new InventoryStore(phones);
  await store.open(new Blob(['alice']));

  const opening = store.open(new Blob(['bob']));
  await prompted(store);
  store.answerReplace(true);
  await store.clear();
  await opening;

  expect(store.pendingReplace).toBeNull();
  expect(store.rows).toBeNull();
});

test('letting the demo go while a prompt is pending drops the prompt', async () => {
  parsed({ alice: 'Alice', bob: 'Bob' });
  rowsByAccount();

  const store = new InventoryStore(phones);
  await store.read(phone(async () => bytes('alice')).phone);

  // Hold the demo, then open Bob while the demo is held so the prompt opens.
  await phones.hold(phone(async () => bytes('demo'), DEMO_SERIAL).phone);
  await landed(store);

  const opening = store.open(new Blob(['bob']));
  await prompted(store);

  // Letting the demo go must clear the prompt, since the state it belonged to has moved on. Letting it go restores the
  // kept copy once, so a second restore is the stranded Bob read failing to discard itself: the rows alone could not
  // tell the two apart, both landing Alice's.
  const restoring = vi.spyOn(store, 'restore');
  phones.release();
  await vi.waitFor(() => expect(store.pendingReplace).toBeNull());

  await opening;
  await vi.waitFor(() => expect(store.rows).toStrictEqual([{ dex: 1 }]));
  expect(restoring).toHaveBeenCalledTimes(1);
  expect(store.trainer).toEqual({ name: 'Alice' });
  expect(store.status).toStrictEqual({ state: 'idle' });
});

/** A store holding the demo phone over Alice's kept export, opening a file whose text is what `land` gives it. */
async function openingOverDemo() {
  parsed({ 'alice': 'Alice', 'a newer one': 'Alice', 'bob': 'Bob' });
  rowsByAccount();

  const store = new InventoryStore(phones);
  await store.open(new Blob(['alice']));
  await phones.hold(phone(async () => bytes('demo'), DEMO_SERIAL).phone);
  await landed(store);
  expect(store.rows).toStrictEqual([{ dex: 999 }]);

  let land: (text: string | Promise<string>) => void = () => {};
  const text = new Promise<string>((resolve) => (land = resolve));
  const file = new Blob();
  file.text = () => text;

  return { store, land, opening: store.open(file) };
}

test('a file being read as the demo is let go lands and is kept, the demo’s rows going at once', async () => {
  const { store, land, opening } = await openingOverDemo();

  phones.release();
  expect(store.rows).toBeNull();
  expect(store.status).toStrictEqual({ state: 'reading' });

  mocks.rowsOf.mockReturnValue([{ dex: 2 }]);
  land('a newer one');
  await opening;

  expect(store.rows).toStrictEqual([{ dex: 2 }]);
  await kept([{ dex: 2 }]);
});

test('a file being compared with the kept copy as the demo is let go goes on to ask about its trainer', async () => {
  const { store, land } = await openingOverDemo();

  // The first the store asks of IndexedDB once the file is parsed is whose export is kept.
  const { open } = indexedDB;

  vi.spyOn(indexedDB, 'open').mockImplementationOnce((...asked) => {
    phones.release();

    return open.apply(indexedDB, asked);
  });
  land('bob');
  await prompted(store);

  expect(phones.phone).toBeNull();
  expect(store.pendingReplace).toEqual({ previous: { name: 'Alice' }, next: { name: 'Bob' } });
});

test('a file that fails once the demo has been let go falls back to the kept copy', async () => {
  const { store, land, opening } = await openingOverDemo();

  phones.release();
  land(Promise.reject(new Error('permission denied')));
  await opening;

  await vi.waitFor(() => expect(store.rows).toStrictEqual([{ dex: 1 }]));
  expect(store.status).toStrictEqual({ state: 'failed', reason: 'Could not open that file: permission denied.' });
});

test('the reader’s own rows stay as the demo is let go, until the file being read lands', async () => {
  const { first, second } = await askedOverDemo();

  first.answerReplace(false);
  await vi.waitFor(() => expect(first.rows).toStrictEqual([{ dex: 1 }]));

  mocks.rowsOf.mockReturnValue([{ dex: 2 }]);
  void first.open(new Blob(['alice']));
  phones.release();
  expect(first.rows).toStrictEqual([{ dex: 1 }]);

  await vi.waitFor(() => expect(first.rows).toStrictEqual([{ dex: 2 }]));
  await vi.waitFor(() => expect(second.rows).toStrictEqual([{ dex: 2 }]));
});

/** A store over Alice's kept export, with the demo phone taken up while a file is read whose text `land` gives. */
async function demoOverOpening() {
  parsed({ 'alice': 'Alice', 'a newer one': 'Alice', 'bob': 'Bob' });
  rowsByAccount();

  const store = new InventoryStore(phones);
  await store.open(new Blob(['alice']));

  let land: (text: string | Promise<string>) => void = () => {};
  const text = new Promise<string>((resolve) => (land = resolve));
  const file = new Blob();
  file.text = () => text;

  const opening = store.open(file);
  const { asked, phone: demo } = phone(async () => bytes('demo'), DEMO_SERIAL);

  await phones.hold(demo);
  expect(store.status).toStrictEqual({ state: 'reading' });

  return { store, land, opening, asked };
}

/** Until the demo phone's rows show, with `status` beside them. */
const demoShown = (store: InstanceType<typeof InventoryStore>, status: object = { state: 'idle' }) =>
  vi.waitFor(() => {
    expect(store.rows).toStrictEqual([{ dex: 999 }]);
    expect(store.status).toStrictEqual(status);
  });

test('a file being read as the demo is taken up is kept, and comes back as the demo is let go', async () => {
  const { store, land } = await demoOverOpening();

  mocks.rowsOf.mockReturnValueOnce([{ dex: 2 }]);
  land('a newer one');
  await demoShown(store);
  await vi.waitFor(() => expect(store.ownWaiting).toBe(true));

  const stored = await inStore('inventory', 'export', 'readonly', (exports) => exports.get('latest'));
  expect(stored).toMatchObject({ text: 'a newer one' });

  mocks.rowsOf.mockReturnValue([{ dex: 2 }]);
  phones.release();
  await vi.waitFor(() => expect(store.rows).toStrictEqual([{ dex: 2 }]));
  expect(store.madeUp).toBe(false);
});

test('a file being read as the demo is taken up comes back though the browser would not keep it', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const { store, land } = await demoOverOpening();

  vi.stubGlobal('indexedDB', {
    open: () => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    },
  });
  mocks.rowsOf.mockReturnValueOnce([{ dex: 2 }]);
  land('a newer one');
  await demoShown(store);

  mocks.rowsOf.mockReturnValue([{ dex: 2 }]);
  phones.release();
  await vi.waitFor(() => expect(store.rows).toStrictEqual([{ dex: 2 }]));
  expect(store.unkept).toBe(true);
});

test('a file that fails as the demo waits for it says why beside the demo’s rows', async () => {
  const { store, land } = await demoOverOpening();

  land(Promise.reject(new Error('permission denied')));
  await demoShown(store, { state: 'failed', reason: 'Could not open that file: permission denied.' });

  phones.release();
  await vi.waitFor(() => expect(store.rows).toStrictEqual([{ dex: 1 }]));
  expect(store.status).toStrictEqual({ state: 'idle' });
});

test.each([
  ['replaced', true, [{ dex: 25 }]],
  ['kept', false, [{ dex: 1 }]],
])('a file of another trainer’s asks as the demo waits for it, the old copy %s', async (_, approved, rows) => {
  const { store, land } = await demoOverOpening();

  land('bob');
  await prompted(store);
  store.answerReplace(approved);
  await demoShown(store);

  phones.release();
  await vi.waitFor(() => expect(store.rows).toStrictEqual(rows));
  expect(store.pendingReplace).toBeNull();
});

test('the demo let go before the file it waits for lands is not read', async () => {
  const { store, land, opening, asked } = await demoOverOpening();

  phones.release();
  expect(store.rows).toStrictEqual([{ dex: 1 }]);
  expect(store.status).toStrictEqual({ state: 'reading' });

  mocks.rowsOf.mockReturnValue([{ dex: 2 }]);
  land('a newer one');
  await opening;

  expect(store.rows).toStrictEqual([{ dex: 2 }]);
  expect(store.status).toStrictEqual({ state: 'idle' });
  expect(asked).toHaveLength(0);
});

test.each([
  ['lands', 'before', 'a newer one'],
  ['lands', 'after', 'a newer one'],
  ['fails', 'before', null],
  ['fails', 'after', null],
])('the demo a battle borrows as it waits for a file that %s is read, back %s then', async (_, back, text) => {
  const { store, land, opening } = await demoOverOpening();
  const { phone: again } = phone(async () => bytes('demo'), DEMO_SERIAL);

  phones.lend();

  if (back === 'before') {
    await phones.hold(again);
  }

  land(text ?? Promise.reject(new Error('permission denied')));
  await opening;

  if (back === 'after') {
    await phones.hold(again);
  }

  await vi.waitFor(() => expect(store.madeUp).toBe(true));
  expect(store.rows).toStrictEqual([{ dex: 999 }]);
});

test('another file opened while the demo waits for the first stays over the demo', async () => {
  const { store, land, opening, asked } = await demoOverOpening();

  mocks.rowsOf.mockReturnValue([{ dex: 2 }]);
  await store.open(new Blob(['a newer one']));
  land('alice');

  expect(await opening).toBe(false);
  expect(store.rows).toStrictEqual([{ dex: 2 }]);
  expect(store.status).toStrictEqual({ state: 'idle' });
  expect(asked).toHaveLength(0);

  phones.release();
  expect(store.rows).toStrictEqual([{ dex: 2 }]);
});

test('clear forgets an open prompt and resolves it as declined', async () => {
  parsed({ alice: 'Alice', bob: 'Bob' });

  const store = new InventoryStore(phones);
  await store.read(phone(async () => bytes('alice')).phone);

  const opening = store.open(new Blob(['bob']));
  await prompted(store);

  await store.clear();
  await opening;

  expect(store.pendingReplace).toBeNull();
  expect(store.rows).toBeNull();
});

test('a visit with nothing kept leaves no database behind', async () => {
  const store = new InventoryStore(phones);

  await Promise.all([store.restore(), store.resume()]);

  expect(await indexedDB.databases()).toEqual([]);
});

/**
 * A folder handle as Chrome's picker hands one out, holding PGSharp's export: `text`, last changed at `modified`, or
 * none where `present` is false. The browser answers `permission` when asked whether the folder may be read, then
 * `answer` when a press asks the reader. Each read of the export waits for `gate` where it is set, and throws `fails`
 * where that is. `write` exports again as PGSharp does, a new file in place of the last, which a handle to the last
 * can no longer read.
 */
function picked() {
  const file = {
    text: 'the export',
    modified: 1,
    present: true,
    written: 0,
    permission: 'granted' as PermissionState,
    answer: 'granted' as PermissionState,
    gate: null as Promise<void> | null,
    fails: null as Error | null,
  };

  const gone = () => new DOMException('A requested file or directory could not be found.', 'NotFoundError');

  const folder = {
    kind: 'directory',
    name: 'PGSharp',
    getFileHandle: async (name: string) => {
      if (!file.present || name !== 'PGSStats.json') {
        throw gone();
      }

      const { written } = file;

      return {
        kind: 'file',
        name,
        getFile: async () => {
          await file.gate;

          if (file.fails !== null) {
            throw file.fails;
          }

          if (file.written !== written) {
            throw gone();
          }

          return new File([file.text], name, { lastModified: file.modified });
        },
      };
    },
    queryPermission: async () => file.permission,
    requestPermission: async () => (file.permission = file.answer),
    isSameEntry: async (other: unknown) => other === folder,
  } as unknown as FileSystemDirectoryHandle;

  const write = (text: string, modified: number) => {
    file.text = text;
    file.modified = modified;
    file.written++;
  };

  return { file, folder, write };
}

/** Chrome on Android, whose own picker hands back `folder`, so a picked folder can be kept. */
function picker(folder: FileSystemDirectoryHandle | null) {
  vi.stubGlobal('navigator', { userAgent: ANDROID, maxTouchPoints: 5 });
  vi.stubGlobal('showDirectoryPicker', () => {});
  mocks.pickFolder.mockResolvedValue(folder);
}

const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile';

test('a folder picked has its export read, and is kept to read again on the next visit', async () => {
  const { folder } = picked();
  picker(folder);

  const store = new InventoryStore(phones);
  await store.pick();

  expect(mocks.parseSnapshot).toHaveBeenCalledWith('the export');
  expect(store.rows).toStrictEqual([{ dex: 25 }]);
  expect(store.folder).toStrictEqual({ name: 'PGSharp', asks: false });
  expect(keptPick).toStrictEqual({ folder, modified: 1 });
});

test('a picker dismissed reads nothing and keeps nothing', async () => {
  picker(null);

  const store = new InventoryStore(phones);
  await store.pick();

  expect(mocks.parseSnapshot).not.toHaveBeenCalled();
  expect(store.status).toStrictEqual({ state: 'idle' });
  expect(store.folder).toBeNull();
  expect(keptPick).toBeNull();
});

test('a picker that fails says why', async () => {
  picker(null);
  mocks.pickFolder.mockRejectedValue(new Error('not from a press'));

  const store = new InventoryStore(phones);
  await store.pick();

  expect(store.status).toStrictEqual({ state: 'failed', reason: 'Could not open that folder: not from a press.' });
});

test('a folder picked in one tab is followed in the others, which do not read its export again', async () => {
  parsed({ alice: 'Alice', bob: 'Bob', newer: 'Bob' });
  await new InventoryStore(phones).open(new Blob(['alice']));

  const { first, second } = tabs();
  const { folder, write } = picked();
  picker(folder);
  write('bob', 2);
  await first.checkFile();
  expect(first.folder).toBeNull();

  const picking = second.pick();
  await prompted(second);
  expect(first.folder).toBeNull();
  second.answerReplace(true);
  await picking;

  await vi.waitFor(() => expect(first.folder).toStrictEqual({ name: 'PGSharp', asks: false }));
  await vi.waitFor(() => expect(first.trainer).toStrictEqual({ name: 'Bob' }));
  expect(first.pendingReplace).toBeNull();

  // Read in the second tab, and in the first off the copy that one kept.
  expect(mocks.parseSnapshot.mock.calls.filter(([text]) => text === 'bob')).toHaveLength(2);

  // Coming back to the first tab, as PGSharp has exported since.
  write('newer', 3);
  await first.checkFile();
  expect(mocks.parseSnapshot).toHaveBeenLastCalledWith('newer');

  // Another folder in place of it, with no export in it yet.
  const other = picked();
  Object.assign(other.folder, { name: 'Other' });
  other.file.present = false;
  picker(other.folder);
  await second.pick();
  await vi.waitFor(() => expect(first.folder).toStrictEqual({ name: 'Other', asks: false }));
});

test('a folder picked in another tab during a press here is followed once the press is done with', async () => {
  parsed({ alice: 'Alice', bob: 'Bob' });
  await new InventoryStore(phones).open(new Blob(['alice']));

  const { first, second, told } = tabs();
  picker(changed('bob'));

  const pressing = first.pick();
  await prompted(first);

  const { folder } = picked();
  Object.assign(folder, { name: 'Other' });
  picker(folder);
  mocks.parseSnapshot.mockReturnValue({});
  await second.pick();
  expect(second.folder).toStrictEqual({ name: 'Other', asks: false });
  await vi.waitFor(() => expect(told).toContainEqual({ type: 'folder' }));

  first.answerReplace(false);
  await pressing;
  await vi.waitFor(() => expect(first.folder).toStrictEqual({ name: 'Other', asks: false }));
  expect(keptPick).toStrictEqual({ folder, modified: 1 });
});

test('Keep over the export in a folder picked goes back to the folder kept before, and to none with none', async () => {
  parsed({ alice: 'Alice', bob: 'Bob' });
  await new InventoryStore(phones).open(new Blob(['alice']));

  const mine = picked();
  const theirs = picked();
  Object.assign(theirs.folder, { name: 'Other' });
  theirs.write('bob', 5);

  const store = new InventoryStore(phones);

  const turnDown = async ({ folder }: ReturnType<typeof picked>) => {
    picker(folder);

    const picking = store.pick();

    await prompted(store);
    store.answerReplace(false);
    await picking;
  };

  await turnDown(theirs);
  expect(store.folder).toBeNull();
  expect(keptPick).toBeNull();

  mine.write('alice', 1);
  picker(mine.folder);
  await store.pick();
  await turnDown(theirs);
  expect(store.folder).toStrictEqual({ name: 'PGSharp', asks: false });
  expect(keptPick).toStrictEqual({ folder: mine.folder, modified: 1 });

  // The one kept, picked again once another account has exported to it, is not asked about on each return.
  mine.write('bob', 2);
  await turnDown(mine);
  expect(keptPick).toStrictEqual({ folder: mine.folder, modified: 2 });

  mine.write('alice', 3);
  await store.checkFile();
  expect(mocks.parseSnapshot).toHaveBeenLastCalledWith('alice');
  expect(keptPick).toStrictEqual({ folder: mine.folder, modified: 3 });
});

test("the next visit reads the kept folder's export again only once it has changed", async () => {
  const { file, folder } = picked();
  picker(folder);
  keptPick = { folder, modified: 1 };

  const store = new InventoryStore(phones);
  await store.checkFile();

  expect(mocks.parseSnapshot).not.toHaveBeenCalled();
  expect(store.folder).toStrictEqual({ name: 'PGSharp', asks: false });

  file.text = 'the newer export';
  file.modified = 2;
  await store.checkFile();

  expect(mocks.parseSnapshot).toHaveBeenCalledWith('the newer export');
  expect(store.rows).toStrictEqual([{ dex: 25 }]);
  expect(keptPick).toStrictEqual({ folder, modified: 2 });

  // Looked for once a visit: the second check asked the file, not IndexedDB.
  expect(mocks.keptFolder).toHaveBeenCalledTimes(1);
});

/** Chrome on Android with a kept folder, whose export has changed to `text` since it was last read. */
function changed(text: string) {
  const { folder, write } = picked();
  picker(folder);
  keptPick = { folder, modified: 1 };
  write(text, 2);

  return folder;
}

/** The next visit, a store started from nothing, once it has checked the kept folder. */
async function nextVisit() {
  const next = new InventoryStore(new PhoneStore());
  await next.checkFile();

  return next;
}

test("a read of the kept folder's export that a reload cut off is made again on the next visit", async () => {
  const folder = changed('the newer export');
  mocks.gameData.mockReturnValueOnce(new Promise(() => {}));

  void new InventoryStore(phones).checkFile();
  await vi.waitFor(() => expect(mocks.gameData).toHaveBeenCalled());

  expect((await nextVisit()).rows).toStrictEqual([{ dex: 25 }]);
  expect(keptPick).toStrictEqual({ folder, modified: 2 });
});

test.each([
  ['game master', mocks.gameData],
  ['reader', mocks.loadChunk],
])('a changed export is read again until the %s it needs can be fetched', async (_, fetched) => {
  changed('the newer export');
  fetched.mockRejectedValueOnce(new Error('Failed to fetch')).mockRejectedValueOnce(new Error('Failed to fetch'));

  await nextVisit();
  const store = await nextVisit();

  expect(store.status).toStrictEqual({ state: 'failed', reason: NOT_LOADED });

  await store.checkFile();

  expect(store.rows).toStrictEqual([{ dex: 25 }]);
  expect(store.status).toStrictEqual({ state: 'idle' });
});

test('an export the browser refused to keep is read again on the next visit', async () => {
  changed('the newer export');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('indexedDB', undefined);

  const store = await nextVisit();
  await store.checkFile();

  expect(store.rows).toStrictEqual([{ dex: 25 }]);
  expect(mocks.parseSnapshot, 'once a visit').toHaveBeenCalledTimes(1);

  vi.stubGlobal('indexedDB', new IDBFactory());

  expect((await nextVisit()).rows).toStrictEqual([{ dex: 25 }]);
});

test('a read a newer one overtook is made again by the next check', async () => {
  changed('the newer export');

  let answer: (gameMaster: object) => void = () => {};
  mocks.gameData.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));

  const store = new InventoryStore(phones);
  const checking = store.checkFile();
  await vi.waitFor(() => expect(mocks.gameData).toHaveBeenCalled());
  await store.read(phone(async () => bytes('the phone export')).phone);
  answer({});
  await checking;
  mocks.parseSnapshot.mockClear();
  await store.checkFile();

  expect(mocks.parseSnapshot).toHaveBeenCalledExactlyOnceWith('the newer export');
});

test("a site backup's export gives way to the kept folder's as soon as that may be read, changed or not", async () => {
  const { file, folder } = picked();
  picker(folder);
  keptPick = { folder, modified: 1 };

  const store = await nextVisit();

  const imported = async () => {
    const copy = { text: 'the export in the backup', at: 1_000 };

    await inStore('inventory', 'export', 'readwrite', (exports) => exports.put(copy, 'latest'));
    await store.restored(true);
  };

  await imported();
  expect(mocks.parseSnapshot.mock.calls).toEqual([['the export in the backup'], ['the export']]);
  expect(store.readAt).toBeGreaterThan(1_000);
  expect(keptPick).toStrictEqual({ folder, modified: 1 });

  // The next import comes as the browser would ask before the folder is read, which only a press can have it do.
  file.permission = 'prompt';
  await imported();
  expect(store.readAt).toBe(1_000);

  file.permission = 'granted';
  mocks.parseSnapshot.mockClear();
  await nextVisit();
  expect(mocks.parseSnapshot).toHaveBeenCalledExactlyOnceWith('the export');
});

test('a changed export that does not parse says why once, and is not read again on the next visit', async () => {
  changed('not json');
  mocks.parseSnapshot.mockImplementation(() => {
    throw new Error('Unexpected token');
  });

  expect((await nextVisit()).status.state).toBe('failed');
  expect((await nextVisit()).status).toStrictEqual({ state: 'idle' });
  expect(mocks.parseSnapshot).toHaveBeenCalledTimes(1);
});

test('an export that does not parse is not read again after one the browser refused to keep', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('indexedDB', undefined);

  const store = new InventoryStore(phones);
  await store.open(new Blob(['the export']));

  const folder = changed('not json');
  mocks.parseSnapshot.mockImplementation(() => {
    throw new Error('Unexpected token');
  });
  await store.checkFile();

  expect(store.status.state).toBe('failed');
  expect(keptPick).toStrictEqual({ folder, modified: 2 });
});

test("a changed export of another trainer's asks on each visit until it is turned down", async () => {
  parsed({ alice: 'Alice', bob: 'Bob' });
  await new InventoryStore(phones).open(new Blob(['alice']));
  changed('bob');

  const left = new InventoryStore(phones);
  void left.checkFile();
  await prompted(left);

  const store = new InventoryStore(phones);
  const checking = store.checkFile();
  await prompted(store);
  store.answerReplace(false);
  await checking;
  mocks.parseSnapshot.mockClear();

  await nextVisit();

  expect(mocks.parseSnapshot).not.toHaveBeenCalledWith('bob');
});

test("a Forget as the kept folder's export lands, before it is kept, leaves no folder kept", async () => {
  changed('the newer export');

  const store = new InventoryStore(phones);
  let forgetting: Promise<void> | undefined;
  store.subscribe(() => {
    if (store.rows !== null) {
      forgetting ??= store.clear();
    }
  });

  await store.checkFile();
  await forgetting;

  expect(forgetting).toBeDefined();
  expect(keptPick).toBeNull();
});

test('a check that finds the export unchanged redraws nothing', async () => {
  const { folder } = picked();
  picker(folder);

  const store = new InventoryStore(phones);
  await store.pick();

  const emits = store.emits;
  await store.checkFile();

  expect(store.emits).toBe(emits);
});

test('an export PGSharp writes anew is found in the folder, though the file first read is gone', async () => {
  const { folder, write } = picked();
  picker(folder);

  const store = new InventoryStore(phones);
  await store.pick();
  write('the newer export', 2);
  await store.checkFile();

  expect(mocks.parseSnapshot).toHaveBeenLastCalledWith('the newer export');
  expect(store.status).toStrictEqual({ state: 'idle' });
  expect(keptPick).toStrictEqual({ folder, modified: 2 });
});

test('a folder picked with no export says so, and is kept for when there is one', async () => {
  const { file, folder } = picked();
  picker(folder);
  file.present = false;

  const store = new InventoryStore(phones);
  await store.pick();

  expect(mocks.parseSnapshot).not.toHaveBeenCalled();
  expect(store.status).toStrictEqual({
    state: 'failed',
    reason:
      'The folder PGSharp has no PGSStats.json. Turn on the inventory export in PGSharp’s settings, or choose the ' +
      'folder it saves in.',
  });
  expect(store.folder).toStrictEqual({ name: 'PGSharp', asks: false });
  expect(keptPick).toStrictEqual({ folder, modified: Number.NaN });

  // The next visit, once PGSharp has written one.
  file.present = true;
  const next = new InventoryStore(new PhoneStore());
  await next.checkFile();

  expect(mocks.parseSnapshot).toHaveBeenCalledWith('the export');
  expect(next.status).toStrictEqual({ state: 'idle' });
  expect(keptPick).toStrictEqual({ folder, modified: 1 });
});

test('a kept folder the browser would ask about waits for Refresh, which asks', async () => {
  const { file, folder } = picked();
  picker(folder);
  keptPick = { folder, modified: 1 };
  file.permission = 'prompt';

  const store = new InventoryStore(phones);
  await store.checkFile();

  expect(mocks.parseSnapshot).not.toHaveBeenCalled();
  expect(store.folder).toStrictEqual({ name: 'PGSharp', asks: true });

  await store.refreshFile();

  // Read though it has not changed, Refresh being asked for.
  expect(mocks.parseSnapshot).toHaveBeenCalledWith('the export');
  expect(store.folder).toStrictEqual({ name: 'PGSharp', asks: false });
});

test('a Refresh the browser does not allow says so, and reads nothing', async () => {
  const { file, folder } = picked();
  picker(folder);
  keptPick = { folder, modified: 1 };
  file.permission = 'prompt';
  file.answer = 'denied';

  const store = new InventoryStore(phones);
  await store.checkFile();
  await store.refreshFile();

  expect(mocks.parseSnapshot).not.toHaveBeenCalled();
  expect(store.status).toStrictEqual({
    state: 'failed',
    reason: 'This site was not allowed to read the folder PGSharp. Try again, and allow it when the browser asks.',
  });
  expect(store.folder).toStrictEqual({ name: 'PGSharp', asks: true });
});

test('an export that can no longer be read says why, and the rows stay', async () => {
  const { file, folder } = picked();
  picker(folder);

  const store = new InventoryStore(phones);
  await store.pick();

  file.fails = new Error('the file is gone');
  await store.checkFile();

  expect(store.status).toStrictEqual({ state: 'failed', reason: 'Could not read PGSStats.json: the file is gone.' });
  expect(store.rows).toStrictEqual([{ dex: 25 }]);
});

test('Forget drops the kept folder with the rows, so the next visit reads nothing', async () => {
  const { folder } = picked();
  picker(folder);

  const store = new InventoryStore(phones);
  await store.pick();
  await store.clear();

  expect(store.folder).toBeNull();
  expect(keptPick).toBeNull();

  mocks.parseSnapshot.mockClear();
  const next = new InventoryStore(new PhoneStore());
  await next.checkFile();

  expect(mocks.parseSnapshot).not.toHaveBeenCalled();
  expect(next.folder).toBeNull();
});

test('a check that a Forget overtook neither reads the export nor keeps the folder', async () => {
  const { file, folder } = picked();
  picker(folder);
  keptPick = { folder, modified: 1 };
  file.modified = 2;

  let release = () => {};
  file.gate = new Promise((resolve) => (release = resolve));

  const store = new InventoryStore(phones);
  const checking = store.checkFile();

  await vi.waitFor(() => expect(mocks.keptFolder).toHaveBeenCalled());
  await store.clear();
  release();
  await checking;

  expect(mocks.parseSnapshot).not.toHaveBeenCalled();
  expect(store.folder).toBeNull();
  expect(keptPick).toBeNull();
});

test('a browser that cannot keep a folder never looks for one', async () => {
  const store = new InventoryStore(phones);
  await store.checkFile();
  await store.clear();

  expect(mocks.keptFolder).not.toHaveBeenCalled();
  expect(mocks.keepFolder).not.toHaveBeenCalled();
});

test('a check while the picker is open leaves the pick to read the export', async () => {
  const { folder } = picked();
  picker(folder);

  let choose: (picked: FileSystemDirectoryHandle) => void = () => {};
  mocks.pickFolder.mockReturnValue(new Promise((resolve) => (choose = resolve)));

  const store = new InventoryStore(phones);
  const picking = store.pick();

  // Closing Android's picker brings the page back into view before the pick has its file.
  await store.checkFile();
  choose(folder);
  await picking;

  expect(mocks.parseSnapshot).toHaveBeenCalledWith('the export');
  expect(store.rows).toStrictEqual([{ dex: 25 }]);
  expect(keptPick).toStrictEqual({ folder, modified: 1 });
});

test('a press while the picker is open leaves the pick to finish, and the next opens a picker again', async () => {
  const { folder } = picked();
  picker(folder);
  keptPick = { folder, modified: 1 };

  const store = new InventoryStore(phones);
  await store.checkFile();

  const other = picked();
  Object.assign(other.folder, { name: 'Other' });

  let choose: (picked: FileSystemDirectoryHandle | null) => void = () => {};
  mocks.pickFolder.mockReturnValue(new Promise((resolve) => (choose = resolve)));

  const presses = [store.pick(), store.pick(), store.refreshFile()];
  expect(mocks.pickFolder).toHaveBeenCalledTimes(1);

  choose(other.folder);
  await Promise.all(presses);
  expect(store.rows).toStrictEqual([{ dex: 25 }]);
  expect(keptPick).toStrictEqual({ folder: other.folder, modified: 1 });

  // One closed with nothing picked, and one that failed.
  mocks.pickFolder.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('not from a press'));
  await store.pick();
  await store.pick();
  await store.pick();
  expect(mocks.pickFolder).toHaveBeenCalledTimes(4);
});

test('a check while Refresh asks the browser leaves the Refresh to read the export', async () => {
  const { file, folder } = picked();
  picker(folder);
  keptPick = { folder, modified: 1 };
  file.permission = 'prompt';

  const store = new InventoryStore(phones);
  await store.checkFile();

  let allow = () => {};
  file.gate = new Promise((resolve) => (allow = resolve));

  const refreshing = store.refreshFile();
  await store.checkFile();
  allow();
  await refreshing;

  expect(mocks.parseSnapshot).toHaveBeenCalledWith('the export');
  expect(store.folder).toStrictEqual({ name: 'PGSharp', asks: false });
});

test('a check leaves a phone read under way to finish, and the next check reads the changed export', async () => {
  const { file, folder } = picked();
  picker(folder);
  keptPick = { folder, modified: 1 };
  file.modified = 2;

  const store = new InventoryStore(phones);
  const { shell, release } = held();
  const { asked, phone: device } = phone(shell);
  const reading = store.read(device);
  await reached(asked);

  await store.checkFile();
  release('the phone export');
  await reading;

  expect(mocks.parseSnapshot).toHaveBeenCalledTimes(1);
  expect(mocks.parseSnapshot).toHaveBeenCalledWith('the phone export');

  await store.checkFile();

  expect(mocks.parseSnapshot).toHaveBeenLastCalledWith('the export');
  expect(keptPick).toStrictEqual({ folder, modified: 2 });
});

test('a check leaves an open prompt over a different trainer for the reader to answer', async () => {
  parsed({ alice: 'Alice', bob: 'Bob' });

  const { file, folder } = picked();
  picker(folder);
  keptPick = { folder, modified: 1 };
  file.modified = 2;

  const store = new InventoryStore(phones);
  await store.read(phone(async () => bytes('alice')).phone);

  const opening = store.open(new Blob(['bob']));
  await prompted(store);

  await store.checkFile();

  expect(store.pendingReplace).toStrictEqual({ previous: { name: 'Alice' }, next: { name: 'Bob' } });

  store.answerReplace(true);
  await opening;

  expect(store.trainer).toEqual({ name: 'Bob' });
});

test("a computer's browser keeps no folder, even one that could: no game there updates it", async () => {
  picker(picked().folder);
  vi.stubGlobal('navigator', {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0',
    maxTouchPoints: 0,
  });
  keptPick = { folder: picked().folder, modified: 1 };

  const store = new InventoryStore(phones);
  await store.checkFile();
  await store.clear();

  expect(mocks.keptFolder).not.toHaveBeenCalled();
  expect(mocks.keepFolder).not.toHaveBeenCalled();
  expect(store.folder).toBeNull();
});

test("a restore that lands after a check of the kept folder failed leaves the check's reason", async () => {
  const store = new InventoryStore(phones);
  await store.open(new Blob(['the export']));
  await kept([{ dex: 25 }]);

  const { file, folder } = picked();
  picker(folder);
  keptPick = { folder, modified: 1 };
  file.fails = new Error('the file is gone');

  const next = new InventoryStore(new PhoneStore());
  await next.checkFile();
  await next.restore();

  expect(next.rows).toStrictEqual([{ dex: 25 }]);
  expect(next.status).toStrictEqual({ state: 'failed', reason: 'Could not read PGSStats.json: the file is gone.' });
});
