/** What the Calendar view lists under each day, read off the page as it is drawn. */

import { Element as XmlElement } from '@xmldom/xmldom';
import { Fragment, h, render } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import EventsPage from './events.js';
import { KEYS } from '../event-prefs.js';
import { eventStore, type EventStore } from '../event-store.js';
import { readFragment } from '../router.js';
import { drawn, press, spoken } from '../testing/drawn.js';
import { feedEvent as eventOf, shownIn, storeOf } from '../testing/events.js';
import { installFakeStorage } from '../testing/storage.js';
import { calendarView, useCalendar } from './events-calendar.js';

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

/** The view without the page, with `search` in the box: what its count says, its buttons and the history entry. */
function calendarOf(store: EventStore, search = '') {
  // Nothing is kept from one of these to the next.
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', { activeElement: null });

  const history = { state: null as unknown, replaceState: (state: unknown) => (history.state = state) };

  vi.stubGlobal('history', history);

  const Calendar = ({ now }: { now: Date }) => {
    const calendar = useCalendar(now, () => {});
    const { count, body } = calendarView(store, shownIn(store, 'calendar', { now, search }), calendar);

    return h(Fragment, {}, h('p', {}, count), body);
  };

  const root = drawn(h(Calendar, { now: new Date() }));

  // The calendar writes over the entry only at an address the shell has read.
  readFragment();

  return {
    history,
    count: () => root.getElementsByTagName('p')[0]?.textContent,
    button: (label: string) =>
      [...root.getElementsByTagName('button')].find((one) =>
        [one.getAttribute('aria-label'), one.textContent].includes(label),
      ) as Element,
    drawnAt: (now: Date) => render(h(Calendar, { now }), root),
  };
}

test('a search that finds nothing this month leads to the next month that has a match', async () => {
  const store = await storeOf(
    eventOf('Kanto'),
    eventOf('Johto', { start: '2099-03-03T10:00:00.000', end: '2099-03-04T10:00:00.000' }),
  );

  const { button, count } = calendarOf(store, 'johto');

  expect(count()).toBe('January 2099 · 0 events');
  press(button('Next match: March'));
  expect(count()).toBe('March 2099 · 1 event');
  expect(button('Next match: March')).toBeUndefined();
});

test('the month today is in is held as no month, so that the calendar follows the date into the next', async () => {
  const { button, count, drawnAt, history } = calendarOf(await storeOf());

  press(button('Next month'));
  expect(history.state).toEqual({ month: 2099 * 12 + 1 });
  press(button('Previous month'));
  expect(history.state).toEqual({ month: null });

  drawnAt(new Date(2099, 1, 1));
  expect(count()).toBe('February 2099 · 0 events');
});

test('the arrow on the button for the next month under the list is no part of its name', async () => {
  const { button } = calendarOf(await storeOf());

  expect(spoken(button('February ›'))).toBe('February');
});

test('Today brings its day into sight, whether or not its month is the one on show', async () => {
  const sought: (string | null)[] = [];

  Object.assign(XmlElement.prototype, {
    scrollIntoView(this: XmlElement) {
      sought.push(this.getAttribute('aria-current'));
    },
  });

  const { button } = calendarOf(
    await storeOf(eventOf('Kanto', { start: '2099-01-04T10:00:00.000', end: '2099-01-04T20:00:00.000' })),
  );

  press(button('Show 1 earlier day'));
  expect(button('Hide earlier days')).toBeDefined();
  expect(sought).toEqual([]);

  press(button('Today'));
  expect(sought).toEqual(['date']);

  press(button('Next month'));
  expect(sought).toEqual(['date']);

  press(button('Today'));
  expect(sought).toEqual(['date', 'date']);
});
