/** Names the site's storage and its backups share, apart from any module that would bring more with it. */

/** What a site backup says it is of. Readers' files hold it, so another would strand them. */
export const NAMESPACE = 'pogo-utils';

/**
 * What a version 1 backup has in front of each key. A browser can hold keys under it too, from before the site named
 * its own without it, and nothing reads those.
 */
export const OLD_PREFIX = `${NAMESPACE}:`;

/** The database PGSharp's export is kept in. */
export const INVENTORY = 'inventory';

/**
 * The databases a site backup carries, and the only ones an import writes. Listed, where every key in `localStorage` is
 * carried, because IndexedDB is not the site's alone: Tango keeps there the private key that a phone trusts this
 * browser by, which has no place in a file a reader may hand on, and tesseract.js its model. The site's own `battle`
 * and `export-file` are not listed either, since what they hold means nothing in another browser.
 */
export const BACKED_UP: readonly string[] = [INVENTORY];
