/**
 * Send to phone, in the Filters panel while a phone is held: each filter shown there saved as one of the game's
 * favourite searches, unless the game already has it. The walk and Tesseract are loaded only once it is pressed, so a
 * page that never sends loads neither.
 */

import { useRef, useState } from 'preact/hooks';

import type { Favourites, Sent } from '../tools/search/saved.mts';
import type { OwnFilter } from '../search/filters.js';
import { outgoing, same } from '../search/send.js';
import { DEMO_SERIAL, phoneStore, usePhone } from '../phone-store.js';
import type { Phone } from '../core/browser/webusb.js';

/**
 * The demo phone's favourites, kept for as long as the page is open, so a second send adds nothing there either. Each
 * save takes a moment, as the phone's do, so the count can be seen going up.
 */
const demoHeld: string[] = [];

const demoFavourites: Favourites = {
  read: () => Promise.resolve([...demoHeld]),
  save: async (query) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    demoHeld.push(query);
  },
};

/** The game's favourites on `phone`, and what to call once the send is over. */
async function favouritesOn(phone: Phone): Promise<{ favourites: Favourites; close: () => Promise<void> }> {
  if (phone.serial === DEMO_SERIAL) {
    return { favourites: demoFavourites, close: () => Promise.resolve() };
  }

  const [{ Device }, { phoneFavourites }, { useEngine }, { wasmEngine }] = await Promise.all([
    import('../core/adb.mts'),
    import('../tools/search/saved.mts'),
    import('../core/ocr.mts'),
    import('../core/browser/ocr.js'),
  ]);

  const engine = wasmEngine(location.href);

  useEngine(engine);

  const favourites = phoneFavourites(new Device(phone.transport));

  return {
    favourites,
    close: async () => {
      await favourites.close().finally(() => engine.terminate());
    },
  };
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** What a finished send says. */
function told({ added, already, cancelled }: Sent, skipped: number) {
  const parts = [`${added} added`, `${already} already there`];

  if (skipped > 0) {
    parts.push(`${plural(skipped, 'filter', 'filters')} the game cannot take`);
  }

  return `${cancelled ? 'Cancelled: ' : ''}${parts.join(', ')}.`;
}

type Status = { sending: { done: number; of: number } } | { said: string } | null;

export function SendToPhone({
  own,
  hidden,
  order,
}: {
  own: readonly OwnFilter[];
  hidden: readonly string[];
  order: readonly string[];
}) {
  const phone = usePhone();
  const [status, setStatus] = useState<Status>(null);
  const cancel = useRef<AbortController | null>(null);

  if (phone === null) {
    return null;
  }

  // Counted busy from the first read to the walk back to the map, so this tab keeps the phone's turn out of view: a tab
  // switch would otherwise hand the phone on and close it under the walk.
  const send = () => phoneStore.using(walk);

  const walk = async () => {
    const { searches, skipped } = outgoing(own, hidden, order);
    const controller = new AbortController();

    cancel.current = controller;
    setStatus({ sending: { done: 0, of: 0 } });

    let close = () => Promise.resolve();

    try {
      const on = await favouritesOn(phone);
      const { sendSearches } = await import('../tools/search/saved.mts');

      close = on.close;

      const sent = await sendSearches(on.favourites, searches, {
        same,
        signal: controller.signal,
        progress: (done, of) => setStatus({ sending: { done, of } }),
      });

      setStatus({ said: told(sent, skipped) });
    } catch (error) {
      setStatus({ said: `Sending stopped: ${error instanceof Error ? error.message : String(error)}` });
    } finally {
      cancel.current = null;
      await close().catch(() => undefined);
    }
  };

  const sending = status !== null && 'sending' in status ? status.sending : null;

  return (
    <p class="send">
      {sending === null ? (
        <button type="button" onClick={() => void send()}>
          📱 Send to phone
        </button>
      ) : (
        <button type="button" onClick={() => cancel.current?.abort()}>
          Cancel
        </button>
      )}{' '}
      <span role="status">
        {sending !== null
          ? sending.of === 0
            ? 'Reading the game’s favourite searches…'
            : `Sending ${sending.done + 1} of ${sending.of}…`
          : status !== null && 'said' in status
            ? status.said
            : ''}
      </span>
    </p>
  );
}
