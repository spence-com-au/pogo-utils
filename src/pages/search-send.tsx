/**
 * Send to phone, in the Filters panel while a phone is held: each filter shown there saved as one of the game's
 * favourite searches, unless the game already has it. The walk and Tesseract are loaded only once it is pressed on a
 * real phone, so a page that never sends loads neither, and the demo phone never does.
 */

import { useState } from 'preact/hooks';

import type { Favourites } from '../tools/search/saved.mts';
import type { OwnFilter } from '../search/filters.js';
import { howLong, outgoing, sendSearches, type Sent } from '../search/send.js';
import { DEMO_SERIAL, phoneStore, usePhone } from '../phone-store.js';
import type { Phone } from '../core/browser/webusb.js';
import { Store, useStore } from '../store.js';
import { loadChunk } from '../chunks.js';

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

  // Through `loadChunk`, as every chunk the site fetches late is: a tab left open across a deploy reloads once onto the
  // new build, before anything has touched the phone.
  const [{ Device }, { phoneFavourites }, { useEngine }, { wasmEngine }, { heldShell }, { viewsOf }, views] =
    await loadChunk(() =>
      Promise.all([
        import('../core/adb.mts'),
        import('../tools/search/saved.mts'),
        import('../core/ocr.mts'),
        import('../core/browser/ocr.js'),
        import('../core/browser/held-shell.js'),
        import('../tools/adb/views.mts'),
        import('../tools/adb/views/Views.dex'),
      ]),
    );

  // Every shell command through one `sh` held open, as a battle sends them: a process apiece cost some 40ms more a
  // command, over the hundred-odd a read of eight favourites sends. The screenshot stays a process of its own, binary.
  // Once the shell has failed, as a command unanswered for 30s fails it, each command is a process again, so the walk
  // back to the map after the failure can still run.
  const held = await heldShell(phone);
  const shell = (args: readonly string[]) => (held.open() ? held.shell(args) : phone.transport.shell(args));
  const engine = wasmEngine(location.href);

  useEngine(engine);

  const favourites = phoneFavourites(new Device({ ...phone.transport, shell }), {
    views: () => viewsOf({ shell }, views.default),
  });

  return {
    favourites,
    close: async () => {
      await favourites.close().finally(() => {
        held.close();
        engine.terminate();
      });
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

/**
 * The send under way, or what the last one said, for the document rather than the panel: a send outlives the Search
 * page it was pressed on, and the page drawn again on coming back has to show its progress and its Cancel rather than
 * a button that would start a second walk over the first.
 */
class SendStore extends Store {
  status: Status = null;
  cancel: AbortController | null = null;

  set(status: Status) {
    this.status = status;
    this.emit();
  }
}

const sends = new SendStore();

/**
 * Sends to `phone`, counted busy from the first read to the walk back to the map: so this tab keeps the phone's turn
 * out of view, and a battle cannot borrow it from under the walk. One at a time, whichever page pressed it.
 */
async function send(phone: Phone, own: readonly OwnFilter[], hidden: readonly string[], order: readonly string[]) {
  if (phoneStore.busy > 0) {
    return;
  }

  await phoneStore.using(async () => {
    const { searches, skipped } = outgoing(own, hidden, order);
    const controller = new AbortController();

    sends.cancel = controller;
    sends.set({ sending: { done: 0, of: 0 } });

    let close = () => Promise.resolve();
    let said: string;

    try {
      const on = await favouritesOn(phone);

      close = on.close;

      const sent = await sendSearches(on.favourites, searches, {
        signal: controller.signal,
        progress: (done, of) => sends.set({ sending: { done, of } }),
      });

      said = told(sent, skipped);
    } catch (error) {
      said = `Sending stopped: ${error instanceof Error ? error.message : String(error)}`;
    }

    // Said only once the game is back on the map, a few seconds on: the button comes back with it, and a press
    // before then would find the phone still busy and do nothing.
    await close().catch(() => undefined);
    sends.cancel = null;
    sends.set({ said });
  });
}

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
  const { status, cancel } = useStore(sends);
  const [asking, setAsking] = useState(false);

  if (phone === null) {
    return null;
  }

  const sending = status !== null && 'sending' in status ? status.sending : null;

  // Asked first, since a send takes the phone over for minutes.
  if (asking && sending === null) {
    const count = outgoing(own, hidden, order).searches.length;

    return (
      <p class="send">
        <span>
          Sends {plural(count, 'filter', 'filters')} to the game, which takes {howLong(count)}. Leave the phone alone
          until it is done.
        </span>
        <button
          type="button"
          onClick={() => {
            setAsking(false);
            void send(phone, own, hidden, order);
          }}
        >
          Send
        </button>
        <button type="button" onClick={() => setAsking(false)}>
          Not now
        </button>
      </p>
    );
  }

  return (
    <p class="send">
      {sending === null ? (
        <button type="button" onClick={() => setAsking(true)}>
          📱 Send to phone
        </button>
      ) : (
        <button type="button" onClick={() => cancel?.abort()}>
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
