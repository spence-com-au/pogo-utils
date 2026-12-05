/**
 * The phone control in the top bar, between the notifications and the settings, on every tab: a phone with a dot, red
 * while no Android phone is held over WebUSB and green while one is, so the bar says which from any tab. A press opens
 * a panel. With a phone held, it says which phone it is, with a button to let it go; with none, its button offers the
 * browser's chooser to connect one, so the press itself touches nothing. With none held or plugged in, a second button
 * holds the demo phone, which reads recorded screens in place of a phone, the browser's chooser listing USB devices
 * alone.
 *
 * A phone this site was allowed before, plugged in on its own, is held without the chooser or the panel — at the
 * document's load and as a phone is plugged in later. Pressing Disconnect blocks that for the rest of the tab, so a
 * phone let go of once is not taken back without another press; the Connect button lifts the block again, and a reload
 * clears it.
 *
 * Below the phone, the panel says what `inventoryStore` read of the reader's Pokémon, which it reads off each phone as
 * it is held, and offers to read it again or open a copy of the export instead.
 */

import { Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

import { putBack } from './battle/awake.js';
import { loadChunk } from './chunks.js';
import type { About } from './core/adb.mts';
import type { Phone as Held } from './core/browser/webusb.js';
import { said } from './errors.js';
import { relative } from './event-schedule.js';
import { inventoryStore, useInventory } from './inventory-store.js';
import { JsonFileButton } from './json-file-button.js';
import { DEMO_SERIAL, phoneStore, usePhone } from './phone-store.js';
import { useDismiss } from './popover.js';
import { ticked } from './ticked.js';
import { PGSTATS } from './tools/inventory/pgstats.mts';

/** Opens the panel from elsewhere on the page, with the focus on its button; nothing until the panel is drawn. */
let show = () => {};

/** Opens the phone panel, where the reader's Pokémon are read, from a control outside the bar. */
export function openPhonePanel() {
  show();
}

/**
 * Whether the reader has pressed Disconnect in this tab, which blocks auto-hold for the rest of its life: after it has
 * been said, taking the same phone back would mean nothing. A page reload clears it, which is the one way out short of a
 * press on Connect, which clears it too — a chooser is a change of mind, and dismissing it changes none of this.
 */
let released = false;

/**
 * The auto-hold on its way, or null while none is: a second call awaits this one and returns at once rather than
 * starting a second `reconnect` on the same `USBDevice`. `reconnect` has no claimed-interface check — its comment in
 * `src/core/browser/webusb.ts` notes that the browser hands back the same device, and that closing either wrapper
 * closes the device under both — so both opens would succeed and the second one's close would drop the first one's
 * hold. Exposed as a promise, not a bool, so `connectPhone` can wait for a press that lands during one.
 */
let inFlight: Promise<void> | null = null;

/**
 * Whether a trigger (mount or a `connect` event) arrived while a call was in flight: the finally runs `autoHold` once
 * more so a phone plugged in while an earlier attempt was still authenticating is not left unheld until the next plug
 * event.
 */
let pending = false;

/**
 * Hold a phone this site was allowed before and is plugged in now, without the chooser — the same path a battle takes
 * the phone back by — so a reader who has already allowed one need not press Connect each time. Runs at the panel's
 * mount, and again as a phone is plugged in. Silent on failure: the dot stays red and the panel's Connect button still
 * says what went wrong on a press.
 *
 * Only where exactly one allowed phone is plugged in. Two is ambiguous — the chooser is the one way to say which — and
 * none has nothing to try. Bails too while a phone is already held or the reader has let one go in this tab: taking
 * one back after a disconnect would mean nothing, and taking one in place of what is held even less. The checks run
 * again after each await, so a battle's lend, or a disconnect part-way through, is not clobbered; `inFlight` serialises
 * overlapping calls to one at a time, so a replug does not open the same device twice; and a trigger dropped while
 * `inFlight` is set stays in `pending` so the finally retries once the first attempt lets go.
 */
async function autoHold(): Promise<void> {
  // A trigger landed while a call is in flight; defer it to the retry in `finally` and let the caller await the one
  // on its way rather than start nothing.
  if (inFlight) {
    pending = true;
    return inFlight;
  }

  if (released || phoneStore.phone !== null || !('usb' in navigator)) {
    return;
  }

  inFlight = doHold();

  try {
    await inFlight;
  } finally {
    inFlight = null;

    // A trigger arrived while this call held the lock: retry now, so a phone plugged in during the wait is not left
    // unheld until the next plug event. The retry sees the fresh state — `released`, the store, `getDevices` — and
    // bails if there is nothing to do, so a spurious trigger costs only one call.
    if (pending) {
      pending = false;
      void autoHold();
    }
  }
}

/** The body of one auto-hold attempt: split out so `autoHold` can hand its promise to `connectPhone` through `inFlight`. */
async function doHold(): Promise<void> {
  let devices;

  try {
    devices = await navigator.usb.getDevices();
  } catch {
    return;
  }

  const [only] = devices;

  if (!only || devices.length !== 1 || released || phoneStore.phone !== null) {
    return;
  }

  // `USBDevice.serialNumber` is `undefined` where the device never gave one; a phone that got this far has one.
  const serial = only.serialNumber;

  if (!serial) {
    return;
  }

  try {
    const { reconnect } = await loadChunk(() => import('./core/browser/webusb.js'));
    const picked = await reconnect(serial);

    // A battle may have lent the phone, or the reader disconnected, during the authenticate wait: let `picked` go.
    if (released || phoneStore.phone !== null) {
      await picked.close().catch(() => undefined);
      return;
    }

    await phoneStore.hold(picked);
    void inventoryStore.read(picked);

    // Restore the stay-awake setting a battle that closed mid-run left changed, as `connectPhone` does on a press; a
    // failure is swallowed like the rest, the dot being all this path says.
    await putBack(picked).catch(() => undefined);
  } catch {
    // Silent.
  }
}

/** How long ago `at` was, "just now" inside a minute, where Intl would say "now" and read as the read still going. */
const ago = (at: number) => (Date.now() - at < 60_000 ? 'just now' : relative(new Date(at), new Date()));

/**
 * What was read of the reader's Pokémon and how long ago, with buttons to read the held phone again, open the export
 * and forget what was read.
 */
function Yours({ held }: { held: Held | null }) {
  const { rows: owned, trainer, readAt, status, pendingReplace } = useInventory();
  const reading = status.state === 'reading';
  const replaceRef = useRef<HTMLDialogElement>(null);

  // The trainer name leads the line so it reads as whose Pokémon these are; where the export carries no name — an older
  // one, or the demo phone's — the count stands on its own as it always has.
  const landed =
    owned !== null && readAt !== null
      ? trainer !== null
        ? `${trainer.name} — ${owned.length.toLocaleString()} Pokémon, read ${ago(readAt)}.`
        : `${owned.length.toLocaleString()} Pokémon, read ${ago(readAt)}.`
      : null;

  // The <dialog> follows `pendingReplace`: opened as modal while a prompt is open, closed once the store has an
  // answer. Escape and a backdrop click close it, and `close` with no answer resolved means decline.
  useEffect(() => {
    const dialog = replaceRef.current;

    if (dialog === null) {
      return;
    }

    if (pendingReplace !== null && !dialog.open) {
      dialog.showModal();
    } else if (pendingReplace === null && dialog.open) {
      dialog.close();
    }
  }, [pendingReplace]);

  return (
    <section class="menu-section" aria-labelledby="phone-yours">
      <h2 id="phone-yours">Your Pokémon</h2>
      <p class="menu-note" aria-live="polite">
        {reading ? (
          'Reading your Pokémon…'
        ) : status.state === 'failed' ? (
          status.reason
        ) : landed !== null ? (
          <>
            {landed}
            {!held && ' Connect a phone to read them again.'}
          </>
        ) : (
          <>
            Connect a phone or open PGSharp’s <code>{PGSTATS}</code>.
          </>
        )}
      </p>
      <div class="menu-actions">
        {held && (
          <button type="button" disabled={reading} onClick={() => void inventoryStore.read(held)}>
            Refresh
          </button>
        )}
        <JsonFileButton disabled={reading} onFile={(file) => void inventoryStore.open(file)}>
          Open {PGSTATS}
        </JsonFileButton>
        {/* On a failure too: a kept export that no longer parses fails as the page loads, with no rows to show. */}
        {(owned !== null || status.state === 'failed') && (
          <button type="button" onClick={() => void inventoryStore.clear()}>
            Forget
          </button>
        )}
      </div>

      {/*
       * The replace prompt. A modal <dialog> brings Escape and a focus trap, as the search page's naming dialog does,
       * and a click on its backdrop (lands on the dialog itself, outside its form) counts as a decline.
       */}
      <dialog
        ref={replaceRef}
        class="replace"
        aria-labelledby="replaceLabel"
        onClose={() => {
          // The store ignores a stray call; this covers Escape and the backdrop click, both of which close the dialog
          // without clicking a button.
          inventoryStore.answerReplace(false);
        }}
        onKeyDown={(event) => {
          // Stop Escape from reaching `useDismiss` on the document, which would close the whole panel and unmount this
          // dialog before the native cancel/close event could fire — the decline would be lost and `pendingReplace`
          // left set. The <dialog>'s own Escape handling still runs and closes it, firing `onClose` above.
          if (event.key === 'Escape') {
            event.stopPropagation();
          }
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            replaceRef.current?.close();
          }
        }}
      >
        <form method="dialog">
          <h2 id="replaceLabel">Replace the saved Pokémon?</h2>
          <p>
            The export is for <strong>{pendingReplace?.next.name}</strong>, not{' '}
            <strong>{pendingReplace?.previous.name}</strong>. The saved Pokémon are replaced if you go on.
          </p>
          <div class="replace-buttons">
            <button type="button" class="replace-cancel" onClick={() => inventoryStore.answerReplace(false)}>
              Keep {pendingReplace?.previous.name}
            </button>
            <button type="button" class="replace-accept" onClick={() => inventoryStore.answerReplace(true)}>
              Replace with {pendingReplace?.next.name}
            </button>
          </div>
        </form>
      </dialog>
    </section>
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
 * but never picked is not seen, and a browser with no WebUSB has none to see.
 *
 * Checked again as each connect attempt ends, as well as on plugging and unplugging: a phone the chooser allows while
 * it is plugged in already fires no `connect`, and is there to retry once an attempt on it fails.
 */
function usePluggedIn(open: boolean, connecting: boolean) {
  const [plugged, setPlugged] = useState(false);

  useEffect(() => {
    if (!open || !('usb' in navigator)) {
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

  const phone = usePhone();
  const demo = phone?.serial === DEMO_SERIAL;

  // The replace prompt lives inside the panel's `Yours`, so a read that fires while the panel is closed — an autohold
  // on load, a plug-in, or a battle handing the phone back — must open the panel for the dialog to mount.
  const { pendingReplace } = useInventory();

  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (pendingReplace !== null) {
      setOpen(true);
    }
  }, [pendingReplace]);

  /** What the last press of Connect has to say, or null with nothing to add. */
  const [status, setStatus] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const plugged = usePluggedIn(open, connecting);

  /**
   * What a phone said of itself, or why it could not, kept with the phone it was asked of, so the panel never lists one
   * phone's details under the next one's name.
   */
  const [about, setAbout] = useState<{ phone: Held; about?: About; failed?: string } | null>(null);
  const known = about?.phone === phone ? about : null;

  /** Closes the panel and what the last press said with it, the connection going on without them. */
  function close() {
    setOpen(false);
    setStatus(null);
  }

  // The chooser is the browser's own and modal, so nothing outside it reaches the page to close the panel while it is
  // up.
  useDismiss(open, close, root);

  // The focus moved to the button rather than left where the press was, which would close the panel on the reader's
  // next Tab.
  useEffect(() => {
    show = () => {
      setOpen(true);
      toggle.current?.focus();
    };

    return () => {
      show = () => {};
    };
  }, []);

  // Asked at every opening rather than kept, the charge being a part that moves, and again for a phone connected or
  // taken back from a battle while the panel is open.
  useEffect(() => {
    if (open && phone) {
      void ask(phone);
    }
  }, [open, phone]);

  // Try at the panel's mount, and again each time a phone is plugged in: a press on Connect need not be the first
  // time, for a phone this site was allowed before. No `disconnect` listener, the browser's event being about the USB
  // connection rather than this site's hold on it, so nothing here clobbers a battle's lend.
  useEffect(() => {
    void autoHold();

    if (!('usb' in navigator)) {
      return;
    }

    const check = () => void autoHold();
    navigator.usb.addEventListener('connect', check);
    return () => navigator.usb.removeEventListener('connect', check);
  }, []);

  /**
   * Says `message` in the panel, opening it again where it was closed meanwhile: the page is live again once the
   * chooser has gone, while the phone waits for USB debugging to be allowed, and why it did not connect is worth
   * reading.
   */
  function tell(message: string) {
    setStatus(message);
    setOpen(true);
  }

  /**
   * Offer the browser's chooser and hold whatever is picked. `webusb.ts` is fetched only now: it brings Tango, which
   * would otherwise load on every tab for a control most visits never press. A browser with no WebUSB finds out here
   * too, `connect` refusing with the reason.
   */
  async function connectPhone() {
    // The press itself is the change of mind, the chooser's outcome aside: after it, auto-hold is back on.
    released = false;
    setConnecting(true);

    try {
      // Wait for an auto-hold on its way rather than open the chooser into a device it has claimed: `connect` would
      // read the claim as nothing to pick and return null, so the press would look like it did nothing. Once the hold
      // settles the story is clear — a held phone means success and the status goes away, no phone means the attempt
      // ended without one and the chooser is the next thing to offer.
      if (inFlight) {
        setStatus('A phone was plugged in — allow USB debugging on it to finish connecting.');
        await inFlight.catch(() => undefined);

        if (phoneStore.phone !== null) {
          setStatus(null);
          return;
        }
      }

      setStatus('Pick the phone in the browser’s chooser, then allow USB debugging on it…');
      const { connect } = await loadChunk(() => import('./core/browser/webusb.js'));
      const picked = await connect();

      // The chooser dismissed, or a phone picked in it that this page still has claimed, as one disconnected a moment
      // ago may be.
      if (picked === null) {
        setStatus(null);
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
      tell(`Could not connect: ${said(e)}`);
    } finally {
      setConnecting(false);
    }
  }

  /**
   * Hold the demo phone. Never in place of a real one, which may be partway through something: its button is offered
   * only while none is held, and `lend` sees to one lent to a battle, which nothing is held in place of, by taking it back
   * over the demo once the battle ends.
   */
  async function holdDemo() {
    setStatus(null);

    try {
      const { demoPhone } = await loadChunk(() => import('./demo-phone.js'));

      // Asked again once the module is in, which a first use waits on: a phone picked in the chooser meanwhile, or
      // taken back by a battle that ended, is real, and `hold` would close it.
      if (phoneStore.phone === null) {
        await phoneStore.hold(demoPhone());
      }
    } catch (e) {
      tell(`Could not start the demo: ${said(e)}`);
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
      const { Device } = await loadChunk(() => import('./core/adb.mts'));

      answer({ about: await new Device(held.transport).about() });
    } catch (e) {
      answer({ failed: said(e) });
    }
  }

  /**
   * Let the phone go: out of the store at once, so no tab starts on it meanwhile, then closed, which frees it for an
   * `adb` server on this computer. A phone that throws as it closes was unplugged already, and is gone either way.
   */
  function disconnect() {
    // Set before `release`, so the plug event a close may fire does not race with the flag.
    released = true;
    setStatus(null);
    void phoneStore
      .release()
      ?.close()
      .catch(() => undefined);
  }

  const label = phone === null ? 'No phone connected' : demo ? 'Using the demo phone' : `Connected to ${phone.name}`;

  return (
    <div class="menu phone" ref={root}>
      <button
        ref={toggle}
        type="button"
        class="menu-toggle"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span aria-hidden="true">📱</span>
        {/* A dot rather than a count, there being one phone at most: green while one is held, red while none is. */}
        <span class={phone ? 'phone-dot phone-held' : 'phone-dot'} aria-hidden="true" />
      </button>

      {open && (
        <div class="menu-panel">
          <div class="menu-head">
            <span>{phone ? phone.name : 'No phone connected'}</span>
          </div>

          <section class="menu-section">
            {phone === null ? (
              <p class="menu-note">Plug in an Android phone with USB debugging on, then connect it.</p>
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
              <p class="menu-note">
                {known?.failed === undefined
                  ? 'Asking the phone for its details…'
                  : `Could not read the phone’s details: ${known.failed}`}
              </p>
            )}

            <div class="menu-actions">
              {phone ? (
                <button type="button" onClick={disconnect}>
                  Disconnect
                </button>
              ) : (
                <>
                  <button type="button" disabled={connecting} onClick={() => void connectPhone()}>
                    Connect
                  </button>
                  {!plugged && (
                    <button type="button" disabled={connecting} onClick={() => void holdDemo()}>
                      Try the demo phone
                    </button>
                  )}
                </>
              )}
            </div>

            {/*
             * Added with its message rather than waiting empty: an alert is announced as it arrives, and `tell` can
             * open the panel with its message already in it, where an empty region would have had no time to wait.
             */}
            {status && (
              <p class="menu-status" role="alert">
                {ticked(status)}
              </p>
            )}
          </section>

          <Yours held={phone} />
        </div>
      )}
    </div>
  );
}
