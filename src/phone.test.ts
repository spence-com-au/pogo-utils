/**
 * What the phone panel and the read bar say of the reader's Pokémon, read off them as they are drawn.
 */

import { h } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { DEMO_SERIAL } from './demo-serial.js';
import { inventoryStore } from './inventory-store.js';
import { phoneStore } from './phone-store.js';
import { Phone, ReadBar, Yours } from './phone.js';
import { drawn, press } from './testing/drawn.js';

vi.mock('preact/hooks', async (original) => ({
  ...(await original<object>()),
  useEffect() {},
  useLayoutEffect() {},
}));

/** What is drawn in the red of a failure. */
const failures = (part: Element) =>
  [...part.getElementsByTagName('span')]
    .filter((span) => span.getAttribute('class') === 'menu-failed')
    .map((span) => span.textContent.trim());

const yours = () => drawn(h(Yours, { held: null, lent: null, onForget: null }));

beforeEach(() => {
  Object.assign(inventoryStore, {
    status: { state: 'idle' },
    rows: [],
    readAt: Date.now(),
    unkept: false,
    folder: { name: 'PGSharp', asks: true },
  });
});

test('the Pokédex is said to be marked from them only once it is', () => {
  const MARKED = 'Shiny, XXL, XXS and 100% ones are marked on the Pokédex.';
  const marked = vi.spyOn(inventoryStore, 'marked', 'get').mockReturnValue(false);

  onTestFinished(() => marked.mockRestore());
  expect(yours().textContent).not.toContain(MARKED);

  marked.mockReturnValue(true);
  expect(yours().textContent).toContain(MARKED);
});

test('the demo phone’s Pokémon are named as its own, and the reader’s said to come back where some are kept', () => {
  const madeUp = vi.spyOn(inventoryStore, 'madeUp', 'get').mockReturnValue(false);
  const ownWaiting = vi.spyOn(inventoryStore, 'ownWaiting', 'get').mockReturnValue(false);
  const BACK = 'Yours come back when you disconnect the demo phone.';

  onTestFinished(() => {
    madeUp.mockRestore();
    ownWaiting.mockRestore();
  });

  const named = () => yours().getElementsByTagName('h2')[0]?.textContent;

  expect(named()).toBe('Your Pokémon');

  madeUp.mockReturnValue(true);
  expect(named()).toBe('The demo’s Pokémon');
  expect(yours().textContent).not.toContain(BACK);

  ownWaiting.mockReturnValue(true);
  expect(yours().textContent).toContain(BACK);
});

test('Forget is offered for the reader’s own Pokémon with the demo phone held, and not for the demo phone’s', () => {
  const madeUp = vi.spyOn(inventoryStore, 'madeUp', 'get').mockReturnValue(true);

  Object.assign(phoneStore, { phone: { serial: DEMO_SERIAL, name: 'Demo phone' } });
  onTestFinished(() => {
    Object.assign(phoneStore, { phone: null });
    madeUp.mockRestore();
  });

  /** The buttons in the panel, once a press on the phone button opens it. */
  const offered = () => {
    const bar = drawn(h(Phone, null));
    const buttons = bar.getElementsByTagName('button');

    press(buttons[0] as Element);

    const panel = [...bar.getElementsByTagName('section')].at(-1) as Element;

    return [...panel.getElementsByTagName('button')].map(({ textContent }) => textContent);
  };

  expect(offered()).not.toContain('Forget');

  madeUp.mockReturnValue(false);
  expect(offered()).toContain('Forget');
});

test('Pokémon that were read are not drawn as a failure', () => {
  expect(yours().textContent).toContain('0 Pokémon, read just now.');
  expect(failures(yours())).toEqual([]);
  expect(failures(drawn(h(ReadBar, null)))).toEqual([]);
});

test('a read that failed is, in the panel and on the read bar', () => {
  const reason = 'could not read the export: it is damaged or cut short.';

  inventoryStore.status = { state: 'failed', reason };

  expect(failures(yours())).toEqual([reason]);
  expect(failures(drawn(h(ReadBar, null)))).toEqual([reason]);
});

test('so is a read the browser could not save, and that alone', () => {
  inventoryStore.unkept = true;

  expect(failures(yours())).toEqual(['This browser could not save them, so they last until you close the page.']);
});
