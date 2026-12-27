/**
 * What Search and the Pokédex say where the export kept from an earlier visit could not be read back, and so none of
 * the reader's Pokémon are on show.
 */

import { useEffect, useRef } from 'preact/hooks';

import { canKeep } from '../export-file.js';
import { greyed, keepFocus } from '../focus.js';
import { inventoryStore, useInventory } from '../inventory-store.js';
import { usePhone } from '../phone-store.js';

/**
 * The button in the phone panel that reads an export, or null where that is Connect or Open: Refresh reads the phone
 * connected or the folder kept, and Chrome on Android has Choose folder in place of Open.
 */
export function useReadButton() {
  const phone = usePhone();
  const { folder } = useInventory();

  return phone !== null || folder !== null ? 'Refresh' : canKeep() ? 'Choose folder' : null;
}

/**
 * The line that says so, for a page to draw while `unread` is set and there are no rows, and a button that tries again
 * where another try might land. `button` is that button's class, and `focus` names what gets the focus as it goes.
 */
export function UnreadExport({ button, focus }: { button: string; focus: string }) {
  const { status, restoring, unread } = useInventory();
  const readButton = useReadButton();
  const retryRef = useRef<HTMLButtonElement>(null);

  // Try again goes once it has worked, which the store says before the page is redrawn without it.
  useEffect(
    () =>
      inventoryStore.subscribe(() => {
        if (document.activeElement === retryRef.current) {
          keepFocus(focus);
        }
      }),
    [],
  );

  const reading = status.state === 'reading';

  const says =
    reading || restoring
      ? 'Reading your Pokémon…'
      : unread === 'failed'
        ? 'Your Pokémon are kept, but could not be read just now.'
        : `The export kept from last time can't be read. ${
            readButton === null
              ? 'Open a new one with 📱 in the top bar.'
              : `Press ${readButton} in 📱 in the top bar to read a new one.`
          }`;

  return (
    <>
      <p class="empty" aria-live="polite">
        <span key={says}>{says}</span>
      </p>
      {/* Greyed rather than gone while a try runs, or one that fails would have dropped the focus. */}
      {!reading && unread === 'failed' && (
        <button ref={retryRef} type="button" class={button} {...greyed(restoring, () => inventoryStore.retry())}>
          Try again
        </button>
      )}
    </>
  );
}
