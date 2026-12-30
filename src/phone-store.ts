/**
 * The phone this document holds over WebUSB, shared by every tab rather than owned by any one of them: the phone
 * button connects it, `inventory-store.ts` reads PGSharp's export off it, and the battle tool plays on it.
 *
 * Held until another phone replaces it, the phone button's panel disconnects it, or it is unplugged, so a tab switch
 * costs no reconnection. The phone stays claimed meanwhile, which is the trade: an `adb` server on this computer cannot
 * reach it until it is disconnected, unplugged or the site is closed. A battle's Worker borrows it for a run, through
 * `lend` in `battle/client.ts`, and none is held here meanwhile, unless the phone button connects another, which then
 * stays held in place of the lent one.
 *
 * Only the `Phone` type comes from `webusb.ts`, so a tab that merely asks whether a phone is held loads none of Tango.
 */

import type { Phone } from './core/browser/webusb.js';
import { phoneDebug } from './core/phone-log.mts';
import { Store, useStore } from './store.js';

export { DEMO_SERIAL } from './demo-serial.js';

/** A class rather than module state so a test can start from nothing; the document has the one instance below. */
export class PhoneStore extends Store {
  /** The phone held, or null before one is connected, once it is unplugged and while it is lent to a battle. */
  phone: Phone | null = null;

  /**
   * The phone lent to a battle's Worker, its connection here closed, while the run has it: so every one of the site's
   * browser tabs, this one included, says it is in a battle rather than let go. Null with none lent.
   */
  lent: Phone | null = null;

  /**
   * The serial of the phone held or lent where its export is left unread until the reader asks for it, or null. It goes
   * with the phone, so one let go of or unplugged is read as any other once it is held again.
   */
  unread: string | null = null;

  /**
   * How many pieces of work are driving the held phone over a while, as Send to phone's walk does, during which this
   * tab keeps the phone's turn out of view: handing it on would close the phone under the walk. A read that takes a
   * second is not counted.
   */
  busy = 0;

  /** `work` run with the phone counted busy, the count dropped and told however it ends. */
  async using<T>(work: () => Promise<T>): Promise<T> {
    this.busy++;
    phoneDebug('hold', { event: 'busy', busy: this.busy });
    this.emit();

    try {
      return await work();
    } finally {
      this.busy--;
      phoneDebug('hold', { event: 'busy', busy: this.busy });
      this.emit();
    }
  }

  /** Leaves the phone held or lent unread until the reader asks for it, or takes that back where `left` is false. */
  leaveUnread(left = true): void {
    const unread = left ? ((this.phone ?? this.lent)?.serial ?? null) : null;

    if (unread !== this.unread) {
      this.unread = unread;
      this.emit();
    }
  }

  /**
   * Holds `next` in place of whatever was held, letting that one go. It may be unplugged by now and throw for it, which
   * is no reason to lose the one just connected.
   *
   * Dropped again as its connection ends, however it ends — Tango resolves `disconnected` on a close and rejects it on
   * an unplug — but only while it is still the one held: a phone already replaced ending is no news about this one.
   */
  async hold(next: Phone) {
    const was = this.phone;

    const gone = () => {
      if (this.phone === next) {
        phoneDebug('hold', { phone: next.name, event: 'ended' });
        this.phone = null;
        this.unread = null;
        this.emit();
      }
    };

    phoneDebug('hold', { phone: next.name, event: 'held', ...(was && { replacing: was.name }) });
    this.phone = next;
    this.lent = null;
    this.emit();
    next.disconnected.then(gone, gone);

    await was?.close().catch(() => undefined);
  }

  /**
   * The phone held, taken out at once rather than once its connection has ended, for whoever is to close it and use it
   * elsewhere: until then it would still be handed to a tab, or lent twice.
   */
  release(): Phone | null {
    const was = this.phone;

    if (was) {
      phoneDebug('hold', { phone: was.name, event: 'released' });
      this.phone = null;
      this.unread = null;
      this.emit();
    }

    return was;
  }

  /**
   * `release()`, for a battle's Worker to open again: kept in `lent` until it is held again or `returned` says. Refused
   * while the phone is `busy`, since closing it here would close it under that work too.
   */
  lend(): Phone | null {
    if (this.busy > 0) {
      phoneDebug('hold', { event: 'lend refused', busy: this.busy });
      throw new Error('the phone is busy sending filters to the game; wait for that to finish');
    }

    const was = this.phone;

    if (was) {
      phoneDebug('hold', { phone: was.name, event: 'lent' });
      this.phone = null;
      this.lent = was;
      this.emit();
    }

    return was;
  }

  /** The run that borrowed the phone is over, whether or not the phone came back to be held. */
  returned(): void {
    if (this.lent !== null) {
      phoneDebug('hold', { phone: this.lent.name, event: 'returned' });
      this.lent = null;
      this.unread = null;
      this.emit();
    }
  }
}

/** The document's store, which outlives any one tab. */
export const phoneStore = new PhoneStore();

/** The phone held, with the calling component redrawn whenever that changes. */
export function usePhone(): Phone | null {
  return useStore(phoneStore).phone;
}
