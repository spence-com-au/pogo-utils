/** What the Tracks view of the Events page draws over its rows: the dates, and how they keep to them as it scrolls. */

import { h } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import EventsPage from './events.js';
import { KEYS } from '../event-prefs.js';
import { eventStore } from '../event-store.js';
import { drawn, send } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';

// The page's effects load the events and watch the window, which want a browser, and a press or scroll would run them.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useEffect() {} }));

/** The view's dates and its rows, the two boxes that scroll sideways. */
let dates: Element;
let rows: Element;

beforeEach(async () => {
  vi.setSystemTime('2026-12-26T12:00:00');
  installFakeStorage().setItem(KEYS.view, JSON.stringify('tracks'));
  vi.stubGlobal('history', { state: null });
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', { baseURI: 'https://example.invalid/' });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
    },
  );
  vi.stubGlobal('fetch', async () => Response.json([]));
  onTestFinished(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  await eventStore.load();

  const boxes = [...drawn(h(EventsPage, { query: '' })).getElementsByTagName('div')];

  [dates, rows] = ['tracks-dates', 'tracks-scroll'].map((name) => {
    const box = boxes.find((one) => one.getAttribute('class') === name) as Element;

    return Object.assign(box, { scrollLeft: 0 });
  }) as [Element, Element];
});

test('every second day has its date over the timeline, for a phone to show a whole one wherever it stands', () => {
  const days = [...dates.getElementsByTagName('span')].map((tick) => /\d+/.exec(tick.textContent)?.[0]);

  expect(days.slice(0, 5)).toEqual(['24', '26', '28', '30', '1']);
});

test('the dates and the rows scroll together, whichever of the two the reader scrolls', () => {
  /** Scrolls `box` to `left`, as the reader or the page does, and tells the page. */
  const scroll = (box: Element, left = box.scrollLeft) => {
    box.scrollLeft = left;
    send(box, { type: 'scroll', currentTarget: box });
  };

  scroll(rows, 120);
  expect(dates.scrollLeft).toBe(120);

  scroll(dates, 40);
  expect(rows.scrollLeft).toBe(40);

  // The rows have moved on by the time the dates say that they followed, and are not to be brought back.
  scroll(rows, 80);
  rows.scrollLeft = 95;
  scroll(dates);
  expect(rows.scrollLeft).toBe(95);
});
