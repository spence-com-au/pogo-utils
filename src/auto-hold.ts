/**
 * The phone button's auto-hold: taking a phone this site was allowed before without the chooser, and keeping the
 * attempts from tripping over each other. Apart from `phone.tsx` so a test can drive it with a fake `usb` and `take`.
 */

import type { Phone } from './core/browser/webusb.js';
import { phoneDebug, phoneWarn } from './core/phone-log.mts';
import { said } from './errors.js';
import { DEMO_SERIAL, type PhoneStore } from './phone-store.js';
import { loadChoice, storeChoice } from './stored-choice.js';

/**
 * Whether the reader leaves auto-hold on, kept for the next visit as `true` or `false` by the panel's Connect
 * automatically. Absent until they first change it, which reads as on.
 */
export const AUTO_HOLD_KEY = 'phone:auto-hold';

/** Whether auto-hold is on, as kept for the next visit: on unless the reader turned it off. */
export const loadAutoHold = (): boolean =>
  loadChoice(AUTO_HOLD_KEY, (value): value is boolean => typeof value === 'boolean') ?? true;

/** Keeps whether auto-hold is on for the next visit, answering whether it was written. */
export const storeAutoHold = (on: boolean): boolean => storeChoice(AUTO_HOLD_KEY, on);

export interface AutoHoldOptions {
  /** `navigator.usb`, or undefined where the browser has no WebUSB. */
  usb: Pick<USB, 'getDevices'> | undefined;

  /** The store a phone is held in. */
  store: PhoneStore;

  /** Opens the allowed phone with this serial, as `reconnect` in `webusb.ts` does. */
  take: (serial: string) => Promise<Phone>;

  /** What follows a phone's being held: reading its export and restoring what a battle left changed. */
  held: (phone: Phone) => Promise<void>;

  /**
   * Whether this browser tab has the phone turn, which `phone-turn.ts` keeps: a tab waiting for it takes nothing, the
   * phone being the other tab's to hold. Always, where left out.
   */
  mine?: () => boolean;
}

export class AutoHold {
  /**
   * Whether the reader has pressed Disconnect, in this tab or another, which blocks auto-hold: after it has been said,
   * taking the same phone back would mean nothing. `phone-turn.ts` sets it with a press in another tab and clears it as
   * another tab holds a phone, so the block reaches every tab. Connect and Use here clear it too, and dismissing
   * Connect's chooser does not put it back: the press is the change of mind. A reload clears it only with no other tab
   * open, since one still blocked tells the reloaded tab.
   */
  released = false;

  /**
   * Whether the reader leaves auto-hold on, as Connect automatically in the panel says: unlike `released`, a choice
   * that outlives the tab, which the panel keeps in storage and sets here. Turning it off lets go of an attempt
   * part-way through, as a disconnect does, but not of a phone already held.
   */
  enabled = true;

  /**
   * Whether a press of Use here is waiting for the phone to come over from another tab, which it takes even with
   * auto-hold turned off: the press says to, as Connect does.
   */
  asked = false;

  /**
   * The auto-hold on its way, or null while none is: a second call awaits this one and returns at once rather than
   * starting a second `reconnect` on the same `USBDevice`. `reconnect` has no claimed-interface check — its comment in
   * `src/core/browser/webusb.ts` notes that the browser hands back the same device, and that closing either wrapper
   * closes the device under both — so both opens would succeed and the second one's close would drop the first one's
   * hold. Exposed as a promise, not a bool, so `connectPhone` can wait for a press that lands during one.
   */
  inFlight: Promise<void> | null = null;

  /**
   * Whether a trigger (mount or a `connect` event) arrived while a call was in flight or auto-hold was paused: `run`
   * is called once more as that ends, so a phone plugged in while an earlier attempt was still authenticating is not
   * left unheld until the next plug event.
   */
  #pending = false;

  /** Whether Connect is opening a phone, between `pause` and `resume`. */
  #paused = false;

  readonly #options: AutoHoldOptions;

  constructor(options: AutoHoldOptions) {
    this.#options = options;
  }

  /**
   * Hold a phone this site was allowed before and is plugged in now, without the chooser — the same path a battle
   * takes the phone back by — so a reader who has already allowed one need not press Connect each time. Runs at the
   * panel's mount, and again as a phone is plugged in. Silent on failure: the dot stays red and the panel's Connect
   * button still says what went wrong on a press.
   *
   * Only where exactly one allowed phone is plugged in. Two is ambiguous — the chooser is the one way to say which —
   * and none has nothing to try. Bails too while a phone is already held or a real one lent to a battle, the reader has
   * let one go or turned auto-hold off, or another browser tab has the phone turn: taking one back after a disconnect
   * would mean nothing, taking one in place of what is held even less, and the turn's tab holds it or will. A battle on
   * the demo phone holds no device, so a phone plugged in during one is held, and the run leaves it held as it ends.
   * The checks run again after each await, so a battle's lend, a disconnect or the turn passing to another tab
   * part-way through is not clobbered;
   * `inFlight` serialises overlapping calls to one at a time, so a replug does not open the same device twice; and a
   * trigger dropped while `inFlight` is set stays in `#pending` so the finally retries once the first attempt lets go.
   */
  async run(): Promise<void> {
    // A trigger landed while a call is in flight; defer it to the retry in `finally` and let the caller await the one
    // on its way rather than start nothing.
    if (this.inFlight) {
      this.#pending = true;
      return this.inFlight;
    }

    if (this.#paused) {
      this.#pending = true;
      phoneDebug('auto-hold', { event: 'put off', why: 'Connect is under way' });
      return;
    }

    const { usb } = this.#options;

    if (this.#stopped || !usb) {
      phoneDebug('auto-hold', { event: 'not tried', why: usb ? (this.#hindrance ?? '') : 'no WebUSB' });
      return;
    }

    this.inFlight = this.#hold(usb);

    try {
      await this.inFlight;
    } finally {
      this.inFlight = null;
      this.#retry();
    }
  }

  /**
   * Starts no attempt until `resume`, for Connect to open a phone meanwhile: both would open the one `USBDevice`, which
   * `inFlight` says the harm of. An attempt already on its way goes on, for Connect to wait for.
   */
  pause(): void {
    this.#paused = true;
  }

  /** Connect is done, however it ended: a trigger that arrived meanwhile is acted on now, if no phone is held. */
  resume(): void {
    this.#paused = false;
    this.#retry();
  }

  /**
   * Runs again where a trigger arrived that could not be acted on. The retry sees the fresh state — `released`, the
   * store, `getDevices` — and bails if there is nothing to do, so a spurious trigger costs only one call.
   */
  #retry(): void {
    if (this.#pending) {
      this.#pending = false;
      void this.run();
    }
  }

  /**
   * Whether there is nothing for an attempt to do, or no longer anything: a phone held or a real one lent to a battle,
   * a disconnect, auto-hold turned off with no press of Use here waiting, or the phone turn another tab's. Asked again
   * after each await, since any of them can land during one.
   */
  get #stopped(): boolean {
    return this.#hindrance !== null;
  }

  /** What leaves an attempt nothing to do, in the phone log's words, or null where nothing does. */
  get #hindrance(): string | null {
    const { store, mine = () => true } = this.#options;

    if (this.released) {
      return 'disconnected';
    } else if (!this.enabled && !this.asked) {
      return 'turned off';
    } else if (store.phone !== null) {
      return 'a phone is held';
    } else if (store.lent !== null && store.lent.serial !== DEMO_SERIAL) {
      return 'the phone is in a battle';
    } else if (!mine()) {
      return 'another tab has the turn';
    }

    return null;
  }

  /** The body of one attempt: split out so `run` can hand its promise to `connectPhone` through `inFlight`. */
  async #hold(usb: Pick<USB, 'getDevices'>): Promise<void> {
    const { store, take, held } = this.#options;
    let devices;

    try {
      devices = await usb.getDevices();
    } catch (error) {
      phoneWarn('auto-hold', { event: 'listing failed' }, error);
      return;
    }

    const [only] = devices;

    if (!only || devices.length !== 1 || this.#stopped) {
      phoneDebug('auto-hold', { event: 'nothing to hold', allowed: devices.length, why: this.#hindrance ?? '' });
      return;
    }

    // `USBDevice.serialNumber` is `undefined` where the device never gave one; a phone that got this far has one.
    const serial = only.serialNumber;

    if (!serial) {
      phoneDebug('auto-hold', { event: 'no serial' });
      return;
    }

    // Silent to the reader, but not to the phone log: what failed to open has been warned of there already, where it
    // failed, so it is told here only as the attempt's end.
    const gaveUp = (error: unknown) => phoneDebug('auto-hold', { event: 'gave up', why: said(error) });

    try {
      phoneDebug('auto-hold', { event: 'opening', phone: only.productName ?? '' });
      const picked = await take(serial);

      // A battle may have lent the phone, the reader disconnected or turned auto-hold off, or another tab taken the
      // turn, during the authenticate wait: let `picked` go.
      if (this.#stopped) {
        phoneDebug('auto-hold', { event: 'let go once opened', phone: picked.name, why: this.#hindrance ?? '' });
        await picked.close().catch(() => undefined);
        return;
      }

      await store.hold(picked);

      // A failure is swallowed like the rest, the dot being all this path says.
      await held(picked).catch(gaveUp);
    } catch (error) {
      gaveUp(error);
    }
  }
}
