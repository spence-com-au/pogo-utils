/** What the Events page shows a reader who comes back to it, read off the page as it is drawn. */

import { h } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import EventsPage from './events.js';
import { KEYS } from '../event-prefs.js';
import { eventStore } from '../event-store.js';
import { readFragment } from '../router.js';
import { drawn, press } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';

// The page's effects want a browser, and a press would run them.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useEffect() {} }));

let entry: { key: string };

beforeEach(() => {
  installFakeStorage();

  vi.stubGlobal('document', { baseURI: 'https://example.invalid/' });
  vi.stubGlobal('history', { state: null });
  vi.stubGlobal('window', { navigation: true });
  vi.stubGlobal('navigation', {
    get currentEntry() {
      return entry;
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A feed entry that is upcoming, and new to a reader whose seen record starts before it. */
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

/** The page opened at the history entry `key`: the button counting `what`, and the names on its cards. */
function opened(key: string, what: string) {
  entry = { key };

  const page = drawn(h(EventsPage, { query: '' }));

  return {
    count: [...page.getElementsByTagName('button')].find((one) => one.textContent.includes(what)) as Element,
    cards: () => [...page.getElementsByTagName('h3')].map((name) => name.textContent),
  };
}

/** The button that opens the filters, a press on which draws the page again. */
const filters = (page: Element) =>
  [...page.getElementsByTagName('button')].find((one) => one.textContent.startsWith('Filters')) as Element;

test('the button that opens the filters says how many of the types with a chip are off', async () => {
  const types = [
    ['community-day', 'Community Day'],
    ['raid-hour', 'Raid Hour'],
    ['season', 'Season'],
  ];

  vi.stubGlobal('fetch', async (url: string) =>
    Response.json(
      url.endsWith('events-feed.json')
        ? types.map(([eventType = '', heading]) => ({ ...feedEvent(eventType), eventType, heading }))
        : [],
    ),
  );
  await eventStore.load();
  entry = { key: 'off' };

  /** What the button says on a page drawn anew, as one hears the store through an effect, which it has none of here. */
  const says = () => filters(drawn(h(EventsPage, { query: '' }))).textContent;

  const page = drawn(h(EventsPage, { query: '' }));
  const chip = (label: string) =>
    [...page.getElementsByTagName('button')].find((one) => one.textContent === label) as Element;

  // Raid Hour and Season, of the seven that start off.
  expect(says()).toBe('Filters · 2 off');

  press(chip('Raid Hour'));
  expect(says()).toBe('Filters · 1 off');

  press(chip('Season'));
  expect(says()).toBe('Filters');
});

test('the New button on a card has a name that starts with New, for a voice command to find it by', async () => {
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json(url.endsWith('events-feed.json') ? [feedEvent('new')] : []),
  );
  localStorage.setItem(KEYS.seen, JSON.stringify({ through: null, ids: [] }));
  await eventStore.load();
  entry = { key: 'new' };

  const buttons = [...drawn(h(EventsPage, { query: '' })).getElementsByTagName('button')];
  const mark = buttons.find((button) => button.textContent === 'New');

  expect(mark?.getAttribute('aria-label')).toBe('New: mark “Event new” as seen');
});

test('a card just dismissed keeps its place, with nothing to press but an Undo that names its event', async () => {
  vi.stubGlobal('CSS', { escape: (id: string) => id });
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json(url.endsWith('events-feed.json') ? ['one', 'two', 'three'].map(feedEvent) : []),
  );
  await eventStore.load();
  entry = { key: 'undo' };

  const page = drawn(h(EventsPage, { query: '' }));

  const button = (label: string) =>
    [...page.getElementsByTagName('button')].find((one) => one.getAttribute('aria-label') === label) as Element;

  /** What each card has that can be pressed, by its name to a screen reader, after the event's name. */
  const cards = () =>
    [...page.getElementsByTagName('article')].map((card) => [
      card.getElementsByTagName('h3')[0]?.textContent,
      ...[...card.getElementsByTagName('a'), ...card.getElementsByTagName('button')]
        .filter((one) => !one.hasAttribute('inert'))
        .map((one) => one.getAttribute('aria-label')),
    ]);

  press(button('Dismiss “Event one”'));
  press(button('Dismiss “Event three”'));

  // The page hears the store through an effect, which it has none of here, so another press draws the last card.
  press(filters(page));

  expect(cards()).toEqual([
    ['Event one', 'Undo dismissing “Event one”'],
    ['Event two', 'Open “Event two”', 'Dismiss “Event two”', 'New: mark “Event two” as seen'],
    ['Event three', 'Undo dismissing “Event three”'],
  ]);

  press(button('Undo dismissing “Event one”'));
  press(filters(page));

  expect(cards()[0]).toEqual(['Event one', 'Open “Event one”', 'Dismiss “Event one”', 'New: mark “Event one” as seen']);
});

test('the calendar opens on the month its history entry holds, and holds the one stepped to', () => {
  const history = { state: { month: 2099 * 12 } as unknown, replaceState: (state: unknown) => (history.state = state) };

  vi.stubGlobal('history', history);
  localStorage.setItem(KEYS.view, JSON.stringify('calendar'));
  eventStore.restored();
  entry = { key: 'calendar' };

  const page = drawn(h(EventsPage, { query: '' }));

  // The page writes over the entry only at an address the shell has read.
  readFragment();

  const month = (of = page) =>
    [...of.getElementsByTagName('span')].find((one) => one.getAttribute('class') === 'callabel')?.textContent;

  const next = [...page.getElementsByTagName('button')].find((one) => one.getAttribute('aria-label') === 'Next month');

  expect(month()).toBe('January 2099');
  press(next as Element);
  expect(month()).toBe('February 2099');
  expect(history.state).toEqual({ month: 2099 * 12 + 1 });

  // Left before the last step had its turn to be written, which Back finds all the same.
  history.state = { month: 2099 * 12 };
  expect(month(drawn(h(EventsPage, { query: '' })))).toBe('February 2099');
});

test('a month opened from the foot of the last one starts under the toolbar, or at the top without it', async () => {
  const scrollBy = vi.fn();
  let toolbar = { bottom: 99 };

  vi.stubGlobal('scrollBy', scrollBy);
  vi.stubGlobal('history', { state: null, replaceState() {} });
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json(url.endsWith('events-feed.json') ? [feedEvent('one')] : []),
  );
  localStorage.setItem(KEYS.view, JSON.stringify('calendar'));
  eventStore.restored();
  await eventStore.load();
  entry = { key: 'foot' };

  const page = drawn(h(EventsPage, { query: '' }));

  Object.assign(Object.getPrototypeOf(page), {
    getBoundingClientRect(this: Element) {
      return this.tagName === 'main' ? { top: -500 } : toolbar;
    },
  });

  const nextMonth = () =>
    press(
      [...page.getElementsByTagName('button')].find((one) =>
        one.getAttribute('class')?.includes('agenda-next'),
      ) as Element,
    );

  nextMonth();
  expect(scrollBy).toHaveBeenLastCalledWith({ top: -599 });

  // In a narrow and short window the toolbar goes up the page with what is over the events.
  toolbar = { bottom: -500 };
  nextMonth();
  expect(scrollBy).toHaveBeenLastCalledWith({ top: -500 });
});

test('Back shows only the new or dismissed events where they were left so, and a new visit every one', async () => {
  const feed = ['seen', 'new', 'dismissed'].map(feedEvent);

  vi.stubGlobal('fetch', async (url: string) => Response.json(url.endsWith('events-feed.json') ? feed : []));
  localStorage.setItem(KEYS.seen, JSON.stringify({ through: null, ids: ['seen', 'dismissed'] }));
  localStorage.setItem(KEYS.dismissed, JSON.stringify(['dismissed']));
  eventStore.restored();
  await eventStore.load();

  const all = ['Event seen', 'Event new'];

  const newly = opened('a', '1 new event');
  expect(newly.cards()).toEqual(all);
  press(newly.count);
  expect(newly.cards()).toEqual(['Event new']);

  const dismissed = opened('b', '1 dismissed');
  expect(dismissed.cards()).toEqual(all);
  press(dismissed.count);
  expect(dismissed.cards()).toEqual(['Event dismissed']);

  expect(opened('a', '1 new event').cards()).toEqual(['Event new']);
  expect(opened('b', '1 dismissed').cards()).toEqual(['Event dismissed']);
  expect(opened('c', '1 dismissed').cards()).toEqual(all);
});
