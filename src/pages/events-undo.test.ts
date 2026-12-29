/** How long the Events page offers to undo a dismissal, in the row it leaves where the event's card was. */

import { h } from 'preact';
import { expect, onTestFinished, test, vi } from 'vitest';

import EventsPage from './events.js';
import { eventStore } from '../event-store.js';
import { drawn, press } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';

// Where the page puts itself as what it shows changes, which wants it laid out.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useLayoutEffect() {} }));

const feedEvent = (eventID: string) => ({
  eventID,
  name: `Event ${eventID}`,
  eventType: 'event',
  heading: 'Events',
  link: 'https://example.invalid/',
  image: '',
  start: '2099-01-01T10:00:00.000',
  end: '2099-01-02T10:00:00.000',
});

test('the rows left by dismissed cards go a few seconds after the last, but not from under a reader on an Undo', async () => {
  /** The Undo the reader has the pointer or the focus on. */
  let on: object | null = null;

  installFakeStorage();
  vi.useFakeTimers();
  vi.stubGlobal('CSS', { escape: (id: string) => id });

  // What the page's effects ask of the browser as it opens.
  vi.stubGlobal('document', {
    baseURI: 'https://example.invalid/',
    addEventListener() {},
    querySelector: () => on,
  });
  vi.stubGlobal('window', { addEventListener() {} });
  vi.stubGlobal('history', { state: null });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
    },
  );
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json(url.endsWith('events-feed.json') ? ['one', 'two', 'three'].map(feedEvent) : []),
  );
  onTestFinished(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  await eventStore.load();

  const page = drawn(h(EventsPage, { query: '' }));

  const pressOn = (label: string) =>
    press([...page.getElementsByTagName('button')].find((one) => one.getAttribute('aria-label') === label) as Element);

  /** The events with a row, drawn again by a press on the filters' button, which has the page's effects run too. */
  const rows = () => {
    pressOn('Filters');

    return [...page.getElementsByTagName('div')]
      .filter((div) => div.getAttribute('class') === 'undo-row')
      .map((row) => row.textContent.replace('UndoDismissed ', ''));
  };

  pressOn('Dismiss “Event one”');
  expect(rows()).toEqual(['Event one']);

  vi.advanceTimersByTime(4000);
  pressOn('Dismiss “Event two”');
  expect(rows()).toEqual(['Event one', 'Event two']);

  vi.advanceTimersByTime(4000);
  expect(rows()).toEqual(['Event one', 'Event two']);

  on = {};
  vi.advanceTimersByTime(60_000);
  expect(rows()).toEqual(['Event one', 'Event two']);

  on = null;
  vi.advanceTimersByTime(5000);
  expect(rows()).toEqual([]);
});
