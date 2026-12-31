/**
 * What the phone panel and the read bar say of the reader's Pokémon, read off them as they are drawn.
 */

import { h, options } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { ReloadHeldOff } from './chunks.js';
import { DEMO_SERIAL } from './demo-serial.js';
import { inventoryStore } from './inventory-store.js';
import { phoneStore } from './phone-store.js';
import { Phone, ReadBar, Yours } from './phone.js';
import { drawn, press, send } from './testing/drawn.js';
import { FakeStorage } from './testing/storage.js';

vi.mock('preact/hooks', async (original) => ({
  ...(await original<object>()),
  useEffect: (...effect: [() => void, unknown[]?]) => mocks.useEffect(...effect),
  useLayoutEffect() {},
}));

// A browser that can connect to a phone, as Chrome on a computer can, which the panel asks once as the page loads.
vi.hoisted(() => Object.assign(navigator, { usb: {}, userActivation: { isActive: true } }));

/** What a browser says of a chunk it could not fetch, which names a file of the site's. */
const UNFETCHED = 'Failed to fetch dynamically imported module: https://example.com/src/demo-phone-Z4XY6BJ7.js';

const mocks = vi.hoisted(() => ({
  loadChunk: vi.fn(),

  /** What the panel does once it is drawn, which nothing runs here but a test that asks to. */
  useEffect: vi.fn<(effect: () => void, deps?: unknown[]) => void>(),
}));

vi.mock('./chunks.js', async (original) => ({ ...(await original<object>()), loadChunk: mocks.loadChunk }));

/** What is drawn in the red of a failure. */
const failures = (part: Element) =>
  [...part.getElementsByTagName('span')]
    .filter((span) => span.getAttribute('class') === 'menu-failed')
    .map((span) => span.textContent.trim());

const yours = () => drawn(h(Yours, { held: null, lent: null, onForget: null }));

/**
 * Has a phone held by itself, as one the site was allowed before is, and the panel do what it does for that. Left
 * unread, there being nothing to read. For a test that has reset `useEffect`, so its calls are this panel's.
 */
function autoHeld() {
  const phone = { serial: '1', name: 'Pixel 8' };

  /** Runs what the panel does for whatever is first among `deps`. */
  const follow = (first: unknown) =>
    mocks.useEffect.mock.calls.filter(([, deps]) => deps?.[0] === first).forEach(([effect]) => effect());

  onTestFinished(() => void Object.assign(phoneStore, { phone: null, unread: null }));
  follow(phoneStore);
  Object.assign(phoneStore, { phone, unread: phone.serial });
  phoneStore.emit();
  follow(phone);
}

beforeEach(() => {
  mocks.loadChunk.mockReset();

  // No connection to fetch what the panel loads only once it is wanted.
  mocks.loadChunk.mockRejectedValue(new Error(UNFETCHED));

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

test.each([
  ['the demo phone', 'is', DEMO_SERIAL, 'MADEUPSERIAL'],
  ['a real phone', 'is not', 'MADEUPSERIAL', undefined],
])('once %s is disconnected, a real one %s held by itself', async (name, _, serial, held) => {
  /** A phone held with `serial`, as far as the panel asks of one. */
  const phone = { name, serial, close: () => Promise.resolve(), disconnected: new Promise(() => {}) };
  const reconnect = (wanted: string) => Promise.resolve({ ...phone, serial: wanted });

  vi.stubGlobal('navigator', { usb: { getDevices: () => Promise.resolve([{ serialNumber: 'MADEUPSERIAL' }]) } });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  mocks.loadChunk.mockResolvedValue({ reconnect, phoneRows: () => new Promise(() => {}) });
  vi.resetModules();

  const { phoneStore: store } = await import('./phone-store.js');

  Object.assign(store, { phone });

  const bar = drawn(h((await import('./phone.js')).Phone, null));
  const labelled = (tag: string, label: string) =>
    [...bar.getElementsByTagName(tag)].find(({ textContent }) => textContent.includes(label)) as Element;

  press(labelled('button', '📱'));
  press(labelled('button', 'Disconnect'));
  expect(store.phone).toBeNull();

  // The real one has been plugged in all along, so nothing but the press says to look for it.
  await new Promise((resolve) => setTimeout(resolve));
  expect(store.phone?.serial).toBe(held);

  // Ticked, it has auto-hold try at once, as a phone plugged in does.
  const tick = labelled('label', 'Connect automatically').getElementsByTagName('input')[0] as Element;

  send(tick, { type: 'change', currentTarget: { checked: true } });
  await new Promise((resolve) => setTimeout(resolve));
  expect(store.phone?.serial).toBe(held);
});

/** The panel, opened, with what presses a button in it and what waits for it to say `line` and no other. */
function openPanel() {
  const bar = drawn(h(Phone, null));

  const pressed = (name: string) =>
    press([...bar.getElementsByTagName('button')].findLast(({ textContent }) => textContent.includes(name)) as Element);

  const says = async (line: string) => {
    options.debounceRendering = (redraw) => redraw();

    await vi.waitFor(() =>
      expect(
        [...bar.getElementsByTagName('p')]
          .filter((p) => p.getAttribute('role') === 'alert')
          .map(({ textContent }) => textContent),
      ).toEqual([line]),
    );
  };

  pressed('📱');

  return { bar, pressed, says };
}

/** What goes to the console, kept off the test's own output. */
function quiet() {
  const logged = vi.spyOn(console, 'error').mockReturnValue();

  onTestFinished(() => logged.mockRestore());

  return logged;
}

test.each([
  ['Connect', 'Could not connect.'],
  ['Try the demo phone', 'Could not start the demo.'],
])('%s says what to do where it could not be fetched, without the browser’s own words', async (name, failed) => {
  const logged = quiet();
  const { pressed, says } = openPanel();

  pressed(name);
  await says(`${failed} Check your connection and try again.`);
  expect(logged).toHaveBeenCalledWith(expect.stringContaining(UNFETCHED));

  // An update took it away with a battle running, which a reload would end.
  mocks.loadChunk.mockRejectedValue(new ReloadHeldOff(UNFETCHED));
  pressed(name);
  await says(`${failed} Try again once the phone is free.`);
});

test.each([
  ['Connect', ['The page had to load again first. Press Connect once more.']],
  ['Try the demo phone', []],
])('a page that %s had load itself again opens the panel, and the one after it does not', async (name, asked) => {
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  vi.stubGlobal('sessionStorage', new FakeStorage());
  vi.stubGlobal('document', { body: {} });
  quiet();
  openPanel().pressed(name);
  await vi.waitFor(() => expect(mocks.loadChunk).toHaveBeenCalled());

  // An update took the chunk away, so `loadChunk` asks for the press to be kept and loads the page again.
  const [, carry] = mocks.loadChunk.mock.lastCall as [unknown, () => Promise<boolean>];

  expect(await carry()).toBe(true);

  /** The panel as the next page is first drawn, by what it alerts to, or null where it is shut. */
  const nextPage = async () => {
    vi.resetModules();

    const bar = drawn(h((await import('./phone.js')).Phone, null));
    const alerts = [...bar.getElementsByTagName('p')].filter((p) => p.getAttribute('role') === 'alert');

    return bar.getElementsByTagName('section').length === 0 ? null : alerts.map(({ textContent }) => textContent);
  };

  expect(await nextPage()).toEqual(asked);
  expect(await nextPage()).toBeNull();
});

test('an export the page had to load again for opens the panel over the page, wherever the reader is on it', () => {
  onTestFinished(() => {
    vi.unstubAllGlobals();
    inventoryStore.resumed = false;
  });
  vi.stubGlobal('document', { body: {} });
  inventoryStore.resumed = true;
  mocks.useEffect.mockReset();

  const bar = drawn(h(Phone, null));
  const panels = () =>
    [...bar.getElementsByTagName('div')]
      .map((part) => part.getAttribute('class'))
      .filter((name) => name?.startsWith('menu-panel'));

  expect(panels()).toEqual([]);

  // Only what goes by whether an export was carried over, as the rest wants a browser.
  options.debounceRendering = (redraw) => redraw();
  mocks.useEffect.mock.calls
    .filter(([, deps]) => deps?.length === 1 && deps[0] === true)
    .forEach(([effect]) => effect());
  expect(panels()).toEqual(['menu-panel floating']);
});

test('a phone that refuses the connection says why', async () => {
  const { pressed, says } = openPanel();

  mocks.loadChunk.mockResolvedValue({ connect: () => Promise.reject(new Error('the phone is in use')) });
  pressed('Connect');
  await says('Could not connect: the phone is in use');
});

test.each([
  ['a chooser closed with nothing picked', () => null, 'Phone not listed? Check that USB debugging is on.'],
  [
    'a phone that refuses the connection',
    () => Promise.reject(new Error('it is in use')),
    'Could not connect: it is in use',
  ],
])('%s has its say until a phone is held', async (_, connect, said) => {
  mocks.useEffect.mockReset();

  const { bar, pressed, says } = openPanel();
  const links = [...bar.getElementsByTagName('a')].map((link) => [link.textContent, link.getAttribute('href')]);

  expect(links).toEqual([['USB debugging', 'https://developer.android.com/studio/debug/dev-options']]);

  mocks.loadChunk.mockResolvedValue({ connect });
  pressed('Connect');
  await says(said);

  autoHeld();
  expect([...bar.getElementsByTagName('p')].filter((p) => p.getAttribute('role') === 'alert')).toEqual([]);
});

test('a phone a battle gave back while the chooser was open leaves nothing to check', async () => {
  const { bar, pressed, says } = openPanel();
  let dismiss = () => {};
  const chooser = new Promise<null>((resolve) => {
    dismiss = () => resolve(null);
  });

  onTestFinished(() => void Object.assign(phoneStore, { phone: null }));
  mocks.loadChunk.mockResolvedValue({ connect: () => chooser });
  pressed('Connect');
  await says('Pick the phone in the browser’s chooser, then allow USB debugging on it…');

  Object.assign(phoneStore, { phone: { serial: '1', name: 'Pixel 8' } });
  dismiss();
  await vi.waitFor(() =>
    expect([...bar.getElementsByTagName('p')].filter((p) => p.getAttribute('role') === 'alert')).toEqual([]),
  );
});

test('a Forget whose marks could not be looked up deletes nothing and says what to do, a phone held or not', async () => {
  mocks.useEffect.mockReset();

  const cleared = vi.spyOn(inventoryStore, 'clear').mockResolvedValue();
  const { bar, pressed, says } = openPanel();
  const question = [...bar.getElementsByTagName('dialog')].at(-1) as Element;

  quiet();
  onTestFinished(() => cleared.mockRestore());
  Object.assign(question, { close() {} });
  send(question.getElementsByTagName('input')[0] as Element, { type: 'change', currentTarget: { checked: true } });
  pressed('Forget');
  await says('Could not forget these Pokémon. Check your connection and try again.');
  expect(cleared).not.toHaveBeenCalled();

  autoHeld();
  await says('Could not forget these Pokémon. Check your connection and try again.');
});

test('Forget asks about one Pokémon as one, whether or not its trainer is known', () => {
  /** The question's heading, what is under it and its tick box. */
  const asks = (name: string | null, rows: number) => {
    Object.assign(inventoryStore, { rows: Array(rows).fill({}), trainer: name && { name } });

    const question = [...drawn(h(Phone, null)).getElementsByTagName('dialog')].at(-1) as Element;

    return ['h2', 'p', 'label'].map((tag) => question.getElementsByTagName(tag)[0]?.textContent);
  };

  onTestFinished(() => void Object.assign(inventoryStore, { trainer: null }));
  inventoryStore.folder = null;

  const ONE = [
    'It goes from this browser, in every tab. You can open the export again to bring this Pokémon back. The Pokédex ' +
      'keeps its marks.',
    'Take off the marks for this Pokémon too, even ones you made yourself',
  ];

  expect(asks(null, 1)).toEqual(['Forget this Pokémon?', ...ONE]);
  expect(asks('Ash', 1)).toEqual(['Forget Ash’s 1 Pokémon?', ...ONE]);
  expect(asks(null, 2)).toEqual([
    'Forget these 2 Pokémon?',
    'They go from this browser, in every tab. You can open the export again to bring these Pokémon back. The Pokédex ' +
      'keeps its marks.',
    'Take off the marks for these Pokémon too, even ones you made yourself',
  ]);

  inventoryStore.folder = { name: 'PGSharp', asks: true };
  expect(asks(null, 1)[1]).toBe(
    'It goes from this browser, in every tab, and so does the folder PGSharp saves in. You can choose the folder ' +
      'again to bring this Pokémon back. The Pokédex keeps its marks.',
  );
});

/**
 * The phone button's name, whether it has a dot, and all its panel says once a press opens it. The panel asks what the
 * browser is as the page loads, so each is a page loaded afresh.
 */
async function opened() {
  vi.resetModules();

  const bar = drawn(h((await import('./phone.js')).Phone, null));
  const toggle = bar.getElementsByTagName('button')[0] as Element;
  const dot = [...toggle.getElementsByTagName('span')].some((span) => span.getAttribute('class') === 'phone-dot');

  press(toggle);

  const panel = [...bar.getElementsByTagName('div')].find((div) => div.getAttribute('class') === 'menu-panel');

  return { name: toggle.getAttribute('aria-label'), dot, panel: panel?.textContent };
}

test('a computer is offered a phone to connect, and then its Pokémon', async () => {
  expect(await opened()).toEqual({
    name: 'No phone connected',
    dot: true,
    panel: expect.stringMatching(
      /^No phone connectedPlug in an Android phone .*ConnectTry the demo phone.*Your Pokémon *Connect a phone or open /,
    ) as unknown,
  });
});

test('a phone is offered its Pokémon and the demo phone, and no phone to connect', async () => {
  // Chrome on Android, which has WebUSB and can keep a folder picked.
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 10; K)', maxTouchPoints: 5, usb: {} });
  vi.stubGlobal('showDirectoryPicker', () => {});
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });

  expect(await opened()).toEqual({
    name: 'Your Pokémon',
    dot: false,
    panel: expect.stringMatching(
      /^Your Pokémon *Choose the folder PGSharp saves PGSStats.json in\. ?The file stays in this browser and is sent nowhere\.Turn on the inventory export .*Choose folderTry the demo phone$/,
    ) as unknown,
  });
});

test('the export in the folder is said to be read again only where it was read before', () => {
  expect(yours().textContent).toContain('Press Refresh to read PGSStats.json again.');

  inventoryStore.rows = null;
  expect(yours().textContent).toContain('Press Refresh to read PGSStats.json.');
});

test('how to get the export is said until there is one, or a read says what went wrong', () => {
  const HOW =
    'Turn on the inventory export in PGSharp’s settings first. It saves the file in the folder you choose there.';

  expect(yours().textContent).not.toContain(HOW);

  Object.assign(inventoryStore, { rows: null, folder: null });
  expect(yours().textContent).toContain(HOW);

  inventoryStore.status = { state: 'failed', reason: 'The folder Download has no PGSStats.json.' };
  expect(yours().textContent).not.toContain(HOW);
});

test('where the file goes is said before one is opened and after', () => {
  const STAYS = 'The file stays in this browser and is sent nowhere.';

  expect(yours().textContent).toContain(STAYS);

  Object.assign(inventoryStore, { rows: null, folder: null });
  expect(yours().textContent).toContain(STAYS);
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
