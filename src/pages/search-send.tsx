/**
 * Send to phone, in the Filters panel while a phone is held: a dialog listing the filters shown there, and each one the
 * reader ticks saved as one of the game's favourite searches, unless the game already has it. The walk and Tesseract
 * are loaded only once Send is pressed on a real phone, so a page that never sends loads neither, and the demo phone
 * never does.
 */

import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { leave, leftAt } from '../chunks.js';
import { greyed } from '../focus.js';
import { MOST_FAVOURITES } from '../tools/search/most-favourites.mts';
import type { Favourites } from '../tools/search/saved.mts';
import { loadPicked, storePicked, type OwnFilter } from '../search/filters.js';
import {
  howLong,
  offers,
  picked,
  sendSearches,
  tooMany,
  type Offer,
  type Outgoing,
  type SendState,
  type Sent,
  type Unsendable,
} from '../search/send.js';
import { DEMO_SERIAL, phoneStore, usePhone } from '../phone-store.js';
import { closeOnBackdrop } from '../popover.js';
import type { Phone } from '../core/browser/webusb.js';
import { KEY_PREFIX } from '../storage-namespace.js';
import { Store, useStore } from '../store.js';
import { failure, panelChunk } from '../phone.js';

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

/** The key the serial of the phone a send was to is left under, where the page has to load itself again to send. */
const UNSENT = `${KEY_PREFIX}search:unsent`;

/** The game's favourites on `phone`, and what to call once the send is over. */
async function favouritesOn(phone: Phone): Promise<{ favourites: Favourites; close: () => Promise<void> }> {
  if (phone.serial === DEMO_SERIAL) {
    return { favourites: demoFavourites, close: () => Promise.resolve() };
  }

  // Through `loadChunk`, as every chunk the site fetches late is: a tab left open across a deploy reloads once onto the
  // new build, before anything has touched the phone, and the dialog opens again there.
  const [{ Device }, { phoneFavourites }, { useEngine }, { wasmEngine }, { heldShell }, { viewsOf, writeText }, views] =
    await panelChunk(
      () =>
        Promise.all([
          import('../core/adb.mts'),
          import('../tools/search/saved.mts'),
          import('../core/ocr.mts'),
          import('../core/browser/ocr.js'),
          import('../core/browser/held-shell.js'),
          import('../tools/adb/views.mts'),
          import('../tools/adb/views/Views.dex'),
        ]),
      leave(UNSENT, phone.serial),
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
    write: (text) => writeText({ shell }, views.default, text),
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

/** Has the browser ask before the page goes, as in a reload or a closed tab, which would end the send partway. */
const ask = (event: Event) => event.preventDefault();

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** What a finished send says. */
const told = ({ added, already, cancelled }: Sent) =>
  `${cancelled ? 'Stopped: ' : ''}${added} added, ${already} already there.`;

/**
 * A send: the serial of the phone it is to, the names of the filters it sends, where each stands, null until the read
 * says which the game holds, whether the reader has asked it to stop, and what it said once it was over, null while it
 * runs.
 */
interface Run {
  serial: string;
  labels: readonly string[];
  states: readonly SendState[] | null;
  stopping: boolean;
  said: string | null;
}

/**
 * The send under way, or the last one, for the document rather than the panel: a send outlives the Search page it was
 * pressed on, and the page drawn again on coming back has to show its progress rather than offer a second walk over
 * the first.
 */
class SendStore extends Store {
  run: Run | null = null;
  cancel: AbortController | null = null;

  /**
   * The serial of the phone of a send the page had to load itself again for, or null with none. The send waits for
   * another press rather than go on by itself, since it takes the game over for minutes.
   */
  unsent = leftAt(UNSENT);

  /** Whether that send was to the phone with this `serial`, for the dialog to open on it once. */
  again(serial: string): boolean {
    const was = this.unsent === serial;

    if (was) {
      this.unsent = null;
    }

    return was;
  }

  set(run: Run) {
    this.run = run;
    this.emit();
  }

  /** The send told to stop once the save under way is done, which no save is cut short of. */
  stop() {
    this.cancel?.abort();

    if (this.run !== null) {
      this.set({ ...this.run, stopping: true });
    }
  }
}

const sends = new SendStore();

/**
 * Sends to `phone`, counted busy from the first read to the walk back to the map: so this tab keeps the phone's turn
 * out of view, and a battle cannot borrow it from under the walk. One at a time, whichever page pressed it, and none
 * while a battle has the phone.
 */
async function send(phone: Phone, labels: readonly string[], searches: readonly Outgoing[]) {
  const begun = { serial: phone.serial, labels, states: null, stopping: false };

  if (phoneStore.busy > 0) {
    sends.set({ ...begun, said: 'The phone is busy. Try again once it is free.' });

    return;
  }

  const controller = new AbortController();

  sends.cancel = controller;
  sends.set({ ...begun, said: null });

  await phoneStore.using(async () => {
    let close = () => Promise.resolve();
    let said: string;

    try {
      const on = await favouritesOn(phone);

      close = on.close;

      // Not before the load above, which reloads the page itself where a deploy has taken a chunk away. The demo phone
      // has nothing to lose.
      if (phone.serial !== DEMO_SERIAL) {
        addEventListener('beforeunload', ask);
      }

      const sent = await sendSearches(on.favourites, searches, {
        signal: controller.signal,
        progress: (states) => sends.set({ ...(sends.run ?? { ...begun, said: null }), states }),
      });

      said = told(sent);
    } catch (error) {
      said = failure('Sending stopped', error);
    }

    // Said only once the game is back on the map, a few seconds on: Send to phone offers a new send with it, and one
    // pressed before then would find the phone still busy.
    await close().catch(() => undefined);
    removeEventListener('beforeunload', ask);
    sends.cancel = null;
    sends.set({ ...(sends.run ?? begun), said });
  });
}

/**
 * Where a send stands, in a line: reading, which it is saving, stopping, going back to the map, or what it said. A send
 * stopped with no save under way, or whose save failed, is going back to the map, or, stopped during the read, soon
 * will be.
 */
function standing({ states, stopping, said }: Run): string {
  if (said !== null) {
    return said;
  }

  if (states === null) {
    return stopping ? 'Stopping…' : 'Reading the game’s favourite searches…';
  }

  const of = states.filter((state) => state !== 'already').length;
  const done = states.filter((state) => state === 'added').length;

  if (done === of || states.includes('failed') || (stopping && !states.includes('saving'))) {
    return 'Going back to the map…';
  }

  return stopping ? 'Stopping once this one is saved…' : `Sending ${done + 1} of ${of}…`;
}

/** Why a filter cannot be sent, as its row says. */
const WHY: Record<Unsendable, string> = {
  everything: 'Needs no search in the game',
  missing: 'Uses a filter you don’t have',
  local: 'The game can’t run this search',
};

/** Where one filter of a send stands, as its row says. */
const STATE: Record<SendState, string> = {
  waiting: 'Waiting',
  already: 'Already there',
  saving: 'Saving…',
  added: 'Added',
  failed: 'Failed',
};

/** Said after a reload for a send, before what to do about it. */
const NOT_SENT = 'Nothing was sent, as the page had to load again first.';

/**
 * Which face the dialog shows, if any: the filters to pick, those of a send the page had to load itself again for, or a
 * send's progress.
 */
type View = 'shut' | 'picking' | 'again' | 'progress';

/**
 * The filters to pick, one row apiece in the order the panel draws them, with All above them where there are two or
 * more to tick, and how long the ones ticked will take, or how many to untick where the game can never keep them all.
 * One the game cannot take is dimmed, cannot be ticked and says why. `picking` is every key ticked, and `again` says
 * that Send has to be pressed once more.
 */
function Picking({
  again,
  offered,
  picking,
  onPick,
  onSend,
  onShut,
}: {
  again: boolean;
  offered: readonly Offer[];
  picking: readonly string[];
  onPick: (keys: string[]) => void;
  onSend: (chosen: ReturnType<typeof picked>) => void;
  onShut: () => void;
}) {
  const takeable = offered.flatMap((offer) => (offer.search === null ? [] : [offer.key]));
  const chosen = picked(offered, picking);
  const { keys } = chosen;
  const all = takeable.length > 0 && keys.length === takeable.length;
  const count = keys.length;
  const over = tooMany(chosen.searches);

  /** Why these cannot be sent, or nothing where they can. */
  const why =
    count === 0
      ? 'Pick at least one to send.'
      : over > 0
        ? `The game keeps at most ${MOST_FAVOURITES} favourite searches. Untick ${over} to send.`
        : '';

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();

        if (why === '') {
          onSend(chosen);
        }
      }}
    >
      <h2 id="sendingLabel">Send to phone</h2>
      <p id="sendingHelp" class="help">
        {again ? `${NOT_SENT} Press Send once more.` : 'Pick the filters to save as favourite searches in the game.'}
      </p>
      <fieldset class="picks">
        <legend class="sr">Filters to send</legend>
        {takeable.length > 1 && (
          <label class="pick all">
            <input
              type="checkbox"
              checked={all}
              indeterminate={count > 0 && !all}
              onChange={(event) => onPick(event.currentTarget.checked ? takeable : [])}
            />
            All
          </label>
        )}
        {offered.map((offer) => (
          <label key={offer.key} class="pick">
            <input
              type="checkbox"
              checked={keys.includes(offer.key)}
              disabled={offer.search === null}
              onChange={(event) =>
                onPick(event.currentTarget.checked ? [...keys, offer.key] : keys.filter((one) => one !== offer.key))
              }
            />
            <span class="name">{offer.label}</span>
            {offer.search === null && <span class="note">{WHY[offer.why]}</span>}
          </label>
        ))}
      </fieldset>
      <p id="sendingNote" class="help">
        <span role="status">{why}</span>
        {why === '' &&
          `Sends ${plural(count, 'filter', 'filters')}, which takes ${howLong(count)}. Leave the phone alone until it is done.`}
      </p>
      <div class="buttons">
        <button type="button" class="use" onClick={onShut}>
          Cancel
        </button>
        <button type="submit" class="confirm" aria-disabled={why !== ''} aria-describedby="sendingNote">
          Send
        </button>
      </div>
    </form>
  );
}

/**
 * A send's progress: the filters it sends, each saying where it stands, under a line saying where the send stands.
 * Hide shuts the dialog and leaves the send running, which Send to phone opens again on; Stop ends it once the save
 * under way is done. Close submits the `method="dialog"` form, which shuts the dialog as Escape does.
 */
function Progress({ run, onShut }: { run: Run; onShut: () => void }) {
  const running = run.said === null;
  const first = useRef<HTMLButtonElement>(null);

  // Send, and then Hide and Stop, go as the buttons change under the focus, which would leave it on nothing.
  useLayoutEffect(() => first.current?.focus(), [running]);

  return (
    <form method="dialog">
      <h2 id="sendingLabel">Send to phone</h2>
      <p class="help" role="status">
        {standing(run)}
      </p>
      <ul class="picks">
        {run.labels.map((label, at) => {
          const state = run.states?.[at] ?? 'waiting';

          // Keyed by place, since one of the reader's may share a built-in's name.
          return (
            <li key={at} class={`pick ${state}`}>
              <span class="name">{label}</span>
              <span class="note">{state === 'waiting' && (run.stopping || !running) ? 'Not sent' : STATE[state]}</span>
            </li>
          );
        })}
      </ul>
      <div class="buttons">
        {running ? (
          <>
            <button ref={first} type="button" class="use" onClick={onShut}>
              Hide
            </button>
            <button type="button" class="confirm" {...greyed(run.stopping, () => sends.stop())}>
              Stop
            </button>
          </>
        ) : (
          <button ref={first} class="confirm">
            Close
          </button>
        )}
      </div>
    </form>
  );
}

/**
 * Send to phone's dialog, showing `view`. A modal `<dialog>` brings the focus trap and Escape, as the saving dialog's
 * does. Shutting it never stops a send.
 */
function SendDialog({ view, onShut, children }: { view: View; onShut: () => void; children: ComponentChildren }) {
  const dialog = useRef<HTMLDialogElement>(null);

  // Opened once its face is drawn, so the focus lands on the first thing in it rather than on an empty box.
  useLayoutEffect(() => {
    const shown = dialog.current;

    if (view !== 'shut' && shown?.open === false) {
      shown.showModal();
    } else if (view === 'shut' && shown?.open === true) {
      shown.close();
    }
  }, [view]);

  return (
    <dialog
      ref={dialog}
      class="modal sending"
      aria-labelledby="sendingLabel"
      aria-describedby="sendingHelp"
      {...closeOnBackdrop}
      onClose={onShut}
    >
      {children}
    </dialog>
  );
}

/** What the Filters panel hands Send to phone: whether it is folded, and the filters as it draws them. */
interface Shown {
  folded: boolean;
  own: readonly OwnFilter[];
  hidden: readonly string[];
  order: readonly string[];
}

export function SendToPhone(shown: Shown) {
  const phone = usePhone();

  // Given up as the reader leaves the page, so that the dialog does not open itself on a later visit.
  useEffect(
    () => () => {
      sends.unsent = null;
    },
    [],
  );

  if (phone !== null) {
    return <Sender phone={phone} {...shown} />;
  }

  return sends.unsent === null ? null : <p class="send">{NOT_SENT} Try again once the phone is connected.</p>;
}

/**
 * The button, where the last send stands and the dialog, drawn only while a phone is held. The dialog's face and what
 * is ticked live here, so they go with the phone: a dialog open as the phone is let go does not open itself again when
 * one is held.
 */
function Sender({ phone, folded, own, hidden, order }: Shown & { phone: Phone }) {
  const { run } = useStore(sends);

  // Not in a folded panel, where the dialog would hold the page while nothing of it can be seen.
  const [view, setView] = useState<View>(() => (sends.again(phone.serial) && !folded ? 'again' : 'shut'));

  // The keys ticked while the filters are picked, starting from the last send's.
  const [picking, setPicking] = useState<readonly string[]>(loadPicked);

  const running = run !== null && run.said === null;

  // How a send ended is said for the phone it was to alone, and one under way whichever phone is held, since no other
  // can start until it is over.
  const line = run !== null && (running || run.serial === phone.serial) ? standing(run) : '';

  const shut = () => setView('shut');

  return (
    <>
      <p class="send">
        <button
          type="button"
          onClick={() => {
            if (!running) {
              setPicking(loadPicked());
            }

            setView(running ? 'progress' : 'picking');
          }}
        >
          📱 Send to phone
        </button>{' '}
        <span role="status">{line}</span>
      </p>
      <SendDialog view={view} onShut={shut}>
        {/* The filters are composed only while they are picked, so a page that never sends composes none for it. */}
        {(view === 'picking' || view === 'again') && (
          <Picking
            again={view === 'again'}
            offered={offers(own, hidden, order)}
            picking={picking}
            onPick={setPicking}
            onShut={shut}
            onSend={({ keys, labels, searches }) => {
              storePicked(keys);
              setView('progress');
              void send(phone, labels, searches);
            }}
          />
        )}
        {view === 'progress' && run !== null && <Progress run={run} onShut={shut} />}
      </SendDialog>
    </>
  );
}
