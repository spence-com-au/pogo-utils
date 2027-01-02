/** Names the site's storage and its backups share, apart from any module that would bring more with it. */

/** What a site backup says it is of. Readers' files hold it, so another would strand them. */
export const NAMESPACE = 'pogo-utils';

/** What a version 1 backup has in front of each key. */
export const OLD_PREFIX = `${NAMESPACE}:`;

/** The database PGSharp's export is kept in. */
export const INVENTORY = 'inventory';

/** The one store in `INVENTORY`. */
export const EXPORT_STORE = 'export';

/** The key in `EXPORT_STORE` of the latest export read. */
export const LATEST = 'latest';

/**
 * The databases a site backup carries, and the only ones an import writes. Listed, where every key in `localStorage` is
 * carried, because IndexedDB is not the site's alone: Tango keeps there the private key that a phone trusts this
 * browser by, which has no place in a file a reader may hand on, and tesseract.js its model. The site's own `battle`,
 * `export-file` and `export-path` are not listed either, since what they hold is of a phone or a folder that another
 * browser may not reach, and is read or picked again there. Nor is `drive-used`, which is of what this browser did.
 */
export const BACKED_UP: readonly string[] = [INVENTORY];
