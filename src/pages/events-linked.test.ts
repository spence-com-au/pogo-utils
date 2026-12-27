/** What the Events page shows of the one event a link opened it on, as the feed it is read from changes. */

import { h } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import EventsPage from './events.js';
import { eventStore } from '../event-store.js';
import { drawn, press } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';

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
    press(
      [...page.getElementsByTagName('button')].find((one) => one.getAttribute('aria-label') === 'Filters') as Element,
    );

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
