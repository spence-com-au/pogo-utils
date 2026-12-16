/**
 * The phone turn between the site's browser tabs, each one here a `PhoneStore`, an `AutoHold` and a `PhoneTurn` of its
 * own over Node's own Web Locks and BroadcastChannel, which work across one process as a browser's do across an
 * origin's tabs: who holds the phone as tabs open, close and press, and what each says of the others. A tab closing
 * drops its locks and its channel, as the browser does. The phone is a stand-in that one tab at a time may claim, as
 * WebUSB lets one context.
 */

import { afterEach, expect, test, vi } from 'vitest';

import { AutoHold } from './auto-hold.js';
import type { Phone } from './core/browser/webusb.js';
import { DEMO_SERIAL, PhoneStore } from './phone-store.js';
import { PhoneTurn, type Channel } from './phone-turn.js';

/** Every tab a test opened, closed after it so no lock or channel outlives it. */
let opened: { close(): void }[] = [];

afterEach(() => {
  for (const each of opened) {
    each.close();
  }

  opened = [];
});

/** A phone that closes as it is told and otherwise stays connected. */
function phone(name: string, serial: string, close: () => void = () => undefined): Phone {
  return {
    name,
    serial,
    transport: { state: vi.fn(), shell: vi.fn(), screencap: vi.fn() },
    spawn: vi.fn(),
    close: vi.fn(() => {
      close();
      return Promise.resolve();
    }),
    disconnected: new Promise<void>(() => undefined),
  };
}

/** The one phone plugged in, which one context at a time may claim: a tab, or a battle's Worker. */
class Device {
  by: string | null = null;

  claim(by: string): Phone {
    if (this.by !== null) {
      throw new Error(`the phone is in use by ${this.by}`);
    }

    this.by = by;

    return phone('Pixel 8', 'pixel', () => {
      if (this.by === by) {
        this.by = null;
      }
    });
  }
}

/** What every tab of one test shares: the phone, and a name for the lock and the channel no other test uses. */
function site() {
  return { device: new Device(), name: `pogo-utils:phone-${crypto.randomUUID()}` };
}

/** A tab of the site, opened: its turn started, so it gets in line and takes the phone if the turn is its own. */
function tab(id: string, { device, name }: ReturnType<typeof site>) {
  const store = new PhoneStore();
  const closing = new AbortController();
  let channel: BroadcastChannel | undefined;

  // `navigator.locks`, but with what this tab asks for dropped as it closes: what it holds let go of, and what it
  // waits for called off, as a browser does for a tab that has gone.
  const locks = {
    request: (lockName: string, options: LockOptions, granted: LockGrantedCallback<unknown>) =>
      navigator.locks.request(
        lockName,
        options.steal || options.signal === undefined
          ? options
          : { ...options, signal: AbortSignal.any([options.signal, closing.signal]) },
        (lock) =>
          Promise.race([
            granted(lock),
            new Promise((resolve) => closing.signal.addEventListener('abort', resolve, { once: true })),
          ]),
      ),
  } as Pick<LockManager, 'request'>;

  const turn = new PhoneTurn({
    store,
    locks,
    name,
    channel: () => (channel = new BroadcastChannel(name)) as Channel,
  });

  const auto = new AutoHold({
    usb: { getDevices: () => Promise.resolve([{ serialNumber: 'pixel' }]) } as unknown as USB,
    store,
    take: () => Promise.resolve().then(() => device.claim(id)),
    held: () => Promise.resolve(),
    mine: () => turn.mine,
  });

  const opening = {
    store,
    turn,
    auto,

    /** Closes the tab, which lets its phone and its lock go with it. */
    close() {
      closing.abort();
      channel?.close();

      if (device.by === id) {
        device.by = null;
      }
    },
  };

  opened.push(opening);
  turn.start(auto);

  return opening;
}

/** Lets a round of locks and messages go by, for a test that something did not happen. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const PIXEL = { name: 'Pixel 8', lent: false };

test('the first tab has the turn and holds the phone, and the next waits, saying which phone the first holds', async () => {
  const shared = site();
  const first = tab('first', shared);

  await vi.waitFor(() => expect(first.store.phone?.serial).toBe('pixel'));

  const second = tab('second', shared);

  await vi.waitFor(() => expect(second.turn.elsewhere).toEqual(PIXEL));
  await second.auto.run();

  expect(first.turn.mine).toBe(true);
  expect(second.turn.mine).toBe(false);
  expect(second.store.phone).toBeNull();
  expect(shared.device.by).toBe('first');
});

test('the tab with the turn closing hands the phone to the next in line, and the rest hear it moved', async () => {
  const shared = site();
  const first = tab('first', shared);

  await vi.waitFor(() => expect(first.store.phone).not.toBeNull());

  const second = tab('second', shared);

  await vi.waitFor(() => expect(second.turn.elsewhere).toEqual(PIXEL));

  const third = tab('third', shared);

  await vi.waitFor(() => expect(third.turn.elsewhere).toEqual(PIXEL));
  first.close();

  await vi.waitFor(() => expect(second.store.phone?.serial).toBe('pixel'));
  await settle();

  expect(second.turn.mine).toBe(true);
  expect(second.turn.elsewhere).toBeNull();
  expect(third.turn.mine).toBe(false);
  expect(third.turn.elsewhere).toEqual(PIXEL);
  expect(shared.device.by).toBe('second');
});

test('a press in a waiting tab takes the turn, the tab that had it letting the phone go to it', async () => {
  const shared = site();
  const first = tab('first', shared);

  await vi.waitFor(() => expect(first.store.phone).not.toBeNull());

  const second = tab('second', shared);

  await vi.waitFor(() => expect(second.turn.elsewhere).toEqual(PIXEL));
  await second.turn.claim();

  await vi.waitFor(() => expect(second.store.phone?.serial).toBe('pixel'));
  await vi.waitFor(() => expect(first.turn.elsewhere).toEqual(PIXEL));

  expect(second.turn.mine).toBe(true);
  expect(first.turn.mine).toBe(false);
  expect(first.store.phone).toBeNull();
  expect(shared.device.by).toBe('second');

  // The first tab got back in line, so it has the phone back as the second closes.
  second.close();

  await vi.waitFor(() => expect(first.store.phone?.serial).toBe('pixel'));
});

test('a Disconnect holds off every tab, even once the tab it was pressed in closes, until a phone is held again', async () => {
  const shared = site();
  const first = tab('first', shared);

  await vi.waitFor(() => expect(first.store.phone).not.toBeNull());

  const second = tab('second', shared);
  const third = tab('third', shared);

  await vi.waitFor(() => expect(third.turn.elsewhere).toEqual(PIXEL));

  // As the phone button's Disconnect does.
  first.auto.released = true;
  void first.store.release()?.close();

  await vi.waitFor(() => expect(second.auto.released).toBe(true));
  await vi.waitFor(() => expect(third.auto.released).toBe(true));
  expect(second.turn.elsewhere).toBeNull();

  first.close();

  await vi.waitFor(() => expect(second.turn.mine).toBe(true));
  await settle();

  expect(second.store.phone).toBeNull();
  expect(shared.device.by).toBeNull();

  // As the phone button's Connect does where an allowed phone is plugged in.
  second.auto.released = false;
  await second.auto.run();

  expect(second.store.phone?.serial).toBe('pixel');
  await vi.waitFor(() => expect(third.auto.released).toBe(false));
  expect(third.turn.elsewhere).toEqual(PIXEL);
});

test('a phone in a battle is told as lent, and a battle that lost the turn lets the phone go once it is back', async () => {
  const shared = site();
  const first = tab('first', shared);

  await vi.waitFor(() => expect(first.store.phone).not.toBeNull());

  const second = tab('second', shared);

  await vi.waitFor(() => expect(second.turn.elsewhere).toEqual(PIXEL));

  // As `lend` in `battle/client.ts` does, the battle's Worker then claiming the phone.
  await first.store.lend()?.close();
  shared.device.claim('worker');

  await vi.waitFor(() => expect(second.turn.elsewhere).toEqual({ name: 'Pixel 8', lent: true }));

  // A press in a tab that had not yet heard of the battle: the phone stays the Worker's for the run.
  await second.turn.claim();
  await settle();

  expect(first.turn.mine).toBe(false);
  expect(second.store.phone).toBeNull();
  expect(shared.device.by).toBe('worker');

  // The run ends, and its page takes the phone back without the turn, so lets it go to the tab with it.
  shared.device.by = null;
  await first.store.hold(shared.device.claim('first'));
  first.store.returned();

  await vi.waitFor(() => expect(second.store.phone?.serial).toBe('pixel'));
  expect(first.store.phone).toBeNull();
  expect(shared.device.by).toBe('second');
});

test('the demo phone needs no turn, and is told as no phone at all', async () => {
  const shared = site();
  const first = tab('first', shared);

  await vi.waitFor(() => expect(first.store.phone).not.toBeNull());

  const second = tab('second', shared);
  const demo = phone('Demo phone', DEMO_SERIAL);

  await vi.waitFor(() => expect(second.turn.elsewhere).toEqual(PIXEL));
  await second.store.hold(demo);
  await first.store.release()?.close();
  await first.store.hold(demo);
  await settle();

  expect(second.store.phone).toBe(demo);
  expect(demo.close).not.toHaveBeenCalled();
  expect(second.turn.elsewhere).toBeNull();
});

test('a browser with no Web Locks has every tab take a phone as it can, and tells the others nothing', () => {
  const channel = vi.fn<() => Channel>();
  const turn = new PhoneTurn({ store: new PhoneStore(), locks: undefined, channel });

  turn.start({ released: false, run: vi.fn() });

  expect(turn.mine).toBe(true);
  expect(channel).not.toHaveBeenCalled();
});
