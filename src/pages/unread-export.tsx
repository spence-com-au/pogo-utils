/**
 * What the pages that show the reader's Pokémon say of the export: that none is open yet, that the one kept from an
 * earlier visit could not be read back, or how many days ago it is from.
 */

import { useEffect, useRef } from 'preact/hooks';

import { useEachMinute } from '../each-minute.js';
import { addDays, relativeDay } from '../event-schedule.js';
import { canKeep } from '../export-file.js';
import { greyed, keepFocus } from '../focus.js';
import { inventoryStore, useInventory } from '../inventory-store.js';
import { usePhone } from '../phone-store.js';
import { useCanConnect } from '../phone-turn.js';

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
        : `The export kept from last time can’t be read. ${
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

/**
 * What stands in for the reader's Pokémon where a page cannot draw them: why there are none, or that they are being
 * read. `held` is whether an export is open and only what it is judged by is on its way, `to` what the page would do
 * with one, and `button` and `focus` are as for `UnreadExport`.
 */
export function NoRows({ held, to, button, focus }: { held: boolean; to: string; button: string; focus: string }) {
  const { status, restoring, unread } = useInventory();
  const readButton = useReadButton();
  const canConnect = useCanConnect();

  if (unread !== null && !held) {
    return <UnreadExport button={button} focus={focus} />;
  }

  return (
    <p class="empty">
      {held || status.state === 'reading' || restoring ? (
        'Reading your Pokémon…'
      ) : readButton !== null ? (
        `No export open yet. Press ${readButton} in 📱 in the top bar to read your Pokémon.`
      ) : (
        <>
          No export open yet. {canConnect ? 'Connect your phone or open' : 'Open'} your PGSharp export with 📱 in the
          top bar to {to}.
        </>
      )}
    </p>
  );
}

/**
 * How many days ago the count is from, once that is more than one: the Pokémon caught since are not in the export, so a
 * search for recent ones finds fewer each day. Only the day of an export is known, and one from yesterday may be an
 * hour old.
 */
export function AsOf({ exportedOn }: { exportedOn: Date }) {
  useEachMinute();

  const now = new Date();

  return addDays(exportedOn, 2) <= now ? <> (as of {relativeDay(exportedOn, now)})</> : null;
}
