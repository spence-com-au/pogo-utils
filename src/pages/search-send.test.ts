/**
 * What Send to phone says beside its button of the last send, what its dialog says as a send goes, while Send is off
 * and of what the game already has, what Stop and Hide do, and whether the browser asks before a reload or a closed tab
 * ends a send partway.
 */

import { IDBFactory } from 'fake-indexeddb';
import { h, options, render } from 'preact';
import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';

import type { Phone } from '../core/browser/webusb.js';
import { phoneRows, textRows } from '../inventory-read.js';
import { inventoryStore } from '../inventory-store.js';
import { DEMO_SERIAL, phoneStore } from '../phone-store.js';
import { ownKey, storePicked, type OwnFilter } from '../search/filters.js';
import { emptyState, toFragment } from '../search/link.js';
import { drawn, press, send, spoken } from '../testing/drawn.js';
import { treeOf } from '../testing/search.js';
import { FakeStorage, installFakeStorage } from '../testing/storage.js';
import type { GameFavourite } from '../inventory/snapshot.mjs';
import { MOST_FAVOURITES } from '../tools/search/most-favourites.mjs';
import { phoneFavourites } from '../tools/search/saved.mjs';
import { Unnamed } from '../tools/search/unnamed.mjs';
import { SendToPhone } from './search-send.js';

const mocks = vi.hoisted(() => ({
  loadChunk: vi.fn((load: () => Promise<unknown>) => load()),
  useEffect: vi.fn(),
}));

// The dialog opens itself and moves the focus in one, for which there is no browser here.
vi.mock('preact/hooks', async (original) => ({
  ...(await original<object>()),
  useEffect: mocks.useEffect,
  useLayoutEffect() {},
}));

// What a send loads to walk a real phone, none of which has a phone here.
vi.mock('../tools/search/saved.mts', () => ({ phoneFavourites: vi.fn() }));
vi.mock('../core/ocr.mts', () => ({ useEngine() {} }));
vi.mock('../core/browser/ocr.js', () => ({ wasmEngine: () => ({ terminate() {} }) }));
vi.mock('../core/browser/held-shell.js', () => ({ heldShell: async () => ({ close() {} }) }));
vi.mock('../tools/adb/views/Views.dex', () => ({ default: new Uint8Array() }));

// What reads an export, and what marks its Pokémon on the Pokédex.
vi.mock('../inventory-read.js', () => ({ phoneRows: vi.fn(async () => ({ reason: 'gone' })), textRows: vi.fn() }));
vi.mock('../pokedex/held.js', () => ({ markHeld: () => false }));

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

/** Holds the phone `serial` names, and draws Send to phone for it, beside the reader's `own` filters. */
function holding(serial: string, own: readonly OwnFilter[] = []) {
  phoneStore.phone = { serial, name: serial } as Phone;

  return drawn(h(SendToPhone, { folded: false, own, hidden: [], order: [] }));
}

/**
 * Send to phone for the phone `serial` names, drawn again as anything it goes by changes, as on an open page, with what
 * presses a button in it and what sends the filters ticked.
 */
async function live(serial: string) {
  const { useEffect } = await vi.importActual<typeof import('preact/hooks')>('preact/hooks');

  mocks.useEffect.mockImplementation(useEffect);

  const panel = holding(serial);

  onTestFinished(() => {
    render(null, panel);
    mocks.useEffect.mockReset();
    options.debounceRendering = () => {};
    phoneStore.phone = null;
  });

  /** Draws it again for whatever comes of a press later, which `send` stops. */
  const follow = () => {
    options.debounceRendering = (redraw) => redraw();
  };

  const pressed = (name: string) => {
    press([...panel.getElementsByTagName('button')].find(({ textContent }) => textContent.includes(name)) as Element);
    follow();
  };

  const submit = () => {
    send(panel.getElementsByTagName('form')[0] as Element, { type: 'submit', preventDefault() {} });
    follow();
  };

  return { panel, pressed, submit };
}

/** The line beside the button. */
const line = (part: Element) =>
  [...part.getElementsByTagName('span')].find((one) => one.getAttribute('role') === 'status')?.textContent;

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

test('the picture on the button that opens the send is no part of its name', () => {
  onTestFinished(() => {
    phoneStore.phone = null;
  });

  Object.assign(phoneStore, { phone: { serial: 'one' } });

  const panel = drawn(h(SendToPhone, { folded: false, own: [], hidden: [], order: [] }));

  expect(spoken(panel.getElementsByTagName('button')[0] as Element)).toBe('Send to phone');
});

test('Send can be reached while it is off, does nothing and is described by why', () => {
  onTestFinished(() => {
    phoneStore.phone = null;
  });

  // Not one an earlier test sent to, whose rows would say so.
  const panel = holding('off');

  press(panel.getElementsByTagName('button')[0] as Element);

  const form = panel.getElementsByTagName('form')[0] as Element;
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

/** What a filter in the game already is said to be, and one whose name is on another search there. */
const HAS = 'Already in the game';
const NAMED = 'Name taken in the game';

/** What Special moves is said to be, where the game has neither its search nor its name. */
const SPECIAL = 'Named Special in the game';

/**
 * Has the export read off the phone with this `serial` list these favourites, as one of the day `ago` days before
 * today, or of no day it says.
 */
function exported(serial: string | null, gameFavourites: readonly GameFavourite[] | null, ago?: number) {
  const now = new Date();
  const exportedOn = ago === undefined ? null : new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago);

  Object.assign(inventoryStore, { onPhone: serial && { serial, trainer: null, gameFavourites, exportedOn } });
  inventoryStore.emit();
}

/** Send to phone's dialog, opened on the phone with this `serial` with the filters of these keys ticked. */
function dialog(serial: string, ticked: string[] = [], own: readonly OwnFilter[] = []) {
  storePicked(ticked);

  const panel = holding(serial, own);

  press(panel.getElementsByTagName('button')[0] as Element);

  return { form: panel.getElementsByTagName('form')[0] as Element, ...told(panel) };
}

/** What the dialog open in `panel` says: its line under the heading, its line over the buttons and each row's note. */
function told(panel: Element) {
  const form = panel.getElementsByTagName('form')[0] as Element;
  const [help, note] = [...form.getElementsByTagName('p')].map(({ textContent }) => textContent);

  const rows = [...form.getElementsByTagName('label')].map((row) =>
    [...row.getElementsByTagName('span')].map(({ textContent }) => textContent),
  );

  return { help, note, rows: Object.fromEntries(rows.filter(([name]) => name !== undefined)) };
}

const APEX = { name: 'Apex', query: 'lugia,ho-oh&shadow,purified&research' };
const NUNDO = { name: 'Nundo', query: '0*' };

const [APEX_KEY, NUNDO_KEY, SPECIAL_KEY, TRADEABLE_KEY] = ['apex', 'nundo', 'specialmoves', 'tradeable'].map(
  (id) => `builtin:${id}`,
) as [string, string, string, string];

/** `count` favourites that no built-in filter searches for or is named as. */
const others = (count: number) =>
  Array.from({ length: count }, (_, at) => ({ name: `Mine ${at}`, query: `cp${1000 + at}-` }));

/** One of the reader's own filters, as its search is typed. */
const mine = (label: string, typed: string): OwnFilter => ({
  label,
  fragment: toFragment({ ...emptyState(), tree: treeOf(typed) }),
});

test('a filter says the name it would get in the game where that is not its own', () => {
  onTestFinished(() => {
    phoneStore.phone = null;
  });

  const own = [
    'Great League attackers',
    'Great League tanks',
    'Pokémon to trade',
    'Fire 🔥 types',
    '🔥🎉',
    'Flabébé',
  ].map((label) => mine(label, 'pikachu'));

  expect(dialog('names', [], own).rows).toEqual({
    'All Pokémon': 'Needs no search in the game',
    'Apex': undefined,
    'Fire 🔥 types': 'Named Fire types in the game',
    'Flabébé': undefined,
    'Great League attackers': 'Named Great League in the game',
    'Great League tanks': 'Named Great League in the game',
    'Legacy moves': undefined,
    'Nundo': undefined,
    'Pokémon to trade': 'Named Pokémon to in the game',
    'Special moves': SPECIAL,
    'Tradeable': undefined,
    '🔥🎉': 'No name in the game',
  });
});

describe('a send as it goes', () => {
  const BACK = 'Going back to the map…';

  /** Everything under way done with, but for what a test holds back. */
  const settled = () => new Promise<void>((resolve) => setTimeout(resolve));

  /**
   * A send of these filters to the phone with this `serial`, whose game holds `held`, as it starts to read the game.
   * The read, each save and the walk back to the map are done with as the test calls `next`, or fail with what it
   * gives.
   */
  async function sending(serial: string, ticked: string[], held: readonly string[] = []) {
    let next: (error?: Error) => Promise<void> = settled;

    const step = () =>
      new Promise<void>((resolve, reject) => {
        next = (error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }

          return settled();
        };
      });

    const read = vi.fn(async (signal?: AbortSignal) => {
      await step();
      signal?.throwIfAborted();

      return [...held];
    });
    const save = vi.fn(step);

    vi.mocked(phoneFavourites).mockReturnValue({ read, save, close: step });
    storePicked(ticked);

    // One that a failed test leaves partway would keep the phone busy for every test after it.
    onTestFinished(async () => {
      for (let left = ticked.length + 2; left > 0; left--) {
        await next();
      }
    });

    const { panel, pressed, submit } = await live(serial);

    pressed('Send to phone');
    submit();
    await vi.waitFor(() => expect(read).toHaveBeenCalled());

    return { panel, pressed, save, next: (error?: Error) => next(error) };
  }

  /** What the dialog open in `panel` says of a send, which is said beside the button too, and the buttons it has. */
  function progress(panel: Element) {
    const form = panel.getElementsByTagName('form')[0] as Element;
    const said = form.getElementsByTagName('p')[0]?.textContent;
    const rows = [...form.getElementsByTagName('li')].map((row) =>
      [...row.getElementsByTagName('span')].map(({ textContent }) => textContent),
    );

    expect(line(panel)).toBe(said);

    return {
      said,
      rows: Object.fromEntries(rows),
      buttons: [...form.getElementsByTagName('button')].map(({ textContent }) => textContent),
    };
  }

  /** Whether the dialog's **Stop** is greyed out, as it is once pressed. */
  const isStopGreyed = (panel: Element) =>
    [...panel.getElementsByTagName('button')]
      .find(({ textContent }) => textContent === 'Stop')
      ?.getAttribute('aria-disabled') === 'true';

  test('one left alone says where it stands and where each filter does, from the read to the map', async () => {
    const { panel, next } = await sending('alone', [APEX_KEY, NUNDO_KEY, TRADEABLE_KEY], [APEX.query]);
    const buttons = ['Hide', 'Stop'];

    expect(progress(panel)).toEqual({
      said: 'Reading the game’s favourite searches…',
      rows: { Apex: 'Waiting', Nundo: 'Waiting', Tradeable: 'Waiting' },
      buttons,
    });

    await next();
    expect(progress(panel)).toEqual({
      said: 'Sending 1 of 2…',
      rows: { Apex: 'Already there', Nundo: 'Saving…', Tradeable: 'Waiting' },
      buttons,
    });

    await next();
    expect(progress(panel)).toEqual({
      said: 'Sending 2 of 2…',
      rows: { Apex: 'Already there', Nundo: 'Added', Tradeable: 'Saving…' },
      buttons,
    });

    const rows = { Apex: 'Already there', Nundo: 'Added', Tradeable: 'Added' };

    await next();
    expect(progress(panel)).toEqual({ said: BACK, rows, buttons });

    await next();
    expect(progress(panel)).toEqual({ said: '2 added, 1 already there.', rows, buttons: ['Close'] });
  });

  test('Stop lets the save under way finish, and sends nothing after it', async () => {
    const { panel, pressed, save, next } = await sending('stop', [APEX_KEY, NUNDO_KEY]);

    await next();
    expect(isStopGreyed(panel)).toBe(false);

    pressed('Stop');
    await settled();
    expect(progress(panel)).toMatchObject({
      said: 'Stopping once this one is saved…',
      rows: { Apex: 'Saving…', Nundo: 'Not sent' },
    });
    expect(isStopGreyed(panel)).toBe(true);

    const rows = { Apex: 'Added', Nundo: 'Not sent' };

    await next();
    expect(progress(panel)).toMatchObject({ said: BACK, rows });

    await next();
    expect(progress(panel)).toMatchObject({ said: 'Stopped: 1 added, 0 already there.', rows });
    expect(save).toHaveBeenCalledOnce();
  });

  test('Stop during the read sends nothing', async () => {
    const { panel, pressed, save, next } = await sending('stop early', [APEX_KEY, NUNDO_KEY]);
    const rows = { Apex: 'Not sent', Nundo: 'Not sent' };

    pressed('Stop');
    expect(progress(panel)).toMatchObject({ said: 'Stopping…', rows });

    await next();
    await next();
    expect(progress(panel)).toMatchObject({ said: 'Stopped: 0 added, 0 already there.', rows });
    expect(save).not.toHaveBeenCalled();
  });

  test('a save that fails ends it, with the filters after it not sent', async () => {
    const { panel, next } = await sending('failing', [APEX_KEY, NUNDO_KEY]);

    await next();
    await next(new Error('the game did not save it'));
    expect(progress(panel)).toMatchObject({ said: BACK, rows: { Apex: 'Failed', Nundo: 'Not sent' } });

    await next();
    expect(progress(panel)).toMatchObject({
      said: 'Sending stopped: the game did not save it.',
      rows: { Apex: 'Failed', Nundo: 'Not sent' },
    });
  });

  test.each([
    ['the read fails', [], new Error('the game did not open')],
    ['the game is full', Array.from({ length: MOST_FAVOURITES }, (_, at) => `cp${at}`), undefined],
  ])('where %s it says at once that none are sent', async (why, held, error) => {
    const { panel, save, next } = await sending(why, [APEX_KEY, NUNDO_KEY], held);
    const rows = { Apex: 'Not sent', Nundo: 'Not sent' };

    await next(error);
    expect(progress(panel)).toMatchObject({ said: BACK, rows });

    await next();
    expect(progress(panel)).toMatchObject({ said: expect.stringMatching('^Sending stopped: the game'), rows });
    expect(save).not.toHaveBeenCalled();
  });

  test('Hide shuts the dialog and leaves it going, and Send to phone opens on it again', async () => {
    const { panel, pressed, next } = await sending('hide', [APEX_KEY, NUNDO_KEY]);

    await next();
    pressed('Hide');
    expect(panel.getElementsByTagName('form')).toHaveLength(0);

    await next();
    expect(line(panel)).toBe('Sending 2 of 2…');

    pressed('Send to phone');
    expect(progress(panel)).toEqual({
      said: 'Sending 2 of 2…',
      rows: { Apex: 'Added', Nundo: 'Saving…' },
      buttons: ['Hide', 'Stop'],
    });

    await next();
    await next();
    expect(progress(panel).said).toBe('2 added, 0 already there.');
  });

  test('none begins while the phone is busy, and the dialog says to try again', async () => {
    let free = () => {};
    const using = phoneStore.using(() => new Promise<void>((resolve) => (free = resolve)));

    onTestFinished(() => {
      free();

      return using;
    });

    vi.mocked(phoneFavourites).mockClear();
    storePicked([APEX_KEY]);

    const { panel, pressed, submit } = await live('busy');

    pressed('Send to phone');
    submit();
    await settled();
    expect(progress(panel)).toEqual({
      said: 'The phone is busy. Try again once it is free.',
      rows: { Apex: 'Not sent' },
      buttons: ['Close'],
    });
    expect(phoneFavourites).not.toHaveBeenCalled();
  });
});

describe('what the game already has', () => {
  beforeEach(() => {
    // Only the day, since a send waits on what the timers do, and one long after any test above sent on.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2099, 10, 23, 9) });

    // A send has the store read a phone it has not read yet, and there is no phone here.
    vi.spyOn(inventoryStore, 'read').mockResolvedValue();
    exported(null, null);

    return () => {
      vi.useRealTimers();
      vi.mocked(inventoryStore.read).mockRestore();
      exported(null, null);
      phoneStore.phone = null;
    };
  });

  /** Sends these filters to the phone with this `serial`, whose game holds `held`, until the send is over. */
  async function sent(serial: string, held: readonly string[], ticked: string[], own: readonly OwnFilter[] = []) {
    const save = vi.fn(async () => {});

    vi.mocked(phoneFavourites).mockReturnValue({ read: async () => [...held], save, close: async () => {} });
    send(dialog(serial, ticked, own).form, { type: 'submit', preventDefault() {} });
    await vi.waitFor(() => expect(phoneStore.busy).toBe(0));

    return save.mock.calls.length;
  }

  test('the dialog says what the phone’s export has of each filter, and counts only the ones it does not have', () => {
    exported('some', [APEX, NUNDO, ...others(6)], 0);

    expect(dialog('some', [APEX_KEY, NUNDO_KEY, TRADEABLE_KEY])).toMatchObject({
      help:
        'Pick the filters to save as favourite searches in the game. The game has 8 favourite searches and keeps up ' +
        'to 12.',
      note:
        'Sends 2 filters, which takes about 5 minutes. Leave the phone alone until it is done. Then check the game ' +
        'for older searches called Nundo, and remove any you don’t want.',
      rows: { Apex: HAS, Nundo: NAMED, Tradeable: undefined },
    });

    expect(dialog('some', [APEX_KEY]).note).toBe(
      'The game already has what you ticked. Send checks again and adds any it no longer has.',
    );
    expect(dialog('some').note).toBe('Pick at least one to send.');
  });

  test('an export of an earlier day is said to be, since the game may have changed since', () => {
    exported('aged', [APEX, NUNDO], 1);
    expect(dialog('aged').help).toMatch(/ The game had 2 favourite searches yesterday and keeps up to 12\.$/);

    exported('aged', [APEX], 3);
    expect(dialog('aged').help).toMatch(/ The game had 1 favourite search 3 days ago and keeps up to 12\.$/);
  });

  test('a name on several of the filters ticked is said once', () => {
    const own = [mine('Biggest of them', 'xxl'), mine('Biggest of all', 'xxl&shiny')];

    exported('alike', [NUNDO, { name: 'Biggest of', query: 'xl' }], 0);

    expect(dialog('alike', [NUNDO_KEY, ...own.map((one) => ownKey(one.label))], own).note).toMatch(
      / older searches called (Nundo and Biggest of|Biggest of and Nundo), and remove any you don’t want\.$/,
    );
  });

  test('two filters ticked with one search count once, as the first of them, which is all a send saves', async () => {
    const own = [mine('My nundo', 'filter(Nundo)')];
    const twins = [ownKey('My nundo'), NUNDO_KEY];

    exported('twins', [NUNDO, ...others(10)], 0);

    // My nundo is the one saved, so no new Nundo joins the one in the game.
    expect(dialog('twins', twins, own).note).toBe(
      'Sends 1 filter, which takes about 3 minutes. Leave the phone alone until it is done.',
    );
    expect(dialog('twins', [NUNDO_KEY], own).note).toMatch(/^Sends 1 filter, .* older searches called Nundo, /);

    // The one to untick is out of the two it says it sends.
    expect(dialog('twins', [...twins, TRADEABLE_KEY], own).note).toMatch(
      /^The game had room for 1 more\. Untick 1 new one, .*\.Sends 2 filters, /,
    );

    expect(await sent('twins', [], twins, own)).toBe(1);
  });

  test('one search ticked twice takes one of the places the game has', () => {
    const own = [...others(12).map(({ name, query }) => mine(name, query)), mine('Again', 'filter(Mine 0)')];
    const ticked = own.map(({ label }) => ownKey(label));

    expect(dialog('many', ticked, own).note).toMatch(/^Sends 12 filters, /);
    expect(dialog('many', [...ticked, NUNDO_KEY], own).note).toBe(
      'The game keeps at most 12 favourite searches. Untick 1 to send.',
    );
  });

  test('with nothing known of the phone held, the dialog says nothing of what the game has', () => {
    const plain = dialog('unknown', [APEX_KEY, NUNDO_KEY]);
    const said = ({ help, note, rows }: typeof plain) => ({ help, note, rows });

    expect(said(plain)).toEqual({
      help: 'Pick the filters to save as favourite searches in the game.',
      note: 'Sends 2 filters, which takes about 5 minutes. Leave the phone alone until it is done.',
      rows: {
        'All Pokémon': 'Needs no search in the game',
        'Apex': undefined,
        'Legacy moves': undefined,
        'Nundo': undefined,
        'Special moves': SPECIAL,
        'Tradeable': undefined,
      },
    });

    // Off another phone, and an export that has none of it.
    exported('another', [APEX, NUNDO]);
    expect(said(dialog('unknown', [APEX_KEY, NUNDO_KEY]))).toEqual(said(plain));

    exported('unknown', null);
    expect(said(dialog('unknown', [APEX_KEY, NUNDO_KEY]))).toEqual(said(plain));
  });

  test('a dialog that is open follows an export as it lands', async () => {
    storePicked([APEX_KEY]);

    const { panel, pressed } = await live('landing');

    pressed('Send to phone');
    expect(told(panel).rows.Apex).toBeUndefined();

    exported('landing', [APEX], 0);
    expect(told(panel)).toMatchObject({
      help: expect.stringMatching(/ The game has 1 favourite search and keeps up to 12\.$/),
      rows: { Apex: HAS },
    });
  });

  test('new ones past the room the export leaves are warned of and can still be sent', async () => {
    exported('roomy', [APEX, NUNDO, ...others(9)], 0);

    // Apex takes no more room, having its place already.
    expect(dialog('roomy', [APEX_KEY, TRADEABLE_KEY]).note).toMatch(/^Sends 1 filter, /);

    // What to look for in the game after a send waits until these are made to fit.
    expect(dialog('roomy', [APEX_KEY, TRADEABLE_KEY, NUNDO_KEY]).note).toBe(
      'The game had room for 1 more. Untick 1 new one, or remove 1 in the game first. Send checks the game again ' +
        'before it saves anything.Sends 2 filters, which takes about 5 minutes. Leave the phone alone until it is done.',
    );

    exported('roomy', others(12), 0);

    const { form, note } = dialog('roomy', [TRADEABLE_KEY, NUNDO_KEY]);
    const button = [...form.getElementsByTagName('button')].find(({ textContent }) => textContent === 'Send');

    expect(note).toMatch(
      /^The game had no room for more\. Remove 2 in the game first\. Send checks the game again before it saves /,
    );
    expect(button?.getAttribute('aria-disabled')).toBe('false');

    // The game has none of them by now, which the send finds out for itself.
    expect(await sent('roomy', [], [TRADEABLE_KEY, NUNDO_KEY])).toBe(2);
  });

  test('after a send the dialog goes by what it found and added, for that phone alone', async () => {
    exported('sent', [APEX, NUNDO], 0);
    expect(dialog('sent').rows.Apex).toBe(HAS);

    // Apex has been removed in the game since the export, so it is sent, and Nundo keeps the name the export gave it.
    expect(await sent('sent', [NUNDO.query, 'xxl'], [APEX_KEY, SPECIAL_KEY])).toBe(2);

    const after = {
      help: expect.stringMatching(/ The game has 4 favourite searches and keeps up to 12\.$/),
      rows: { 'Apex': HAS, 'Special moves': HAS, 'Nundo': NAMED, 'Tradeable': undefined },
    };

    expect(dialog('sent')).toMatchObject(after);

    // One from a file says nothing of this phone, and another phone's game is another game.
    exported(null, null);
    expect(dialog('sent')).toMatchObject(after);
    expect(dialog('unsent').help).not.toMatch(/The game has/);

    // It ages as an export does.
    vi.setSystemTime(new Date(2099, 10, 25, 9));
    expect(dialog('sent').help).toMatch(/ The game had 4 favourite searches 2 days ago and keeps up to 12\.$/);
  });

  /**
   * Whether an export of a day `ago` days before a send of Apex `to` a phone, or after it below 0, says more than the
   * send. It lists two favourites, where the send left Apex alone.
   */
  async function takesOver(to: string, before: [GameFavourite[], number?] | null, after: [GameFavourite[], number?]) {
    if (before === null) {
      exported(null, null);
    } else {
      exported(to, ...before);
    }

    await sent(to, [], [APEX_KEY]);
    exported(to, ...after);

    const count = / (\d) favourite search/.exec(dialog(to).help ?? '')?.[1];

    expect(count).toMatch(/^[12]$/);

    return count === '2';
  }

  test('an export of a later day than a send, or a new one listing what was sent, says more than the send', async () => {
    const [then, since] = [others(1), [...others(1), APEX]];

    expect(await takesOver('later', [then, 0], [others(2), -1])).toBe(true);
    expect(await takesOver('later unseen', null, [others(2), -1])).toBe(true);
    expect(await takesOver('later alike', [since, 0], [since, -1])).toBe(true);
    expect(await takesOver('same day', [then, 0], [since, 0])).toBe(true);
    expect(await takesOver('no day', [then], [since])).toBe(true);
    expect(await takesOver('unseen', null, [since, 0])).toBe(true);
  });

  test('an export that can be from before a send does not take its place', async () => {
    const [then, since] = [others(1), [...others(1), APEX]];

    expect(await takesOver('again', [since, 0], [structuredClone(since), 0])).toBe(false);
    expect(await takesOver('again with no day', [since], [structuredClone(since)])).toBe(false);
    expect(await takesOver('earlier', [then, 2], [since, 1])).toBe(false);
    expect(await takesOver('without', [then, 0], [others(2), 0])).toBe(false);
    expect(await takesOver('without with no day', [then], [others(2)])).toBe(false);
    expect(await takesOver('unseen without', null, [others(2), 0])).toBe(false);
    expect(await takesOver('unseen earlier', null, [since, 1])).toBe(false);

    // The phone's calendar can be a day ahead of the browser's, which gets to that day with the same export to read.
    expect(await takesOver('ahead', [since, -1], [since, -1])).toBe(false);
  });

  test('an export from between two sends does not take the place of either', async () => {
    exported('between', [NUNDO], 0);
    await sent('between', [NUNDO.query], [APEX_KEY]);
    await sent('between', [NUNDO.query, APEX.query], [SPECIAL_KEY]);
    exported('between', [NUNDO, APEX], 0);

    expect(dialog('between')).toMatchObject({
      help: expect.stringMatching(/ The game has 3 favourite searches /),
      rows: { 'Apex': HAS, 'Special moves': HAS },
    });

    // Nor does one from before the first, where the second only found there what the first added.
    exported('before', [NUNDO], 0);
    await sent('before', [], [APEX_KEY]);
    await sent('before', [APEX.query], [APEX_KEY]);
    exported('before', others(2), 0);
    expect(dialog('before').rows.Apex).toBe(HAS);
  });

  test('a new export need not list what the last send only found in the game, or what had gone by then', async () => {
    exported('found', [NUNDO], 0);
    await sent('found', [NUNDO.query], [APEX_KEY]);
    exported('found', [APEX], 0);
    expect(dialog('found').help).toMatch(/ The game has 1 favourite search /);

    await sent('gone', [], [SPECIAL_KEY]);
    await sent('gone', [], [APEX_KEY]);
    exported('gone', [APEX, ...others(2)], 0);
    expect(dialog('gone').help).toMatch(/ The game has 3 favourite searches /);

    // An older search of the same name, sent earlier and removed since, as the page says to.
    exported('older', [NUNDO], 0);
    await sent('older', [NUNDO.query], [ownKey('Big ones')], [mine('Big ones', 'xxl')]);
    await sent('older', [NUNDO.query, 'xxl'], [ownKey('Big ones')], [mine('Big ones', 'xxl&shiny')]);
    exported('older', [NUNDO, { name: 'Big ones', query: 'xxl&shiny' }], 0);
    expect(dialog('older').help).toMatch(/ The game has 2 favourite searches /);
  });

  test('where a send added nothing, any new export says more', async () => {
    await sent('nothing', [APEX.query, 'xxl'], [APEX_KEY]);
    exported('nothing', [APEX], 0);
    expect(dialog('nothing').help).toMatch(/ The game has 1 favourite search /);
  });

  test('what a send left does not come back once an export has taken its place', async () => {
    exported('replaced', [APEX], 1);
    await sent('replaced', [], [SPECIAL_KEY]);

    // While no dialog asks, as on another page.
    exported('replaced', [APEX], -1);
    exported(null, null);

    expect(dialog('replaced')).toMatchObject({
      help: 'Pick the filters to save as favourite searches in the game.',
      rows: { 'Special moves': SPECIAL },
    });
  });

  describe.each([
    ['', [], [NUNDO]],
    [' after a send as the other', [SPECIAL_KEY], [NUNDO]],
    [' after a send as the other, with none in their export', [SPECIAL_KEY], null],
  ])('the dialog goes by the export of the trainer now on the phone%s', (_, ticked, bobs) => {
    test.each([
      ['turned down', false],
      ['let in', true],
    ])('while the reader is asked about their Pokémon and once those are %s', async (_, answer) => {
      onTestFinished(async () => {
        await inventoryStore.clear();
        vi.unstubAllGlobals();
      });
      vi.stubGlobal('indexedDB', new IDBFactory());
      vi.mocked(inventoryStore.read).mockReset();

      /** Starts reading an export off the phone, which is `name`'s and lists these favourites. */
      const read = (name: string, gameFavourites: readonly GameFavourite[] | null) => {
        const landed = {
          rows: [],
          tagNames: [],
          text: name,
          trainer: { name },
          exportedOn: new Date(2099, 10, 23),
          gameFavourites,
        };

        vi.mocked(phoneRows).mockResolvedValue(landed);

        return inventoryStore.read({ serial: 'shared', name: 'shared' } as Phone);
      };

      await read('Alice', [APEX]);
      vi.mocked(textRows).mockResolvedValue(await phoneRows({} as Phone));

      if (ticked.length > 0) {
        await sent('shared', [APEX.query], ticked);
      }

      expect(dialog('shared').rows.Apex).toBe(HAS);

      const reading = read('Bob', bobs);
      const his = {
        help: expect.stringMatching(bobs === null ? / in the game\.$/ : / The game has 1 favourite search and keeps /),
        rows: { 'Apex': undefined, 'Special moves': SPECIAL, 'Nundo': bobs === null ? undefined : NAMED },
      };

      await vi.waitFor(() => expect(inventoryStore.pendingReplace).not.toBeNull());
      expect(dialog('shared')).toMatchObject(his);

      inventoryStore.answerReplace(answer);
      await reading;
      await vi.waitFor(() => expect(inventoryStore.restoring).toBe(false));
      expect(inventoryStore.trainer?.name).toBe(answer ? 'Bob' : 'Alice');
      expect(dialog('shared')).toMatchObject(his);
    });
  });

  test('a filter sent and then given another search has its name taken, as the game cut it', async () => {
    const label = 'Biggest of them all';

    await sent('renamed', [], [ownKey(label)], [mine(label, 'xxl')]);
    expect(dialog('renamed', [], [mine(label, 'xxl')]).rows[label]).toBe(HAS);

    expect(dialog('renamed', [ownKey(label)], [mine(label, 'xxl&shiny')])).toMatchObject({
      note: expect.stringMatching(/ older searches called Biggest of, and remove any you don’t want\.$/),
      rows: { [label]: 'Named Biggest of, a name taken in the game' },
    });
  });

  test('a send stopped by a failed save keeps what it had added', async () => {
    const save = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValue(new Error('the game did not save it'));

    vi.mocked(phoneFavourites).mockReturnValue({ read: async () => [], save, close: async () => {} });
    send(dialog('stopped', [APEX_KEY, NUNDO_KEY]).form, { type: 'submit', preventDefault() {} });
    await vi.waitFor(() => expect(phoneStore.busy).toBe(0));

    expect(dialog('stopped')).toMatchObject({
      help: expect.stringMatching(/ The game has 1 favourite search and keeps up to 12\.$/),
      rows: { Apex: HAS, Nundo: undefined },
    });
  });

  test('a send that could not name what it saved keeps it all the same', async () => {
    vi.mocked(phoneFavourites).mockReturnValue({
      read: async () => others(11).map(({ query }) => query),
      save: () => Promise.reject(new Unnamed('saved but not named')),
      close: async () => {},
    });
    exported('unnamed', others(11), 0);
    send(dialog('unnamed', [NUNDO_KEY]).form, { type: 'submit', preventDefault() {} });
    await vi.waitFor(() => expect(phoneStore.busy).toBe(0));

    expect(dialog('unnamed', [TRADEABLE_KEY])).toMatchObject({
      help: expect.stringMatching(/ The game has 12 favourite searches /),
      note: expect.stringMatching(/^The game had no room for more\. Remove 1 /),
      rows: { Nundo: HAS },
    });

    // It counts as added, so an export without it is from before it.
    exported('unnamed', others(10), 0);
    expect(dialog('unnamed').rows.Nundo).toBe(HAS);
  });

  test.each([
    ['Nundo', 'Big'],
    ['Big', 'Nundo'],
  ])('a search the game has as both %s and %s keeps both names over a send', async (...names) => {
    const phone = names.join();

    exported(
      phone,
      names.map((name) => ({ name, query: 'xl' })),
      0,
    );
    await sent(phone, ['xl', 'xl'], [APEX_KEY]);
    expect(dialog(phone).rows.Nundo).toBe(NAMED);
  });

  test('an export read after a send gives the names to what the send found, even one from before it', async () => {
    await sent('named', ['xl'], [APEX_KEY]);
    expect(dialog('named').rows.Nundo).toBeUndefined();

    exported('named', [{ name: 'Nundo', query: 'xl' }], 0);
    expect(dialog('named')).toMatchObject({
      help: expect.stringMatching(/ The game has 2 favourite searches /),
      rows: { Apex: HAS, Nundo: NAMED },
    });
  });

  test('the demo phone’s game starts from what its export lists', async () => {
    exported(DEMO_SERIAL, [APEX, NUNDO], 0);
    send(dialog(DEMO_SERIAL, [APEX_KEY, NUNDO_KEY]).form, { type: 'submit', preventDefault() {} });
    await vi.waitFor(() => expect(phoneStore.busy).toBe(0));

    expect(line(holding(DEMO_SERIAL))).toBe('1 added, 1 already there.');
    expect(dialog(DEMO_SERIAL)).toMatchObject({
      help: expect.stringMatching(/ The game has 3 favourite searches and keeps up to 12\.$/),
      rows: { Apex: HAS, Nundo: HAS },
    });
  });
});
