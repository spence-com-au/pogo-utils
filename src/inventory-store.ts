/**
 * The owned Pokémon this document holds, read from PGSharp's export rather than fetched: the whole account, decoded,
 * which the Pokédex marks against. Read off each phone the `phoneStore` comes to hold, or from a copy of the export the
 * reader opens. The export itself is kept in IndexedDB, the latest read alone, and parsed again as the next visit
 * starts, so the Pokédex is marked before a phone is connected; Forget drops it, and so does letting the demo phone go,
 * whose made-up export is kept nowhere. Never published — the export is the account itself, so it stays in the browser.
 */

import { loadChunk } from './chunks.js';
import type { Phone } from './core/browser/webusb.js';
import { said } from './errors.js';
import { inStore } from './indexed-db.js';
import type { Result } from './inventory-read.js';
import { DEMO_SERIAL, phoneStore, type PhoneStore } from './phone-store.js';
import { KEY_PREFIX } from './storage-namespace.js';
import { Store, useStore } from './store.js';
import type { Row, Trainer } from './tools/inventory/snapshot.mts';

/** Whether a read is under way, or why the last one failed. */
export type Status = { state: 'idle' } | { state: 'reading' } | { state: 'failed'; reason: string };

/** Where the export is kept: a database of the namespace's own, its one store holding the latest read under one key. */
const DATABASE = `${KEY_PREFIX}inventory`;
const STORE = 'export';
const LATEST = 'latest';

/** What is kept: the export as it was read, and when, in milliseconds since the epoch. */
interface Kept {
  text: string;
  at: number;
}

const isKept = (value: unknown): value is Kept =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Kept).text === 'string' &&
  typeof (value as Kept).at === 'number';

/** `inventory-read.ts`, fetched once a read starts, and what a failure to fetch it says in place of a read's result. */
const reader = (read: (module: typeof import('./inventory-read.js')) => Promise<Result>): Promise<Result> =>
  loadChunk(() => import('./inventory-read.js'))
    .then(read)
    .catch((error: unknown) => ({ reason: `could not read the inventory: ${said(error)}` }));

/**
 * Asked before a kept export is overwritten with one from a different trainer: a wrong phone or file would replace the
 * whole account silently otherwise. Answers true to replace, false to keep the old one.
 */
export type ConfirmReplace = (previous: Trainer, next: Trainer) => Promise<boolean> | boolean;

const defaultConfirmReplace: ConfirmReplace = (previous, next) =>
  typeof window !== 'undefined' &&
  window.confirm(`Replace the saved copy for ${previous.name} with this one for ${next.name}?`);

/** A class rather than module state so a test can start from nothing; the document has the one instance below. */
export class InventoryStore extends Store {
  status: Status = { state: 'idle' };
  readonly #phones: PhoneStore;

  /** The rows the last read that landed produced, kept through a read after it and after its phone is let go. */
  rows: readonly Row[] | null = null;

  /**
   * The trainer the rows came from, kept beside them. Null where an older export leaves out the `account` block, or
   * where there are no rows: the next visit re-derives it from the kept export, so no migration.
   */
  trainer: Trainer | null = null;

  /** When the read the rows came from was made, in milliseconds since the epoch, or null with no rows. */
  readAt: number | null = null;

  /**
   * The serial of the phone last read, so a phone held again with it is not read again: a battle hands the phone it
   * borrowed back as a new connection to the same serial.
   */
  #serial: string | null = null;

  /** What the read under way is of, so a second read of the same phone is left to the first. */
  #reading: Phone | 'file' | null = null;

  /** Which read is current, so one a newer read or a clear overtook cannot land over what replaced it. */
  #token = 0;

  /**
   * The trainer in the kept copy on IndexedDB, so a new read for a different trainer prompts before replacing it.
   * `trainer` on its own cannot stand for this: it mirrors whatever is in memory, which the demo covers with its own
   * null-named rows while the real kept copy sits untouched beneath it.
   */
  #keptTrainer: Trainer | null = null;

  /** What to ask before a kept export is overwritten with one from a different trainer. */
  readonly #confirmReplace: ConfirmReplace;

  /** Reads each phone `phones` comes to hold, unless it is the one last read. */
  constructor(phones: PhoneStore, confirmReplace: ConfirmReplace = defaultConfirmReplace) {
    super();
    this.#phones = phones;
    this.#confirmReplace = confirmReplace;

    phones.subscribe(() => {
      const { phone } = phones;

      if (phone !== null && phone.serial !== this.#serial) {
        void this.read(phone);
      } else if (phone === null && this.#serial === DEMO_SERIAL) {
        // The demo's made-up rows go with the demo phone, but any real export the reader had kept before trying the
        // demo is restored from IndexedDB — a Forget would take it too, which the demo was never supposed to do.
        this.#dropDemo();
      }
    });
  }

  /**
   * Reads PGSharp's export off `phone` and parses it to rows, fetching the game master once to resolve them against. A
   * read already under way for the same phone is left to finish rather than started again.
   */
  async read(phone: Phone): Promise<void> {
    if (this.status.state === 'reading' && this.#reading === phone) {
      return;
    }

    this.#serial = phone.serial;
    await this.#land(
      phone,
      reader((module) => module.phoneRows(phone)),
    );
  }

  /**
   * Parses the export kept from an earlier visit, unless a read has started since this was asked. Storage the browser
   * refuses, as in a private window, keeps nothing, so finding nothing is all it says.
   */
  async restore(): Promise<void> {
    const token = this.#token;
    let kept: unknown;

    try {
      kept = await inStore(DATABASE, STORE, 'readonly', (store) => store.get(LATEST));
    } catch {
      return;
    }

    if (!isKept(kept) || this.#token !== token) {
      return;
    }

    const { text, at } = kept;
    const landed = await reader((module) => module.textRows(text));

    if (this.#token !== token) {
      return;
    }

    if ('rows' in landed) {
      this.rows = landed.rows;
      this.trainer = landed.trainer;
      this.#keptTrainer = landed.trainer;
      this.readAt = at;
    } else {
      this.status = { state: 'failed', reason: landed.reason };
    }

    this.emit();
  }

  /** Reads a copy of PGSharp's export the reader opened, superseding any read under way. */
  async open(file: Blob): Promise<void> {
    await this.#land(
      'file',
      reader((module) => module.fileRows(file)),
    );
  }

  /**
   * Holds the status at reading until `result` lands, unless a later read or a clear overtakes it first. A phone read
   * that fails once the phone is no longer held was cut off — lent to a battle or unplugged — rather than refused, so
   * it says nothing and leaves the phone to be read again when it is next held.
   */
  async #land(source: Phone | 'file', result: Promise<Result>): Promise<void> {
    const token = ++this.#token;

    this.#reading = source;
    this.status = { state: 'reading' };
    this.emit();

    const landed = await result;

    if (this.#token !== token) {
      return;
    }

    this.#reading = null;

    if ('rows' in landed) {
      // The demo phone's export is not kept across visits: it is a made-up account for showing what the tab does, and a
      // next visit with no demo connected would read as the reader's own Pokémon.
      const willKeep = source === 'file' || source.serial !== DEMO_SERIAL;

      // A wrong phone or file would replace the whole kept account silently otherwise, so ask when the names differ —
      // not when either is null, which is an older export without an `account` block or the demo's made-up rows,
      // neither of which can be compared. The demo is skipped because its land does not touch the kept copy.
      if (
        willKeep &&
        this.#keptTrainer !== null &&
        landed.trainer !== null &&
        this.#keptTrainer.name !== landed.trainer.name &&
        !(await this.#confirmReplace(this.#keptTrainer, landed.trainer))
      ) {
        if (this.#token !== token) {
          return;
        }

        this.status = { state: 'idle' };
        this.emit();
        return;
      }

      if (this.#token !== token) {
        return;
      }

      const kept: Kept = { text: landed.text, at: Date.now() };

      this.rows = landed.rows;
      this.trainer = landed.trainer;
      this.readAt = kept.at;
      this.status = { state: 'idle' };

      // A file is no phone, so leave `#serial` at null — a kept file standing in for a phone must not be mistaken for
      // the demo when the demo is let go, and must not block the next phone handed back from being read.
      if (source === 'file') {
        this.#serial = null;
      }

      if (willKeep) {
        this.#keptTrainer = landed.trainer;
        void this.#keep((store) => store.put(kept, LATEST));
      }
    } else if (source !== 'file' && this.#phones.phone !== source) {
      this.#serial = null;
      this.status = { state: 'idle' };
    } else {
      this.status = { state: 'failed', reason: landed.reason };
    }

    this.emit();
  }

  /**
   * Forgets what was read, back to before any read, the kept copy included, and drops a read still under way. Answers
   * once the kept copy is gone.
   */
  clear(): Promise<void> {
    this.#token++;
    this.#serial = null;
    this.#reading = null;
    this.rows = null;
    this.trainer = null;
    this.#keptTrainer = null;
    this.readAt = null;
    this.status = { state: 'idle' };
    this.emit();

    return this.#keep((store) => store.delete(LATEST));
  }

  /**
   * Drops the demo phone's made-up rows and whatever came with it, then reads the kept copy back off IndexedDB — a
   * real export the reader had opened or read off a real phone before trying the demo. Nothing kept leaves the panel
   * reading as it did before the demo. The write side is left alone, so `clear`'s delete is the only thing that takes
   * a kept copy out of IndexedDB.
   */
  #dropDemo(): void {
    this.#token++;
    this.#serial = null;
    this.#reading = null;
    this.rows = null;
    this.readAt = null;
    this.status = { state: 'idle' };
    this.emit();

    void this.restore();
  }

  /**
   * Changes the kept copy. IndexedDB commits writes to one store in the order they were started, so a Forget straight
   * after a read deletes what the read put. A change that fails is told on the console rather than the panel: the rows
   * read are still shown, and only the next visit goes without them.
   */
  #keep(act: (store: IDBObjectStore) => IDBRequest): Promise<void> {
    return inStore(DATABASE, STORE, 'readwrite', act).then(
      () => undefined,
      (error: unknown) => console.error(`${DATABASE}: ${said(error)} — the next visit will not have this read`),
    );
  }
}

/** The document's store, which outlives any one tab. */
export const inventoryStore = new InventoryStore(phoneStore);

void inventoryStore.restore();

/** The document's store, with the calling component redrawn whenever it changes. */
export function useInventory(): InventoryStore {
  return useStore(inventoryStore);
}
