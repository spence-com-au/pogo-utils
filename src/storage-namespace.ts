/**
 * The namespace every key this app owns sits under, which tells them from what else the origin's storage holds: the
 * `LOCAL_PREFIX` keys below and what the libraries keep. Readers' site backups name it too, so another would strand
 * them.
 *
 * A module of its own, so a page keying its own choices does not depend on another page's to learn one string, and so
 * `src/backup.ts` sweeps the same prefix every key is built from. One spelling is what rules out the disagreement that
 * does harm: a transport sweeping a prefix shorter than the keys carry would carry the rest along with them.
 */

export const NAMESPACE = 'pogo-utils';

export const KEY_PREFIX = `${NAMESPACE}:`;

/**
 * Where this app keeps what holds only in the browser that kept it: a picked file's handle, which points at a file on
 * this device and is not JSON, and a phone's setting kept through a battle. Outside `KEY_PREFIX`, so a site backup,
 * which sweeps that prefix alone, leaves it behind.
 */
export const LOCAL_PREFIX = `${NAMESPACE}-local:`;
