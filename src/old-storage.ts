/**
 * Clears what a browser still holds under the names the site gave its storage while they had a prefix. Nothing reads
 * it, and the old copy of PGSharp's export alone can run to megabytes.
 */

import { keysOf } from './backup.js';
import { databaseNames, replaceDatabase } from './indexed-db.js';

/** The prefix most names had, and the one of the databases a site backup left out. */
const OLD_NAME = /^pogo-utils(?:-local)?:/;

export async function clearOldStorage(): Promise<void> {
  try {
    for (const storage of [localStorage, sessionStorage]) {
      for (const key of keysOf(storage).filter((name) => OLD_NAME.test(name))) {
        storage.removeItem(key);
      }
    }

    for (const name of (await databaseNames()).filter((database) => OLD_NAME.test(database))) {
      await replaceDatabase(name, null);
    }
  } catch {
    // Storage that will not answer holds nothing worth clearing, or is cleared on a later visit.
  }
}
