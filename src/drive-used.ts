/**
 * When this browser last saved to the copy in the reader's Google Drive or restored from it, for Settings to say.
 *
 * In a database of its own, not one of those `BACKED_UP` lists: a key in `localStorage` would go in the very copy it is
 * about, and tell another browser that it had done the saving.
 */

import { said } from './errors.js';
import { inStore } from './indexed-db.js';

export interface DriveUse {
  did: 'saved' | 'restored';
  at: Date;
}

const DATABASE = 'drive-used';
const STORE = 'used';
const LATEST = 'latest';

/** The last use, or null where there has been none or the browser refused storage. */
export const lastUse = async (): Promise<DriveUse | null> =>
  (await inStore<DriveUse>(DATABASE, STORE, 'readonly', (store) => store.get(LATEST)).catch(() => undefined)) ?? null;

/** Keeps `use` as the last. A refusal is told on the console alone, as what it is the time of did work. */
export const keepUse = (use: DriveUse): Promise<void> =>
  inStore(DATABASE, STORE, 'readwrite', (store) => store.put(use, LATEST)).then(
    () => undefined,
    (error: unknown) => console.error(`${DATABASE}: ${said(error)} — the next visit will not know of this one`),
  );
