/**
 * The application identifier the in-browser pairing works under. The same one is meant to be used forever — pairing
 * registers it, and an exchange has to present the one that was paired — so it is kept in `localStorage` through
 * `stored-choice.ts`, under the `pogo-utils:` namespace, which is also what carries it into and out of a backup.
 *
 * The generated id is cached in the module so the pair and the exchange of one page load share it even when storage
 * cannot be written, as in private mode; only its reuse across loads is lost then. The id is a random UUID with nothing
 * of the reader in it, so there is no reason to hold it back from a backup.
 */

import { KEY_PREFIX } from '../storage-namespace.js';
import { loadChoice, storeChoice } from '../stored-choice.js';
import { generateApplicationId } from './protocol.js';

const KEY = `${KEY_PREFIX}coin-bag:application-id`;

const isString = (value: unknown): value is string => typeof value === 'string';

let cached: string | undefined;

export function applicationId(): string {
  if (cached !== undefined) {
    return cached;
  }

  const stored = loadChoice(KEY, isString);

  if (stored !== null) {
    return (cached = stored);
  }

  cached = generateApplicationId();
  storeChoice(KEY, cached);

  return cached;
}

/** For a test, so one case's stored id is not read by the next. */
export function forgetApplicationId(): void {
  cached = undefined;
}
