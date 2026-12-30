/**
 * Where on each phone PGSharp's export was last found by a search of the phone's storage, by the phone's serial, so the
 * next read of a phone whose MediaStore cannot be asked does without that search, which takes seconds.
 *
 * In a database of its own, not one of those `BACKED_UP` lists: a path on one phone means nothing in another browser.
 */

import type { LastFound } from './core/adb.mts';
import { inStore } from './indexed-db.js';

const DATABASE = 'export-path';
const STORE = 'by-serial';

/**
 * Where the phone `serial` names last had the export. Storage this browser refuses, as in a private window, is as if
 * nothing had been found yet, since the export can still be searched for.
 */
export const lastFound = (serial: string): LastFound => ({
  async get() {
    const path: unknown = await inStore(DATABASE, STORE, 'readonly', (store) => store.get(serial)).catch(() => null);

    return typeof path === 'string' ? path : undefined;
  },

  async set(path) {
    const written: Promise<unknown> =
      path === undefined
        ? inStore(DATABASE, STORE, 'readwrite', (store) => store.delete(serial))
        : inStore(DATABASE, STORE, 'readwrite', (store) => store.put(path, serial));

    await written.catch(() => undefined);
  },
});
