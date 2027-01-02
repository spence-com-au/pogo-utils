/**
 * What the Events page shows of the one event a link opened it on, as the feed it is read from changes, and when the
 * link gives way to a search.
 */

import { h, render } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import EventsPage from './events.js';
import { EventStore, eventStore } from '../event-store.js';
import { readFragment } from '../router.js';
import { drawn, press } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';
import { useLinked } from './events-linked.js';

// Where the page puts itself as what it shows changes, which wants it laid out.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useLayoutEffect() {} }));

/** The event feed as a load finds it. */
let feed: object[];

const feedEvent = (eventID: string, name: string, renamedFrom?: string[]) => ({
  eventID,
  name,
  eventType: 'raid-day',
  heading: 'Raid Day',
  link: 'https://example.invalid/',
  image: '',
  start: '2099-01-09T14:00:00.000',
  end: '2099-01-09T17:00:00.000',
  renamedFrom,
});

beforeEach(() => {
  installFakeStorage();
  vi.useFakeTimers();

  // What the page's effects ask of the browser as it opens.
  vi.stubGlobal('document', { baseURI: 'https://example.invalid/', addEventListener() {} });
  vi.stubGlobal('window', { addEventListener() {} });
  vi.stubGlobal('history', { state: null });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
    },
  );
  vi.stubGlobal('fetch', async (url: string) => Response.json(url.endsWith('events-feed.json') ? feed : []));
  onTestFinished(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});

test('an event renamed while its link has the page to itself stays on it, under its new name', async () => {
  feed = [feedEvent('raid-day', 'Raid Day'), feedEvent('super-mega', 'Super Mega Raid Day')];
  await eventStore.load();

  const page = drawn(h(EventsPage, { query: 'event=raid-day' }));

  /** The names on the cards and what the search box holds, drawn again by a press on the filters' button. */
  const shown = () => {
    press([...page.getElementsByTagName('button')].find((one) => one.textContent === 'Filters') as Element);

    return [
      ...[...page.getElementsByTagName('h3')].map((name) => name.textContent),
      page.getElementsByTagName('input')[0]?.getAttribute('value'),
    ];
  };

  expect(shown()).toEqual(['Raid Day', 'Raid Day']);

  feed = [feedEvent('froslass', 'Froslass Raid Day', ['raid-day']), feedEvent('super-mega', 'Super Mega Raid Day')];
  await eventStore.refresh();
  expect(shown()).toEqual(['Froslass Raid Day', 'Froslass Raid Day']);
});

/** The search box of a page opened on the link, and no more of the page than tells it of each load. */
function boxOf(store: EventStore) {
  let fragment = 'event=raid-day';
  let linked: ReturnType<typeof useLinked> | undefined;
  let landing = Promise.resolve();

  const showLinked = vi.fn();
  const load = (events: Promise<void>) => (landing = events.then(() => linked?.landed()));

  const Box = () => {
    linked = useLinked(fragment, store, load, { unfold() {}, showLinked });

    return null;
  };

  const root = drawn(h(Box, {}));

  /** The box drawn again, which its effects run ahead of. */
  const box = () => {
    render(h(Box, {}), root);

    return linked as ReturnType<typeof useLinked>;
  };

  return {
    showLinked,
    box,
    load: () => load(store.load()),

    /** Waits for the load that the page has started. */
    landed: () => landing,

    /** Sends the page to another address, and waits for the load that starts. */
    follow: async (to: string) => {
      fragment = to;
      box();
      box();
      await landing;
    },
  };
}

test('a link lands on its event once, as a load brings it, and leaves a search typed since alone', async () => {
  feed = [feedEvent('raid-day', 'Raid Day'), feedEvent('super-mega', 'Super Mega Raid Day')];

  const { box, landed, load, showLinked } = boxOf(new EventStore());

  expect(box()).toMatchObject({ search: '', arrived: false });
  await landed();
  expect(box()).toMatchObject({ search: 'Raid Day', arrived: true });

  box().type('mega');
  await load();
  expect(box().search).toBe('mega');
  expect(showLinked).toHaveBeenCalledOnce();
});

test('a search typed before the event of a link has loaded is what the page goes by', async () => {
  feed = [feedEvent('raid-day', 'Raid Day')];

  const { box, landed, showLinked } = boxOf(new EventStore());

  box().type('mega');
  await landed();
  expect(box()).toMatchObject({ search: 'mega', arrived: false, unlisted: false });
  expect(showLinked).not.toHaveBeenCalled();
});

test('a link to an event no longer listed leaves nothing of the one before it, which a link back finds', async () => {
  feed = [feedEvent('raid-day', 'Raid Day'), feedEvent('super-mega', 'Super Mega Raid Day')];

  const store = new EventStore();
  const { box, follow, landed } = boxOf(store);

  box();
  await landed();
  expect(box()).toMatchObject({ search: 'Raid Day', unlisted: false });

  await follow('event=gone');
  expect(box()).toMatchObject({ search: '', unlisted: true });
  expect(store.events.map(box().isLinked)).toEqual([true, true]);

  await follow('event=raid-day');
  expect(box()).toMatchObject({ search: 'Raid Day', unlisted: false });
});

test('the event of a spent link is unlisted only until a load brings it, which leaves the page as it is', async () => {
  feed = [feedEvent('super-mega', 'Super Mega Raid Day')];

  const store = new EventStore();
  const { box, landed, load, showLinked } = boxOf(store);

  box();
  await landed();
  expect(box()).toMatchObject({ search: '', unlisted: true });

  // The files can bring it under the link's ID, or under one it has been renamed to.
  for (const event of [feedEvent('raid-day', 'Raid Day'), feedEvent('froslass', 'Froslass Raid Day', ['raid-day'])]) {
    feed = [event, feedEvent('super-mega', 'Super Mega Raid Day')];
    await load();
    expect(box()).toMatchObject({ search: '', arrived: false, unlisted: false });
    expect(store.events.map(box().isLinked)).toEqual([true, true]);
  }

  expect(showLinked).not.toHaveBeenCalled();
});

test('a link gone back to or reloaded after a view was picked keeps to that view, and a fresh one is in the cards', async () => {
  feed = [feedEvent('raid-day', 'Raid Day'), feedEvent('super-mega', 'Super Mega Raid Day')];

  const store = new EventStore();
  const entry = { state: { month: 24_000 } as object | null, replaceState: (state: object) => (entry.state = state) };

  vi.stubGlobal('history', entry);

  const first = boxOf(store);

  first.box();
  await first.landed();
  expect(first.box().arrived).toBe(true);

  // The page writes over the entry only at an address the shell has read.
  readFragment();
  first.box().leave();
  expect(first.box()).toMatchObject({ search: 'Raid Day', arrived: false });
  expect(entry.state).toEqual({ month: 24_000, picked: true });

  const again = boxOf(store);

  again.box();
  await again.landed();
  expect(again.box()).toMatchObject({ search: 'Raid Day', arrived: false });

  // Another link adds an entry of its own, which holds nothing.
  entry.state = null;
  await again.follow('event=super-mega');
  expect(again.box()).toMatchObject({ search: 'Super Mega Raid Day', arrived: true });
});
