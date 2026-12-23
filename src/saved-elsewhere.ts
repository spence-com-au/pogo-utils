/**
 * How an open page hears that a choice it read from `localStorage` has been written by something else since: another
 * browser tab, or an import from Settings in this one. Nothing else tells it, so it would go on showing what it read,
 * and a set held in memory would be written back over the newer one.
 *
 * The browser's `storage` event carries both. It fires in every tab but the one that wrote, so a page never hears its
 * own saves, and two tabs cannot go on answering each other as long as what hears one only reads. An import writes in
 * this tab, which the browser therefore does not tell, so `announceImport` does.
 */

/** Calls `changed` whenever a key in `keys` may have been written elsewhere, until the function answered is called. */
export function onSavedElsewhere(keys: readonly string[], changed: () => void): () => void {
  const listener = ({ key }: StorageEvent) => {
    // No key is every key: an import, or another tab's storage being cleared.
    if (key === null || keys.includes(key)) {
      changed();
    }
  };

  addEventListener('storage', listener);

  return () => removeEventListener('storage', listener);
}

/** Tell this tab that an import has written over storage, whichever keys the file held. */
export const announceImport = () => dispatchEvent(new StorageEvent('storage'));
