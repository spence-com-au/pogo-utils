/**
 * Keys this app once wrote and no longer does, dropped on startup so a removed feature's leftovers do not linger in a
 * reader's browser or ride a backup to the next one. `src/backup.ts` carries every `pogo-utils:` key it finds, with no
 * say in what a key means — so a key nothing owns any more would be exported and restored for good unless it is removed
 * here. A feature that goes adds its key to this list in the same change.
 */

import { KEY_PREFIX } from './storage-namespace.js';

export const OBSOLETE_KEYS = [
  // The Coin Bag release the top bar used to track and the reader acknowledged. The Nintendo Switch Link page replaced
  // that integration and tracks no release, so nothing writes or reads this.
  `${KEY_PREFIX}coin-bag:acknowledged`,
];

export function dropObsoleteStorage(): void {
  for (const key of OBSOLETE_KEYS) {
    try {
      localStorage.removeItem(key);
    } catch {
      // A storage that refuses, as private mode does: the key, if present, waits for a load that can remove it.
    }
  }
}
