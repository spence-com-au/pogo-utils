/**
 * Text the Search box could not read, as with a bracket still open, kept for when the reader is back on the page.
 *
 * Only a search that reads goes in the address. So after a look at another page, Back or a reload, the pills are the
 * last one that did, with nothing to say that what was typed after it is missing. The text is kept under that search,
 * as its link has it, and comes back with it and with no other.
 *
 * It is in `sessionStorage`, which a browser tab has to itself and keeps through a reload. Where storage is blocked or
 * full nothing is kept.
 */

import { KEY_PREFIX } from '../storage-namespace.js';

const keyOf = (search: string) => `${KEY_PREFIX}search:unread:${search}`;

/** The text kept with a search, or null where there is none. */
export function keptUnread(search: string): string | null {
  try {
    return sessionStorage.getItem(keyOf(search));
  } catch {
    return null;
  }
}

/** Keeps `text` with a search in place of any kept before, or with null keeps none. */
export function keepUnread(search: string, text: string | null) {
  try {
    if (text === null) {
      sessionStorage.removeItem(keyOf(search));
    } else {
      sessionStorage.setItem(keyOf(search), text);
    }
  } catch {
    // The text still lasts for as long as the page is open.
  }
}
