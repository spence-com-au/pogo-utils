/** The Calendar view of the Events page on its own, handed what the page would hand it. */

import { h } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { loadPrefs } from '../event-prefs.js';
import { mergeEvents } from '../event-schedule.js';
import { NOTHING_REVEALED } from '../event-store.js';
import { drawn, press } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';
import { calendarView } from './events-calendar.js';

beforeEach(() => {
  installFakeStorage();
  vi.stubGlobal('document', {});
  onTestFinished(() => void vi.unstubAllGlobals());
});

const feedEvent = (name: string, start: string, end: string) => ({
  eventID: name.toLowerCase(),
  name,
  eventType: 'event',
  heading: 'Event',
  link: 'https://example.invalid/',
  image: '',
  start: `2099-${start}:00.000`,
  end: `2099-${end}:00.000`,
});

/** January 2099, as the months are counted. */
const JANUARY = 2099 * 12;

/** The view of `month` at noon on 5 January 2099. */
function view(month: number, handed: Partial<Parameters<typeof calendarView>[0]> = {}) {
  const calendar = {
    month,
    showMonth: vi.fn(),
    showNext: vi.fn(),
    showAllMonth: false,
    setShowAllMonth: vi.fn(),
    showAllDay: [],
    setShowAllDay: vi.fn(),
    showEarlier: false,
    setShowEarlier: vi.fn(),
  };

  const { count, body, draws } = calendarView({
    events: mergeEvents(
      [
        feedEvent('Past', '01-02T10:00', '01-02T12:00'),
        feedEvent('Hour', '01-06T18:00', '01-06T19:00'),
        feedEvent('Spring', '03-01T10:00', '05-01T10:00'),
      ],
      [],
    ),
    prefs: { ...loadPrefs(), seen: { through: null, ids: new Set(['past']) } },
    filter: { reveals: NOTHING_REVEALED, search: '', now: new Date(2099, 0, 5, 12) },
    onSeen() {},
    calendar,
    narrowed: false,
    isVisible: () => true,
    ...handed,
  });

  const page = drawn(h('main', null, h('p', null, count), body));

  const withClass = (tag: string, name: string) =>
    [...page.getElementsByTagName(tag)].filter((one) => one.getAttribute('class')?.split(' ').includes(name));

  return {
    calendar,
    draws,
    withClass,
    count: page.getElementsByTagName('p')[0]?.textContent,
    pressOn: (text: string) =>
      press([...page.getElementsByTagName('button')].find((one) => one.textContent.includes(text)) as Element),
  };
}

test('a month lists its days from today, folding the earlier ones away', () => {
  const { calendar, count, withClass, pressOn } = view(JANUARY);

  expect(count).toBe('January 2099 · 2 events');
  expect(withClass('h2', 'agenda-date').map((day) => day.getAttribute('aria-label'))).toEqual([
    expect.stringMatching(/5.*, today$/),
    expect.stringMatching(/6/),
  ]);
  expect(withClass('span', 'agenda-name').map((name) => name.textContent)).toEqual(['Hour New']);

  pressOn('Show 1 earlier day');
  expect(calendar.setShowEarlier).toHaveBeenCalledExactlyOnceWith(true);
});

test('the buttons at the top and the foot open the months around it, and Today the current one', () => {
  const { calendar, pressOn } = view(JANUARY + 1);

  pressOn('‹');
  pressOn('›');
  pressOn('Today');
  expect(calendar.showMonth.mock.calls).toEqual([[JANUARY], [JANUARY + 2], [null]]);

  pressOn('March ›');
  expect(calendar.showNext).toHaveBeenCalledOnce();
});

test('an event that covers the month is folded into one list over the days', () => {
  const { calendar, draws, withClass, pressOn } = view(JANUARY + 3);

  expect(withClass('section', 'agenda-all')[0]?.textContent).toContain('Spring');
  expect(withClass('section', 'agenda-day')).toEqual([]);
  expect(mergeEvents([feedEvent('Hour', '01-06T18:00', '01-06T19:00')], []).some(draws)).toBe(false);

  pressOn('All month1');
  expect(calendar.setShowAllMonth).toHaveBeenCalledExactlyOnceWith(true);
});

test('a narrowed month with nothing in it leads to the next one that has a match', () => {
  const { calendar, pressOn, withClass } = view(JANUARY, {
    narrowed: true,
    isVisible: ({ name }) => name === 'Spring',
  });

  expect(withClass('p', 'agenda-none')[0]?.textContent).toBe('No match this month.');

  pressOn('Next match: March');
  expect(calendar.showMonth).toHaveBeenCalledExactlyOnceWith(JANUARY + 2);
});

test('opening a row hands back its event as seen', () => {
  const onSeen = vi.fn();
  const { withClass } = view(JANUARY, { onSeen });

  press(withClass('a', 'agenda-row')[0] as Element);
  expect(onSeen).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'Hour' }));
});
