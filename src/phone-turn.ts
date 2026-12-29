/**
 * Which of the site's browser tabs may hold the phone: the phone turn. WebUSB lets one context claim a phone at a time,
 * so two tabs cannot share one. Every tab that can reach a phone waits in line for the turn on a Web Lock, which the
 * browser keeps for the whole origin, and only the tab with the turn takes a phone by itself, through `AutoHold`. The
 * lock goes with its tab, so as that tab closes, reloads or crashes, the next one in line has the turn and takes the
 * phone without the chooser.
 *
 * A press of Connect or Use here in a tab that is waiting takes the turn at once by stealing the lock. The tab that had
 * it lets its phone go, gets back in line and says so, which sends the phone to the tab that took the turn. Connect
 * automatically turned on takes the turn as well, but only from a tab with no phone.
 *
 * The turn follows the tab in view as well. A waiting tab that comes into view, or opens in view, asks for it, and the
 * tab with it hands it over the same way once it is out of view and has no battle running: at once, or as it goes out
 * of view or its battle ends. Two tabs in view at once, as two windows side by side, leave it where it is rather than
 * pull it back and forth, and with Connect automatically off, or after a Disconnect, no tab asks.
 *
 * Each tab tells the others over a BroadcastChannel what it holds, so a tab without the turn can say which phone is
 * connected in another tab, or in a battle or busy there. A phone whose Pokémon were forgotten, or replaced by a file's
 * or a site backup's, is told as left unread, and the tab that takes it next leaves it so until Refresh is pressed. A
 * Disconnect is told as well, and holds off auto-hold in every tab as it does in its own until a phone is held again or
 * Connect is pressed: a phone let go of for an `adb` server stays let go of when the tab that let it go closes.
 *
 * A browser with no Web Locks, or that refuses the channel, has no line: every tab holds a phone as it can, and none
 * hears of the others. Chrome refuses the lock alone where it lets the site save nothing. The key a phone allows is
 * saved as well, so no tab can hold one there, and a press says why.
 */

import { noWebUsb } from './core/browser/usb-support.js';
import type { Phone } from './core/browser/webusb.js';
import { phoneDebug, phoneWarn, type Fields } from './core/phone-log.mts';
import { storageRefusal } from './errors.js';
import { DEMO_SERIAL, phoneStore, type PhoneStore } from './phone-store.js';
import { Store, useStore } from './store.js';
import { tabChannel } from './tab-channel.js';

/** The phone another tab holds, by its name, and whether it is lent to a battle there. */
export interface Elsewhere {
  name: string;
  lent: boolean;

  /** Whether that tab is driving it over a while, as a send does, which taking it would cut off. */
  busy: boolean;

  /** Its serial where that tab leaves it unread, as after a Forget, for the next tab to hold it to do so too. */
  unread: string | null;
}

/**
 * What a tab tells the others: a question as it opens, what it holds now, a request for the turn as it comes into view,
 * or the turn handed to the tab that asked, by the id each tab picks as it starts.
 */
export type Notice =
  | { type: 'ask' }
  | { type: 'want'; from: string }
  | { type: 'yield'; to: string }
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
  enabled: boolean;
  inFlight: Promise<void> | null;
  run(): Promise<void>;
}

/** What is used of the document, so a test can pass its own: whether the tab is in view, and word as that changes. */
export interface Page {
  visible(): boolean;
  watch(listener: () => void): void;
}

export interface PhoneTurnOptions {
  store: PhoneStore;

  /** `navigator.locks`, or undefined where the browser has none. */
  locks: Pick<LockManager, 'request'> | undefined;

  /** Opens the channel the site's tabs tell each other on, as `start` is called, or null where the browser refuses. */
  channel: () => Channel | null;

  page: Page;

  /** The lock's and the channel's name, which a test makes its own. */
  name?: string;
}

/** The name the lock and the channel go by. */
const NAME = 'phone';

/** Whether `phone` is a real one, which only the tab with the turn may hold: the demo phone claims no device. */
const real = (phone: Phone | null): phone is Phone => phone !== null && phone.serial !== DEMO_SERIAL;

/** A tab's id as the phone log names it, cut short: enough to tell the site's tabs apart. */
const short = (id: string) => id.slice(0, 8);

/** A notice as the phone log has it: flat, the tabs' ids cut short, and a phone by its name, never its serial. */
function noticeFields(notice: Notice): Fields {
  switch (notice.type) {
    case 'ask':
      return { notice: 'ask' };

    case 'want':
      return { notice: 'want', from: short(notice.from) };

    case 'yield':
      return { notice: 'yield', to: short(notice.to) };

    case 'state': {
      const { phone } = notice;
      const held = phone && { lent: phone.lent, busy: phone.busy, unread: phone.unread !== null };

      return { notice: 'state', turn: notice.turn, phone: phone?.name ?? 'none', ...held, pressed: notice.pressed };
    }
  }
}

/** A class rather than module state so a test can start several, one a tab; the document has the one instance below. */
export class PhoneTurn extends Store {
  /** Whether this tab has the turn, which a tab has without waiting where the browser has no line for it. */
  mine: boolean;

  /** The phone the tab with the turn says it holds, where that is another tab, or null with none held or said. */
  elsewhere: Elsewhere | null = null;

  readonly #options: PhoneTurnOptions;

  /** What `start` was given, or null before it has been called. */
  #holder: Holder | null = null;
  #channel: Channel | null = null;

  /**
   * The id this tab goes by in a request for the turn and its answer, picked in `start`: `crypto.randomUUID` is there
   * only where Web Locks are, in a secure context.
   */
  #id = '';

  /** The tab that last asked for the turn while this one had it, or null: handed it once this one is free to. */
  #wanted: string | null = null;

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
   * Gets in line for the turn, asks the other tabs what they hold, and from then on tells them each change here and
   * asks for the turn each time this tab comes into view. Once the turn is this tab's, `holder` is run, as it is
   * whenever another tab lets its phone go meanwhile. Called once a tab, where the browser can reach a phone; a second
   * call does nothing.
   */
  start(holder: Holder): void {
    const { store, locks, channel, page } = this.#options;

    if (this.#holder !== null) {
      return;
    }

    if (locks === undefined) {
      phoneDebug('turn', { event: 'no Web Locks; every tab holds a phone as it can' });
      return;
    }

    this.#channel = channel();

    // Refused where the browser keeps nothing for the site, which refuses it a Web Lock as well.
    if (this.#channel === null) {
      phoneDebug('turn', { event: 'no channel; this tab holds a phone as it can' });
      this.mine = true;
      return;
    }

    this.#holder = holder;
    this.#id = crypto.randomUUID();
    phoneDebug('turn', { tab: short(this.#id), event: 'started' });
    this.#channel.addEventListener('message', ({ data }) => this.#heard(data));
    store.subscribe(() => this.#changed());

    page.watch(() => {
      this.#want();
      this.#offer();
    });

    this.#post({ type: 'ask' });
    this.#line();
    this.#want();
  }

  /**
   * Takes the turn at once, for a press of Connect or Use here, answering once it is this tab's. The tab that had it
   * lets its phone go and gets back in line. Throws why in the reader's words where the browser refuses the lock.
   */
  async claim(): Promise<void> {
    if (this.mine || this.#holder === null) {
      return;
    }

    this.#waiting?.abort();
    this.#waiting = null;

    try {
      await this.#request(true);
    } catch (error) {
      if (storageRefusal(error) === null) {
        throw error;
      }

      throw new Error(
        'this browser is not letting the site save anything, which a phone’s connection needs. Allow it in the ' +
          'browser’s settings, then load the page again.',
        { cause: error },
      );
    }
  }

  /**
   * Has this tab take the phone plugged in, as Connect automatically is turned on in it: `holder` is run where the tab
   * has the turn, and the turn claimed where it has not, which runs it. A phone in another tab, held or in a battle,
   * stays there. A browser that refuses the lock holds none, and says why at a press of Connect.
   */
  async hold(holder: Holder): Promise<void> {
    if (this.mine) {
      await holder.run();
    } else if (this.elsewhere === null) {
      await this.claim().catch(() => undefined);
    }
  }

  /** Gets in line, unless this tab is in line already or has the turn. */
  #line(): void {
    if (this.#waiting === null && this.#release === null) {
      // Called off by a press, which asks for the turn itself, or refused, which a press says.
      this.#request(false).catch(() => undefined);
    }
  }

  /**
   * Asks for the lock, in line or by stealing it, and answers once it is granted, which in line may be never. Throws
   * where it is called off or refused instead.
   */
  #request(steal: boolean): Promise<void> {
    const { locks, name = NAME } = this.#options;
    const id = ++this.#current;
    const waiting = steal ? null : new AbortController();
    let held = false;

    this.#waiting = waiting;
    phoneDebug('turn', { tab: short(this.#id), event: steal ? 'stealing' : 'in line' });

    return new Promise((granted, refused) => {
      locks
        ?.request(name, waiting ? { signal: waiting.signal } : { steal: true }, () => {
          held = true;

          return new Promise<void>((release) => {
            this.#take(id, release);
            granted();
          });
        })
        .catch((error: unknown) => {
          // Stolen once granted, by a press in another tab. Called off by a press here, which asks for the turn itself,
          // is no failure, and fails with the reason it was called off for; anything else the browser refused.
          if (held) {
            this.#lost(id);
          } else {
            if (waiting?.signal.aborted && error === waiting.signal.reason) {
              phoneDebug('turn', { tab: short(this.#id), event: 'called off' });
            } else {
              phoneWarn('turn', { tab: short(this.#id), event: 'refused' }, error);
            }

            refused(error);
          }
        });
    });
  }

  /**
   * The lock `id` asked for is granted: the turn is this tab's, unless that request has been overtaken since. A phone
   * left unread in the tab that had the turn is left so here, where this tab holds none of its own.
   */
  #take(id: number, release: () => void): void {
    if (id !== this.#current) {
      phoneDebug('turn', { tab: short(this.#id), event: 'overtaken' });
      release();
      return;
    }

    phoneDebug('turn', { tab: short(this.#id), event: 'taken' });

    const { store } = this.#options;

    if (store.phone === null && store.lent === null) {
      store.unread = this.elsewhere?.unread ?? null;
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

    phoneDebug('turn', { tab: short(this.#id), event: 'stolen' });
    this.#release?.();
    this.#release = null;
    this.#wanted = null;
    this.mine = false;
    this.emit();
    this.#line();

    // Its letting go is told once the phone is closed, which sends the tab with the turn for it.
    this.#letGo();

    // A phone being opened by an auto-hold under way is let go of as it opens, with nothing in the store to change, so
    // that is told once it is: the tab with the turn found the phone busy meanwhile and tries again.
    const told = () => this.#tell();

    void this.#holder?.inFlight?.then(told, told);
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

    // A battle ending is one, which frees the turn for a tab that asked meanwhile.
    this.#offer();
  }

  /** Whether this tab would take the turn from one out of view: it waits for it, is in view, and holds by itself. */
  #wants(): boolean {
    const holder = this.#holder;

    return holder !== null && !this.mine && holder.enabled && !holder.released && this.#options.page.visible();
  }

  /** Asks the tab with the turn for it, where this tab wants it. */
  #want(): void {
    if (this.#wants()) {
      this.#post({ type: 'want', from: this.#id });
    }
  }

  /**
   * Hands the turn to the tab that asked for it, once this one has it, is out of view and has no battle or other long
   * work, such as a send, running on the phone: one on the demo phone holds no device, so is no reason to keep the
   * turn.
   */
  #offer(): void {
    const to = this.#wanted;
    const { page, store } = this.#options;

    if (to === null || !this.mine || page.visible() || real(store.lent) || (store.busy > 0 && real(store.phone))) {
      return;
    }

    this.#wanted = null;
    this.#post({ type: 'yield', to });
  }

  /**
   * Lets go of the real phone held, where there is one, so the tab with the turn can claim it, and tells the others
   * once it is closed. The store has told them already, as it let the phone go, but a claim then finds the phone still
   * busy, and fails without a word, until the close is done.
   */
  #letGo(): void {
    const { store } = this.#options;
    const told = () => this.#tell();

    if (real(store.phone)) {
      phoneDebug('turn', { tab: short(this.#id), event: 'letting go', phone: store.phone.name });
      void store.release()?.close().then(told, told);
    }
  }

  /** Tells the other tabs what this one holds: a real phone, one lent to a battle, or none. */
  #tell(): void {
    const { phone, lent, busy, unread } = this.#options.store;
    const here = phone ?? lent;
    const held = real(here) ? { name: here.name, lent: phone === null, busy: busy > 0, unread } : null;

    this.#post({
      type: 'state',
      turn: this.mine,
      phone: held,
      pressed: this.#holder?.released ?? false,
    });
  }

  /** `notice` told to the other tabs, and to the phone log. */
  #post(notice: Notice): void {
    phoneDebug('turn', { tab: short(this.#id), event: 'sent', ...noticeFields(notice) });
    this.#channel?.postMessage(notice);
  }

  /**
   * What another tab told: a question, which the tab with the turn answers, or what it holds. What the tab with the
   * turn holds is shown, and moves every tab's auto-hold on or off with it, and a tab in view asks the tab with the
   * turn for it again, which may be a new one. A tab without the turn letting its phone go sends the tab with the turn
   * for it. A request for the turn is the turn's tab's to answer, and the answer the asking tab's to act on while it
   * still wants the turn.
   */
  #heard(notice: Notice): void {
    const holder = this.#holder;

    if (holder === null) {
      return;
    }

    phoneDebug('turn', { tab: short(this.#id), event: 'heard', ...noticeFields(notice) });

    if (notice.type === 'ask') {
      if (this.mine) {
        this.#tell();
      }
    } else if (notice.type === 'want') {
      if (this.mine) {
        this.#wanted = notice.from;
        this.#offer();
      }
    } else if (notice.type === 'yield') {
      if (notice.to === this.#id && this.#wants()) {
        void this.claim();
      }
    } else if (notice.turn) {
      this.elsewhere = notice.phone;

      if (notice.phone !== null) {
        holder.released = false;
      } else if (notice.pressed) {
        holder.released = true;
      }

      this.emit();
      this.#want();
    } else if (notice.phone === null && this.mine) {
      void holder.run();
    }
  }
}

/** The document's turn, which the phone button starts. */
export const phoneTurn = new PhoneTurn({
  store: phoneStore,
  locks: 'locks' in navigator ? navigator.locks : undefined,
  channel: () => tabChannel(NAME),
  page: {
    visible: () => document.visibilityState === 'visible',
    watch: (listener) => document.addEventListener('visibilitychange', listener),
  },
});

/** The document's turn, with the calling component redrawn whenever it changes. */
export function usePhoneTurn(): PhoneTurn {
  return useStore(phoneTurn);
}

/** Where a phone another tab holds is, for the reader. */
export const whereabouts = ({ name, lent, busy }: Elsewhere): string =>
  `${name} is ${lent ? 'in a battle' : busy ? 'busy' : 'connected'} in another tab`;

/** Whether connecting a phone would help: this browser can, and no tab has one, held or in a battle. */
export function useCanConnect(): boolean {
  const { phone, lent } = useStore(phoneStore);
  const { elsewhere } = usePhoneTurn();

  return noWebUsb() === null && phone === null && lent === null && elsewhere === null;
}
