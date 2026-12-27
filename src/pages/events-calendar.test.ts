/** What the Calendar view lists under each day, read off the page as it is drawn. */

import { h } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import EventsPage from './events.js';
import { KEYS } from '../event-prefs.js';
import { eventStore } from '../event-store.js';
import { drawn, press } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';

// The page's effects want a browser.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useEffect() {} }));

beforeEach(() => {
  installFakeStorage().setItem(KEYS.view, JSON.stringify('calendar'));

  vi.useFakeTimers({ now: new Date(2099, 0, 5, 12), toFake: ['Date'] });
  vi.stubGlobal('document', { baseURI: 'https://example.invalid/' });
  vi.stubGlobal('history', { state: null });
  vi.stubGlobal('window', { navigation: true });
  vi.stubGlobal('navigation', { currentEntry: { key: 'calendar' } });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const feedEvent = (name: string, start: string, end: string) => ({
  eventID: name,
  name,
  eventType: 'event',
  heading: 'Events',
  link: 'https://example.invalid/',
  image: '',
  start: `2099-01-${start}:00.000`,
  end: `2099-01-${end}:00.000`,
});

test('a day folds away what runs through it, and is listed for that alone, where today has it open', async () => {
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json(
      url.endsWith('events-feed.json')
        ? [feedEvent('Week', '04T10:00', '08T20:00'), feedEvent('Hour', '06T18:00', '06T19:00')]
        : [],
    ),
  );
  eventStore.restored();
  await eventStore.load();

  const page = drawn(h(EventsPage, { query: '' }));

  const marked = (of: Element, tag: string, name: string) =>
    [...of.getElementsByTagName(tag)].filter((one) => one.getAttribute('class')?.startsWith(name));

  /** The names listed under each day, and then the heading of what runs through it. */
  const days = () =>
    marked(page, 'section', 'agenda-day').map((day) =>
      [...marked(day, 'span', 'agenda-name'), ...marked(day, 'h3', 'agenda-sub')].map((one) => one.textContent),
    );

  // From today, the 5th: the 4th, which the week started on, is with the earlier days.
  const folded = [['Week', 'On now'], ['Hour', 'All day1'], ['All day1'], ['Week']];

  expect(days()).toEqual(folded);

  const fold = [...page.getElementsByTagName('button')].filter((one) => one.textContent === 'All day1')[1] as Element;

  press(fold);
  expect(days()).toEqual(folded.with(2, ['Week', 'All day1']));
  expect(fold.getAttribute('aria-expanded')).toBe('true');

  press(fold);
  expect(days()).toEqual(folded);
});

test('a row says what type of event it is, in its tip and for a screen reader', async () => {
  const event = { ...feedEvent('National Trust', '05T10:00', '05T20:00'), heading: 'Regional Event' };

  vi.stubGlobal('fetch', async (url: string) => Response.json(url.endsWith('events-feed.json') ? [event] : []));
  eventStore.restored();
  await eventStore.load();

  const row = [...drawn(h(EventsPage, { query: '' })).getElementsByTagName('a')].find((link) =>
    link.getAttribute('class')?.startsWith('agenda-row'),
  );

  const said = [...(row?.childNodes ?? [])].map((part) => part.textContent);

  expect(said).toEqual([expect.stringContaining('National Trust'), 'Regional Event', expect.stringContaining('10')]);
  expect(row?.getAttribute('title')).toMatch(/^Regional Event · /);
});
