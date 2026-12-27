/**
 * What Send to phone says beside its button of the last send, and whether the browser asks before a reload or a closed
 * tab ends one partway.
 */

import { h } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import type { Phone } from '../core/browser/webusb.js';
import { DEMO_SERIAL, phoneStore } from '../phone-store.js';
import { storePicked } from '../search/filters.js';
import { drawn, press, send } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';
import { phoneFavourites } from '../tools/search/saved.mjs';
import { SendToPhone } from './search-send.js';

// The dialog opens itself and moves the focus in one, for which there is no browser here.
vi.mock('preact/hooks', async (original) => ({
  ...(await original<object>()),
  useEffect() {},
  useLayoutEffect() {},
}));

// What a send loads to walk a real phone, none of which has a phone here.
vi.mock('../tools/search/saved.mts', () => ({ phoneFavourites: vi.fn() }));
vi.mock('../core/ocr.mts', () => ({ useEngine() {} }));
vi.mock('../core/browser/ocr.js', () => ({ wasmEngine: () => ({ terminate() {} }) }));
vi.mock('../core/browser/held-shell.js', () => ({ heldShell: async () => ({ close() {} }) }));
vi.mock('../tools/adb/views/Views.dex', () => ({ default: new Uint8Array() }));

/** The page as its tab is reloaded or closed. */
let page: EventTarget;

/** Whether the browser would ask before it lets the page go. */
const asks = () => !page.dispatchEvent(new Event('beforeunload', { cancelable: true }));

/** Sends Nundo to a phone with that serial, as its Send button does. */
function sendTo(serial: string) {
  Object.assign(phoneStore, { phone: { serial, transport: {} } });
  storePicked(['builtin:nundo']);

  const panel = drawn(h(SendToPhone, { own: [], hidden: [], order: [] }));

  press(panel.getElementsByTagName('button')[0] as Element);
  send(panel.getElementsByTagName('form')[0] as Element, { type: 'submit', preventDefault() {} });
}

beforeEach(() => {
  installFakeStorage();
  page = new EventTarget();
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
});

test('the browser asks before the page goes while filters are sent, until the game is back on the map', async () => {
  let finish = () => {};
  let arrive = () => {};

  const saved = new Promise<void>((resolve) => (finish = resolve));
  const back = new Promise<void>((resolve) => (arrive = resolve));
  const save = vi.fn(() => saved);
  const close = vi.fn(() => back);

  vi.mocked(phoneFavourites).mockReturnValue({ read: async () => [], save, close });
  expect(asks()).toBe(false);

  sendTo('pixel');
  await vi.waitFor(() => expect(save).toHaveBeenCalled());
  expect(asks()).toBe(true);

  // Leaving during the walk back would leave the game in its search.
  finish();
  await vi.waitFor(() => expect(close).toHaveBeenCalled());
  expect(asks()).toBe(true);

  arrive();
  await vi.waitFor(() => expect(phoneStore.busy).toBe(0));
  expect(asks()).toBe(false);
});

test('the browser asks nothing while the demo phone is sent filters', async () => {
  sendTo(DEMO_SERIAL);

  // By now it is saving, which takes the demo phone a moment.
  await new Promise((resolve) => setTimeout(resolve));
  expect(phoneStore.busy).toBe(1);
  expect(asks()).toBe(false);

  await vi.waitFor(() => expect(phoneStore.busy).toBe(0));
});

/** Holds the phone `serial` names, and draws Send to phone for it. */
function holding(serial: string) {
  phoneStore.phone = { serial, name: serial } as Phone;

  return drawn(h(SendToPhone, { own: [], hidden: [], order: [] }));
}

/** The line beside the button. */
const line = (part: Element) => part.getElementsByTagName('span')[0]?.textContent;

test('how a send ended is said for the phone it was to, and not for another', async () => {
  onTestFinished(() => {
    phoneStore.phone = null;
  });

  const demo = holding(DEMO_SERIAL);

  press(demo.getElementsByTagName('button')[0] as Element);

  const apex = [...demo.getElementsByTagName('label')].find(({ textContent }) => textContent === 'Apex');

  send(apex?.getElementsByTagName('input')[0] as Element, { type: 'change', currentTarget: { checked: true } });
  send(demo.getElementsByTagName('form')[0] as Element, { type: 'submit', preventDefault: vi.fn() });

  // Whichever phone is held while it runs, since no other send can start.
  expect(line(holding('A'))).toBe('Reading the game’s favourite searches…');

  await vi.waitFor(() => expect(line(holding(DEMO_SERIAL))).toBe('1 added, 0 already there.'));
  expect(line(holding('A'))).toBe('');
});
