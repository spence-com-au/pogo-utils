/**
 * The application identifier the in-browser Coin Bag pairs and exchanges under. The same one is meant to be used
 * forever — pairing registers it, and an exchange has to present the one that was paired — so it is kept in
 * `localStorage`, under the `pogo-utils:` namespace, which is also what carries it into and out of a backup.
 *
 * It survives a storage that refuses, as a browser in private mode does: the generated id is cached in the module so
 * the pair and the exchange of one page load share it even when nothing can be written, and only its reuse across loads
 * is lost. The id is a random UUID with nothing of the reader in it, so there is no reason to hold it back from a
 * backup.
 *
 * Stored as JSON — a quoted string — rather than the bare UUID, because `src/backup.ts` carries only values that parse
 * as JSON and drops the rest, so a bare string would never reach a backup.
 */

import { KEY_PREFIX } from '../storage-namespace.js';
import { generateApplicationId } from './protocol.js';

const KEY = `${KEY_PREFIX}coin-bag:application-id`;

let cached: string | undefined;

export function applicationId(): string {
  if (cached !== undefined) {
    return cached;
  }

  try {
    const stored = localStorage.getItem(KEY);

    if (stored !== null) {
      const parsed: unknown = JSON.parse(stored);

      if (typeof parsed === 'string') {
        cached = parsed;

        return parsed;
      }
    }
  } catch {
    // A storage that cannot be read, or a value that is not a stored id, is treated as empty; the generated id below
    // still serves this page load.
  }

  cached = generateApplicationId();

  try {
    localStorage.setItem(KEY, JSON.stringify(cached));
  } catch {
    // Unwritten, so the next load generates another — the cost of private mode, not an error worth surfacing.
  }

  return cached;
}

/** For a test, so one case's stored id is not read by the next. */
export function forgetApplicationId(): void {
  cached = undefined;
}
