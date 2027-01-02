/**
 * Send to phone, in the Filters panel while a phone is held: a dialog listing the filters shown there, and each one the
 * reader ticks saved as one of the game's favourite searches, unless the game already has it. Only the walk knows for
 * sure which it has. Until then the dialog goes by the phone's export, which lists them as they were when PGSharp wrote
 * it, so nothing said from that keeps a filter from being sent. The walk and Tesseract are loaded only once Send is
 * pressed on a real phone, so a page that never sends loads neither, and the demo phone never does.
 */

import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';

import { leave, leftAt } from '../chunks.js';
import { startOfDay } from '../event-schedule.js';
import { greyed } from '../focus.js';
import { inventoryStore, useInventory, type InventoryStore } from '../inventory-store.js';
import type { GameFavourite, Trainer } from '../inventory/snapshot.mts';
import { fitName } from '../tools/search/fit-name.mts';
import { MOST_FAVOURITES } from '../tools/search/most-favourites.mts';
import type { Favourites } from '../tools/search/saved.mts';
import { Unnamed } from '../tools/search/unnamed.mts';
import { loadPicked, storePicked, type OwnFilter } from '../search/filters.js';
import {
  heldAs,
  howLong,
  offers,
  picked,
  roomBeside,
  same,
  sendSearches,
  tooMany,
  type Outgoing,
  type SendState,
  type Sent,
  type Unsendable,
} from '../search/send.js';
import { DEMO_SERIAL, phoneStore, usePhone } from '../phone-store.js';
import { closeOnBackdrop } from '../popover.js';
import type { Phone } from '../core/browser/webusb.js';
import { Store, useStore } from '../store.js';
import { daysAgo, failure, panelChunk } from '../phone.js';

const LIST = new Intl.ListFormat('en-AU', { type: 'conjunction' });

/**
 * The demo phone's favourites: whatever the page knows it to hold, which `sends` keeps for as long as the page is open,
 * so a second send adds nothing there either. Each save takes a moment, as the phone's do, so the count can be seen
 * going up.
 */
const demoFavourites: Favourites = {
  read: () => Promise.resolve((sends.known(DEMO_SERIAL, inventoryStore)?.held ?? []).map(({ query }) => query)),
  save: () => new Promise((resolve) => setTimeout(resolve, 400)),
};

/** The key the serial of the phone a send was to is left under, where the page has to load itself again to send. */
const UNSENT = 'search:unsent';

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
 * says which the game holds, whether the reader has asked it to stop, whether it sends nothing more, which leaves only
 * the walk back to the map, and what it said once back there, null until then.
 */
interface Run {
  serial: string;
  labels: readonly string[];
  states: readonly SendState[] | null;
  stopping: boolean;
  over: boolean;
  said: string | null;
}

/**
 * What the page knows a phone's game to hold: its favourites, each `sent` where a send added it, and the day it held
 * them, null where that is unknown.
 */
interface Known {
  held: readonly (GameFavourite & { sent?: boolean })[];
  on: Date | null;
}

/**
 * What a send left in a phone's game, the day it did and what the phone's export was known to say by then, if any: what
 * it lists and whose game it is of.
 */
interface Left extends Known {
  on: Date;
  exported: readonly GameFavourite[] | null;
  trainer: Trainer | null;
}

/** What the export read off the phone with this `serial` lists, or null where none has been read or it lists none. */
const exportedBy = (serial: string, { onPhone }: InventoryStore): Known | null =>
  onPhone?.serial === serial && onPhone.gameFavourites !== null
    ? { held: onPhone.gameFavourites, on: onPhone.exportedOn }
    : null;

/**
 * Whether an export that lists `held`, of the day `on`, says more of the game than what a send `left` there. One from a
 * later day does. One from the same day, or with no day, can be from before the send, so it does only where it lists
 * the last search a send added and is not just the one known by the send, read again. It need not list the ones added
 * before that, as the page itself says to remove an older search of the same name.
 */
function isSince({ held, on }: Known, left: Left): boolean {
  if (on !== null && on.getTime() !== left.on.getTime()) {
    return on > left.on;
  }

  const last = left.held.findLast((one) => one.sent);

  return (
    JSON.stringify(held) !== JSON.stringify(left.exported) &&
    (last === undefined || held.some(({ query }) => same(query) === same(last.query)))
  );
}

/**
 * `held` with what `known` says of the same searches: that a send added one, and the name of one with none. Each of
 * `known` is used once, since the game can hold a search under two names.
 */
function filledIn(held: Known['held'], known: Known['held']): Known['held'] {
  const rest = known.map((one) => ({ one, query: same(one.query) }));

  return held.map((one) => {
    const query = same(one.query);
    const at = rest.findIndex((other) => other.query === query);
    const was = at < 0 ? undefined : rest.splice(at, 1)[0]?.one;

    return { ...was, ...one, name: one.name || (was?.name ?? '') };
  });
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

  /** What the last send to each phone left in its game, by its serial, until an export since is read off it. */
  readonly #left = new Map<string, Left>();

  constructor() {
    super();

    // As the export lands rather than as the dialog asks, so that what the send left does not come back once a file is
    // opened over the export.
    inventoryStore.subscribe(() => {
      const { serial = '', trainer } = inventoryStore.onPhone ?? {};
      const left = this.#left.get(serial);
      const exported = exportedBy(serial, inventoryStore);

      // Another trainer's game has none of it, whichever day their export is of and even where it lists nothing.
      const another = trainer && left?.trainer && trainer.name !== left.trainer.name;

      if (left && (another || (exported && isSince(exported, left)))) {
        this.#left.delete(serial);
      } else if (left && exported) {
        // One from before the send still has the names, which the walk does not read.
        this.#left.set(serial, { ...left, held: filledIn(left.held, exported.held) });
      }
    });
  }

  /**
   * What the page knows of the game on the phone with this `serial`, or null with nothing known: what the last send
   * left there, or else what the export `inventory` last read off it lists.
   */
  known(serial: string, inventory: InventoryStore): Known | null {
    return this.#left.get(serial) ?? exportedBy(serial, inventory);
  }

  /** `favourites`, those on the phone with this `serial`, with what a send reads and saves there kept for `known`. */
  noted(serial: string, favourites: Favourites): Favourites {
    let held: Known['held'] = [];

    const note = (now: Known['held']) => {
      const { onPhone } = inventoryStore;
      const trainer = onPhone?.serial === serial ? onPhone.trainer : null;
      const exported = exportedBy(serial, inventoryStore);
      const today = startOfDay(new Date());

      held = filledIn(now, this.known(serial, inventoryStore)?.held ?? []);

      // A phone in a time zone ahead of this browser's can already be on the next day, as its export then says.
      const on = exported?.on && exported.on > today ? exported.on : today;

      this.#left.set(serial, { held, on, exported: exported && exported.held, trainer });
    };

    return {
      read: async (signal) => {
        const queries = await favourites.read(signal);

        // The walk reads no names, so each search keeps the one it was known by.
        note(queries.map((query) => ({ name: '', query })));

        return queries;
      },
      save: async (query, name) => {
        const add = (as: string) => note([...held, { name: as, query, sent: true }]);

        await favourites.save(query, name).catch((error: unknown) => {
          if (error instanceof Unnamed) {
            add('');
          }

          throw error;
        });

        add(fitName(name));
      },
    };
  }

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
  const begun: Run = { serial: phone.serial, labels, states: null, stopping: false, over: false, said: null };

  if (phoneStore.busy > 0) {
    sends.set({ ...begun, over: true, said: 'The phone is busy. Try again once it is free.' });

    return;
  }

  const controller = new AbortController();

  sends.cancel = controller;
  sends.set(begun);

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

      const sent = await sendSearches(sends.noted(phone.serial, on.favourites), searches, {
        signal: controller.signal,
        progress: (states) => sends.set({ ...(sends.run ?? begun), states }),
      });

      said = told(sent);
    } catch (error) {
      said = failure('Sending stopped', error);
    }

    sends.set({ ...(sends.run ?? begun), over: true });

    // Said only once the game is back on the map, a few seconds on: Send to phone offers a new send with it, and one
    // pressed before then would find the phone still busy.
    await close().catch(() => undefined);
    removeEventListener('beforeunload', ask);
    sends.cancel = null;
    sends.set({ ...(sends.run ?? begun), said });
  });
}

/** Where a send stands, in a line: reading, which it is saving, stopping, going back to the map, or what it said. */
function standing({ states, stopping, over, said }: Run): string {
  if (said !== null) {
    return said;
  }

  // With none left to save it is over in a moment, and there is no next one to count.
  if (over || states?.every((state) => state === 'already' || state === 'added')) {
    return 'Going back to the map…';
  }

  if (states === null) {
    return stopping ? 'Stopping…' : 'Reading the game’s favourite searches…';
  }

  const of = states.filter((state) => state !== 'already').length;
  const done = states.filter((state) => state === 'added').length;

  return stopping ? 'Stopping once this one is saved…' : `Sending ${done + 1} of ${of}…`;
}

/** Why a filter cannot be sent, as its row says. */
const WHY: Record<Unsendable, string> = {
  everything: 'Needs no search in the game',
  missing: 'Uses a filter you don’t have',
  local: 'The game can’t run this search',
  long: 'Longer than the game allows',
};

/** Where one filter of a send stands, as its row says. */
const STATE: Record<SendState, string> = {
  waiting: 'Waiting',
  already: 'Already there',
  saving: 'Saving…',
  added: 'Added',
  failed: 'Failed',
};

/** What the game already has of a filter, as its row says while it can still be picked. */
const HELD = { search: 'Already in the game', name: 'Name taken in the game' } as const;

/**
 * What the row of a filter called `label` says while it can be picked, or null with nothing to say: what the game
 * already `has` of it, and the name it would get there where that is not its own. A send leaves out one whose search
 * the game has, so that one gets no name.
 */
function noteOf(label: string, has?: keyof typeof HELD): string | null {
  const name = fitName(label);

  if (has === 'search' || name === label) {
    return has ? HELD[has] : null;
  }

  if (name === '') {
    return 'No name in the game';
  }

  return has === 'name' ? `Named ${name}, a name taken in the game` : `Named ${name} in the game`;
}

/** How many favourites the game has and how many it keeps, and when it had them, where that was on another day. */
function taken({ held, on }: Known): string {
  const searches = plural(held.length, 'favourite search', 'favourite searches');
  const when = on === null ? 'today' : daysAgo(on);

  return `The game ${when === 'today' ? `has ${searches}` : `had ${searches} ${when}`} and keeps up to ${MOST_FAVOURITES}.`;
}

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
 *
 * A filter whose name the game would not hold as it is says what it would be called there. Ones ticked with the same
 * search count as one. Where `known` says what the game holds, a row it has something of says so, and the time counts
 * only the ones it does not have. None of that stops a tick or a send, as the game may have changed since.
 */
function Picking({
  again,
  own,
  hidden,
  order,
  known,
  picking,
  onPick,
  onSend,
  onShut,
}: Omit<Shown, 'folded'> & {
  again: boolean;
  known: Known | null;
  picking: readonly string[];
  onPick: (keys: string[]) => void;
  onSend: (chosen: ReturnType<typeof picked>) => void;
  onShut: () => void;
}) {
  const held = known?.held;

  // Kept from one tick to the next, since reading every search to compose and compare it takes a while.
  const offered = useMemo(() => offers(own, hidden, order), [own, hidden, order]);
  const had = useMemo(() => heldAs(offered, held ?? []), [offered, held]);

  const takeable = offered.flatMap((offer) => (offer.search === null ? [] : [offer.key]));
  const chosen = picked(offered, picking);
  const { keys } = chosen;
  const all = takeable.length > 0 && keys.length === takeable.length;
  const count = keys.length;

  // The ones ticked but for any whose search an earlier one has, since a send saves that once.
  const written = chosen.searches.map(({ query }) => same(query));
  const distinct = keys.filter((_, at) => written.indexOf(written[at] ?? '') === at);

  const over = tooMany(distinct.length);

  // The ones a send would add, how many of them the game has no room for, and the names it would then have twice.
  const fresh = picked(
    offered,
    distinct.filter((key) => had.get(key) !== 'search'),
  );
  const room = held && roomBeside(held.length);
  const unfit = tooMany(fresh.keys.length, room);
  const twice = new Set(fresh.labels.filter((_, at) => had.get(fresh.keys[at] ?? '') === 'name').map(fitName));

  /** Why these cannot be sent, or nothing where they can. */
  const why =
    count === 0
      ? 'Pick at least one to send.'
      : over > 0
        ? `The game keeps at most ${MOST_FAVOURITES} favourite searches. Untick ${over} to send.`
        : '';

  /** That the game had no room for these, which Send does not wait on, since only the walk knows that for sure. */
  const warning =
    why !== '' || unfit === 0
      ? ''
      : (room === 0
          ? `The game had no room for more. Remove ${unfit} in the game first.`
          : `The game had room for ${room} more. Untick ${unfit} new ${unfit === 1 ? 'one' : 'ones'}, or remove ` +
            `${unfit} in the game first.`) + ' Send checks the game again before it saves anything.';

  /** What a send of these does, and what may be left to do after it where it is not first to be made to fit. */
  const does =
    `Sends ${plural(fresh.keys.length, 'filter', 'filters')}, which takes ` +
    `${howLong(fresh.keys.length, held?.length)}. Leave the phone alone until it is done.` +
    (twice.size > 0 && warning === ''
      ? ` Then check the game for older searches called ${LIST.format(twice)}, and remove any you don’t want.`
      : '');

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
        {known !== null && ` ${taken(known)}`}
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
        {offered.map((offer) => {
          const note = offer.search === null ? WHY[offer.why] : noteOf(offer.search.name, had.get(offer.key));

          return (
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
              {note && <span class="note">{note}</span>}
            </label>
          );
        })}
      </fieldset>
      <p id="sendingNote" class="help">
        <span role="status" class={warning ? 'warning' : undefined}>
          {why || warning}
        </span>
        {why === '' &&
          (fresh.keys.length > 0
            ? does
            : 'The game already has what you ticked. Send checks again and adds any it no longer has.')}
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
              <span class="note">{state === 'waiting' && (run.stopping || run.over) ? 'Not sent' : STATE[state]}</span>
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

  const inventory = useInventory();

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
          <span aria-hidden="true">📱</span> Send to phone
        </button>{' '}
        <span role="status">{line}</span>
      </p>
      <SendDialog view={view} onShut={shut}>
        {/* Drawn only while they are picked, so a page that never sends composes no filter for it. */}
        {(view === 'picking' || view === 'again') && (
          <Picking
            again={view === 'again'}
            own={own}
            hidden={hidden}
            order={order}
            known={sends.known(phone.serial, inventory)}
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
