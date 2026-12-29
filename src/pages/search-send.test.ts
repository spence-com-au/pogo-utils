/**
 * What Send to phone says beside its button of the last send, what its dialog says while Send is off, and whether the
 * browser asks before a reload or a closed tab ends a send partway.
 */

import { h } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import type { Phone } from '../core/browser/webusb.js';
import { DEMO_SERIAL, phoneStore } from '../phone-store.js';
import { storePicked } from '../search/filters.js';
import { drawn, press, send } from '../testing/drawn.js';
import { FakeStorage, installFakeStorage } from '../testing/storage.js';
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

const mocks = vi.hoisted(() => ({ loadChunk: vi.fn((load: () => Promise<unknown>) => load()) }));

vi.mock('../chunks.js', async (original) => ({ ...(await original<object>()), loadChunk: mocks.loadChunk }));

/** The page as its tab is reloaded or closed. */
let page: EventTarget;

/** Whether the browser would ask before it lets the page go. */
const asks = () => !page.dispatchEvent(new Event('beforeunload', { cancelable: true }));

/** Sends Nundo to a phone with that serial, as its Send button does. */
function sendTo(serial: string) {
  Object.assign(phoneStore, { phone: { serial, transport: {} } });
  storePicked(['builtin:nundo']);

  const panel = drawn(h(SendToPhone, { folded: false, own: [], hidden: [], order: [] }));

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

  return drawn(h(SendToPhone, { folded: false, own: [], hidden: [], order: [] }));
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

test('a send that could not load what it needs says what to do, and one that fails on the phone says why', async () => {
  const UNFETCHED = 'Failed to fetch dynamically imported module: https://example.com/src/saved-OF4J7NNT.js';
  const logged = vi.spyOn(console, 'error').mockReturnValue();

  onTestFinished(() => {
    logged.mockRestore();
    phoneStore.phone = null;
  });

  /** What a send says once it is over. */
  const sent = async () => {
    sendTo('pixel');
    await vi.waitFor(() => expect(phoneStore.busy).toBe(0));

    return line(holding('pixel'));
  };

  mocks.loadChunk.mockRejectedValue(new Error(UNFETCHED));
  expect(await sent()).toBe('Sending stopped. Check your connection and try again.');
  expect(logged).toHaveBeenCalledWith(expect.stringContaining(UNFETCHED));

  const gone = new Error('Pokémon GO is no longer in front, so nothing more was sent.');

  mocks.loadChunk.mockReset();
  vi.mocked(phoneFavourites).mockReturnValue({
    read: async () => [],
    save: () => Promise.reject(gone),
    close: async () => {},
  });
  expect(await sent()).toBe(`Sending stopped: ${gone.message}`);
});

test('a send the page had to load itself again for is asked for once more, on the filters it was of', async () => {
  const logged = vi.spyOn(console, 'error').mockReturnValue();

  onTestFinished(() => {
    logged.mockRestore();
    mocks.loadChunk.mockReset();
    vi.unstubAllGlobals();
    phoneStore.phone = null;
  });
  vi.stubGlobal('sessionStorage', new FakeStorage());
  mocks.loadChunk.mockReset();
  mocks.loadChunk.mockRejectedValue(new Error('gone'));
  sendTo('pixel');
  await vi.waitFor(() => expect(phoneStore.busy).toBe(0));

  // An update took the files away, so `loadChunk` asks for the send to be kept and loads the page again.
  const [, carry] = mocks.loadChunk.mock.lastCall as unknown as [unknown, () => Promise<boolean>];

  /** What the next page says with no phone held, and then with each of these held in turn. */
  const nextPage = async (serials: string[], folded = false) => {
    vi.resetModules();

    const { SendToPhone: Next } = await import('./search-send.js');
    const { phoneStore: store } = await import('../phone-store.js');

    const says = () =>
      [...drawn(h(Next, { folded, own: [], hidden: [], order: [] })).getElementsByTagName('p')]
        .map(({ textContent }) => textContent.trim())
        .filter((text) => text !== '📱 Send to phone');

    return [null, ...serials].map((serial) => {
      store.phone = serial === null ? null : ({ serial, name: serial } as Phone);

      return says();
    });
  };

  expect(await carry()).toBe(true);
  expect(await nextPage(['another', 'pixel', 'pixel'])).toEqual([
    ['Nothing was sent, as the page had to load again first. Try again once the phone is connected.'],
    [],
    [
      'Nothing was sent, as the page had to load again first. Press Send once more.',
      expect.stringMatching(/^Sends 1 filter, /),
    ],
    [],
  ]);

  // The page after that one asks for nothing.
  expect(await nextPage(['pixel'])).toEqual([[], []]);

  // A dialog opened in a folded panel could not be seen.
  expect(await carry()).toBe(true);
  expect((await nextPage(['pixel'], true))[1]).toEqual([]);
});

test('Send can be reached while it is off, does nothing and is described by why', () => {
  onTestFinished(() => {
    phoneStore.phone = null;
  });

  const demo = holding(DEMO_SERIAL);

  press(demo.getElementsByTagName('button')[0] as Element);

  const form = demo.getElementsByTagName('form')[0] as Element;
  const button = [...form.getElementsByTagName('button')].find(({ textContent }) => textContent === 'Send');
  const note = [...form.getElementsByTagName('p')].find((one) => one.getAttribute('id') === 'sendingNote');
  const said = note?.getElementsByTagName('span')[0];

  expect(button?.hasAttribute('disabled')).toBe(false);
  expect(button?.getAttribute('aria-disabled')).toBe('true');
  expect(button?.getAttribute('aria-describedby')).toBe('sendingNote');
  expect(said?.getAttribute('role')).toBe('status');
  expect(said?.textContent).toBe('Pick at least one to send.');

  // As Enter on a tick box has the browser do.
  send(form, { type: 'submit', preventDefault() {} });
  expect(phoneStore.busy).toBe(0);
  expect(form.getElementsByTagName('fieldset')).toHaveLength(1);

  const apex = [...form.getElementsByTagName('label')].find(({ textContent }) => textContent === 'Apex');

  // How long it takes is there to read, and not said again at each tick.
  send(apex?.getElementsByTagName('input')[0] as Element, { type: 'change', currentTarget: { checked: true } });
  expect(button?.getAttribute('aria-disabled')).toBe('false');
  expect(said?.textContent).toBe('');
  expect(note?.textContent).toMatch(/^Sends 1 filter, which takes/);
});
