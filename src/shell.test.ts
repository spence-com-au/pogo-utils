/**
 * What the shell does with a page that is loading, or that cannot be loaded: the document's title, each way there is to
 * load it after all, what comes of one the reader has left by the time it arrives and where the focus goes.
 */

import { h, options, render } from 'preact';
import { useLayoutEffect, useState } from 'preact/hooks';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { replaceQuery, writeTitle } from './router.js';
import { Shell } from './shell.js';
import { drawn, press } from './testing/drawn.js';

/** What the chunks of three pages answer, the events being the page a visit opens on. */
const chunks = vi.hoisted(() => ({
  events: vi.fn<() => Promise<unknown>>(),
  pokedex: vi.fn<() => Promise<unknown>>(),
  map: vi.fn<() => Promise<unknown>>(),
}));

vi.mock('./page-chunks.js', () => ({ PAGE_CHUNKS: chunks }));

vi.mock('./notices.js', () => ({ Notices: () => null }));
vi.mock('./phone.js', () => ({ Phone: () => null, ReadBar: () => null }));
vi.mock('./settings.js', () => ({ Settings: () => null }));

// The tab bar scrolls to the open page's tab, for which nothing here is laid out.
vi.mock('./dom.js', async (original) => ({ ...(await original<object>()), showIn() {} }));

/** The chunk of a page with this heading. */
const pageOf = (heading: string) => ({ default: () => h('main', {}, h('h1', {}, heading)) });

beforeEach(() => {
  chunks.events.mockReset().mockResolvedValue(pageOf('Events'));
  chunks.pokedex.mockReset().mockResolvedValue(pageOf('Pokédex'));
  chunks.map.mockReset().mockResolvedValue(pageOf('Map'));
});

/** Everything under way done with, but for what a test holds back. */
const settled = () => new Promise((resolve) => setTimeout(resolve));

/** The site as a visit opens on it, in a browser with no connection, so that a chunk that fails is not tried twice. */
function visited() {
  const browser = new EventTarget();
  const body = { dataset: {} };

  const document = {
    title: '',
    body,
    activeElement: body as object,
    querySelector: (selector: string) => {
      const found = page.getElementsByTagName(selector)[0];

      return found ? Object.assign(found, { focus: () => (document.activeElement = found) }) : null;
    },
  };

  vi.spyOn(console, 'error').mockReturnValue();
  vi.stubGlobal('addEventListener', browser.addEventListener.bind(browser));
  vi.stubGlobal('removeEventListener', browser.removeEventListener.bind(browser));
  vi.stubGlobal('window', {});
  vi.stubGlobal('navigator', { onLine: false });
  vi.stubGlobal('history', { state: null });
  vi.stubGlobal('document', document);
  onTestFinished(async () => {
    render(null, page);
    await settled();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const page = drawn(h(Shell, {}));

  /** Has the page drawn again soon after what it goes by changes, and its effects run after that, as in a browser. */
  const live = () => {
    options.debounceRendering = queueMicrotask;
    options.requestAnimationFrame = queueMicrotask;
  };

  live();

  // Runs the effects of the first drawing, which `drawn` leaves.
  render(h(Shell, {}), page);

  const named = (tag: string, name: string) =>
    [...page.getElementsByTagName(tag)].find(({ textContent }) => textContent.includes(name));

  return {
    page,
    document,

    /** Goes to an address, answering the title as the page there is first drawn. */
    go(hash: string) {
      location.hash = hash;
      options.debounceRendering = (redraw) => redraw();
      browser.dispatchEvent(new Event('hashchange'));
      live();

      return document.title;
    },

    /** Tells the page that the browser has a network again. */
    online: () => browser.dispatchEvent(new Event('online')),

    /** Presses the first button or link with this on it. */
    pressed(tag: 'a' | 'button', name: string) {
      press(named(tag, name) as Element);
      live();
    },

    /** Whether **Try again** is greyed out, or null where there is no such button. */
    greyed: () => named('button', 'Try again')?.getAttribute('aria-disabled') ?? null,

    /** The heading of the page drawn, or undefined while there is none. */
    heading: () => page.getElementsByTagName('h1')[0]?.textContent,

    /** What the thing with the focus reads, or null where nothing has it. */
    focused: () => (document.activeElement === body ? null : (document.activeElement as Element).textContent),
  };
}

test('no title is left behind from the page before, whether the next loads, fails or was here already', async () => {
  function Species() {
    useLayoutEffect(() => writeTitle('pokedex', 'Pikachu'));

    return h('main', {});
  }

  chunks.pokedex.mockResolvedValue({ default: Species });
  chunks.events.mockReturnValue(new Promise(() => {}));
  chunks.map.mockRejectedValue(new Error('offline'));

  const { page, document, go } = visited();

  expect(go('#/pokedex')).toBe('Pokédex');
  await settled();
  expect(document.title).toBe('Pikachu · Pokédex');

  expect(go('#/events')).toBe('Events');
  expect(go('#/pokedex')).toBe('Pikachu · Pokédex');

  expect(go('#/map')).toBe('Map');
  await settled();
  expect(page.textContent).toMatch(/Could not load the Map page/);
  expect(document.title).toBe('Map');
});

test('a page that wrote the address itself is not built again for it, as one that the reader went to is', async () => {
  const built = vi.fn();

  function Dex() {
    useState(built);

    return h('main', {});
  }

  chunks.pokedex.mockResolvedValue({ default: Dex });

  const { go } = visited();

  vi.stubGlobal('history', {
    state: null,
    replaceState: (_: unknown, __: string, hash: string) => Object.assign(location, { hash }),
  });
  go('#/pokedex');
  await settled();
  replaceQuery('pokedex', 'q=pika');

  // The search is taken out again in a sheet over the page, and goes along to the entry beneath.
  replaceQuery('pokedex', '');
  go('#/pokedex');
  await settled();
  expect(built).toHaveBeenCalledOnce();

  // And by a press on the page's tab.
  replaceQuery('pokedex', 'q=pika');
  go('#/pokedex');
  await settled();
  expect(built).toHaveBeenCalledTimes(2);
});

/** The Map page once its chunk has failed to load, with the next try for that held until it `arrives` or `fails`. */
async function unloaded() {
  let arrives = () => {};
  let fails = () => {};

  chunks.map.mockRejectedValueOnce(new Error('offline'));

  const site = visited();

  await settled();
  site.go('#/map');
  await settled();
  expect(site.greyed()).toBe('false');
  expect(site.page.textContent).toContain('Could not load the Map page. Check your connection and try again.');
  expect(chunks.map).toHaveBeenCalledOnce();

  chunks.map.mockReturnValueOnce(
    new Promise((resolve, reject) => {
      arrives = () => resolve(pageOf('Map'));
      fails = () => reject(new Error('still offline'));
    }),
  );

  return { ...site, arrives, fails };
}

test.each([
  ['Try again', 'button'],
  ['the open page’s tab', 'a'],
] as const)('a press of %s loads a page that failed, with Try again greyed out until it has', async (_, tag) => {
  const { page, pressed, greyed, heading, focused, arrives } = await unloaded();

  pressed(tag, tag === 'a' ? 'Map' : 'Try again');
  await settled();
  expect(greyed()).toBe('true');
  expect(chunks.map).toHaveBeenCalledTimes(2);

  pressed('button', 'Try again');
  await settled();
  expect(chunks.map).toHaveBeenCalledTimes(2);

  arrives();
  await settled();
  expect(heading()).toBe('Map');
  expect(page.textContent).not.toContain('Could not load');

  // The button went with the alert, and would have taken the focus with it.
  expect(focused()).toBe('Map');
});

test('Try again can be pressed again where the page fails again', async () => {
  const { pressed, greyed, heading, fails } = await unloaded();

  pressed('button', 'Try again');
  await settled();
  expect(greyed()).toBe('true');

  fails();
  await settled();
  expect(greyed()).toBe('false');

  pressed('button', 'Try again');
  await settled();
  expect(heading()).toBe('Map');
});

test('a page that failed loads by itself once the connection is back, and Try again can be pressed until then', async () => {
  const { online, greyed, heading, arrives } = await unloaded();

  online();
  await settled();
  expect(chunks.map).toHaveBeenCalledTimes(2);
  expect(greyed()).toBe('false');

  arrives();
  await settled();
  expect(heading()).toBe('Map');
});

test('a page that arrives once the reader has gone to another is not drawn', async () => {
  let arrives = () => {};

  chunks.map.mockReturnValueOnce(new Promise((resolve) => (arrives = () => resolve(pageOf('Map')))));

  const { page, go, heading } = visited();

  go('#/map');
  await settled();
  expect(page.textContent).toContain('Loading…');

  go('#/pokedex');
  await settled();
  expect(heading()).toBe('Pokédex');

  arrives();
  await settled();
  expect(heading()).toBe('Pokédex');
});

test('the focus goes to the heading of each page but the first, unless something else has it', async () => {
  const { document, page, go, heading, focused } = visited();

  await settled();
  expect(heading()).toBe('Events');
  expect(focused()).toBeNull();

  go('#/pokedex');
  await settled();
  expect(focused()).toBe('Pokédex');

  // A tab in the bar keeps it once pressed, where a link goes with the page it is on.
  const tab = page.getElementsByTagName('a')[0] as Element;

  document.activeElement = tab;
  go('#/map');
  await settled();
  expect(heading()).toBe('Map');
  expect(document.activeElement).toBe(tab);
});

test('the focus goes to the heading of the first page too, where that had to be tried again', async () => {
  chunks.events.mockRejectedValueOnce(new Error('offline'));

  const { pressed, greyed, focused } = visited();

  await settled();
  expect(greyed()).toBe('false');
  pressed('button', 'Try again');
  await settled();
  expect(focused()).toBe('Events');
});
