/**
 * The owned Pokémon this document holds, read from PGSharp's export rather than fetched: the whole account, decoded,
 * which the Pokédex marks against. Read off each phone the `phoneStore` comes to hold, or from a copy of the export the
 * reader opens. The export itself is kept in IndexedDB, the latest read alone, and parsed again as the next visit
 * starts, so the Pokédex is marked before a phone is connected; only Forget, or restoring a site backup, deletes it.
 * Letting the demo phone go drops the demo's made-up rows, which are kept nowhere, and brings back the kept copy. An
 * export the browser would not keep stands in for the kept copy until the page is closed, in a site backup too. Never
 * published — the export is the account itself, so it stays in the browser but for a site backup the reader makes.
 *
 * What reads an export is fetched only as one is read, so an update since the page loaded can have taken it away, and
 * the page then loads itself again, as `chunks.ts` says. An export opened from a file or a folder is carried over that
 * and read after it, while one on a phone is still there to read again.
 *
 * On Android, where the browser can keep a folder the reader picked, as Chrome can, the export in the folder PGSharp
 * writes to is read again as each visit starts and as the page comes back into view, wherever it has changed since, and
 * once a site backup is restored: `export-file.ts` says why only there, why the folder rather than the file, and how
 * and when the browser lets it.
 */

import { loadChunk } from './chunks.js';
import type { Phone } from './core/browser/webusb.js';
import { said, sentence } from './errors.js';
import { allowed, canKeep, exportIn, keepFolder, keptFolder, pickFolder, type Picked } from './export-file.js';
import { inStore, type Stores } from './indexed-db.js';
import type { Result } from './inventory-read.js';
import { DEMO_SERIAL, phoneStore, type PhoneStore } from './phone-store.js';
import { INVENTORY } from './storage-names.js';
import { Store, useStore } from './store.js';
import { PGSTATS } from './inventory/pgstats.mts';
import type { GameFavourite, Row, Trainer } from './inventory/snapshot.mts';

/** Whether a read is under way, or why the last one failed. */
export type Status = { state: 'idle' } | { state: 'reading' } | { state: 'failed'; reason: string };

/** Where the export is kept: in the database `INVENTORY`, its one store holding the latest read under one key. */
const STORE = 'export';
const LATEST = 'latest';

/** The key in that store of an export whose read an update cut off, as text, until the page has loaded itself again. */
const CARRIED = 'carried';

/**
 * What is kept: the export as it was read, when, and the trainer the parse found. `trainer` is optional for a record
 * saved before the panel started prompting over a change of trainer, which the next read overwrites with one that
 * carries it; where the trainer is wanted before then, the text is parsed to find it.
 */
interface Kept {
  text: string;
  at: number;
  trainer?: Trainer | null;
}

/**
 * Whether `value` holds an export and when it was read, since a site backup edited by hand can put anything there. The
 * phone panel throws on a time too far back to be a date, and none was read before 1970.
 */
const isKept = (value: unknown): value is Kept =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Kept).text === 'string' &&
  typeof (value as Kept).at === 'number' &&
  (value as Kept).at >= 0;

/** The kept record on IndexedDB, or null with none there. Throws where the browser refuses storage. */
async function storedCopy(): Promise<Kept | null> {
  const value: unknown = await inStore(INVENTORY, STORE, 'readonly', (store) => store.get(LATEST));

  return isKept(value) ? value : null;
}

/**
 * `inventory-read.ts`, fetched once a read starts. Where it or the game master does not load, the export is not at
 * fault, so what the reader can do stands in place of a read's result and the reason goes to the console. `carry` is
 * `loadChunk`'s, for an export that is nowhere but in this document.
 */
const reader = (
  read: (module: typeof import('./inventory-read.js')) => Promise<Result>,
  carry?: () => Promise<boolean>,
): Promise<Result> =>
  loadChunk(() => import('./inventory-read.js'), carry)
    .then(read)
    .catch((error: unknown) => {
      console.error(`could not load what reads the inventory: ${said(error)}`);

      return {
        reason:
          'The site could not load what it needs to read your Pokémon. Check your connection and try again, or load ' +
          'the page again.',
      };
    });

/**
 * The folder kept to read the export in again, by its name, and whether the browser asks before reading it, which only
 * a press can.
 */
export interface KeptFolder {
  name: string;
  asks: boolean;
}

/**
 * What the export read off the phone with this `serial` says of the game there: whose it is, the day PGSharp wrote the
 * export and the searches saved by then, each null where it does not say.
 */
export interface OnPhone {
  serial: string;
  trainer: Trainer | null;
  exportedOn: Date | null;
  gameFavourites: readonly GameFavourite[] | null;
}

/** What a prompt is open about: the trainer the kept copy belongs to, and the one about to replace it. */
export interface PendingReplace {
  previous: Trainer;
  next: Trainer;
}

/**
 * What a tab tells the site's other tabs: another copy kept in place of the last, a Forget or a folder picked. `file`
 * says that the copy came from a file, PGSharp's export or a site backup with one in it, rather than off a phone.
 */
export type KeptNotice = { type: 'kept'; file: boolean } | { type: 'forgot' } | { type: 'folder' };

/** What is used of a BroadcastChannel, so a test can pass its own. */
export interface KeptChannel {
  postMessage(notice: KeptNotice): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<KeptNotice>) => void): void;
}

/** A class rather than module state so a test can start from nothing; the document has the one instance below. */
export class InventoryStore extends Store {
  status: Status = { state: 'idle' };
  readonly #phones: PhoneStore;

  /** The rows the last read that landed produced, kept through a read after it and after its phone is let go. */
  rows: readonly Row[] | null = null;

  /** The name of every tag in the export the rows came from, one that no Pokémon has included. */
  tagNames: readonly string[] = [];

  /**
   * The trainer the rows came from, kept beside them. Null where an older export leaves out the `account` block, or
   * where there are no rows: the next visit re-derives it from the kept export, so no migration.
   */
  trainer: Trainer | null = null;

  /**
   * The day PGSharp wrote the export the rows came from, or null where the export does not say or there are no rows.
   * Parsed from the kept export again each visit, as `trainer` is.
   */
  exportedOn: Date | null = null;

  /**
   * What the last export read off a phone says of the game there. Known before the reader is asked whether to replace
   * another trainer's Pokémon and kept whichever they answer, so it can be of another trainer than the rows. Null with
   * none read, and once the rows are a file's, a site backup's or another tab's.
   */
  onPhone: OnPhone | null = null;

  /** When the read the rows came from was made, in milliseconds since the epoch, or null with no rows. */
  readAt: number | null = null;

  /**
   * Why the last restore could not read the kept export: `corrupt` where it does not parse, which another try would not
   * change, and `failed` where one might land, as after a lost connection. Null once an export is read and with none
   * kept. `status` cannot say so, since a failed read or a check of the kept folder puts its own reason there.
   */
  unread: 'failed' | 'corrupt' | null = null;

  /** Whether the browser refused to keep the last read, which then lasts only until the page is closed. */
  unkept = false;

  /** Whether the browser kept what the last read had to keep, once it has answered: true where that is nothing. */
  written = Promise.resolve(true);

  /** Whether this document opened an export carried over a reload, for the panel it was opened in to come back too. */
  resumed = false;

  /**
   * Set while a read lands for a trainer other than the one the kept copy belongs to: the panel shows a prompt, and
   * `answerReplace` lets the reader say whether to replace the kept copy or keep it. Null outside a prompt.
   */
  pendingReplace: PendingReplace | null = null;

  /** The folder whose export is read again each visit, or null with none, as where the browser cannot keep one. */
  folder: KeptFolder | null = null;

  /** The folder kept and when its export last changed, or undefined until `checkFile` has looked for one. */
  #picked: Picked | null | undefined;

  /** Which pick or check of the kept folder is current, so one a newer one or a clear overtook changes nothing. */
  #fileToken = 0;

  /**
   * How many picks and Refreshes are under way, which a check leaves alone: Android's picker is a screen of its own,
   * so closing it brings the page back into view, and the check that sets off would otherwise overtake the pick.
   */
  #presses = 0;

  /** Whether the browser's folder picker is open, or about to be. */
  #picking = false;

  /**
   * The serial of the phone last read, so a phone held again with it is not read again: a battle hands the phone it
   * borrowed back as a new connection to the same serial. A phone connected or plugged in again is read whatever its
   * serial, the phone button calling `read` for it.
   */
  #serial: string | null = null;

  /**
   * Whether the rows are the demo phone's made-up ones. `#serial` alone does not say so: the reader's own come back
   * with the demo phone still held, as they turn down another trainer's export or restore a site backup.
   */
  #madeUp = false;

  /** Whether an export of the reader's own was kept when `#lookForOwn` last looked. */
  #ownWaiting = false;

  /** Whether another tab has kept an export since the one the rows came from. */
  #behind = false;

  /** What the read under way is of, so a second read of the same phone is left to the first. */
  #reading: Phone | 'file' | null = null;

  /** The last file opened, done once its export has landed or been dropped. */
  #opened: Promise<unknown> = Promise.resolve();

  /** Which read is current, so one a newer read or a clear overtook cannot land over what replaced it. */
  #token = 0;

  /**
   * The restore under way, or null with none, so one that a newer restore, a clear or a read that landed overtook
   * neither lands nor ends it.
   */
  #restoring: object | null = null;

  /**
   * The last export read here while the browser has not kept it, which then comes back in place of the kept copy. Null
   * once it is kept, after a Forget and where another tab or a site backup has kept one since.
   */
  #unsaved: Kept | null = null;

  /**
   * The open prompt's resolver, called by `answerReplace` with the reader's choice, or by cancellation with `false`.
   */
  #pendingResolve: ((approved: boolean) => void) | null = null;

  /**
   * The failure a restore last put in `status`, so a later one that parses clears it, and only it: a check of the
   * kept folder or a read may have put its own reason there since, which is theirs to clear.
   */
  #restoreFailure: Status | null = null;

  /** Where a change to the kept copy is told to the site's other browser tabs, once `share` has given one. */
  #channel: KeptChannel | null = null;

  /** The rows whose Pokémon are marked on the Pokédex, as `#own` answered of them. */
  readonly #marked = new WeakSet<readonly Row[]>();

  readonly #own: (rows: readonly Row[]) => Promise<boolean>;

  /**
   * Reads each phone `phones` comes to hold, unless it is the one `#serial` names or one left unread. `own` is told the
   * rows of each read that lands, and of the kept copy as it is restored, but never the demo phone's, which are
   * nobody's. It answers whether it marked them on the Pokédex.
   */
  constructor(phones: PhoneStore, own: (rows: readonly Row[]) => Promise<boolean> = () => Promise.resolve(false)) {
    super();
    this.#phones = phones;
    this.#own = own;

    phones.subscribe(() => {
      const { phone, lent } = phones;

      if (phone !== null && phone.serial !== this.#serial && phone.serial !== phones.unread) {
        void this.read(phone);
      } else if (phone === null && lent === null && this.#serial === DEMO_SERIAL) {
        // The demo's made-up rows go with the demo phone, but any real export the reader had kept before trying the
        // demo is restored from IndexedDB — a Forget would take it too, which the demo was never supposed to do.
        this.#dropDemo();
      }
    });
  }

  /**
   * Whether the export kept from an earlier visit is being read back, which takes seconds on a slow connection. Apart
   * from `status`, since a reader may open a file or read a phone meanwhile, and that read wins.
   */
  get restoring(): boolean {
    return this.#restoring !== null;
  }

  /**
   * Whether the rows on show are marked on the Pokédex. False until they are, as a moment after they land, where the
   * browser would not save the marks and for the demo phone's.
   */
  get marked(): boolean {
    return this.rows !== null && this.#marked.has(this.rows);
  }

  /** Whether the rows on show are the demo phone's made-up ones, which are kept nowhere. */
  get madeUp(): boolean {
    return this.#madeUp;
  }

  /**
   * Whether the reader's own Pokémon come back once the demo phone, whose rows are on show, is let go. Looked up as
   * those land and as another tab changes the kept copy, so known a moment after.
   */
  get ownWaiting(): boolean {
    return this.#madeUp && this.#ownWaiting;
  }

  /**
   * The databases a site backup is to carry in place of what the browser kept: `INVENTORY` with the last export read
   * here in it while that is not kept, and none otherwise.
   */
  get unsaved(): ReadonlyMap<string, Stores> {
    return new Map(this.#unsaved === null ? [] : [[INVENTORY, { [STORE]: { [LATEST]: this.#unsaved } }]]);
  }

  /** Has `rows` marked on the Pokédex, and tells the store's readers once they are. */
  async #mark(rows: readonly Row[]): Promise<void> {
    if (await this.#own(rows)) {
      this.#marked.add(rows);
      this.emit();
    }
  }

  /**
   * Reads PGSharp's export off `phone` and parses it to rows, fetching the game master once to resolve them against. A
   * read already under way for the same phone is left to finish rather than started again. The demo phone's waits for a
   * file being read, since its made-up rows are kept nowhere and the reader's own are to come back after them.
   */
  async read(phone: Phone): Promise<void> {
    if (this.status.state === 'reading' && this.#reading === phone) {
      return;
    }

    // The demo's made-up rows go with the demo phone even when another takes its place in one step, as one connected
    // during its battle does, so a read that fails falls back to the kept copy rather than leaving them.
    if (this.#serial === DEMO_SERIAL && phone.serial !== DEMO_SERIAL) {
      this.#blank();
    }

    this.#serial = phone.serial;
    this.#phones.leaveUnread(false);

    let source = phone;
    let before: Status | null = null;

    if (phone.serial === DEMO_SERIAL && this.#readingFile()) {
      const token = this.#token;

      await this.#opened;

      // Another read or a Forget overtook the file.
      if (this.#token !== token) {
        return;
      }

      // A battle hands the demo phone back as a new connection, which is read now if it is here, or else once it is.
      const { phone: held } = this.#phones;

      // A file that lands leaves the phone held or lent unread.
      this.#serial = held?.serial ?? null;
      this.#phones.leaveUnread(false);

      if (held === null) {
        return;
      }

      source = held;
      before = this.status;
    }

    const landed = await this.#land(
      source,
      reader((module) => module.phoneRows(source)),
    );

    // Why the file could not be read is still to be said, beside the demo phone's rows.
    if (landed && before?.state === 'failed') {
      this.status = before;
      this.emit();
    }
  }

  /**
   * Tells the site's other browser tabs over `channel` each time the kept copy changes here, and follows them as they
   * tell this one: a read off the phone in the tab with the phone turn shows in every tab, a file opened in another
   * tab, or a site backup with an export in it, leaves the phone here unread, and a Forget forgets in every tab. A tab
   * showing the demo phone's made-up rows keeps them, and one partway through a read or a prompt of its own lets that
   * finish, its outcome being the newer. Where that brings nothing, as a read that fails or a prompt turned down, the
   * tab then shows what the other one kept.
   */
  share(channel: KeptChannel): void {
    this.#channel = channel;
    channel.addEventListener('message', ({ data }) => this.#heard(data));
  }

  /**
   * Another tab changed the kept copy: read it again, or forget what was read as that tab did. Or it picked a folder,
   * which is then the one to follow here too.
   */
  #heard(notice: KeptNotice): void {
    if (notice.type === 'folder') {
      this.#picked = undefined;
      void this.checkFile();
      return;
    }

    if (notice.type === 'kept') {
      this.#unsaved = null;
      this.#behind = true;

      // A tab that restored a site backup says so whether or not there was an export in it.
      if (this.#madeUp) {
        void this.#lookForOwn();
      } else if (!this.#busy()) {
        // As `#land` does for a file opened here, or the tab the phone goes to next would read it over the file.
        if (notice.file) {
          this.#phones.leaveUnread();
        }

        void this.restore();
      }

      return;
    }

    this.#unsaved = null;
    this.#dropFolder();

    // One under way, as after a Keep over the demo phone's rows, would bring back what has just gone.
    this.#restoring = null;

    if (this.#madeUp) {
      void this.#lookForOwn();
    } else if (this.#reading !== 'file' && this.#reading?.serial === DEMO_SERIAL) {
      // What the demo phone's read is about to land was never in the kept copy, so only what is on show goes.
      this.#blank();
      this.emit();
    } else {
      this.#forget();
    }
  }

  /**
   * The browser has brought this page back as it was before the reader went to another site, and the page has heard
   * nothing of the other tabs meanwhile. So it looks whether the kept copy is still the one its rows came from, and
   * does as if told where it is not. An export read here that the browser would not keep stays, as does the one on show
   * where the browser refuses storage by now. The kept folder is left out: only Chrome keeps one, and it loads the page
   * anew, as it does any that uses WebUSB.
   */
  async broughtBack(): Promise<void> {
    const kept = await storedCopy().catch(() => undefined);

    // Asked once the look is over, as an export read here can land during it.
    if (this.#unsaved === null && kept !== undefined && (kept?.at ?? null) !== this.readAt) {
      this.#heard(kept === null ? { type: 'forgot' } : { type: 'kept', file: false });
    }
  }

  /** Whether a read is under way or the prompt over a different trainer is open, either to be left to finish. */
  #busy(): boolean {
    return this.status.state === 'reading' || this.pendingReplace !== null;
  }

  /**
   * A site backup was restored in this tab, which replaced the kept copy where `replaced`: reads it again here, and
   * tells the other tabs to. They answer with `restore`, which tells nobody, so no two tabs go on telling each other.
   *
   * Then reads the kept folder's export over it, changed or not, since the backup's may be older. When that export last
   * changed is dropped from what is kept first, so a visit after this one reads it where this one cannot.
   */
  async restored(replaced: boolean): Promise<void> {
    this.#unsaved = null;

    // As `#land` does for a file, or the tab the phone goes to next would read it over the backup's Pokémon.
    if (replaced) {
      // An export the reader is still being asked about was read off the phone all the same.
      this.onPhone = this.pendingReplace && this.onPhone;
      this.#phones.leaveUnread();
    }

    this.#channel?.postMessage({ type: 'kept', file: replaced });

    if (this.#picked) {
      this.#picked = { folder: this.#picked.folder, modified: Number.NaN };
      void keepFolder(this.#picked);
    }

    await this.restore();
    await this.checkFile();
  }

  /**
   * Parses the export kept from an earlier visit, unless a read has started since this was asked. Storage the browser
   * refuses, as in a private window, keeps nothing, so finding nothing is all it says.
   */
  async restore(): Promise<void> {
    await this.#restore(true);
  }

  /**
   * Restores the kept export again where the last try failed and another might land, from a press or as the connection
   * comes back. One that fails again leaves the reason a read or a check of the kept folder gave.
   */
  async retry(): Promise<void> {
    if (this.unread === 'failed' && !this.#busy()) {
      await this.#restore(this.status === this.#restoreFailure);
    }
  }

  /**
   * `restore()`, saying why a kept export no longer parses only where `sayWhy`. A failed read falls back on the kept
   * export without it, so the read's own reason, the phone's hint among them, stays on screen. One that parses clears
   * what an earlier restore said, as after a site backup is restored over a kept export that failed on load.
   */
  async #restore(sayWhy: boolean): Promise<void> {
    const mine = (this.#restoring = {});

    this.emit();

    try {
      await this.#readBack(sayWhy, mine);
    } finally {
      if (this.#restoring === mine) {
        this.#restoring = null;
      }

      this.emit();
    }
  }

  /** Parses the kept export for the `#restore` that goes by `mine`, which tells the store's readers once it is done. */
  async #readBack(sayWhy: boolean, mine: object): Promise<void> {
    const token = this.#token;
    const overtaken = () => this.#token !== token || this.#restoring !== mine;
    const kept = await this.#readKept();

    if (overtaken()) {
      return;
    }

    if (kept === null) {
      this.unread = null;

      return;
    }

    const landed = await reader((module) => module.textRows(kept.text));

    if (overtaken()) {
      return;
    }

    if ('rows' in landed) {
      this.rows = landed.rows;
      this.tagNames = landed.tagNames;
      this.trainer = landed.trainer;
      this.exportedOn = landed.exportedOn;

      // Another tab's can be a newer read of the same phone, which the kept copy does not say.
      this.onPhone = this.#behind && kept.at !== this.readAt ? null : this.onPhone;
      this.readAt = kept.at;
      this.unread = null;
      this.unkept = kept === this.#unsaved;
      this.#madeUp = false;
      this.#behind = false;

      void this.#mark(landed.rows);

      if (this.status === this.#restoreFailure) {
        this.status = { state: 'idle' };
      }
    } else {
      this.unread = landed.corrupt === true ? 'corrupt' : 'failed';

      if (sayWhy) {
        this.status = this.#restoreFailure = { state: 'failed', reason: landed.reason };
      }
    }
  }

  /** Reads a copy of PGSharp's export the reader opened, superseding any read under way. Answers as `#land` does. */
  open(file: Blob): Promise<boolean | 'declined'> {
    const opened = this.#land(
      'file',
      reader(
        (module) => module.fileRows(file),
        () => this.#carry(file),
      ),
    );

    this.#opened = opened;

    return opened;
  }

  /**
   * Keeps the `file` being read for `resume`, as an update has the page load itself again. Answers whether it is kept,
   * which it is not after a Forget or where the browser refuses storage.
   */
  async #carry(file: Blob): Promise<boolean> {
    try {
      const text = await file.text();

      if (this.#reading !== 'file') {
        return false;
      }

      await inStore(INVENTORY, STORE, 'readwrite', (store) => store.put(text, CARRIED));

      return true;
    } catch (error) {
      console.error(`could not carry the export over a reload: ${said(error)}`);

      return false;
    }
  }

  /**
   * Opens the export that `#carry` kept, where it kept one, over what `restore` brings back. It is deleted first, so
   * that one the page cannot survive is not opened again on every visit.
   */
  async resume(): Promise<void> {
    // Storage the browser refuses holds nothing.
    const text: unknown = await inStore(INVENTORY, STORE, 'readonly', (store) => store.get(CARRIED)).catch(() => null);

    if (typeof text === 'string') {
      await inStore(INVENTORY, STORE, 'readwrite', (store) => store.delete(CARRIED));
      this.resumed = true;
      await this.open(new Blob([text]));
    }
  }

  /**
   * Opens the browser's own folder picker, from a press, and reads the export in the folder picked, keeping the folder
   * to read it again, unless the reader turns down the trainer it is of. A browser that cannot keep a folder has the
   * plain file input and `open` in its place.
   */
  async pick(): Promise<void> {
    await this.#press(async (token) => {
      let folder: FileSystemDirectoryHandle | null;

      this.#picking = true;

      try {
        folder = await pickFolder();
      } catch (error) {
        this.status = { state: 'failed', reason: sentence(`Could not open that folder: ${said(error)}`) };
        this.emit();
        return;
      } finally {
        this.#picking = false;
      }

      if (folder !== null && this.#fileToken === token) {
        // Kept as it is picked rather than once its export is read, so a folder PGSharp has not written one to yet is
        // still kept for the next visit.
        const picked = { folder, modified: Number.NaN };
        const keptBefore = keptFolder();
        const keeping = keepFolder(picked);
        const read = await this.#readFile(picked, token, true);

        await keeping;

        const before = await keptBefore;

        // Back to the folder kept before, or to none, unless that is the one picked again, or another tab has picked or
        // forgotten one meanwhile. `#press` then looks for what is kept.
        if (read === 'declined' && this.#picked?.folder === folder && !(await before?.folder.isSameEntry(folder))) {
          await keepFolder(before);
          this.#picked = undefined;

          if (before === null) {
            this.folder = null;
            this.emit();
          }
        }

        // Told only now, with when the export last changed kept too, so the other tabs do not read it as well, each
        // asking about a different trainer.
        this.#channel?.postMessage({ type: 'folder' });
      }
    });
  }

  /**
   * Reads the export in the kept folder again where it has changed since it was last read and the browser allows it
   * without asking; where it would ask, the folder waits for a press, which `folder.asks` says. Run as each visit
   * starts and as the page comes back into view.
   */
  async checkFile(): Promise<void> {
    if (!canKeep() || this.#presses > 0) {
      return;
    }

    const token = ++this.#fileToken;
    const picked = this.#picked === undefined ? await keptFolder() : this.#picked;

    if (this.#fileToken !== token) {
      return;
    }

    this.#picked = picked;

    if (picked !== null) {
      await this.#readFile(picked, token, false);
    }
  }

  /** Reads the kept folder's export again, changed or not, from a press, which lets the browser ask first. */
  async refreshFile(): Promise<void> {
    const picked = this.#picked;

    if (picked !== null && picked !== undefined) {
      await this.#press((token) => this.#readFile(picked, token, true));
    }
  }

  /**
   * Runs a pick or a Refresh as the current one, with checks held off until it is done. A press made before the
   * browser's folder picker covers the page, as by a double tap, does nothing: it would have the folder then picked
   * dropped, and the browser refuses a second picker.
   */
  async #press(act: (token: number) => Promise<unknown>): Promise<void> {
    if (this.#picking) {
      return;
    }

    this.#presses++;

    try {
      await act(++this.#fileToken);
    } finally {
      this.#presses--;
    }

    // Still to be looked for, as after a pick turned down and where another tab picked one meanwhile, the check for it
    // being held off.
    if (this.#picked === undefined) {
      await this.checkFile();
    }
  }

  /**
   * Reads the export in `picked` where the browser allows it. A press reads it changed or not, and lets the browser ask
   * first where it would; a check reads it only where it has changed since it was last read, and asks nothing. Answers
   * as `#land` does, and false where nothing was read.
   */
  async #readFile(picked: Picked, token: number, pressed: boolean): Promise<boolean | 'declined'> {
    const { folder } = picked;
    let granted = false;
    let file: File | null = null;
    let reason: string | null = null;

    try {
      granted = await allowed(folder, pressed);
      file = granted ? await exportIn(folder) : null;

      if (granted && file === null) {
        reason =
          `The folder ${folder.name} has no ${PGSTATS}. Turn on the inventory export in PGSharp’s settings, or choose ` +
          'the folder it saves in.';
      }
    } catch (error) {
      reason = sentence(`Could not read ${PGSTATS}: ${said(error)}`);
    }

    if (this.#fileToken !== token) {
      return false;
    }

    // A check that finds nothing new says nothing, since it runs each time the page comes back into view and every
    // reader of the store would be redrawn for it.
    let changed = this.folder?.name !== folder.name || this.folder.asks === granted;

    this.#picked = picked;
    this.folder = { name: folder.name, asks: !granted };

    if (reason === null && !granted && pressed) {
      reason =
        `This site was not allowed to read the folder ${folder.name}. Try again, and allow it when the browser ` +
        'asks.';
    }

    // A read under way off a phone keeps its status: it says what is happening now, and its own outcome follows.
    if (reason !== null && this.status.state !== 'reading') {
      this.status = { state: 'failed', reason };
      changed = true;
    }

    // A check leaves a read under way, and the prompt over a different trainer, to finish rather than overtake them.
    // The export is not marked read, so the next check reads it.
    if (file === null || (!pressed && (this.#busy() || file.lastModified === picked.modified))) {
      if (changed) {
        this.emit();
      }

      return false;
    }

    const read = await this.open(file);

    // When the export last changed is kept only once the export is done with, so the next check reads it again where a
    // reload or a lost connection cut this read off, and not at all where a Forget let the folder go meanwhile.
    if (read !== false && this.#picked === picked) {
      this.#picked = { folder, modified: file.lastModified };

      // Kept for the next visit only once the export itself is, so one whose write was refused or cut off is read again
      // then.
      if (await this.written) {
        await keepFolder(this.#picked);
      }
    }

    return read;
  }

  /**
   * What the reader answered the prompt open over the kept copy: true to replace it with the new read, false to keep
   * the old one. Only meaningful while `pendingReplace` is set; a stray call is ignored.
   *
   * The prompt stays open after true until `#land` has looked again at whose copy is kept, since it may have to ask
   * about somebody else's.
   */
  answerReplace(approved: boolean): void {
    const resolve = this.#pendingResolve;

    if (resolve === null) {
      return;
    }

    this.#pendingResolve = null;

    if (!approved) {
      this.pendingReplace = null;
      this.emit();
    }

    resolve(approved);
  }

  /**
   * Holds the status at reading until `result` lands, unless a later read or a clear overtakes it first. A phone read
   * that fails once the phone is no longer held was cut off — lent to a battle or unplugged — rather than refused, so
   * it says nothing and leaves the phone to be read again when it is next held.
   *
   * Answers whether the export is done with, as it is once its rows land, where it does not parse and, by `declined`,
   * where the reader turned its trainer down. Any other is worth reading again.
   */
  async #land(source: Phone | 'file', result: Promise<Result>): Promise<boolean | 'declined'> {
    const token = ++this.#token;

    // A new read supersedes any open prompt from an older one, whose `#land` the token bump already fences off; the
    // drop resolves its pending promise as declined, so it discards itself on its next token check rather than ever
    // going down the accept path.
    this.#dropPending();

    this.written = Promise.resolve(true);
    this.#reading = source;
    this.status = { state: 'reading' };
    this.emit();

    const landed = await result;

    if (this.#token !== token) {
      return false;
    }

    this.#reading = null;

    if ('rows' in landed) {
      if (source !== 'file') {
        const { trainer, exportedOn, gameFavourites } = landed;

        this.onPhone = { serial: source.serial, trainer, exportedOn, gameFavourites };
      }

      // The demo phone's export is not kept across visits: it is a made-up account for showing what the tab does, and a
      // next visit with no demo connected would read as the reader's own Pokémon.
      const willKeep = source === 'file' || source.serial !== DEMO_SERIAL;

      // A wrong phone or file would replace the whole kept account silently otherwise, so ask when the names differ.
      // The kept trainer comes from IndexedDB rather than an in-memory mirror — a read that fires before `restore()`
      // has set a mirror still sees it there. A null on either side cannot be compared (an older export without an
      // `account` block, or the demo's made-up rows), so it is passed through.
      if (willKeep && landed.trainer !== null) {
        const next = landed.trainer;
        let previous = await this.#keptTrainer();
        let asked: string | null = null;

        // Looked at again after a yes, since another tab may have kept somebody else's while the prompt was open.
        while (this.#token === token && previous !== null && previous.name !== next.name && previous.name !== asked) {
          asked = previous.name;

          if (await this.#ask(previous, next)) {
            previous = await this.#keptTrainer();
          } else if (this.#token === token) {
            this.status = { state: 'idle' };
            this.emit();

            // Fall back to what the kept copy holds rather than leaving whatever is in memory on screen: a declined
            // read over the demo's rows would otherwise leave them showing with no demo phone held.
            void this.restore();
            return 'declined';
          }
        }

        if (this.#token !== token) {
          return false;
        }

        this.pendingReplace = null;
      }

      const kept: Kept = { text: landed.text, at: Date.now(), trainer: landed.trainer };

      this.rows = landed.rows;
      this.tagNames = landed.tagNames;
      this.trainer = landed.trainer;
      this.exportedOn = landed.exportedOn;
      this.readAt = kept.at;
      this.unread = null;
      this.unkept = false;
      this.#madeUp = !willKeep;
      this.#behind = false;
      this.status = { state: 'idle' };

      // A restore under way, as of a site backup imported during this read, would show what was kept before it.
      this.#restoring = null;

      // A file is no phone, so `#serial` is left at null: letting the demo phone go must not take a file's rows with
      // it. A phone here meanwhile is left unread, or a send, or a battle handing it back, would have it read over the
      // file.
      if (source === 'file') {
        this.#serial = null;
        this.onPhone = null;
        this.#phones.leaveUnread();
      }

      if (willKeep) {
        void this.#mark(landed.rows);
        this.#unsaved = kept;
        this.written = this.#keep((store) => store.put(kept, LATEST), {
          type: 'kept',
          file: source === 'file',
        });

        void this.written.then((written) => {
          if (written && this.#unsaved === kept) {
            this.#unsaved = null;
          }

          if (!written && this.#token === token) {
            this.unkept = true;
            this.emit();
          }
        });
      } else {
        void this.#lookForOwn();
      }
    } else {
      if (source !== 'file' && this.#phones.phone !== source) {
        this.#serial = null;
        this.status = { state: 'idle' };
      } else {
        this.status = { state: 'failed', reason: landed.reason };
      }

      // A read that started while the kept copy was being parsed cancelled that restore, and one over the demo dropped
      // its rows, so a failure with nothing on screen falls back to what is kept. So does one after another tab kept a
      // newer export meanwhile, unless the rows are the demo's.
      if (this.rows === null || (this.#behind && !this.#madeUp)) {
        void this.#restore(false);
      }
    }

    this.emit();

    return 'rows' in landed || landed.corrupt === true;
  }

  /**
   * Opens the prompt over the kept copy. A new prompt arriving while an old one is open drops the old one as declined,
   * so its `#land` discards itself on the next token check.
   */
  #ask(previous: Trainer, next: Trainer): Promise<boolean> {
    this.#dropPending();

    return new Promise((resolve) => {
      this.pendingReplace = { previous, next };
      this.#pendingResolve = resolve;
      this.emit();
    });
  }

  /** Clears an open prompt as declined, so its `#land` leaves what is kept alone. The emit is the caller's. */
  #dropPending(): void {
    const resolve = this.#pendingResolve;

    this.pendingReplace = null;
    this.#pendingResolve = null;
    resolve?.(false);
  }

  /**
   * The export read here that the browser has not kept, or else the kept record on IndexedDB, or null with neither.
   * IndexedDB is asked even where the first is there, as it answers only once a write under way has ended, which is
   * what tells whether that export is kept.
   */
  async #readKept(): Promise<Kept | null> {
    // Storage the browser refuses holds nothing.
    const stored = await storedCopy().catch(() => null);

    return this.#unsaved ?? stored;
  }

  /** Looks whether an export of the reader's own is kept, for `ownWaiting` to say while the demo phone's rows show. */
  async #lookForOwn(): Promise<void> {
    const own = await this.#readKept();

    if (this.#madeUp) {
      this.#ownWaiting = own !== null;
      this.emit();
    }
  }

  /** Whose the kept copy is, or null with none kept or where it names nobody. */
  async #keptTrainer(): Promise<Trainer | null> {
    const kept = await this.#readKept();

    return kept === null ? null : trainerOfKept(kept);
  }

  /**
   * Forgets what was read, back to before any read, the kept copy and the kept folder included, and drops a read still
   * under way. Answers once both are gone.
   */
  async clear(): Promise<void> {
    this.#unsaved = null;
    this.#dropFolder();
    this.#forget();

    await Promise.all([
      this.#keep((store) => store.clear(), { type: 'forgot' }),
      canKeep() ? keepFolder(null) : undefined,
    ]);
  }

  /**
   * Drops the demo phone's made-up rows and whatever came with it, then reads the kept copy back: a real export the
   * reader had opened or read off a real phone before trying the demo. Nothing kept leaves the panel reading as it did
   * before the demo. The write side is left alone, so within this store only `clear` takes a kept copy out of
   * IndexedDB.
   *
   * A file still being read goes on without the demo phone, to land or to ask whether to replace the kept copy. One
   * that has already asked is dropped.
   */
  #dropDemo(): void {
    if (this.#readingFile()) {
      this.#serial = null;

      // The rows on show can be the reader's own, back as they turned down another trainer's export.
      if (this.#madeUp) {
        this.#blank();
      }

      this.emit();

      return;
    }

    this.#forget();

    void this.restore();
  }

  /**
   * Whether a file is being read and has not asked whether to replace the kept copy, as told while the demo phone is
   * held: `#reading` is null once a file is parsed, while it is compared with that copy, which the demo phone's read is
   * not.
   */
  #readingFile(): boolean {
    const file = this.#reading === 'file' || this.#reading === null;

    return this.status.state === 'reading' && file && this.pendingReplace === null;
  }

  /** Lets go of the kept folder here, overtaking a pick or a check of it under way; the emit is the caller's. */
  #dropFolder(): void {
    this.#fileToken++;
    this.#picked = null;
    this.folder = null;
  }

  /**
   * Empties what is shown of a read: the rows, the tags, their trainer, when they were exported, what the export said
   * of its phone, when it was read and if not kept.
   */
  #blank(): void {
    this.rows = null;
    this.tagNames = [];
    this.trainer = null;
    this.exportedOn = null;
    this.onPhone = null;
    this.readAt = null;
    this.unkept = false;
    this.#ownWaiting = false;
    this.#madeUp = false;
    this.#behind = false;
  }

  /**
   * Back to before any read, the kept copy aside: drops a read under way and an open prompt, then emits. A phone still
   * held or lent is left unread, since the end of its next battle, or its move to another tab, would otherwise bring
   * back what was forgotten.
   */
  #forget(): void {
    this.#token++;
    this.#serial = null;
    this.#reading = null;
    this.#restoring = null;
    this.#blank();
    this.unread = null;
    this.status = { state: 'idle' };
    this.#dropPending();
    this.#phones.leaveUnread();
    this.emit();
  }

  /**
   * Changes the kept copy, and tells the site's other browser tabs `notice` once it has. IndexedDB commits writes to
   * one store in the order they were started, so a Forget straight after a read deletes what the read put. A change
   * that fails is told on the console, and `unkept` has the panel say so of a read: the rows read are still shown, and
   * only the next visit goes without them. Answers whether it was made.
   */
  #keep(act: (store: IDBObjectStore) => IDBRequest, notice: KeptNotice): Promise<boolean> {
    return inStore(INVENTORY, STORE, 'readwrite', act).then(
      () => {
        this.#channel?.postMessage(notice);
        return true;
      },
      (error: unknown) => {
        // Named, as the `QuotaExceededError` of a full disk has no message.
        console.error(`${INVENTORY}: ${String(error)} — the next visit will not have this read`);
        return false;
      },
    );
  }
}

/**
 * The trainer the kept record belongs to: the field it carries, or, for a record saved before that field or whose name
 * is not text, as in a site backup edited by hand, what the export's text parses to. A parse that fails answers null
 * rather than throws, since the prompt has nothing to compare then.
 */
async function trainerOfKept(kept: Kept): Promise<Trainer | null> {
  if (kept.trainer === null || typeof kept.trainer?.name === 'string') {
    return kept.trainer;
  }

  const landed = await reader((module) => module.textRows(kept.text));

  return 'rows' in landed ? landed.trainer : null;
}

/**
 * Marks what the reader holds on the Pokédex, in a chunk of its own since it brings the whole dex with it. Answers
 * whether it is marked.
 */
async function markOwn(rows: readonly Row[]): Promise<boolean> {
  try {
    // Never reloaded for, since nobody waits for the marks: the next visit makes them, from the kept export.
    const { markHeld } = await loadChunk(
      () => import('./pokedex/held.js'),
      () => Promise.resolve(false),
    );

    // Not where they were forgotten as the chunk came in, in any tab, which may have taken their marks off.
    return inventoryStore.rows === rows && markHeld(rows);
  } catch (error) {
    console.error(`the Pokédex was not marked from the export: ${said(error)}`);
    return false;
  }
}

/** The document's store, which outlives any one tab. */
export const inventoryStore = new InventoryStore(phoneStore, markOwn);

void inventoryStore.restore();
void inventoryStore.resume();

/** The document's store, with the calling component redrawn whenever it changes. */
export function useInventory(): InventoryStore {
  return useStore(inventoryStore);
}
