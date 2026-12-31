/**
 * Connect against auto-hold, which has to leave the phone Connect is opening alone: the phone panel with its
 * `useEffect`s run as in a browser, a phone to plug in, a chooser to pick it in and another of the site's tabs to hear
 * from. The pick goes through Tango's own `requestDevice`, since the `connect` event it sends is half of the matter.
 */

import { Node } from '@xmldom/xmldom';
import { AdbDaemonWebUsbDeviceManager } from '@yume-chan/adb-daemon-webusb';
import { h, options } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Phone as Held } from './core/browser/webusb.js';
import type { Notice } from './phone-turn.js';
import { drawn, press } from './testing/drawn.js';

const mocks = vi.hoisted(() => ({ loadChunk: vi.fn() }));

vi.mock('./chunks.js', async (original) => ({ ...(await original<object>()), loadChunk: mocks.loadChunk }));

// What the panel does before it is painted is to its dialogs, which are not drawn as ones that open and close.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useLayoutEffect() {} }));

// Nor is there anywhere else on the page to press, or history to go back in, which would close the panel.
vi.mock('./popover.js', async (original) => ({ ...(await original<object>()), useDismiss() {} }));

/** A promise settled from outside, so a test decides when the reader or the phone answers. */
function gate<T = void>() {
  let open!: (value: T) => void;
  let fail!: (reason: Error) => void;
  const opened = new Promise<T>((resolve, reject) => ([open, fail] = [resolve, reject]));

  return { opened, open, fail };
}

/** The phone connected, until it is pulled out. */
function connection() {
  const over = gate();
  const phone: Held = {
    name: 'Pixel 8',
    serial: 'MADEUPSERIAL',
    transport: { state: vi.fn(), shell: vi.fn(), screencap: vi.fn() },
    spawn: vi.fn(),
    close: () => Promise.resolve(),
    disconnected: over.opened,
  };

  return { phone, pullOut: () => over.fail(new Error('unplugged')) };
}

/** The phone as the browser lists it, with the interface Tango knows ADB by. */
const DEVICE = {
  serialNumber: 'MADEUPSERIAL',
  productName: 'Pixel 8',
  configurations: [
    { interfaces: [{ alternates: [{ interfaceClass: 0xff, interfaceSubclass: 0x42, interfaceProtocol: 1 }] }] },
  ],
};

/** Everything under way done with, but for what a test holds back. */
const settled = () => new Promise((resolve) => setTimeout(resolve));

/** The page as Connect has been pressed on it with no phone there, what is under way and what can happen to it. */
async function connecting() {
  const listeners = new Set<(event: { isTrusted: boolean }) => void>();
  const channels = new Map<string, (event: { data: Notice }) => void>();
  const chooser = gate();
  const opening = gate<Held>();
  const userActivation = { isActive: true };
  let listed: (typeof DEVICE)[] = [];

  /** A `connect` event, trusted where the browser sends it and not where a script does, as Tango. */
  const connected = (isTrusted: boolean) => listeners.forEach((listener) => listener({ isTrusted }));

  const usb = {
    getDevices: () => Promise.resolve(listed),
    requestDevice: vi.fn(() => chooser.opened.then(() => DEVICE)),
    addEventListener: (type: string, listener: () => void) => void (type === 'connect' && listeners.add(listener)),
    removeEventListener: (_: string, listener: () => void) => void listeners.delete(listener),
    dispatchEvent: () => connected(false),
  };

  // The phone turn granted as it is asked for, there being no other tab to have it.
  vi.stubGlobal('navigator', {
    usb,
    userActivation,
    locks: { request: (_: string, __: object, granted: () => unknown) => granted() },
  });
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      readonly name: string;

      constructor(name: string) {
        this.name = name;
      }

      postMessage() {}

      addEventListener(_: string, listener: () => void) {
        channels.set(this.name, listener);
      }
    },
  );

  /** What auto-hold opens a phone by. */
  const reconnect = vi.fn((serial: string) => Promise.resolve({ ...connection().phone, serial }));

  mocks.loadChunk.mockResolvedValue({
    connect: async () =>
      (await new AdbDaemonWebUsbDeviceManager(usb as unknown as USB).requestDevice()) ? opening.opened : null,
    reconnect,

    // What reads the phone's export, of which there is none.
    phoneRows: () => new Promise(() => undefined),
  });
  vi.resetModules();

  const { phoneStore } = await import('./phone-store.js');
  const bar = drawn(h((await import('./phone.js')).Phone, null));

  /** Presses the button `name` is on. The panel is drawn again for whatever comes of it, which `press` stops. */
  const pressed = (name: string) => {
    press([...bar.getElementsByTagName('button')].findLast(({ textContent }) => textContent.includes(name)) as Element);
    options.debounceRendering = (redraw) => redraw();
  };

  pressed('📱');
  await settled();
  pressed('Connect');
  await settled();

  return {
    phoneStore,
    reconnect,
    opening,
    pressed,
    userActivation,
    requestDevice: usb.requestDevice,

    /** What the panel alerts to. */
    alerts() {
      return [...bar.getElementsByTagName('p')]
        .filter((p) => p.getAttribute('role') === 'alert')
        .map(({ textContent }) => textContent);
    },

    async pick() {
      listed = [DEVICE];
      chooser.open();
      await settled();
    },

    async dismiss() {
      chooser.fail(Object.assign(new Error('No device selected.'), { name: 'NotFoundError' }));
      await settled();
    },

    async plugIn() {
      listed = [DEVICE];
      connected(true);
      await settled();
    },

    /** Another tab says that it has let its phone go, which sends this one for it. */
    async letGoElsewhere() {
      channels.get('phone')?.({ data: { type: 'state', turn: false, phone: null, pressed: false } });
      await settled();
    },
  };
}

beforeEach(() => {
  const window = new EventTarget();

  vi.stubGlobal('window', window);
  vi.stubGlobal('addEventListener', window.addEventListener.bind(window));
  vi.stubGlobal('removeEventListener', window.removeEventListener.bind(window));
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'hidden', activeElement: null }));
  vi.stubGlobal('USBConnectionEvent', Event);

  // Asked of the panel as a phone comes and goes, for whether the focus is in it.
  Object.assign(Node.prototype, { contains: () => false });
});

afterEach(() => vi.unstubAllGlobals());

test('a phone picked in the chooser is left to Connect, whatever would set off auto-hold meanwhile', async () => {
  const { phoneStore, reconnect, opening, pick, plugIn, letGoElsewhere } = await connecting();
  const { phone, pullOut } = connection();

  await pick();
  expect(reconnect, 'on the event Tango sends for the pick').not.toHaveBeenCalled();

  await letGoElsewhere();
  await plugIn();
  expect(reconnect, 'on another tab letting go, or a phone plugged in').not.toHaveBeenCalled();

  opening.open(phone);
  await settled();
  expect(phoneStore.phone).toBe(phone);
  expect(reconnect).not.toHaveBeenCalled();

  // Auto-hold is back once Connect is done, for the next time the phone is plugged in.
  pullOut();
  await settled();
  expect(phoneStore.phone).toBeNull();
  await plugIn();
  expect(reconnect).toHaveBeenCalledExactlyOnceWith('MADEUPSERIAL');
  expect(phoneStore.phone?.name).toBe('Pixel 8');
});

test('a phone Connect could not open is not tried again by itself until it is plugged in again', async () => {
  const { phoneStore, reconnect, opening, pick, plugIn } = await connecting();

  await pick();
  opening.fail(new Error('no answer from the phone'));
  await settled();
  expect(reconnect).not.toHaveBeenCalled();

  await plugIn();
  expect(reconnect).toHaveBeenCalledExactlyOnceWith('MADEUPSERIAL');
  expect(phoneStore.phone?.name).toBe('Pixel 8');
});

test('a phone plugged in while Connect was under way is held as it ends without one', async () => {
  const failed = await connecting();

  await failed.pick();
  await failed.plugIn();
  expect(failed.reconnect).not.toHaveBeenCalled();
  failed.opening.fail(new Error('the phone was unplugged'));
  await settled();
  expect(failed.reconnect).toHaveBeenCalledExactlyOnceWith('MADEUPSERIAL');
  expect(failed.phoneStore.phone?.name).toBe('Pixel 8');

  const dismissed = await connecting();

  await dismissed.plugIn();
  expect(dismissed.reconnect).not.toHaveBeenCalled();
  await dismissed.dismiss();
  expect(dismissed.reconnect).toHaveBeenCalledExactlyOnceWith('MADEUPSERIAL');
  expect(dismissed.phoneStore.phone?.name).toBe('Pixel 8');
});

test('Connect asks for another press where the wait for a phone to be allowed outlasted the first', async () => {
  const { reconnect, dismiss, plugIn, pressed, userActivation, requestDevice, alerts } = await connecting();
  const allowing = gate<Held>();

  await dismiss();
  requestDevice.mockClear();
  reconnect.mockReturnValueOnce(allowing.opened);
  await plugIn();
  pressed('Connect');
  await settled();
  userActivation.isActive = false;
  allowing.fail(new Error('no answer from the phone'));
  await settled();
  expect(alerts()).toEqual(['That took too long for the browser to show its chooser. Press Connect once more.']);
  expect(requestDevice).not.toHaveBeenCalled();

  userActivation.isActive = true;
  pressed('Connect');
  await settled();
  expect(requestDevice).toHaveBeenCalledOnce();
});

test('what asks for another press goes once the phone is held without one', async () => {
  const { phoneStore, dismiss, plugIn, pressed, userActivation, alerts } = await connecting();

  await dismiss();
  userActivation.isActive = false;
  pressed('Connect');
  await settled();
  expect(alerts()).toEqual(['That took too long for the browser to show its chooser. Press Connect once more.']);

  await plugIn();
  expect(phoneStore.phone?.name).toBe('Pixel 8');
  expect(alerts()).toEqual([]);
});
