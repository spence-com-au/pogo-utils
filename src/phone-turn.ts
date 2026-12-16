/**
 * Which of the site's browser tabs may hold the phone: the phone turn. WebUSB lets one context claim a phone at a time,
 * so two tabs cannot share one. Every tab that can reach a phone waits in line for the turn on a Web Lock, which the
 * browser keeps for the whole origin, and only the tab with the turn takes a phone by itself, through `AutoHold`. The
 * lock goes with its tab, so as that tab closes, reloads or crashes, the next one in line has the turn and takes the
 * phone without the chooser.
 *
 * A press of Connect or Use here in a tab that is waiting takes the turn at once by stealing the lock. The tab that had
 * it lets its phone go, gets back in line and says so, which sends the phone to the tab that took the turn.
 *
 * Each tab tells the others over a BroadcastChannel what it holds, so a tab without the turn can say which phone is
 * connected in another tab, or in a battle there. A Disconnect is told as well, and holds off auto-hold in every tab as
 * it does in its own until a phone is held again or Connect is pressed: a phone let go of for an `adb` server stays let
 * go of when the tab that let it go closes.
 *
 * A browser with no Web Locks has no line: every tab holds a phone as it can, and none hears of the others.
 */

import type { Phone } from './core/browser/webusb.js';
import { DEMO_SERIAL, phoneStore, type PhoneStore } from './phone-store.js';
import { KEY_PREFIX } from './storage-namespace.js';
import { Store, useStore } from './store.js';

/** The phone another tab holds, by its name, and whether it is lent to a battle there. */
export interface Elsewhere {
  name: string;
  lent: boolean;
}

/** What a tab tells the others: a question as it opens, or what it holds now. */
export type Notice =
  | { type: 'ask' }
  | {
      type: 'state';

      /** Whether the tab telling has the turn, without which what it holds is no news to the others. */
      turn: boolean;
      phone: Elsewhere | null;

      /** Whether the phone was let go of by a press of Disconnect, which holds off every tab's auto-hold. */
      pressed: boolean;
    };

/** What is used of a BroadcastChannel, so a test can pass its own. */
export interface Channel {
  postMessage(notice: Notice): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<Notice>) => void): void;
}

/** What the turn reads and drives of `AutoHold`. */
export interface Holder {
  released: boolean;
  run(): Promise<void>;
}

export interface PhoneTurnOptions {
  store: PhoneStore;

  /** `navigator.locks`, or undefined where the browser has none. */
  locks: Pick<LockManager, 'request'> | undefined;

  /** Opens the channel the site's tabs tell each other on, as `start` is called. */
  channel: () => Channel;

  /** The lock's and the channel's name, which a test makes its own. */
  name?: string;
}

/** The name the lock and the channel go by, in the site's namespace. */
const NAME = `${KEY_PREFIX}phone`;

/** Whether `phone` is a real one, which only the tab with the turn may hold: the demo phone claims no device. */
const real = (phone: Phone | null): phone is Phone => phone !== null && phone.serial !== DEMO_SERIAL;

/** A class rather than module state so a test can start several, one a tab; the document has the one instance below. */
export class PhoneTurn extends Store {
  /** Whether this tab has the turn, which a tab has from the start where the browser has no Web Locks. */
  mine: boolean;

  /** The phone the tab with the turn says it holds, where that is another tab, or null with none held or said. */
  elsewhere: Elsewhere | null = null;

  readonly #options: PhoneTurnOptions;

  /** What `start` was given, or null before it has been called. */
  #holder: Holder | null = null;
  #channel: Channel | null = null;

  /** Which request for the lock is the current one, so one called off or overtaken does nothing as it settles. */
  #current = 0;

  /** Calls off the request waiting in line, or null where none is. */
  #waiting: AbortController | null = null;

  /** Lets the lock go, or null without the turn. */
  #release: (() => void) | null = null;

  constructor(options: PhoneTurnOptions) {
    super();
    this.#options = options;
    this.mine = options.locks === undefined;
  }

  /**
   * Gets in line for the turn, asks the other tabs what they hold, and from then on tells them each change here. Once
   * the turn is this tab's, `holder` is run, as it is whenever another tab lets its phone go meanwhile. Called once a
   * tab, where the browser can reach a phone; a second call does nothing.
   */
  start(holder: Holder): void {
    const { store, locks, channel } = this.#options;

    if (this.#holder !== null || locks === undefined) {
      return;
    }

    this.#holder = holder;
    this.#channel = channel();
    this.#channel.addEventListener('message', ({ data }) => this.#heard(data));
    store.subscribe(() => this.#changed());
    this.#channel.postMessage({ type: 'ask' });
    this.#line();
  }

  /**
   * Takes the turn at once, for a press of Connect or Use here, answering once it is this tab's. The tab that had it
   * lets its phone go and gets back in line.
   */
  async claim(): Promise<void> {
    if (this.mine || this.#holder === null) {
      return;
    }

    this.#waiting?.abort();
    this.#waiting = null;
    await this.#request(true);
  }

  /** Gets in line, unless this tab is in line already or has the turn. */
  #line(): void {
    if (this.#waiting === null && this.#release === null) {
      void this.#request(false);
    }
  }

  /** Asks for the lock, in line or by stealing it, and answers once it is granted, which in line may be never. */
  #request(steal: boolean): Promise<void> {
    const { locks, name = NAME } = this.#options;
    const id = ++this.#current;
    const waiting = steal ? null : new AbortController();
    let held = false;

    this.#waiting = waiting;

    return new Promise((granted) => {
      locks
        ?.request(name, waiting ? { signal: waiting.signal } : { steal: true }, () => {
          held = true;

          return new Promise<void>((release) => {
            this.#take(id, release);
            granted();
          });
        })
        .catch(() => {
          // Stolen once granted, by a press in another tab; called off while in line, by a press in this one.
          if (held) {
            this.#lost(id);
          }
        });
    });
  }

  /** The lock `id` asked for is granted: the turn is this tab's, unless that request has been overtaken since. */
  #take(id: number, release: () => void): void {
    if (id !== this.#current) {
      release();
      return;
    }

    this.#release = release;
    this.#waiting = null;
    this.mine = true;
    this.elsewhere = null;
    this.emit();
    this.#tell();
    void this.#holder?.run();
  }

  /** Another tab took the turn: let the phone go for it, and get back in line. */
  #lost(id: number): void {
    if (id !== this.#current) {
      return;
    }

    this.#release?.();
    this.#release = null;
    this.mine = false;
    this.emit();
    this.#line();

    // Its letting go is told as the store changes, which sends the tab with the turn for the phone.
    this.#letGo();
  }

  /**
   * This tab's phone changed: told to the others, but for a real phone held without the turn, as a battle that lost it
   * mid-run takes its phone back, which is let go of first and that told instead.
   */
  #changed(): void {
    if (!this.mine && real(this.#options.store.phone)) {
      this.#letGo();
      return;
    }

    this.#tell();
  }

  /** Lets go of the real phone held, where there is one, so the tab with the turn can claim it. */
  #letGo(): void {
    const { store } = this.#options;

    if (real(store.phone)) {
      void store
        .release()
        ?.close()
        .catch(() => undefined);
    }
  }

  /** Tells the other tabs what this one holds: a real phone, one lent to a battle, or none. */
  #tell(): void {
    const { phone, lent } = this.#options.store;
    const held = real(phone) ? { name: phone.name, lent: false } : real(lent) ? { name: lent.name, lent: true } : null;

    this.#channel?.postMessage({
      type: 'state',
      turn: this.mine,
      phone: held,
      pressed: this.#holder?.released ?? false,
    });
  }

  /**
   * What another tab told: a question, which the tab with the turn answers, or what it holds. What the tab with the
   * turn holds is shown, and moves every tab's auto-hold on or off with it. A tab without the turn letting its phone go
   * sends the tab with the turn for it.
   */
  #heard(notice: Notice): void {
    const holder = this.#holder;

    if (holder === null) {
      return;
    }

    if (notice.type === 'ask') {
      if (this.mine) {
        this.#tell();
      }
    } else if (notice.turn) {
      this.elsewhere = notice.phone;

      if (notice.phone !== null) {
        holder.released = false;
      } else if (notice.pressed) {
        holder.released = true;
      }

      this.emit();
    } else if (notice.phone === null && this.mine) {
      void holder.run();
    }
  }
}

/** The document's turn, which the phone button starts. */
export const phoneTurn = new PhoneTurn({
  store: phoneStore,
  locks: 'locks' in navigator ? navigator.locks : undefined,
  channel: () => new BroadcastChannel(NAME),
});

/** The document's turn, with the calling component redrawn whenever it changes. */
export function usePhoneTurn(): PhoneTurn {
  return useStore(phoneTurn);
}
