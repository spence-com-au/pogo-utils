/** How long the Events page offers to undo a dismissal, on the event's card. */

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

test('dismissed cards go a few seconds after the last, but not from under a reader on an Undo', async () => {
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
    press(
      [...page.getElementsByTagName('button')].find((one) =>
        [one.getAttribute('aria-label'), one.textContent].includes(label),
      ) as Element,
    );

  /** The events with an Undo, drawn again by a press on the filters' button, which has the page's effects run too. */
  const undoable = () => {
    pressOn('Filters');

    return [...page.getElementsByTagName('article')]
      .filter((card) => card.getAttribute('class')?.split(' ').includes('undoable'))
      .map((card) => card.getAttribute('data-event'));
  };

  pressOn('Dismiss “Event one”');
  expect(undoable()).toEqual(['one']);

  vi.advanceTimersByTime(4000);
  pressOn('Dismiss “Event two”');
  expect(undoable()).toEqual(['one', 'two']);

  vi.advanceTimersByTime(4000);
  expect(undoable()).toEqual(['one', 'two']);

  on = {};
  vi.advanceTimersByTime(60_000);
  expect(undoable()).toEqual(['one', 'two']);

  on = null;
  vi.advanceTimersByTime(5000);
  expect(undoable()).toEqual([]);
  expect([...page.getElementsByTagName('h3')].map((name) => name.textContent)).toEqual(['Event three']);
});
