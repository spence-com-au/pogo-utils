/** What Send to phone says beside its button of the last send, read off it as it is drawn. */

import { h } from 'preact';
import { expect, onTestFinished, test, vi } from 'vitest';

import type { Phone } from '../core/browser/webusb.js';
import { DEMO_SERIAL, phoneStore } from '../phone-store.js';
import { drawn, press, send } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';
import { SendToPhone } from './search-send.js';

// The dialog opens itself and moves the focus in one, for which there is no browser here.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useLayoutEffect() {} }));

/** Holds the phone `serial` names, and draws Send to phone for it. */
function holding(serial: string) {
  phoneStore.phone = { serial, name: serial } as Phone;

  return drawn(h(SendToPhone, { own: [], hidden: [], order: [] }));
}

/** The line beside the button. */
const line = (part: Element) => part.getElementsByTagName('span')[0]?.textContent;

test('how a send ended is said for the phone it was to, and not for another', async () => {
  installFakeStorage();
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
