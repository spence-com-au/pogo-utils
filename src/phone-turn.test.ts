/**
 * The phone turn between the site's browser tabs, each one here a `PhoneStore`, an `AutoHold` and a `PhoneTurn` of its
 * own over Node's own Web Locks and BroadcastChannel, which work across one process as a browser's do across an
 * origin's tabs: who holds the phone as tabs open, close, press and come into view, and what each says of the others. A
 * tab closing drops its locks and its channel, as the browser does. The phone is a stand-in that one tab at a time may
 * claim, as WebUSB lets one context.
 */

import { afterEach, expect, test, vi } from 'vitest';

import { AutoHold } from './auto-hold.js';
import type { Phone } from './core/browser/webusb.js';
import { DEMO_SERIAL, PhoneStore } from './phone-store.js';
import { PhoneTurn, whereabouts, type Channel, type Elsewhere } from './phone-turn.js';
import { phoneEntries } from './testing/phone-log.mts';

/** Every tab a test opened, closed after it so no lock or channel outlives it. */
let opened: { close(): void }[] = [];

afterEach(() => {
  for (const each of opened) {
    each.close();
  }

  opened = [];
});

/** A phone that closes as it is told, a moment later, as a USB device does, and otherwise stays connected. */
function phone(name: string, serial: string, close: () => void = () => undefined): Phone {
  return {
    name,
    serial,
    transport: { state: vi.fn(), shell: vi.fn(), screencap: vi.fn() },
    spawn: vi.fn(),
    close: vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      close();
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
  return { device: new Device(), name: `phone-${crypto.randomUUID()}` };
}

interface Opening {
  /** Whether the tab opens in view, rather than behind another. */
  visible?: boolean;

  /** Whether Connect automatically is on as the tab opens. */
  on?: boolean;

  /** Opens the phone for its auto-hold, the phone claimed at once unless the test says otherwise. */
  take?: () => Promise<Phone>;
}

/** A tab of the site, opened: its turn started, so it gets in line and takes the phone if the turn is its own. */
function tab(
  id: string,
  { device, name }: ReturnType<typeof site>,
  { visible = false, on = true, take }: Opening = {},
) {
  const store = new PhoneStore();
  const closing = new AbortController();
  const watching: (() => void)[] = [];
  let channel: BroadcastChannel | undefined;
  let inView = visible;

  /** Brings the tab into view or out of it, as a switch of tab or window does, telling its turn. */
  const view = (now: boolean) => {
    inView = now;

    for (const listener of watching) {
      listener();
    }
  };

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
    page: { visible: () => inView, watch: (listener) => watching.push(listener) },
  });

  const auto = new AutoHold({
    usb: { getDevices: () => Promise.resolve([{ serialNumber: 'pixel' }]) } as unknown as USB,
    store,
    take: take ?? (() => Promise.resolve().then(() => device.claim(id))),
    held: () => Promise.resolve(),
    mine: () => turn.mine,
  });

  auto.enabled = on;

  const opening = {
    store,
    turn,
    auto,
    show: () => view(true),
    hide: () => view(false),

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

const PIXEL = { name: 'Pixel 8', lent: false, busy: false, unread: null };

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

  await vi.waitFor(() => expect(second.turn.elsewhere).toEqual({ ...PIXEL, lent: true }));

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

test('a tab coming into view takes the phone from one out of view, and two in view leave it where it is', async () => {
  const shared = site();
  const first = tab('first', shared, { visible: true });

  await vi.waitFor(() => expect(first.store.phone).not.toBeNull());

  const second = tab('second', shared);

  await vi.waitFor(() => expect(second.turn.elsewhere).toEqual(PIXEL));

  // Side by side, as two windows are: the first stays in view, so keeps the phone.
  second.show();
  await settle();

  expect(first.turn.mine).toBe(true);
  expect(shared.device.by).toBe('first');

  // The first goes out of view, and hands over what the second asked for.
  first.hide();

  await vi.waitFor(() => expect(second.store.phone?.serial).toBe('pixel'));
  await vi.waitFor(() => expect(first.turn.elsewhere).toEqual(PIXEL));
  expect(first.store.phone).toBeNull();

  // Back in view beside the second, the first asks again but is not answered.
  first.show();
  await settle();

  expect(second.turn.mine).toBe(true);
  expect(shared.device.by).toBe('second');
});

test('a phone left unread stays so in each tab it goes to, until one of them has it read', async () => {
  const shared = site();
  const first = tab('first', shared);

  await vi.waitFor(() => expect(first.store.phone).not.toBeNull());

  const second = tab('second', shared);

  // As a Forget does.
  first.store.leaveUnread();
  await vi.waitFor(() => expect(second.turn.elsewhere).toEqual({ ...PIXEL, unread: 'pixel' }));

  // A press in the second takes the phone there, and closing it brings the phone back.
  await second.turn.claim();
  await vi.waitFor(() => expect(second.store.phone).not.toBeNull());
  expect(second.store.unread).toBe('pixel');

  await vi.waitFor(() => expect(first.turn.elsewhere).toEqual({ ...PIXEL, unread: 'pixel' }));
  expect(first.store.unread).toBeNull();
  second.close();
  await vi.waitFor(() => expect(first.store.phone).not.toBeNull());
  expect(first.store.unread).toBe('pixel');

  const third = tab('third', shared);

  // As a Refresh does.
  await vi.waitFor(() => expect(third.turn.elsewhere).toEqual({ ...PIXEL, unread: 'pixel' }));
  first.store.leaveUnread(false);
  await vi.waitFor(() => expect(third.turn.elsewhere).toEqual(PIXEL));
  first.close();
  await vi.waitFor(() => expect(third.store.phone).not.toBeNull());
  expect(third.store.unread).toBeNull();
});

test('a tab out of view keeps the phone while a send is walking it, and hands it on once the send is over', async () => {
  const shared = site();
  const first = tab('first', shared, { visible: true });

  await vi.waitFor(() => expect(first.store.phone).not.toBeNull());

  let done = () => {};
  const sending = first.store.using(() => new Promise<void>((resolve) => (done = resolve)));
  const second = tab('second', shared);

  await vi.waitFor(() => expect(second.turn.elsewhere).toEqual({ ...PIXEL, busy: true }));
  expect(whereabouts(second.turn.elsewhere as Elsewhere)).toBe('Pixel 8 is busy in another tab');
  second.show();
  first.hide();
  await settle();

  expect(first.turn.mine).toBe(true);
  expect(shared.device.by).toBe('first');

  done();
  await sending;

  await vi.waitFor(() => expect(second.store.phone?.serial).toBe('pixel'));
  expect(first.store.busy).toBe(0);
});

test('a tab that opens in view takes the phone from the one out of view', async () => {
  const shared = site();
  const first = tab('first', shared);

  await vi.waitFor(() => expect(first.store.phone).not.toBeNull());

  const second = tab('second', shared, { visible: true });

  await vi.waitFor(() => expect(second.store.phone?.serial).toBe('pixel'));
  expect(first.turn.mine).toBe(false);
  expect(first.store.phone).toBeNull();
});

test('a battle keeps the phone in its tab out of view until the run ends', async () => {
  const shared = site();
  const first = tab('first', shared);

  await vi.waitFor(() => expect(first.store.phone).not.toBeNull());

  const second = tab('second', shared);

  await vi.waitFor(() => expect(second.turn.elsewhere).toEqual(PIXEL));

  // As `lend` in `battle/client.ts` does, the battle's Worker then claiming the phone.
  await first.store.lend()?.close();
  shared.device.claim('worker');
  second.show();
  await settle();

  expect(first.turn.mine).toBe(true);
  expect(shared.device.by).toBe('worker');

  // The run ends, and its page takes the phone back, which frees it for the tab that asked.
  shared.device.by = null;
  await first.store.hold(shared.device.claim('first'));
  first.store.returned();

  await vi.waitFor(() => expect(second.store.phone?.serial).toBe('pixel'));
  expect(first.store.phone).toBeNull();
});

test('a battle on the demo phone in a tab out of view lets the phone go to the tab in view', async () => {
  const shared = site();
  const first = tab('first', shared);

  await vi.waitFor(() => expect(first.store.phone).not.toBeNull());

  const second = tab('second', shared);

  await vi.waitFor(() => expect(second.turn.elsewhere).toEqual(PIXEL));

  // The demo phone held in place of the real one, and lent to a battle.
  await first.store.hold(phone('Demo phone', DEMO_SERIAL));
  first.store.lend();
  second.show();

  await vi.waitFor(() => expect(second.store.phone?.serial).toBe('pixel'));
  expect(first.turn.mine).toBe(false);
});

test('with Connect automatically off, a tab coming into view leaves the phone where it is', async () => {
  const shared = site();
  const first = tab('first', shared);

  await vi.waitFor(() => expect(first.store.phone).not.toBeNull());

  const second = tab('second', shared);

  await vi.waitFor(() => expect(second.turn.elsewhere).toEqual(PIXEL));

  // As Connect automatically does, in every tab through storage.
  first.auto.enabled = false;
  second.auto.enabled = false;
  second.show();
  await settle();

  expect(first.turn.mine).toBe(true);
  expect(shared.device.by).toBe('first');

  first.auto.enabled = true;
  second.auto.enabled = true;
  second.hide();
  second.show();

  await vi.waitFor(() => expect(second.store.phone?.serial).toBe('pixel'));
});

test('Connect automatically turned on takes a phone no tab has, and leaves one that another tab holds', async () => {
  const shared = site();
  const first = tab('first', shared, { on: false });
  const second = tab('second', shared, { on: false });

  await settle();
  expect(first.turn.mine).toBe(true);
  expect(shared.device.by).toBeNull();

  // In every tab through storage, and pressed in the second.
  first.auto.enabled = true;
  second.auto.enabled = true;
  await second.turn.hold(second.auto);

  await vi.waitFor(() => expect(second.store.phone?.serial).toBe('pixel'));
  await vi.waitFor(() => expect(first.turn.elsewhere).toEqual(PIXEL));

  await first.turn.hold(first.auto);
  await settle();

  expect(first.turn.mine).toBe(false);
  expect(shared.device.by).toBe('second');
});

test('a phone being opened as the turn moves is let go of once it opens, and goes to the tab with the turn', async () => {
  const shared = site();
  let through = () => {};
  const gate = new Promise<void>((resolve) => (through = resolve));

  // The phone claimed at once, as `reconnect` does before it authenticates, and handed over only once let through.
  const first = tab('first', shared, {
    take: async () => {
      const claimed = shared.device.claim('first');

      await gate;
      return claimed;
    },
  });

  await vi.waitFor(() => expect(first.auto.inFlight).not.toBeNull());

  const second = tab('second', shared, { visible: true });

  await vi.waitFor(() => expect(second.turn.mine).toBe(true));
  await settle();

  expect(second.store.phone).toBeNull();
  expect(shared.device.by).toBe('first');

  through();

  await vi.waitFor(() => expect(second.store.phone?.serial).toBe('pixel'));
  expect(first.store.phone).toBeNull();
});

test('a browser with no Web Locks has every tab take a phone as it can, and tells the others nothing', () => {
  const channel = vi.fn<() => Channel>();
  const page = { visible: () => true, watch: vi.fn() };
  const turn = new PhoneTurn({ store: new PhoneStore(), locks: undefined, channel, page });

  turn.start({ released: false, enabled: true, inFlight: null, run: vi.fn() });

  expect(turn.mine).toBe(true);
  expect(channel).not.toHaveBeenCalled();
});

/** Chrome does where it lets the site save nothing, though it gives out the channel. */
test('a browser that refuses the lock says why at a press, and leaves the tab without the turn', async () => {
  const entries = phoneEntries();
  const locks = { request: vi.fn(() => Promise.reject(new DOMException('The request was denied.', 'SecurityError'))) };
  const channel = { postMessage: vi.fn(), addEventListener: vi.fn() };
  const page = { visible: () => true, watch: vi.fn() };
  const turn = new PhoneTurn({ store: new PhoneStore(), locks, channel: () => channel, page });
  const run = vi.fn();

  turn.start({ released: false, enabled: true, inFlight: null, run });

  await expect(turn.claim()).rejects.toThrow(/^this browser is not letting the site save anything/);
  expect(turn.mine).toBe(false);
  expect(run).not.toHaveBeenCalled();

  const warned = entries.filter(({ level }) => level === 'warn');

  expect(warned.length, 'in line as it started, and at the press').toBe(2);
  expect(warned.map(({ fields }) => fields.event)).toStrictEqual(['refused', 'refused']);
  expect(warned.map(({ error }) => (error as Error).name)).toStrictEqual(['SecurityError', 'SecurityError']);
});

/** Firefox does, with cookies blocked, and refuses a Web Lock as well, so a tab in line would wait for good. */
test('a browser that refuses the channel has every tab take a phone as it can', async () => {
  const locks = { request: vi.fn() };
  const page = { visible: () => true, watch: vi.fn() };
  const turn = new PhoneTurn({ store: new PhoneStore(), locks, channel: () => null, page });

  turn.start({ released: false, enabled: true, inFlight: null, run: vi.fn() });
  await turn.claim();

  expect(turn.mine).toBe(true);
  expect(locks.request).not.toHaveBeenCalled();
});

test("the phone log has each tab's turn by a short id, and every notice told and heard, with no serial", async () => {
  const entries = phoneEntries();
  const shared = site();
  const first = tab('first', shared);

  await vi.waitFor(() => expect(first.store.phone).not.toBeNull());

  const second = tab('second', shared);

  await vi.waitFor(() => expect(second.turn.elsewhere).toEqual(PIXEL));
  first.store.leaveUnread();
  await vi.waitFor(() => expect(second.turn.elsewhere).toEqual({ ...PIXEL, unread: 'pixel' }));
  await second.turn.claim();
  await vi.waitFor(() => expect(second.store.phone).not.toBeNull());

  const turns = entries.filter(({ label }) => label === 'phone turn');
  const [one, two, ...more] = [...new Set(turns.map(({ fields }) => fields.tab))];
  const events = (id: unknown) => turns.filter(({ fields }) => fields.tab === id).map(({ fields }) => fields.event);

  expect(more).toStrictEqual([]);
  expect([one, two]).toStrictEqual([expect.stringMatching(/^[\da-f]{8}$/), expect.stringMatching(/^[\da-f]{8}$/)]);
  expect(events(one)).toStrictEqual(expect.arrayContaining(['started', 'in line', 'taken', 'stolen', 'letting go']));
  expect(events(two)).toStrictEqual(expect.arrayContaining(['started', 'in line', 'called off', 'stealing', 'taken']));
  expect(turns).toContainEqual({
    level: 'debug',
    label: 'phone turn',
    fields: {
      tab: one,
      event: 'sent',
      notice: 'state',
      turn: true,
      phone: 'Pixel 8',
      lent: false,
      busy: false,
      unread: true,
      pressed: false,
    },
  });
  expect(turns).toContainEqual({
    level: 'debug',
    label: 'phone turn',
    fields: {
      tab: two,
      event: 'heard',
      notice: 'state',
      turn: true,
      phone: 'Pixel 8',
      lent: false,
      busy: false,
      unread: true,
      pressed: false,
    },
  });
  expect(turns.filter(({ level }) => level !== 'debug')).toStrictEqual([]);
  expect(JSON.stringify(entries), 'the serial').not.toContain('"pixel"');
});
