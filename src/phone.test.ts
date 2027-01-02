/**
 * What the phone panel and the read bar say of the reader's Pokémon, read off them as they are drawn, and what the
 * panel's buttons do to the phone and to what is kept of it.
 */

import { IDBFactory } from 'fake-indexeddb';
import { h, options } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { storeAutoHold } from './auto-hold.js';
import { keepAwake } from './battle/awake.js';
import { ReloadHeldOff } from './chunks.js';
import { DEMO_SERIAL } from './demo-serial.js';
import { inventoryStore } from './inventory-store.js';
import { phoneStore } from './phone-store.js';
import { Phone, ReadBar, Yours } from './phone.js';
import { markHeld } from './pokedex/held.js';
import { MARKS_TRAINER } from './pokedex/marks-trainer.js';
import { loadMarks } from './pokedex/marks.js';
import { MODES } from './pokedex/state.js';
import { drawn, press, send } from './testing/drawn.js';
import { ROWS } from './testing/export.js';
import { marksOf } from './testing/marks.js';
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

/** Runs what the panel drawn since `useEffect` was last reset does for whatever is first among an effect's `deps`. */
const follow = (first: unknown) =>
  mocks.useEffect.mock.calls.filter(([, deps]) => deps?.[0] === first).forEach(([effect]) => effect());

/**
 * Has a phone held by itself, as one the site was allowed before is, and the panel do what it does for that. Left
 * unread, there being nothing to read. For a test that has reset `useEffect`, so its calls are this panel's.
 */
function autoHeld() {
  const phone = { serial: '1', name: 'Pixel 8' };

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

test('the Pokédex is said to be marked from them only once it is, and with what each of its tabs is for', () => {
  const [, ...kinds] = MODES.map(({ label }) => label);
  const MARKED = `${new Intl.ListFormat('en-AU').format(kinds)} ones are marked on the Pokédex.`;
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

/** The panel, opened, with what presses a button in it or ticks a box, what it alerts to and what waits for that. */
function openPanel(Panel = Phone) {
  const bar = drawn(h(Panel, null));
  const named = (tag: string, name: string) =>
    [...bar.getElementsByTagName(tag)].findLast(({ textContent }) => textContent.includes(name)) as Element;

  /** Has the panel drawn again for whatever comes of a press later, which `send` stops. */
  const live = () => {
    options.debounceRendering = (redraw) => redraw();
  };

  const pressed = (name: string) => {
    press(named('button', name));
    live();
  };

  const tick = (name: string, checked = true) => {
    send(named('label', name).getElementsByTagName('input')[0] as Element, {
      type: 'change',
      currentTarget: { checked },
    });
    live();
  };

  const alerts = () =>
    [...bar.getElementsByTagName('p')]
      .filter((p) => p.getAttribute('role') === 'alert')
      .map(({ textContent }) => textContent);

  const says = (line: string) => vi.waitFor(() => expect(alerts()).toEqual([line]));

  pressed('📱');

  return { bar, pressed, tick, alerts, says };
}

/** Everything under way done with, but for what a test holds back. */
const settled = () => new Promise((resolve) => setTimeout(resolve));

/** A phone as far as the panel asks of one. */
const phoneOf = (serial = 'MADEUPSERIAL') => ({
  name: 'Pixel 8',
  serial,
  transport: { state: vi.fn(), shell: vi.fn(() => Promise.resolve(new Uint8Array())), screencap: vi.fn() },
  spawn: vi.fn(),
  close: vi.fn(() => Promise.resolve()),
  disconnected: new Promise<void>(() => {}),
});

/**
 * The panel of a page loaded afresh, opened, with the stores it goes by: for a test of auto-hold, of which the page has
 * one. `plugged` lists the phones plugged in that this site was allowed before, and `automatic` is whether the reader
 * left Connect automatically on. The chunk that reaches a phone answers with `webusb`.
 */
async function freshPanel({ automatic = true, webusb = {} } = {}) {
  const plugged = [{ serialNumber: 'MADEUPSERIAL' }];
  const storage = new FakeStorage();

  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('navigator', {
    usb: { getDevices: () => Promise.resolve(plugged) },
    userActivation: { isActive: true },
  });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  storeAutoHold(automatic);
  mocks.loadChunk.mockResolvedValue({
    reconnect: (serial: string) => Promise.resolve(phoneOf(serial)),
    phoneRows: () => new Promise(() => {}),
    ...webusb,
  });
  vi.resetModules();

  const { phoneStore: store } = await import('./phone-store.js');
  const { phoneTurn: turn } = await import('./phone-turn.js');

  mocks.useEffect.mockReset();

  const panel = openPanel((await import('./phone.js')).Phone);

  // Has the panel drawn again as the phone comes and goes, here or in another tab.
  [store, turn].forEach(follow);

  return { ...panel, store, turn, plugged, storage };
}

test.each([
  ['the demo phone', 'is', DEMO_SERIAL, 'MADEUPSERIAL'],
  ['a real phone', 'is not', 'MADEUPSERIAL', undefined],
])('once %s is disconnected, a real one %s held by itself', async (_, __, serial, held) => {
  const { bar, store, pressed, tick } = await freshPanel();
  const phone = phoneOf(serial);

  await store.hold(phone);
  expect(bar.textContent).not.toContain('No phone connected');
  pressed('Disconnect');
  expect(bar.textContent).toContain('No phone connected');
  expect(store.phone).toBeNull();
  expect(phone.close).toHaveBeenCalledOnce();

  // The real one has been plugged in all along, so nothing but the press says to look for it.
  await settled();
  expect(store.phone?.serial).toBe(held);

  // Ticked, it has auto-hold try at once, as a phone plugged in does.
  tick('Connect automatically');
  await settled();
  expect(store.phone?.serial).toBe(held);
});

test('Connect automatically holds a phone plugged in already as it is turned on, and leaves it once off', async () => {
  const { store, tick, alerts, storage } = await freshPanel({ automatic: false });

  tick('Connect automatically');
  await settled();
  expect(store.phone?.serial).toBe('MADEUPSERIAL');
  expect(storage.snapshot()).toEqual({ 'phone:auto-hold': 'true' });

  tick('Connect automatically', false);
  expect(store.phone?.serial).toBe('MADEUPSERIAL');
  expect(storage.snapshot()).toEqual({ 'phone:auto-hold': 'false' });
  expect(alerts()).toEqual([]);
});

test('Connect automatically works until the page is closed where the browser could not save it, and says so', async () => {
  const { store, tick, alerts, storage } = await freshPanel({ automatic: false });

  storage.refusesWrites = true;
  tick('Connect automatically');
  expect(alerts()).toEqual(['This browser could not save that, so it lasts until you close the page.']);
  await settled();
  expect(store.phone?.serial).toBe('MADEUPSERIAL');
});

test('Connect holds the phone picked and reads its export, one read off that phone before or not', async () => {
  const phone = phoneOf();
  const phoneRows = vi.fn(() => Promise.resolve({ reason: 'the phone has no export' }));
  const { store, pressed, alerts } = await freshPanel({ webusb: { connect: () => Promise.resolve(phone), phoneRows } });

  pressed('Connect');
  await settled();
  expect(store.phone).toBe(phone);
  expect(phoneRows).toHaveBeenCalledExactlyOnceWith(phone);
  expect(alerts()).toEqual([]);

  // The Pokémon are read by themselves only off a phone they were not read off last, so the press is what reads these.
  pressed('Disconnect');
  pressed('Connect');
  await settled();
  expect(store.phone).toBe(phone);
  expect(phoneRows).toHaveBeenCalledTimes(2);
});

test('Connect puts back the stay-awake setting a battle left changed, and says where it could not', async () => {
  const phone = phoneOf();
  const { shell } = phone.transport;
  const { store, pressed, alerts, says } = await freshPanel({ webusb: { connect: () => Promise.resolve(phone) } });

  // A battle whose tab was closed mid-run, so nothing put back the 1 it found.
  vi.stubGlobal('indexedDB', new IDBFactory());
  shell.mockResolvedValueOnce(new TextEncoder().encode('1\n'));
  await keepAwake(phone.serial, phone.transport, () => {});

  shell.mockClear();
  shell.mockRejectedValueOnce(new Error('the phone was unplugged'));
  pressed('Connect');
  await says('Could not restore the stay-awake setting a battle changed: the phone was unplugged.');
  expect(store.phone).toBe(phone);

  pressed('Disconnect');
  pressed('Connect');
  await vi.waitFor(() => expect(shell).toHaveBeenCalledTimes(2));
  expect(shell).toHaveBeenLastCalledWith(['settings', 'put', 'global', 'stay_on_while_plugged_in', '1']);
  await settled();
  expect(alerts()).toEqual([]);
});

/**
 * The panel of a tab with Connect automatically off while another tab holds the phone, on a clock the test moves. The
 * turn comes here as it is claimed, whether or not the phone follows.
 */
async function heldElsewhere() {
  const panel = await freshPanel({ automatic: false });
  const { turn } = panel;
  const claim = vi.spyOn(turn, 'claim').mockImplementation(() => {
    Object.assign(turn, { mine: true, elsewhere: null }).emit();

    return Promise.resolve();
  });

  Object.assign(turn, { mine: false, elsewhere: { name: 'Pixel 8', lent: false, busy: false, unread: null } }).emit();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });

  return { ...panel, claim };
}

test('Use here moves the phone from the tab that holds it, even with Connect automatically off', async () => {
  const { store, pressed, alerts } = await heldElsewhere();

  pressed('Use here');
  expect(alerts()).toEqual(['Moving the phone to this tab…']);

  await vi.advanceTimersByTimeAsync(0);
  expect(store.phone?.serial).toBe('MADEUPSERIAL');
  expect(alerts()).toEqual([]);
});

test('Use here says the phone did not come in time, and then leaves it to Connect', async () => {
  const { store, plugged, pressed, alerts } = await heldElsewhere();
  const [pixel] = plugged.splice(0);

  pressed('Use here');
  await vi.advanceTimersByTimeAsync(9_999);
  expect(alerts()).toEqual(['Moving the phone to this tab…']);

  await vi.advanceTimersByTimeAsync(1);
  expect(alerts()).toEqual(['Could not move the phone to this tab. Press Connect to pick it.']);

  // Letting the demo phone go looks for a real one, which Connect automatically being off now has it leave alone.
  plugged.push(pixel as (typeof plugged)[0]);
  await store.hold(phoneOf(DEMO_SERIAL));
  pressed('Disconnect');
  await vi.advanceTimersByTimeAsync(0);
  expect(store.phone).toBeNull();
});

test('Use here says why the browser would not let this tab have the phone', async () => {
  const { store, claim, pressed, alerts } = await heldElsewhere();

  claim.mockRejectedValue(new Error('the browser refused the lock'));
  pressed('Use here');
  await vi.advanceTimersByTimeAsync(0);
  expect(alerts()).toEqual(['Could not move the phone to this tab: the browser refused the lock.']);
  expect(store.phone).toBeNull();
});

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
  await says('Could not connect: the phone is in use.');
});

test.each([
  ['a chooser closed with nothing picked', () => null, 'Phone not listed? Check that USB debugging is on.'],
  [
    'a phone that refuses the connection',
    () => Promise.reject(new Error('it is in use')),
    'Could not connect: it is in use.',
  ],
])('%s has its say until a phone is held', async (_, connect, said) => {
  mocks.useEffect.mockReset();

  const { bar, pressed, alerts, says } = openPanel();
  const links = [...bar.getElementsByTagName('a')].map((link) => [link.textContent, link.getAttribute('href')]);

  expect(links).toEqual([['USB debugging', 'https://developer.android.com/studio/debug/dev-options']]);

  mocks.loadChunk.mockResolvedValue({ connect });
  pressed('Connect');
  await says(said);

  autoHeld();
  expect(alerts()).toEqual([]);
});

test('a phone a battle gave back while the chooser was open leaves nothing to check', async () => {
  const { pressed, alerts, says } = openPanel();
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
  await vi.waitFor(() => expect(alerts()).toEqual([]));
});

test('a Forget whose marks could not be looked up deletes nothing and says what to do, a phone held or not', async () => {
  mocks.useEffect.mockReset();

  const cleared = vi.spyOn(inventoryStore, 'clear').mockResolvedValue();
  const { bar, pressed, tick, says } = openPanel();

  quiet();
  onTestFinished(() => cleared.mockRestore());
  Object.assign(bar.getElementsByTagName('dialog')[0] as Element, { close() {} });
  tick('Take off every mark');
  pressed('Forget');
  await says('Could not forget these Pokémon. Check your connection and try again.');
  expect(cleared).not.toHaveBeenCalled();

  autoHeld();
  await says('Could not forget these Pokémon. Check your connection and try again.');
});

/** The panel over Pokémon whose marks are on the Pokédex, once Forget has asked its question, with what confirms it. */
function forgetting() {
  const storage = new FakeStorage();

  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('StorageEvent', Event);
  vi.stubGlobal('dispatchEvent', () => true);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  mocks.loadChunk.mockImplementation((load: () => unknown) => load());
  inventoryStore.rows = ROWS;
  markHeld(ROWS, { name: 'Ash' });

  const { bar, pressed, ...panel } = openPanel();
  const question = { showModal: vi.fn(), close: vi.fn() };
  const offered = [...bar.getElementsByTagName('button')].find(({ textContent }) => textContent === 'Forget');

  Object.assign(bar.getElementsByTagName('dialog')[0] as Element, question);
  press(offered as Element);
  expect(question.showModal).toHaveBeenCalledOnce();
  expect(inventoryStore.rows).toBe(ROWS);

  const confirm = async () => {
    const cleared = vi.spyOn(inventoryStore, 'clear');

    onTestFinished(() => cleared.mockRestore());

    // The question's own Forget, the last of the two.
    pressed('Forget');
    expect(question.close).toHaveBeenCalledOnce();

    // The marks go after the Pokémon, where they are to go.
    await vi.waitFor(() => expect(cleared).toHaveBeenCalledOnce());
    await cleared.mock.results[0]?.value;
    await settled();
    expect(inventoryStore.rows).toBeNull();
  };

  return { ...panel, storage, confirm };
}

test('Forget deletes the reader’s Pokémon once they confirm it, and leaves the Pokédex its marks', async () => {
  const { alerts, confirm } = forgetting();
  const before = loadMarks();

  expect(before).not.toEqual(marksOf());
  await confirm();
  expect(loadMarks()).toEqual(before);
  expect(alerts()).toEqual([]);
});

test('Forget takes the export’s marks off the Pokédex too where asked', async () => {
  const { tick, alerts, confirm } = forgetting();

  tick('Take off every mark');
  await confirm();
  expect(loadMarks()).toEqual(marksOf());
  expect(alerts()).toEqual([]);
});

test('Forget says where the browser could not take the marks off', async () => {
  const { storage, tick, alerts, confirm } = forgetting();

  storage.refusesWrites = true;
  tick('Take off every mark');
  await confirm();
  expect(alerts()).toEqual(['This browser could not take the marks off the Pokédex.']);
});

test('the export marks Forget left are still there to forget, which lets another trainer’s export in', async () => {
  const { storage, confirm } = forgetting();

  await confirm();
  expect(storage.getItem(MARKS_TRAINER)).toBe('"Ash"');

  inventoryStore.folder = null;

  const { bar, pressed, alerts } = openPanel();
  const question = bar.getElementsByTagName('dialog')[0] as Element;

  Object.assign(question, { showModal() {}, close() {} });
  pressed('Forget');
  expect(['h2', 'p', 'label'].map((tag) => question.getElementsByTagName(tag)[0]?.textContent)).toEqual([
    'Forget Ash’s Pokédex marks?',
    'Every mark the export made goes, even ones you made yourself. You can then open another trainer’s export.',
    undefined,
  ]);

  press([...question.getElementsByTagName('button')].at(-1) as Element);
  await vi.waitFor(() => expect(loadMarks()).toEqual(marksOf()));
  expect(storage.getItem(MARKS_TRAINER)).toBe('null');
  expect(alerts()).toEqual([]);
  expect(openPanel().bar.textContent).not.toContain('Ash');
});

test('an export refused opens the panel to say so, as an alert', () => {
  const refused = { state: 'failed', reason: 'This site has Ash’s data.', refused: true } as const;

  inventoryStore.status = refused;
  mocks.useEffect.mockReset();

  const bar = drawn(h(Phone, null));
  const alerts = () =>
    [...bar.getElementsByTagName('span')]
      .filter((part) => part.getAttribute('role') === 'alert')
      .map(({ textContent }) => textContent);

  expect(alerts()).toEqual([]);

  options.debounceRendering = (redraw) => redraw();
  follow(refused);
  expect(alerts()).toEqual([refused.reason]);
});

/** What Forget's box says. */
const UNMARK =
  'Take off every mark the export made too, even ones you made yourself. Do this to start over with another trainer.';

test('Forget asks about one Pokémon as one, whether or not its trainer is known', () => {
  /** The question's heading, what is under it and its tick box. */
  const asks = (name: string | null, rows: number) => {
    Object.assign(inventoryStore, { rows: Array(rows).fill({}), trainer: name && { name } });

    const question = drawn(h(Phone, null)).getElementsByTagName('dialog')[0] as Element;

    return ['h2', 'p', 'label'].map((tag) => question.getElementsByTagName(tag)[0]?.textContent);
  };

  onTestFinished(() => void Object.assign(inventoryStore, { trainer: null }));
  inventoryStore.folder = null;

  const ONE = [
    'It goes from this browser, in every tab. You can open the export again to bring this Pokémon back. The Pokédex ' +
      'keeps its marks.',
    UNMARK,
  ];

  expect(asks(null, 1)).toEqual(['Forget this Pokémon?', ...ONE]);
  expect(asks('Ash', 1)).toEqual(['Forget Ash’s 1 Pokémon?', ...ONE]);
  expect(asks(null, 2)).toEqual([
    'Forget these 2 Pokémon?',
    'They go from this browser, in every tab. You can open the export again to bring these Pokémon back. The Pokédex ' +
      'keeps its marks.',
    UNMARK,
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
      /^Your Pokémon *Choose the folder PGSharp saves PGSStats.json in\. ?The file stays in this browser unless you back it up\.Turn on the inventory export .*Choose folderTry the demo phone$/,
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
  const STAYS = 'The file stays in this browser unless you back it up.';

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
  const reason = 'Could not read the export: it is damaged or cut short.';

  inventoryStore.status = { state: 'failed', reason };

  expect(failures(yours())).toEqual([reason]);
  expect(failures(drawn(h(ReadBar, null)))).toEqual([reason]);
});

test('so is a read the browser could not save, and that alone', () => {
  inventoryStore.unkept = true;

  expect(failures(yours())).toEqual(['This browser could not save them, so they last until you close the page.']);
});

test('the file is said to stay in the browser unless the browser could not save it', () => {
  const STAYS = 'The file stays in this browser unless you back it up.';

  expect(yours().textContent).toContain(STAYS);

  inventoryStore.unkept = true;
  expect(yours().textContent).not.toContain(STAYS);
});

test('no file is mentioned under the demo phone’s Pokémon, whether or not the reader has some of their own', () => {
  const madeUp = vi.spyOn(inventoryStore, 'madeUp', 'get').mockReturnValue(true);
  const ownWaiting = vi.spyOn(inventoryStore, 'ownWaiting', 'get').mockReturnValue(false);

  onTestFinished(() => {
    madeUp.mockRestore();
    ownWaiting.mockRestore();
  });

  expect(yours().textContent).not.toContain('The file');

  ownWaiting.mockReturnValue(true);
  expect(yours().textContent).not.toContain('The file');
});
