/**
 * The phone control in the top bar, between the notifications and the settings, on every tab: a phone with a dot, red
 * while no Android phone is held over WebUSB and green with a tick while one is, or is lent to a battle, so the top bar
 * says which from any tab. A press opens a panel. With a phone held, it says which phone it is, with a button to let it
 * go; with none, its button offers the browser's chooser to connect one, so the press itself touches nothing. With none
 * held, lent or plugged in, a second button holds the demo phone, which answers with a made-up PGSharp export in place
 * of a phone, the browser's chooser listing USB devices alone. A browser that cannot reach a phone at all, as Firefox,
 * gets the reason in place of the Connect button, the demo phone alone and no red dot, which would ask for what it
 * cannot do. On a phone or a tablet, which nobody plugs a phone into, connecting one is not mentioned at all.
 *
 * A phone this site was allowed before, plugged in on its own, is held without the chooser or the panel — at the
 * document's load and as a phone is plugged in later. Pressing Disconnect blocks that for the rest of the tab, so a
 * phone let go of once is not taken back without another press; the Connect button lifts the block again, and a reload
 * clears it. Connect automatically in the panel turns it off for good, in every tab, until it is turned on again: for a
 * reader who wants the phone left to an `adb` server on this computer, which cannot reach it while the site holds it.
 *
 * Only one of the site's browser tabs can hold the phone, the one with the phone turn, in `phone-turn.ts`: the first
 * opened, then the next one as it closes, and the one in view where the tab with it is out of view and has no battle
 * running. Another tab's panel names the phone and says it is connected there, with a Use here button that moves it, or
 * in a battle or being sent filters there, and its dot is an outline. Disconnect's block reaches every tab.
 *
 * Below the phone, the panel says what `inventoryStore` read of the reader's Pokémon, which it reads off each phone as
 * it is held, and offers to read it again or open a copy of the export instead. On a phone or a tablet that comes
 * first, being what the panel is for there. Where the browser on Android can keep a folder picked, as Chrome can, it
 * offers to choose the folder PGSharp writes the export to in place of the file, and the export there is read again as
 * the page loads and each time it comes back into view, if it has changed. A visit the browser makes wait for a press
 * says so under the bar as well, with a button that reads it: `ReadBar`.
 */

import { Fragment, type RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { AUTO_HOLD_KEY, AutoHold, loadAutoHold, storeAutoHold } from './auto-hold.js';
import { putBack } from './battle/awake.js';
import { leave, leftAt, loadChunk, unloadedAdvice } from './chunks.js';
import type { About } from './core/adb.mts';
import { noWebUsb } from './core/browser/usb-support.js';
import type { Phone as Held } from './core/browser/webusb.js';
import { useEachMinute } from './each-minute.js';
import { said } from './errors.js';
import { relative, relativeDay } from './event-schedule.js';
import { canKeep } from './export-file.js';
import { greyed, keepFocus } from './focus.js';
import { inventoryStore, useInventory, type InventoryStore, type KeptFolder } from './inventory-store.js';
import { JsonFileButton } from './json-file-button.js';
import { LOCALE } from './locale.js';
import { DEMO_SERIAL, phoneStore } from './phone-store.js';
import { phoneTurn, useCanConnect, usePhoneTurn, whereabouts } from './phone-turn.js';
import { currentPlatform } from './platform.js';
import { behindPanel, closeOnBackdrop, useDismiss } from './popover.js';
import { onBroughtBack, onSavedElsewhere } from './saved-elsewhere.js';
import { useStore } from './store.js';
import { tabChannel } from './tab-channel.js';
import { ticked } from './ticked.js';
import { PGSTATS } from './tools/inventory/pgstats.mts';
import { UsbDebugging } from './usb-debugging.js';

/** Why this browser cannot connect a phone, or null where it can: fixed for the page's life, so asked once. */
const unsupported = noWebUsb();

/** Opens the panel from elsewhere on the page, with the focus on its button; nothing until the panel is drawn. */
let show: (from: HTMLElement) => void = () => {};

/** Opens the phone panel, where the reader's Pokémon are read, from a control outside the bar. */
export function openPhonePanel(from: HTMLElement) {
  show(from);
}

/**
 * How long Use here waits for the phone to come over from the tab that held it, which lets it go at once, before
 * saying it did not.
 */
const MOVE_MS = 10_000;

/**
 * The phone button's auto-hold, which the panel starts at its mount, as a phone is plugged in, and as the phone turn
 * comes to this tab.
 */
const autoHold = new AutoHold({
  usb: 'usb' in navigator ? navigator.usb : undefined,
  store: phoneStore,
  mine: () => phoneTurn.mine,
  take: async (serial) => (await loadChunk(() => import('./core/browser/webusb.js'))).reconnect(serial),
  held: async (picked) => {
    // Left alone where it came from another tab that left it unread, as after a Forget.
    if (picked.serial !== phoneStore.unread) {
      void inventoryStore.read(picked);
    }

    // Restore the stay-awake setting a battle that closed mid-run left changed, as `connectPhone` does on a press.
    await putBack(picked);
  },
});

autoHold.enabled = loadAutoHold();

// What one tab reads off the phone, or forgets, every other tab shows too, where the browser lets them talk.
const channel = tabChannel('inventory');

if (channel !== null) {
  inventoryStore.share(channel);
}

/** One of the site's files did not load, with what the reader can do about it for its message. */
class Unloaded extends Error {}

/** The key a press is left under for the page a reload brings, where an update took away what it needed. */
const PRESSED = 'phone:pressed';

/** The press this page was reloaded for: it goes on with the demo phone's, and asks for Connect to be pressed again. */
const pressed = leftAt(PRESSED);

/** What the last press in the panel has to say. */
interface Status {
  message: string;
  failed?: boolean;

  /** Whether it is about no phone being held, and so goes once one is. */
  unheld?: boolean;
}

/** Said after a reload for a press of Connect, since only a press has the browser show its chooser. */
const ONCE_MORE: Status = { message: 'The page had to load again first. Press Connect once more.', unheld: true };

/** Said once the browser's chooser is closed with nothing picked, as it is where it listed no phone. */
const NOT_LISTED: Status = { message: 'Phone not listed? Check that USB debugging is on.', unheld: true };

/**
 * A chunk the panel, a press in it or Send to phone waits on, through `loadChunk`, with its `carry`. Why one did not
 * load goes to the console, being the browser's own words with the address of a file of the site's in them.
 */
export const panelChunk = <T,>(load: () => Promise<T>, carry?: () => Promise<boolean>): Promise<T> =>
  loadChunk(load, carry).catch((e: unknown) => {
    console.error(`could not load one of the site’s files: ${said(e)}`);

    throw new Unloaded(unloadedAdvice(e), { cause: e });
  });

/** What went wrong, with the reason given, as by the phone, or what to do where a file did not load. */
export const failure = (what: string, e: unknown) => `${what}${e instanceof Unloaded ? '.' : ':'} ${said(e)}`;

/** Answers once a phone is held, true, or once `ms` has gone by without one, false. */
function heldWithin(ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const unsubscribe = phoneStore.subscribe(() => {
      if (phoneStore.phone !== null) {
        done(true);
      }
    });

    function done(held: boolean) {
      clearTimeout(timer);
      unsubscribe();
      resolve(held);
    }

    if (phoneStore.phone === null) {
      timer = setTimeout(() => done(false), ms);
    } else {
      done(true);
    }
  });
}

/** How long ago `at` was, "just now" inside a minute, where Intl would say "now" and read as the read still going. */
const ago = (at: number) => (Date.now() - at < 60_000 ? 'just now' : relative(new Date(at), new Date()));

/**
 * How many days ago PGSharp wrote the export. A phone in a time zone ahead of this browser's can already be on the next
 * day, which is said as today rather than as "tomorrow".
 */
export function daysAgo(day: Date) {
  const now = new Date();

  return relativeDay(day > now ? now : day, now);
}

/**
 * What the panel says of the folder kept to read the export in again: that it keeps the Pokémon up to date, or that it
 * waits, as it does on each new visit on Android. `read` is whether any have been read, as none have from a folder
 * picked before PGSharp's first export.
 */
const folderNote = ({ asks }: KeptFolder, read: boolean) =>
  asks
    ? `Press Refresh to read ${PGSTATS}${read ? ' again' : ''}.`
    : `Updates from ${PGSTATS} each time you come back to this page.`;

/**
 * Whether there are Pokémon for Forget to delete: those on show, or a kept export that could not be read back, which
 * leaves no rows to show.
 */
const hasPokemon = ({ rows: owned, unread }: InventoryStore) => owned !== null || unread !== null;

/**
 * What was read of the reader's Pokémon and how long ago it was exported and read, with buttons to read the held phone
 * or the kept folder again, open the export or choose its folder, and forget what was read. `onForget` is null with
 * nothing to forget.
 *
 * The two ages are left out of what is announced to a screen reader as it changes, which would be each minute.
 */
export function Yours({
  held,
  lent,
  onForget,
}: {
  held: Held | null;
  lent: Held | null;
  onForget: (() => void) | null;
}) {
  const inventory = useInventory();
  const { rows: owned, trainer, exportedOn, readAt, unkept, marked, status, restoring, folder } = inventory;
  const reading = status.state === 'reading';
  const phone = held ?? lent;
  const canConnect = useCanConnect();

  useEachMinute();

  // The trainer name leads the line so it reads as whose Pokémon these are; where the export carries no name — an older
  // one, or the demo phone's — the count stands on its own as it always has. The age of the export is what tells the
  // reader they opened an old copy, which the age of the read does not.
  const whose = trainer === null ? '' : `${trainer.name} — `;
  const exported = exportedOn === null ? '' : `, exported ${daysAgo(exportedOn)}`;
  const landed =
    owned !== null && readAt !== null
      ? { count: `${whose}${owned.length.toLocaleString(LOCALE)} Pokémon`, ages: `${exported}, read ${ago(readAt)}.` }
      : null;

  return (
    <section class="menu-section" aria-labelledby="phone-yours">
      <h2 id="phone-yours">{inventory.madeUp ? 'The demo’s Pokémon' : 'Your Pokémon'}</h2>
      <p class="menu-note">
        {/* The Pokémon read before are still the ones in use where a read fails. */}
        <span aria-live="polite">{reading ? 'Reading your Pokémon…' : landed?.count}</span>
        {!reading && landed?.ages}
        <span aria-live="polite" class={status.state === 'failed' ? 'menu-failed' : undefined}>
          {reading ? null : status.state === 'failed' ? (
            <>
              {landed !== null && <br />}
              {status.reason}
            </>
          ) : landed !== null ? (
            <>
              {unkept && (
                <span class="menu-failed">
                  {' This browser could not save them, so they last until you close the page.'}
                </span>
              )}
              {inventory.ownWaiting && ' Yours come back when you disconnect the demo phone.'}
              {marked && ' Shiny, XXL, XXS and 100% ones are marked on the Pokédex.'}
              {phone === null &&
                (folder !== null
                  ? ` ${folderNote(folder, true)}`
                  : canKeep()
                    ? ` Choose the folder PGSharp saves ${PGSTATS} in to keep them up to date.`
                    : canConnect && ' Connect a phone to read them again.')}
            </>
          ) : restoring ? (
            'Reading your Pokémon…'
          ) : held ? (
            'Press Refresh to read your Pokémon from the phone.'
          ) : folder !== null ? (
            folderNote(folder, false)
          ) : canKeep() ? (
            <>
              Choose the folder PGSharp saves <code>{PGSTATS}</code> in.
            </>
          ) : (
            <>
              {canConnect ? 'Connect a phone or open' : 'Open'} PGSharp’s <code>{PGSTATS}</code>.
            </>
          )}
        </span>
        <br />
        The file stays in this browser and is sent nowhere.
      </p>

      {/* The first thing a reader needs, and nothing once there is an export. A read that failed says its own. */}
      {owned === null && status.state === 'idle' && !restoring && (
        <p class="menu-note">
          Turn on the inventory export in PGSharp’s settings first. It saves the file in the folder you choose there.
        </p>
      )}
      <div class="menu-actions">
        {/* Reads the held phone where there is one, and the kept folder otherwise. */}
        {(held || folder) && (
          <button
            type="button"
            {...greyed(reading, () => (held ? inventoryStore.read(held) : inventoryStore.refreshFile()))}
          >
            Refresh
          </button>
        )}
        {canKeep() ? (
          <button type="button" {...greyed(reading, () => inventoryStore.pick())}>
            Choose folder
          </button>
        ) : (
          <JsonFileButton disabled={reading} onFile={(picked) => void inventoryStore.open(picked)}>
            Open {PGSTATS}
          </JsonFileButton>
        )}
        {onForget && (
          <button type="button" onClick={onForget}>
            Forget
          </button>
        )}
      </div>
    </section>
  );
}

/**
 * The question Forget asks before it deletes anything, in the words that fit what is kept: the Pokémon, the kept
 * folder or both. Keep has the focus as the dialog opens.
 *
 * With Pokémon to forget it offers to take their Pokédex marks off as well, for an export that was not the reader's
 * own: unticked, since what the reader has registered stays so, and a mark they made themselves for one of the same
 * goes too. `tell` says so in the panel where the browser would not save that.
 */
function ForgetDialog({
  dialogRef,
  tell,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  tell: (message: string) => void;
}) {
  const inventory = useInventory();
  const { rows: owned, trainer, folder, restoring } = inventory;
  const [unmarking, setUnmarking] = useState(false);

  // An export still being read back goes too, though there may be nothing of it on show yet.
  const anyPokemon = hasPokemon(inventory) || restoring;

  // Not while one is read back, which may not be the one on show: the marks have to be those of the export that Forget
  // deletes.
  const canUnmark = owned !== null && !restoring;

  const one = owned?.length === 1;
  const these = one ? 'this Pokémon' : 'these Pokémon';
  const theyGo = one ? 'It goes' : 'They go';

  const count = owned?.length.toLocaleString(LOCALE);
  const pokemon =
    count === undefined
      ? 'the Pokémon kept in this browser'
      : trainer !== null
        ? `${trainer.name}’s ${count} Pokémon`
        : one
          ? these
          : `these ${count} Pokémon`;

  async function forget() {
    // Closed first, which puts the focus back on the panel's Forget button for `keepFocus` to move on as that goes.
    dialogRef.current?.close();

    if (!canUnmark || !unmarking) {
      await inventoryStore.clear();
      return;
    }

    try {
      // Fetched before anything is deleted, since the marks cannot be told from the reader's others without the rows.
      const { unmarkHeld } = await panelChunk(() => import('./pokedex/held.js'));

      // The marks go once the other tabs are told, since one still reading the export back would mark them again.
      await inventoryStore.clear();

      if (!unmarkHeld(owned)) {
        tell('This browser could not take the marks off the Pokédex.');
      }
    } catch (e) {
      tell(failure(`Could not forget ${these}`, e));
    }
  }

  return (
    <dialog
      ref={dialogRef}
      class="modal replace"
      aria-labelledby="forgetLabel"
      onClose={() => setUnmarking(false)}
      {...closeOnBackdrop}
    >
      <form method="dialog">
        <h2 id="forgetLabel">Forget {anyPokemon ? pokemon : 'the folder PGSharp saves in'}?</h2>
        <p>
          {!anyPokemon
            ? `This site stops reading ${PGSTATS} from it, in every tab. You can choose the folder again.`
            : (folder === null
                ? `${theyGo} from this browser, in every tab. You can open the export again to bring ${these} back.`
                : `${theyGo} from this browser, in every tab, and so does the folder PGSharp saves in. You can ` +
                  `choose the folder again to bring ${these} back.`) + ' The Pokédex keeps its marks.'}
        </p>
        {canUnmark && (
          <label class="menu-check">
            <input
              type="checkbox"
              checked={unmarking}
              onChange={(event) => setUnmarking(event.currentTarget.checked)}
            />
            Take off the marks for {these} too, even ones you made yourself
          </label>
        )}
        <div class="replace-buttons">
          <button type="submit" class="replace-cancel" autofocus>
            Keep
          </button>
          <button type="button" class="replace-accept" onClick={() => void forget()}>
            Forget
          </button>
        </div>
      </form>
    </dialog>
  );
}

/**
 * The read bar: a line under the top bar, on every page, while the kept folder waits for a press, so a visit that
 * cannot read the export by itself says so where the reader looks, and reads it at one tap without the panel. On
 * Android that is each new visit, the home screen's included: `export-file.ts` says why. Not now hides it for the rest
 * of the visit, and Refresh in the panel still does the same.
 *
 * It stays while the read its press started is under way, and says why where that read failed. A read the page starts
 * by itself, as it comes back into view, shows in the panel alone.
 *
 * How long ago they were read is left out of what is announced to a screen reader, as it is in the panel.
 */
export function ReadBar() {
  const { phone, lent } = useStore(phoneStore);
  const { rows: owned, readAt, status, restoring, folder } = useInventory();

  /** What came of the last press here: a read under way, one that failed, or nothing to show. */
  const [press, setPress] = useState<'none' | 'reading' | 'failed'>('none');
  const [dismissed, setDismissed] = useState(false);

  useEachMinute();

  // A phone is read in the folder's place, so this has nothing to offer while one is held or in a battle.
  const shown =
    !dismissed &&
    phone === null &&
    lent === null &&
    folder !== null &&
    (folder.asks || press === 'reading' || (press === 'failed' && status.state === 'failed'));

  if (!shown) {
    return null;
  }

  async function read() {
    setPress('reading');
    await inventoryStore.refreshFile();
    keepFocus('.menu.phone .menu-toggle');
    setPress(inventoryStore.status.state === 'failed' ? 'failed' : 'none');
  }

  const age = status.state === 'idle' && owned !== null && readAt !== null ? ago(readAt) : null;

  return (
    <div class="read-bar">
      <p>
        {age !== null && `Your Pokémon were read ${age}.`}
        <span aria-live="polite" class={status.state === 'failed' ? 'menu-failed' : undefined}>
          {status.state === 'failed'
            ? status.reason
            : age !== null
              ? null
              : status.state === 'reading' || restoring
                ? 'Reading your Pokémon…'
                : 'Your Pokémon have not been read yet.'}
        </span>
      </p>
      <div class="read-bar-actions">
        <button type="button" {...greyed(status.state === 'reading', read)}>
          Read {PGSTATS}
        </button>
        <button
          type="button"
          onClick={() => {
            keepFocus('.menu.phone .menu-toggle');
            setDismissed(true);
          }}
        >
          Not now
        </button>
      </div>
    </div>
  );
}

/** The panel's list: what the phone said of itself, less what it said nothing of, and the serial it is found by. */
function rows({ maker, model, android, screen, battery }: About, serial: string) {
  return [
    ['Maker', maker],
    ['Model', model],
    ['Android', android],
    ['Screen', screen && `${screen[0]} × ${screen[1]}`],
    ['Battery', battery === undefined ? undefined : `${battery}%`],
    ['Serial', serial],
  ].filter((row): row is [string, string] => row[1] !== undefined);
}

/**
 * Whether a phone this site was allowed before is plugged in, which the browser says without asking, checked while the
 * panel is open. The chooser offers ADB phones alone, so every device the site was allowed is one. A phone plugged in
 * but never picked is not seen, and a browser that cannot connect a phone has none to see.
 *
 * Checked again as each connect attempt ends, as well as on plugging and unplugging: the browser fires no `connect` for
 * a phone the chooser allows while it is plugged in already, though Tango sends one of its own as it is picked, and it
 * is there to retry once an attempt on it fails.
 */
function usePluggedIn(open: boolean, connecting: boolean) {
  const [plugged, setPlugged] = useState(false);

  useEffect(() => {
    if (!open || unsupported !== null) {
      return;
    }

    const check = () =>
      void navigator.usb.getDevices().then(
        (devices) => setPlugged(devices.length > 0),
        () => setPlugged(false),
      );

    check();
    navigator.usb.addEventListener('connect', check);
    navigator.usb.addEventListener('disconnect', check);

    return () => {
      navigator.usb.removeEventListener('connect', check);
      navigator.usb.removeEventListener('disconnect', check);
    };
  }, [open, connecting]);

  return plugged;
}

export function Phone() {
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  const { phone, lent } = useStore(phoneStore);
  const demo = phone?.serial === DEMO_SERIAL;

  // The phone another tab holds, shown only while this one has none, held or lent.
  const { elsewhere: there } = usePhoneTurn();
  const elsewhere = phone === null && lent === null ? there : null;

  // The replace prompt lives in the root rather than inside `{open && …}`'s `Yours`: a read that fires while the panel
  // is closed — an autohold on load, a plug-in, or a battle handing the phone back — still shows and still decides,
  // and the dialog stays mounted so Escape's native `close` always reaches `answerReplace`.
  const inventory = useInventory();
  const { pendingReplace } = inventory;
  const replaceRef = useRef<HTMLDialogElement>(null);

  // The <dialog> follows `pendingReplace`: opened as modal while a prompt is open, closed once the store has an
  // answer. Escape and a backdrop click close it, and `close` with no answer resolved means decline.
  //
  // Replace is answered by another prompt where another tab has kept somebody else's Pokémon meanwhile. The focus then
  // goes back to Keep, as in a dialog just opened, so a screen reader says the new name and a second press of Enter
  // replaces nothing.
  useEffect(() => {
    const dialog = replaceRef.current;

    if (dialog === null) {
      return;
    }

    if (pendingReplace !== null && !dialog.open) {
      dialog.showModal();
    } else if (pendingReplace === null && dialog.open) {
      dialog.close();
    } else if (pendingReplace !== null) {
      dialog.querySelector('button')?.focus();
    }
  }, [pendingReplace]);

  const forgetRef = useRef<HTMLDialogElement>(null);

  // Not over the demo phone's Pokémon, since the export Forget would delete is the reader's own.
  const canForget = !inventory.madeUp && (hasPokemon(inventory) || inventory.folder !== null);

  // Forget can go from the panel while its question is open, as when another tab forgets, and takes the question along.
  useLayoutEffect(() => {
    if (!canForget) {
      forgetRef.current?.close();
    }
  }, [canForget]);

  const [open, setOpen] = useState(pressed !== null);

  /** What the last press has to say, or null with nothing to add. */
  const [status, setStatus] = useState<Status | null>(pressed === 'connect' ? ONCE_MORE : null);

  const [connecting, setConnecting] = useState(false);
  const plugged = usePluggedIn(open, connecting);

  /** Whether auto-hold is on, which Connect automatically shows and `autoHold.enabled` acts on. */
  const [autoOn, setAutoOn] = useState(autoHold.enabled);

  /**
   * What a phone said of itself, or why it could not, kept with the phone it was asked of, so the panel never lists one
   * phone's details under the next one's name.
   */
  const [about, setAbout] = useState<{ phone: Held; about?: About; failed?: string } | null>(null);
  const known = about?.phone === phone ? about : null;

  /**
   * The control outside the bar the panel was last opened from, the page itself where a reload had it open again, which
   * can leave the bar out of view, or null where its own button opened it.
   */
  const [opener, setOpener] = useState<HTMLElement | null>(() => (pressed === null ? null : document.body));

  /** Closes the panel and what the last press said with it, the connection going on without them. */
  function close() {
    setOpen(false);
    setStatus(null);

    const focused = document.activeElement;

    // The focus goes back to where it came from, unless it has moved on, which is one way the panel closes. It is on
    // the body where the button last pressed in the panel, with a mouse or a finger, has gone, as Try the demo phone
    // goes once it has worked.
    if (focused === document.body || root.current?.contains(focused)) {
      opener?.focus();
    }
  }

  // The chooser is the browser's own and modal, so nothing outside it reaches the page to close the panel while it is
  // up.
  useDismiss(open, close, root);

  // The focus moved to the button rather than left where the press was, which would close the panel on the reader's
  // next Tab. Without a scroll to it, since the panel opens where the reader is.
  useEffect(() => {
    show = (from) => {
      setOpener(from);
      setOpen(true);
      toggle.current?.focus({ preventScroll: true });
    };

    return () => {
      show = () => {};
    };
  }, []);

  // The panel is where an export carried over a reload was opened, and where what comes of it is said. It is held to
  // the window, since the reload leaves the reader where they were on the page, which can be far below the bar.
  useEffect(() => {
    if (inventory.resumed) {
      setOpener(document.body);
      setOpen(true);
    }
  }, [inventory.resumed]);

  // The demo phone needs no chooser, so the press that a reload cut short goes on by itself.
  useEffect(() => {
    if (pressed === 'demo') {
      void holdDemo();
    }
  }, []);

  // A phone can be held by itself or by another tab before Connect is pressed again, which takes Connect away.
  useEffect(() => {
    if (phone !== null || elsewhere !== null) {
      setStatus((was) => (was?.unheld ? null : was));
    }
  }, [phone, elsewhere]);

  // Asked at every opening rather than kept, the charge being a part that moves, and again for a phone connected or
  // taken back from a battle while the panel is open.
  useEffect(() => {
    if (open && phone) {
      void ask(phone);
    }
  }, [open, phone]);

  // Look at the kept folder's export as the page loads and each time the page comes back into view, which on a phone is
  // each time the reader switches back to the browser, as from PGSharp after exporting again.
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'visible') {
        void inventoryStore.checkFile();
      }
    };

    check();
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);

  // A kept export that a lost connection left unread comes back with the connection, on whichever page is open.
  useEffect(() => {
    const retry = () => void inventoryStore.retry();

    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, []);

  useEffect(() => onBroughtBack(() => void inventoryStore.broughtBack()), []);

  // Try at the panel's mount, and again each time a phone is plugged in: a press on Connect need not be the first
  // time, for a phone this site was allowed before. No `disconnect` listener, the browser's event being about the USB
  // connection rather than this site's hold on it, so nothing here clobbers a battle's lend. Where another tab has the
  // phone turn, each try does nothing, and the turn runs the auto-hold again once it comes here.
  useEffect(() => {
    if (unsupported !== null) {
      return;
    }

    phoneTurn.start(autoHold);
    void autoHold.run();

    // Only the browser's own event, which is trusted, means a phone plugged in. Tango's `requestDevice` sends another
    // for the phone picked in the chooser, which is Connect's to open and, where that fails, not to be tried again.
    const check = ({ isTrusted }: Event) => {
      if (isTrusted) {
        void autoHold.run();
      }
    };

    navigator.usb.addEventListener('connect', check);
    return () => navigator.usb.removeEventListener('connect', check);
  }, []);

  // Follow Connect automatically as another tab turns it on or off, so a tab left open does not take a phone the reader
  // turned it off for elsewhere.
  useEffect(
    () =>
      onSavedElsewhere([AUTO_HOLD_KEY], () => {
        autoHold.enabled = loadAutoHold();
        setAutoOn(autoHold.enabled);
      }),
    [],
  );

  // Connect, Disconnect, Forget and the rest go once they have worked, which can be a while after the press, or as a
  // phone is plugged in or pulled out. Each store says it has changed before the panel is redrawn without them. Only
  // where the focus is in the panel, since `tell` can open it while the focus is elsewhere on the page.
  useEffect(() => {
    const keep = () => {
      if (root.current?.contains(document.activeElement)) {
        keepFocus('.menu.phone .menu-actions', 'button');
      }
    };

    const stops = [phoneStore, phoneTurn, inventoryStore].map((store) => store.subscribe(keep));

    return () => stops.forEach((stop) => stop());
  }, []);

  /**
   * Says in the panel that something failed, opening it again where it was closed meanwhile: the page is live again
   * once the chooser has gone, while the phone waits for USB debugging to be allowed, and why it did not connect is
   * worth reading. `rest` is for one that is about no phone being held, as `Status` has it.
   */
  function tell(message: string, rest: Pick<Status, 'unheld'> = {}) {
    setStatus({ message, failed: true, ...rest });
    setOpen(true);
  }

  /**
   * Offer the browser's chooser and hold whatever is picked. `webusb.ts` is fetched only now: it brings Tango, which
   * would otherwise load on every tab for a control most visits never press. Never pressed in a browser with no
   * WebUSB, which is offered no Connect button.
   */
  async function connectPhone() {
    // The press itself is the change of mind, the chooser's outcome aside: after it, auto-hold is back on.
    autoHold.released = false;
    setConnecting(true);

    try {
      // The phone turn first, from whichever tab has it, which runs the auto-hold that the wait below is for.
      await phoneTurn.claim();

      // From here on the phone is Connect's to open, whatever else would set auto-hold off, as a phone plugged in or
      // another tab letting one go.
      autoHold.pause();

      // Wait for an auto-hold on its way rather than open the chooser into a device it has claimed: `connect` would
      // read the claim as nothing to pick and return null, so the press would look like it did nothing. Once the hold
      // settles the story is clear — a held phone means success and the status goes away, no phone means the attempt
      // ended without one and the chooser is the next thing to offer.
      if (autoHold.inFlight) {
        setStatus({ message: 'A phone was plugged in — allow USB debugging on it to finish connecting.' });
        await autoHold.inFlight.catch(() => undefined);

        if (phoneStore.phone !== null) {
          setStatus(null);
          return;
        }
      }

      setStatus({ message: 'Pick the phone in the browser’s chooser, then allow USB debugging on it…' });
      const { connect } = await panelChunk(() => import('./core/browser/webusb.js'), leave(PRESSED, 'connect'));

      // Only a press has the browser show its chooser, and Chrome counts one for about five seconds, which either wait
      // above can outlast.
      if (!navigator.userActivation.isActive) {
        tell('That took too long for the browser to show its chooser. Press Connect once more.', { unheld: true });
        return;
      }

      const picked = await connect();

      // The chooser dismissed, or a phone picked in it that this page still has claimed, as one disconnected a moment
      // ago may be, or as one a battle gave back while the chooser was open is, with nothing left to check.
      if (picked === null) {
        setStatus(phoneStore.phone === null ? NOT_LISTED : null);
        return;
      }

      // Read even where `inventoryStore` read this serial last, which its own following of the store skips so that a
      // battle's take-back is not read again: a phone connected here may have a newer export than it did. A new serial
      // is not read twice, `read` leaving a read of the same phone to the one under way.
      await phoneStore.hold(picked);
      void inventoryStore.read(picked);
      setStatus(null);

      // A battle whose tab was closed mid-run left the phone kept awake, which is put back now that it is here again.
      await putBack(picked).catch((e: unknown) =>
        tell(`Could not restore the stay-awake setting a battle changed: ${said(e)}`),
      );
    } catch (e) {
      tell(failure('Could not connect', e), { unheld: true });
    } finally {
      autoHold.resume();
      setConnecting(false);
    }
  }

  /**
   * Turn auto-hold on or off, in this tab at once and in the rest through storage, which keeps it for the next visit
   * too. Turned on, it tries at once, so a phone plugged in already need not be plugged in again, taking the phone turn
   * from a tab with no phone; turned off, it leaves a phone already held alone, Disconnect being how that goes. Storage
   * that will not take it still turns it in this tab, and says the choice will not last.
   */
  function turnAutoHold(on: boolean) {
    autoHold.enabled = on;
    setAutoOn(on);
    setStatus(
      storeAutoHold(on)
        ? null
        : { message: 'This browser could not save that, so it lasts until you close the page.', failed: true },
    );

    if (on) {
      void phoneTurn.hold(autoHold);
    }
  }

  /**
   * Move the phone another tab holds to this one: the turn taken from that tab, it lets the phone go, and the auto-hold
   * the turn starts here takes it without the chooser, even with Connect automatically off, the press saying to.
   */
  async function useHere() {
    autoHold.released = false;
    autoHold.asked = true;
    setConnecting(true);
    setStatus({ message: 'Moving the phone to this tab…' });

    try {
      // Run here too, the claim running it only where the turn was another tab's.
      await phoneTurn.claim();
      void autoHold.run();

      if (await heldWithin(MOVE_MS)) {
        setStatus(null);
      } else {
        tell('Could not move the phone to this tab. Press Connect to pick it.', { unheld: true });
      }
    } catch (e) {
      tell(`Could not move the phone to this tab: ${said(e)}`);
    } finally {
      autoHold.asked = false;
      setConnecting(false);
    }
  }

  /**
   * Hold the demo phone. Never in place of a real one, which may be partway through something: its button is offered
   * only while none is held or lent to a battle.
   */
  async function holdDemo() {
    setStatus(null);

    try {
      const { demoPhone } = await panelChunk(() => import('./demo-phone.js'), leave(PRESSED, 'demo'));

      // Asked again once the module is in, which a first use waits on: a phone picked in the chooser meanwhile is real,
      // and `hold` would close it, or have 📱 forget that it is in a battle.
      if (phoneStore.phone === null && phoneStore.lent === null) {
        await phoneStore.hold(demoPhone());
      }
    } catch (e) {
      tell(failure('Could not start the demo', e), { unheld: true });
    }
  }

  /**
   * Ask `held` what it is, through a `Device` fetched only now, as `webusb.ts` is: it brings the PNG decoder with it.
   * The answer is kept only while that phone is still the one asked about, so a slow one cannot land on the next.
   */
  async function ask(held: Held) {
    setAbout({ phone: held });

    const answer = (got: { about: About } | { failed: string }) =>
      setAbout((was) => (was?.phone === held ? { phone: held, ...got } : was));

    try {
      const { Device } = await panelChunk(() => import('./core/adb.mts'));

      answer({ about: await new Device(held.transport).about() });
    } catch (e) {
      answer({ failed: failure('Could not read the phone’s details', e) });
    }
  }

  /**
   * Let the phone go: out of the store at once, so no tab starts on it meanwhile, then closed, which frees it for an
   * `adb` server on this computer. A phone that throws as it closes was unplugged already, and is gone either way.
   */
  function disconnect() {
    // Keeps auto-hold from taking the phone straight back, as it never would the demo phone, which claims no device.
    // Set before `release`, so the plug event a close may fire does not race with the flag.
    if (!demo) {
      autoHold.released = true;
    }

    setStatus(null);
    void phoneStore
      .release()
      ?.close()
      .catch(() => undefined);

    // A real phone plugged in while the demo phone was held was passed over then, and sends no second event. Letting a
    // real one go sets `released`, which has this do nothing.
    void autoHold.run();
  }

  /** Whether this is a phone or a tablet, where the panel is for the reader's Pokémon and the demo phone alone. */
  const mobile = currentPlatform() !== 'other';

  const label =
    phone !== null
      ? demo
        ? 'Using the demo phone'
        : `Connected to ${phone.name}`
      : lent !== null
        ? `${lent.name} is in a battle`
        : elsewhere !== null
          ? whereabouts(elsewhere)
          : mobile
            ? 'Your Pokémon'
            : 'No phone connected';

  const heading = (phone ?? lent ?? elsewhere)?.name ?? (mobile ? null : 'No phone connected');
  const yours = <Yours held={phone} lent={lent} onForget={canForget ? () => forgetRef.current?.showModal() : null} />;

  return (
    <div class="menu phone" ref={root}>
      <button
        ref={toggle}
        type="button"
        class="menu-toggle"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => {
          setOpener(null);

          if (open) {
            close();
          } else {
            setOpen(true);
          }
        }}
      >
        <span aria-hidden="true">📱</span>
        {/*
         * A dot rather than a count, there being one phone at most: green with a tick while one is held or lent, red
         * while none is, and a green outline while another tab holds one. No red one where this browser cannot connect
         * a phone, since nothing there is waiting for the reader.
         */}
        {(unsupported === null || (phone ?? lent)) && (
          <span
            class={(phone ?? lent) ? 'phone-dot phone-held' : elsewhere ? 'phone-dot phone-elsewhere' : 'phone-dot'}
            aria-hidden="true"
          />
        )}
      </button>

      {open && <div {...behindPanel(close)} />}
      {open && (
        <div class={opener === null ? 'menu-panel' : 'menu-panel floating'}>
          {heading !== null && (
            <div class="menu-head">
              <span>{heading}</span>
            </div>
          )}

          {mobile && yours}
          <section class="menu-section">
            {elsewhere ? (
              <p class="menu-note">
                {elsewhere.lent
                  ? 'In a battle in another tab.'
                  : elsewhere.busy
                    ? 'Another tab is sending filters to it.'
                    : 'Connected in another tab.'}
              </p>
            ) : lent ? (
              <p class="menu-note">In a battle.</p>
            ) : phone === null ? (
              !mobile && (
                <p class="menu-note">
                  {unsupported ?? (
                    <>
                      Plug in an Android phone with <UsbDebugging /> on, then connect it.
                    </>
                  )}
                </p>
              )
            ) : known?.about ? (
              <dl class="phone-about">
                {rows(known.about, phone.serial).map(([term, value]) => (
                  <Fragment key={term}>
                    <dt>{term}</dt>
                    <dd>{value}</dd>
                  </Fragment>
                ))}
              </dl>
            ) : (
              <p class={known?.failed === undefined ? 'menu-note' : 'menu-note menu-failed'}>
                {known?.failed ?? 'Asking the phone for its details…'}
              </p>
            )}

            <div class="menu-actions">
              {phone ? (
                <button type="button" onClick={disconnect}>
                  Disconnect
                </button>
              ) : elsewhere ? (
                <>
                  {/* A battle there keeps its phone until it stops, and a send would be cut off. */}
                  {!elsewhere.lent && !elsewhere.busy && (
                    <button type="button" {...greyed(connecting, useHere)}>
                      Use here
                    </button>
                  )}
                </>
              ) : (
                <>
                  {/* Left out where it could only fail, the note above saying why, or on a phone or a tablet. */}
                  {unsupported === null && (
                    <button type="button" {...greyed(connecting, connectPhone)}>
                      Connect
                    </button>
                  )}
                  {!plugged && lent === null && (
                    <button type="button" {...greyed(connecting, holdDemo)}>
                      Try the demo phone
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Left out with Connect, there being nothing to take where the browser cannot reach a phone. */}
            {unsupported === null && (
              <label class="menu-check" title="Connect a phone you have connected before as soon as it is plugged in">
                <input
                  type="checkbox"
                  checked={autoOn}
                  onChange={(event) => turnAutoHold(event.currentTarget.checked)}
                />
                Connect automatically
              </label>
            )}

            {/*
             * Added with its message rather than waiting empty: an alert is announced as it arrives, and `tell` can
             * open the panel with its message already in it, where an empty region would have had no time to wait.
             */}
            {status && (
              <p class={status.failed ? 'menu-status menu-failed' : 'menu-status'} role="alert">
                {ticked(status.message)}
              </p>
            )}
          </section>

          {!mobile && yours}
        </div>
      )}

      {/*
       * The replace prompt. A modal <dialog> brings Escape and a focus trap, as the search page's naming dialog does,
       * and a click on its backdrop counts as a decline. Placed in the root rather than in `Yours` so it stays mounted
       * while the panel is closed, which keeps its native `close` event — the one that answers decline — firing however
       * Escape or an outside click gets to it.
       */}
      <dialog
        ref={replaceRef}
        class="modal replace"
        aria-labelledby="replaceLabel"
        onClose={() => {
          // The store ignores a stray call; this covers Escape and the backdrop click, both of which close the dialog
          // without clicking a button.
          inventoryStore.answerReplace(false);
        }}
        {...closeOnBackdrop}
      >
        <form method="dialog">
          <h2 id="replaceLabel">
            Replace {pendingReplace?.previous.name}’s Pokémon with {pendingReplace?.next.name}’s?
          </h2>
          <p>
            The Pokémon just read are <strong>{pendingReplace?.next.name}</strong>’s, not{' '}
            <strong>{pendingReplace?.previous.name}</strong>’s. The Pokédex keeps its marks and adds{' '}
            {pendingReplace?.next.name}’s.
          </p>
          <div class="replace-buttons">
            <button type="button" class="replace-cancel" onClick={() => inventoryStore.answerReplace(false)}>
              Keep {pendingReplace?.previous.name}’s
            </button>
            <button type="button" class="replace-accept" onClick={() => inventoryStore.answerReplace(true)}>
              Replace with {pendingReplace?.next.name}’s
            </button>
          </div>
        </form>
      </dialog>

      {/* In the root too, since going to another page closes the panel and leaves the question up. */}
      <ForgetDialog dialogRef={forgetRef} tell={tell} />
    </div>
  );
}
