/**
 * The auto-hold's races: a replug during an attempt, a disconnect or a battle's lend part-way through one, and a press
 * that waits on one.
 */

import { expect, test, vi } from 'vitest';

import { AutoHold } from './auto-hold.js';
import type { Phone } from './core/browser/webusb.js';
import { PhoneStore } from './phone-store.js';

/** A phone that stays held until something else replaces it. */
function fake(name: string): Phone {
  return {
    name,
    serial: name,
    transport: { state: vi.fn(), shell: vi.fn(), screencap: vi.fn() },
    spawn: vi.fn(),
    close: vi.fn(() => Promise.resolve()),
    disconnected: new Promise<void>(() => undefined),
  };
}

/** A promise settled from outside, so a test decides when an await in the code under test returns. */
function gate<T = void>() {
  let open!: (value: T) => void;
  const opened = new Promise<T>((resolve) => (open = resolve));

  return { opened, open };
}

/** `count` allowed devices, each with a serial of its own. */
const devices = (count: number) => Array.from({ length: count }, (_, i) => ({ serialNumber: `serial${i}` }));

/** An `AutoHold` over a fresh store, whose `getDevices` and `take` the test supplies. */
function setup(
  getDevices: () => Promise<{ serialNumber?: string }[]>,
  take = (serial: string) => Promise.resolve(fake(serial)),
) {
  const store = new PhoneStore();
  const taken = vi.fn(take);
  const held = vi.fn(() => Promise.resolve());
  const usb = { getDevices: vi.fn(getDevices) } as unknown as USB;

  return { auto: new AutoHold({ usb, store, take: taken, held }), store, taken, held, usb };
}

test('the one allowed phone is held and handed on', async () => {
  const { auto, store, taken, held } = setup(() => Promise.resolve(devices(1)));

  await auto.run();

  expect(taken).toHaveBeenCalledExactlyOnceWith('serial0');
  expect(store.phone?.serial).toBe('serial0');
  expect(held).toHaveBeenCalledExactlyOnceWith(store.phone);
});

test.for([
  ['no phone', 0],
  ['two phones', 2],
] as const)('%s allowed is left for the chooser', async ([, count]) => {
  const { auto, store, taken } = setup(() => Promise.resolve(devices(count)));

  await auto.run();

  expect(taken).not.toHaveBeenCalled();
  expect(store.phone).toBeNull();
});

test('nothing is tried without WebUSB, after a disconnect or while a phone is held', async () => {
  const { auto, store, taken, usb } = setup(() => Promise.resolve(devices(1)));

  auto.released = true;
  await auto.run();
  auto.released = false;
  await store.hold(fake('held'));
  await auto.run();
  await new AutoHold({ usb: undefined, store: new PhoneStore(), take: taken, held: vi.fn() }).run();

  expect(usb.getDevices).not.toHaveBeenCalled();
  expect(taken).not.toHaveBeenCalled();
});

test('a failure to list or open a phone is silent and lets the next attempt through', async () => {
  const getDevices = vi.fn<() => Promise<{ serialNumber?: string }[]>>().mockRejectedValueOnce(new Error('no'));
  const { auto, store, taken } = setup(getDevices);

  await auto.run();
  expect(auto.inFlight).toBeNull();

  getDevices.mockResolvedValue(devices(1));
  taken.mockRejectedValueOnce(new Error('refused'));
  await auto.run();
  expect(store.phone).toBeNull();

  await auto.run();
  expect(store.phone?.serial).toBe('serial0');
});

test('a trigger during an attempt waits for it rather than opening the device twice', async () => {
  const listed = gate<{ serialNumber?: string }[]>();
  const { auto, store, taken, usb } = setup(() => listed.opened);

  const first = auto.run();
  const second = auto.run();
  const third = auto.run();

  expect(auto.inFlight).not.toBeNull();
  expect(usb.getDevices).toHaveBeenCalledOnce();

  listed.open(devices(1));
  await Promise.all([first, second, third]);

  // The retry saw a phone held, and bailed before listing again.
  await vi.waitFor(() => expect(auto.inFlight).toBeNull());
  expect(taken).toHaveBeenCalledOnce();
  expect(usb.getDevices).toHaveBeenCalledOnce();
  expect(store.phone?.serial).toBe('serial0');
});

test('a phone plugged in during an attempt that found none is held by the retry', async () => {
  const listed = gate<{ serialNumber?: string }[]>();
  let plugged = false;
  const { auto, store } = setup(() => (plugged ? Promise.resolve(devices(1)) : listed.opened));

  const first = auto.run();

  plugged = true;
  void auto.run();
  listed.open([]);
  await first;

  await vi.waitFor(() => expect(store.phone?.serial).toBe('serial0'));
});

test('a disconnect during the open lets the opened phone go unheld', async () => {
  const opened = gate<Phone>();
  const { auto, store, held } = setup(
    () => Promise.resolve(devices(1)),
    () => opened.opened,
  );
  const phone = fake('late');

  const run = auto.run();

  await vi.waitFor(() => expect(auto.inFlight).not.toBeNull());
  auto.released = true;
  opened.open(phone);
  await run;

  expect(phone.close).toHaveBeenCalledOnce();
  expect(store.phone).toBeNull();
  expect(held).not.toHaveBeenCalled();
});

test('a battle lending a phone back during the open is not clobbered', async () => {
  const opened = gate<Phone>();
  const { auto, store, held } = setup(
    () => Promise.resolve(devices(1)),
    () => opened.opened,
  );
  const phone = fake('late');
  const lent = fake('lent');

  const run = auto.run();

  await vi.waitFor(() => expect(auto.inFlight).not.toBeNull());
  await store.hold(lent);
  opened.open(phone);
  await run;

  expect(phone.close).toHaveBeenCalledOnce();
  expect(lent.close).not.toHaveBeenCalled();
  expect(store.phone).toBe(lent);
  expect(held).not.toHaveBeenCalled();
});

test('a press can wait on the attempt through `inFlight`', async () => {
  const opened = gate<Phone>();
  const { auto, store } = setup(
    () => Promise.resolve(devices(1)),
    () => opened.opened,
  );

  const run = auto.run();

  await vi.waitFor(() => expect(auto.inFlight).not.toBeNull());

  const waited = auto.inFlight;
  const phone = fake('slow');

  opened.open(phone);
  await waited;
  await run;

  expect(store.phone).toBe(phone);
  expect(auto.inFlight).toBeNull();
});

test('a failure after the phone is held is swallowed and the phone stays held', async () => {
  const { auto, store, held } = setup(() => Promise.resolve(devices(1)));

  held.mockRejectedValueOnce(new Error('stay-awake'));
  await auto.run();

  expect(store.phone?.serial).toBe('serial0');
});
