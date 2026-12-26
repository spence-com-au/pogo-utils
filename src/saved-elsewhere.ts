/**
 * How an open page hears that a choice it read from `localStorage` has been written by something else since: another
 * browser tab, or in this one an import from Settings or the marks made from PGSharp's export. Nothing else tells it,
 * so it would go on showing what it read, and a set held in memory would be written back over the newer one.
 *
 * The browser's `storage` event carries them all. It fires in every tab but the one that wrote, so a page never hears
 * its own saves, and two tabs cannot go on answering each other as long as what hears one only reads. What writes in
 * this tab the browser does not tell it of, so `announceImport` and `announceSave` do.
 *
 * A browser can put a page away as the reader goes to another site, and bring it back as it was for Back, as Firefox
 * and Safari do. The page hears nothing meanwhile, so coming back counts as a write to every key.
 */

/** Calls `back` whenever the browser brings the page back as it was, until the function answered is called. */
export function onBroughtBack(back: () => void): () => void {
  const shown = ({ persisted }: PageTransitionEvent) => {
    if (persisted) {
      back();
    }
  };

  addEventListener('pageshow', shown);

  return () => removeEventListener('pageshow', shown);
}

/** Calls `changed` whenever a key in `keys` may have been written elsewhere, until the function answered is called. */
export function onSavedElsewhere(keys: readonly string[], changed: () => void): () => void {
  const listener = ({ key }: StorageEvent) => {
    // No key is every key: an import, or another tab's storage being cleared.
    if (key === null || keys.includes(key)) {
      changed();
    }
  };

  addEventListener('storage', listener);

  const stop = onBroughtBack(changed);

  return () => {
    removeEventListener('storage', listener);
    stop();
  };
}

/** Tell this tab that something other than the page has written `key`, which the browser tells only the others. */
export const announceSave = (key: string) => dispatchEvent(new StorageEvent('storage', { key }));

/** Tell this tab that an import has written over storage, whichever keys the file held. */
export const announceImport = () => dispatchEvent(new StorageEvent('storage'));
