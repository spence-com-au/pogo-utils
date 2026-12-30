/**
 * The phone every tab shares: held until replaced or unplugged, with whoever is listening told each time.
 */

import { expect, test, vi } from 'vitest';

import type { Phone } from './core/browser/webusb.js';
import { PhoneStore } from './phone-store.js';
import { phoneEntries } from './testing/phone-log.mts';

/** A phone whose connection ends when the test says, and whose `close` does what it is told. */
function fake(name: string, close: () => Promise<void> = () => Promise.resolve()) {
  let end!: (unplugged: boolean) => void;
  const disconnected = new Promise<void>((resolve, reject) => {
    end = (unplugged) => (unplugged ? reject(new Error('unplugged')) : resolve());
  });
  const phone: Phone = {
    name,
    serial: name,
    transport: { state: vi.fn(), shell: vi.fn(), screencap: vi.fn() },
    spawn: vi.fn(),
    close: vi.fn(close),
    disconnected,
  };

  return { phone, end };
}

/** Lets the store's `disconnected` handlers run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test('a phone held is told to every listener, and replacing it lets the first go even when that throws', async () => {
  const store = new PhoneStore();
  const heard = vi.fn();
  const first = fake('first', () => Promise.reject(new Error('already unplugged')));
  const second = fake('second');

  store.subscribe(heard);
  await store.hold(first.phone);
  await store.hold(second.phone);

  expect(store.phone).toBe(second.phone);
  expect(first.phone.close).toHaveBeenCalledOnce();
  expect(heard).toHaveBeenCalledTimes(2);
});

test.for([
  ['unplugged', true],
  ['closed', false],
] as const)('a phone %s is dropped and the listeners told', async ([, unplugged]) => {
  const store = new PhoneStore();
  const heard = vi.fn();
  const { phone, end } = fake('only');

  await store.hold(phone);
  store.subscribe(heard);
  end(unplugged);
  await settle();

  expect(store.phone).toBeNull();
  expect(heard).toHaveBeenCalledOnce();
});

test('a phone already replaced ending leaves the one held alone', async () => {
  const store = new PhoneStore();
  const first = fake('first');
  const second = fake('second');

  await store.hold(first.phone);
  await store.hold(second.phone);
  first.end(true);
  await settle();

  expect(store.phone).toBe(second.phone);
});

test('a phone released is taken out at once, the listeners told, and its connection ending later is no news', async () => {
  const store = new PhoneStore();
  const heard = vi.fn();
  const { phone, end } = fake('only');

  await store.hold(phone);
  store.subscribe(heard);

  expect(store.release()).toBe(phone);
  expect(store.phone).toBeNull();
  expect(store.release(), 'nothing left to release').toBeNull();

  end(false);
  await settle();

  expect(heard).toHaveBeenCalledOnce();
  expect(phone.close).not.toHaveBeenCalled();
});

test('a phone lent is kept as lent until it is held again or the run says it is over, each told', async () => {
  const store = new PhoneStore();
  const heard = vi.fn();
  const { phone } = fake('pixel');
  const back = fake('pixel');

  await store.hold(phone);
  store.subscribe(heard);

  expect(store.lend()).toBe(phone);
  expect(store.phone).toBeNull();
  expect(store.lent).toBe(phone);
  expect(store.lend(), 'nothing left to lend').toBeNull();
  expect(heard).toHaveBeenCalledOnce();

  await store.hold(back.phone);

  expect(store.lent).toBeNull();
  expect(store.phone).toBe(back.phone);

  store.lend();
  store.returned();
  store.returned();

  expect(store.lent).toBeNull();
  expect(heard, 'a lend, a hold, a lend and the one return that changed anything').toHaveBeenCalledTimes(4);
});

test('a phone left unread stays so through a battle, and is read as any other once let go of, each told', async () => {
  const store = new PhoneStore();
  const heard = vi.fn();
  const { phone, end } = fake('pixel');

  store.leaveUnread();
  expect(store.unread, 'no phone to leave').toBeNull();

  await store.hold(phone);
  store.subscribe(heard);
  store.leaveUnread();
  store.leaveUnread();
  expect(store.unread).toBe('pixel');
  expect(heard).toHaveBeenCalledOnce();

  store.leaveUnread(false);
  expect(store.unread).toBeNull();
  expect(heard).toHaveBeenCalledTimes(2);

  store.leaveUnread();
  store.lend();
  await store.hold(phone);
  expect(store.unread).toBe('pixel');

  store.release();
  expect(store.unread).toBeNull();

  await store.hold(phone);
  store.lend();
  store.leaveUnread();
  expect(store.unread, 'lent to a battle').toBe('pixel');
  store.returned();
  expect(store.unread).toBeNull();

  await store.hold(phone);
  store.leaveUnread();
  end(true);
  await settle();
  expect(store.unread).toBeNull();
});

test('work the phone is busy with is counted until it ends however it ends, and no battle can borrow it meanwhile', async () => {
  const store = new PhoneStore();
  const heard = vi.fn();
  const { phone } = fake('pixel');

  await store.hold(phone);
  store.subscribe(heard);

  let fail: (error: Error) => void = () => {};
  const work = store.using(() => new Promise<void>((_, reject) => (fail = reject)));

  expect(store.busy).toBe(1);
  expect(() => store.lend()).toThrow(/busy/);
  expect(store.phone, 'still held for the work').toBe(phone);

  fail(new Error('the walk failed'));
  await expect(work).rejects.toThrow('the walk failed');

  expect(store.busy).toBe(0);
  expect(heard, 'busy, then free').toHaveBeenCalledTimes(2);
  expect(store.lend()).toBe(phone);
});

test('the phone log is told each phone held, replaced, ended, lent and returned, and how busy it is, by name', async () => {
  const entries = phoneEntries();
  const store = new PhoneStore();
  const first = fake('Pixel 4 XL');
  const second = fake('Pixel 8 Pro');

  await store.hold(first.phone);
  await store.hold(second.phone);
  await store.using(() => Promise.resolve());
  expect(store.lend()).toBe(second.phone);
  store.returned();
  await store.hold(first.phone);
  expect(store.release()).toBe(first.phone);
  await store.hold(second.phone);
  second.end(true);
  await settle();

  expect(entries.map(({ level, label, fields }) => ({ level, label, fields }))).toStrictEqual(
    [
      { phone: 'Pixel 4 XL', event: 'held' },
      { phone: 'Pixel 8 Pro', event: 'held', replacing: 'Pixel 4 XL' },
      { event: 'busy', busy: 1 },
      { event: 'busy', busy: 0 },
      { phone: 'Pixel 8 Pro', event: 'lent' },
      { phone: 'Pixel 8 Pro', event: 'returned' },
      { phone: 'Pixel 4 XL', event: 'held' },
      { phone: 'Pixel 4 XL', event: 'released' },
      { phone: 'Pixel 8 Pro', event: 'held' },
      { phone: 'Pixel 8 Pro', event: 'ended' },
    ].map((fields) => ({ level: 'debug', label: 'phone hold', fields })),
  );
});

test('a battle refused the phone while it is busy is told to the phone log as news, not a failure', async () => {
  const entries = phoneEntries();
  const store = new PhoneStore();

  await store.hold(fake('pixel').phone);
  void store.using(() => new Promise(() => {}));
  expect(() => store.lend()).toThrow(/busy/);

  expect(entries.at(-1)).toStrictEqual({
    level: 'debug',
    label: 'phone hold',
    fields: { event: 'lend refused', busy: 1 },
  });
});
