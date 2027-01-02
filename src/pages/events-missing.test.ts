/** What the Events page says of events that do not load, that have gone or that its filters hide from a search. */

import { h, options, render } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { KEYS } from '../event-prefs.js';
import { drawn, press } from '../testing/drawn.js';
import { installFakeStorage, type FakeStorage } from '../testing/storage.js';

// Run as the page is drawn, there being no frame to wait for. Its own layout effects want it laid out.
vi.mock('preact/hooks', async (original) => {
  const hooks = await original<typeof import('preact/hooks')>();

  return { ...hooks, useEffect: hooks.useLayoutEffect, useLayoutEffect() {} };
});

/** The event feed and the local events, as a load finds them. One that is left out does not load. */
let lists: { feed?: object[]; local?: object[] };

let storage: FakeStorage;
let root: Element;

const feedEvent = (name: string, eventType = 'event', year = 2099) => ({
  eventID: name.toLowerCase().replaceAll(' ', '-'),
  name,
  eventType,
  start: `${year}-01-09T14:00:00.000`,
  end: `${year}-01-09T17:00:00.000`,
});

beforeEach(() => {
  // For a page that has loaded no events yet.
  vi.resetModules();
  vi.spyOn(console, 'error').mockReturnValue();
  storage = installFakeStorage();

  // What the page's effects ask of the browser as it opens and as it closes.
  const browser = { baseURI: 'https://example.invalid/', addEventListener() {}, removeEventListener() {} };

  vi.stubGlobal('document', browser);
  vi.stubGlobal('window', browser);
  vi.stubGlobal('history', { state: null });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', async (url: string) => {
    const list = url.endsWith('events-feed.json') ? lists.feed : url.endsWith('events.json') ? lists.local : undefined;

    return list ? Response.json(list) : new Response(null, { status: 503 });
  });
});

afterEach(() => {
  render(null, root);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The page at the fragment `query`, which loads the events as it opens. */
async function opened(query = '') {
  const { default: EventsPage } = await import('./events.js');

  root = drawn(h(EventsPage, { query }));

  const withClass = (tag: string, name: string) =>
    [...root.getElementsByTagName(tag)].find((one) => one.getAttribute('class')?.split(' ').includes(name));

  return {
    count: () => withClass('p', 'count')?.textContent,
    missed: () => withClass('p', 'missed')?.textContent,
    cards: () => [...root.getElementsByTagName('h3')].map((name) => name.textContent),
    pressRefresh: () => press(withClass('button', 'refresh') as Element),
  };
}

/** Waits for `check` to pass, the page being drawn again as in a browser for what a load finds. */
function until(check: () => void) {
  options.debounceRendering = (redraw) => queueMicrotask(redraw);

  return vi.waitFor(check);
}

test('a failed load, a missing list and a failed refresh are each said in their own words', async () => {
  const [raids, hour] = [feedEvent('Raid Day', 'raid-day'), feedEvent('Mewtwo Hour')];

  lists = {};

  const page = await opened();

  await until(() => expect(page.count()).toBe('Could not load the events. Check your connection and press Refresh.'));
  expect(page.cards()).toEqual([]);

  lists = { feed: [raids] };
  page.pressRefresh();
  await until(() => expect(page.count()).toBe('Some events could not be loaded · 1 event'));
  expect(page.cards()).toEqual(['Raid Day']);

  lists = { feed: [raids], local: [hour] };
  page.pressRefresh();
  await until(() => expect(page.count()).toBe('2 events'));

  lists = {};
  page.pressRefresh();
  await until(() => expect(page.count()).toBe('Could not refresh the events · 2 events'));
  expect(page.cards()).toEqual(['Raid Day', 'Mewtwo Hour']);
});

test('a link to an event that has gone says so, but not until both lists have loaded', async () => {
  lists = { feed: [feedEvent('Raid Day', 'raid-day')] };

  const page = await opened('event=mewtwo-hour');

  await until(() => expect(page.count()).toBe('Some events could not be loaded · 1 event'));

  lists = { ...lists, local: [] };
  page.pressRefresh();
  await until(() => expect(page.count()).toBe('That event is no longer listed · 1 event'));
});

test('a link to an event in a list that has not loaded opens on that event once it has', async () => {
  lists = { feed: [feedEvent('Raid Day', 'raid-day')] };

  const page = await opened('event=mewtwo-hour');

  await until(() => expect(page.count()).toBe('Some events could not be loaded · 1 event'));

  lists = { ...lists, local: [feedEvent('Mewtwo Hour')] };
  page.pressRefresh();
  await until(() => expect(page.cards()).toEqual(['Mewtwo Hour']));
  expect(page.count()).toBe('1 event');
});

test('a search counts what it finds of the types turned off and of the ended, and Show them shows as many', async () => {
  storage.setItem(KEYS.hiddenTypes, JSON.stringify(['raid-day', 'go-pass']));
  lists = {
    feed: [
      feedEvent('Kanto Tour'),
      feedEvent('Kanto Raid Day', 'raid-day'),
      feedEvent('Kanto Pass', 'go-pass'),
      feedEvent('Johto Raid Day', 'raid-day'),

      // Each over, and one of them left out by its type too.
      feedEvent('Kanto Raid Day 2020', 'raid-day', 2020),
      feedEvent('Kanto Tour 2021', 'event', 2021),
    ],
    local: [],
  };

  const page = await opened('q=kanto');

  await until(() => expect(page.cards()).toEqual(['Kanto Tour']));
  expect(page.missed()).toBe('4 more events match, but the filters hide them.Show them');

  // Where the focus goes as the button does.
  Object.assign(Object.getPrototypeOf(root), { focus() {} });

  press([...root.getElementsByTagName('button')].find((one) => one.textContent === 'Show them') as Element);
  expect(page.cards()).toEqual([
    'Kanto Tour',
    'Kanto Raid Day',
    'Kanto Pass',
    'Kanto Tour 2021',
    'Kanto Raid Day 2020',
  ]);
  expect(page.missed()).toBe('');
});
