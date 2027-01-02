/**
 * Which lists of events `scripts/validate-gpx.mts` turns down, and why. `data/events.json` is written by hand, and each
 * slip below is one its readers take differently: the prune throws, the calendar drops the entry and the page keeps it,
 * or one of two entries disappears.
 *
 * Written out rather than read from `data/`, which holds only a list that passes.
 */

import { adoptable, eventProblems } from './event-checks.mts';
import type { FeedEvent } from './types.js';
import { expect, test } from 'vitest';

const event = (overrides: Partial<FeedEvent> = {}): FeedEvent => ({
  eventID: 'an-event',
  name: 'An Event',
  eventType: 'regional-event',
  heading: 'Regional Event',
  link: 'https://pokemongo.com/en/news/an-event',
  image: 'https://example.com/an-event.jpg',
  start: '2026-07-18T00:00:00.000',
  end: '2026-12-31T23:59:59.000',
  ...overrides,
});

test('a list of events with their own IDs and datetimes passes', () => {
  const zoned = event({ eventID: 'another', start: '2026-09-18T05:00:00.000Z', end: null });

  expect(eventProblems([event(), zoned])).toEqual([]);
});

test('an event announced before it is scheduled passes, null being how the feed says so', () => {
  expect(eventProblems([event({ start: null, end: null })])).toEqual([]);
});

test('an end that is a date with no time is named, the prune being unable to read it', () => {
  expect(eventProblems([event({ end: '2026-12-31' })])).toEqual([
    'an-event: end "2026-12-31" is not a datetime — expected one like "2026-12-31T23:59:59.000" or "…Z"',
  ]);
});

test('a start that is a date with no time is named, the calendar being unable to place it', () => {
  expect(eventProblems([event({ start: '2026-07-18' })])).toEqual([
    'an-event: start "2026-07-18" is not a datetime — expected one like "2026-12-31T23:59:59.000" or "…Z"',
  ]);
});

test('a date that is missing altogether is named rather than read as a null', () => {
  expect(eventProblems([event({ end: undefined as unknown as null })])).toEqual([
    'an-event: end "undefined" is not a datetime — expected one like "2026-12-31T23:59:59.000" or "…Z"',
  ]);
});

test('a datetime the calendar cannot read is named although the prune could', () => {
  // Valid to `Date.parse`, so `ended` takes it, but with no seconds: the calendar writes nothing for it, and an event
  // with no other date goes missing from it while the page keeps showing it.
  expect(eventProblems([event({ start: null, end: '2026-12-31T23:59Z' })])).toEqual([
    'an-event: end "2026-12-31T23:59Z" is not a datetime — expected one like "2026-12-31T23:59:59.000" or "…Z"',
  ]);
});

test('a datetime the calendar reads but `Date.parse` cannot is named once', () => {
  // The calendar takes a naive datetime on the strength of its first nineteen characters, and the prune and the page
  // hand all of it to `Date.parse`.
  const problems = eventProblems([event({ end: '2026-12-31T23:59:59.000Q' })]);

  expect(problems).toHaveLength(1);
  expect(problems[0]).toMatch(/^an-event: end "2026-12-31T23:59:59.000Q" is not a datetime/);
});

test('a start the calendar reads but the page cannot is named', () => {
  // The calendar copies a zoneless datetime's digits out without checking their range, so it would write
  // `DTSTART:20260718T250000` for an event the page shows with no start at all.
  expect(eventProblems([event({ start: '2026-07-18T25:00:00' })])).toEqual([
    'an-event: start "2026-07-18T25:00:00" is not a datetime — expected one like "2026-12-31T23:59:59.000" or "…Z"',
  ]);
});

test('an end on a day of the month that does not exist is named', () => {
  // `Date.parse` rolls 31 April over to 1 May, so the page shows the event ending on May 1 while the calendar writes
  // `DTEND:20260431T235959` — invalid iCalendar that the SKILL's "last moment of the final day" phrasing sets up for.
  expect(eventProblems([event({ end: '2026-04-31T23:59:59.000' })])).toEqual([
    'an-event: end "2026-04-31T23:59:59.000" is not a datetime — expected one like "2026-12-31T23:59:59.000" or "…Z"',
  ]);
});

test('a February 30 end is named rather than rolled over to March 2', () => {
  expect(eventProblems([event({ start: '2026-02-01T00:00:00.000', end: '2026-02-30T23:59:59.000' })])).toEqual([
    'an-event: end "2026-02-30T23:59:59.000" is not a datetime — expected one like "2026-12-31T23:59:59.000" or "…Z"',
  ]);
});

test('a start at hour 24 is named rather than rolled over to the next midnight', () => {
  // `Date.parse` takes `T24:00:00` for the next midnight, so the page reads a real instant while the calendar still
  // writes `T240000`.
  expect(eventProblems([event({ start: '2026-07-18T24:00:00.000' })])).toEqual([
    'an-event: start "2026-07-18T24:00:00.000" is not a datetime — expected one like "2026-12-31T23:59:59.000" or "…Z"',
  ]);
});

test('a UTC end on a day of the month that does not exist is named', () => {
  // V8 reads September 31 as October 1, so the calendar would publish the event a day late.
  expect(eventProblems([event({ end: '2026-09-31T22:00:00.000Z' })])).toEqual([
    'an-event: end "2026-09-31T22:00:00.000Z" is not a datetime — expected one like "2026-12-31T23:59:59.000" or "…Z"',
  ]);
});

test('a start after its end is named, the calendar refusing the VEVENT', () => {
  expect(eventProblems([event({ start: '2026-07-20T00:00:00.000', end: '2026-07-18T23:59:59.000' })])).toEqual([
    'an-event: start "2026-07-20T00:00:00.000" is after end "2026-07-18T23:59:59.000"',
  ]);
});

test('a start after its end is named when both ends carry a zone', () => {
  expect(eventProblems([event({ start: '2026-07-20T00:00:00.000Z', end: '2026-07-18T23:59:59.000+10:00' })])).toEqual([
    'an-event: start "2026-07-20T00:00:00.000Z" is after end "2026-07-18T23:59:59.000+10:00"',
  ]);
});

test('a pair mixing a zoned and a floating datetime is named, the calendar leaving out its end', () => {
  // Two days apart, so the pair reads as reversed whichever zone the machine is in: it is named for the mix alone.
  expect(eventProblems([event({ start: '2026-07-20T00:00:00.000', end: '2026-07-18T00:00:00.000Z' })])).toEqual([
    'an-event: start "2026-07-20T00:00:00.000" and end "2026-07-18T00:00:00.000Z" mix a zoned and a floating time',
  ]);
  expect(eventProblems([event({ start: '2026-07-20T00:00:00.000Z', end: '2026-07-18T00:00:00.000' })])).toEqual([
    'an-event: start "2026-07-20T00:00:00.000Z" and end "2026-07-18T00:00:00.000" mix a zoned and a floating time',
  ]);
});

test('a start and an end that share an instant pass, the calendar drawing a point in time', () => {
  expect(eventProblems([event({ start: '2026-07-18T18:00:00.000', end: '2026-07-18T18:00:00.000' })])).toEqual([]);
});

test('an event without a name is named, `escape(ev.name)` otherwise throwing a bare TypeError', () => {
  expect(eventProblems([event({ name: '' })])).toEqual([
    "an-event: no name — the calendar's SUMMARY and the page's search both read one",
  ]);
  expect(eventProblems([event({ name: undefined as unknown as string })])).toEqual([
    "an-event: no name — the calendar's SUMMARY and the page's search both read one",
  ]);
});

test('an entry with no type or heading is named, the search otherwise throwing for every event', () => {
  const untyped = event({ eventType: undefined as unknown as string, heading: 7 as unknown as string });

  expect(eventProblems([untyped])).toEqual([
    "an-event: no eventType — the page's search reads one",
    "an-event: no heading — the page's search reads one",
  ]);

  // As the vend writes a feed event that came without a heading, and may adopt it.
  expect(eventProblems([event({ heading: '' })])).toEqual([]);
});

test('an eventID an earlier entry has is named, the later entry overriding it in both merges', () => {
  expect(eventProblems([event(), event({ name: 'The Same Event Again' })])).toEqual([
    'an-event: an earlier entry has this eventID, which this one would silently override',
  ]);
});

test('an entry with no eventID is refused, there being nothing for a merge to key on', () => {
  expect(eventProblems([event({ eventID: '' })])).toEqual([expect.stringMatching(/^an event without an eventID: /)]);
  expect(eventProblems([event({ eventID: undefined as unknown as string })])).toEqual([
    expect.stringMatching(/^an event without an eventID: /),
  ]);
});

test('every entry is checked, so one fix does not reveal the next', () => {
  expect(
    eventProblems([event({ eventID: 'a', end: '2026-12-31' }), event({ eventID: 'b', start: '2026-07-18' })]),
  ).toHaveLength(2);
});

test.each([
  { fault: 'none', dates: ['2026-11-17T01:00:00.000Z', '2026-12-31T23:59:00.000Z'] },
  { fault: 'no dates', dates: [null, null] },
  {
    fault: 'a floating end after a zoned start',
    dates: ['2026-11-17T01:00:00.000Z', '2026-12-31T23:59:00.000'],
    adopted: ['2026-11-17T01:00:00.000', '2026-12-31T23:59:00.000'],
  },
  {
    fault: 'a floating end after a start with an offset',
    dates: ['2026-11-17T01:00:00.000+10:00', '2026-12-31T23:59:00.000'],
    adopted: ['2026-11-17T01:00:00.000', '2026-12-31T23:59:00.000'],
  },
  {
    fault: 'a zoned end after a floating start',
    dates: ['2026-11-17T01:00:00.000', '2026-12-31T23:59:00.000Z'],
    adopted: ['2026-11-17T01:00:00.000Z', '2026-12-31T23:59:00.000Z'],
  },
  {
    fault: 'a mixed pair whose digits run backwards',
    dates: ['2026-11-17T20:00:00.000Z', '2026-11-17T18:00:00.000'],
    adopted: [null, '2026-11-17T18:00:00.000'],
  },
  {
    fault: 'a start after the end',
    dates: ['2026-12-31T23:59:00.000', '2026-11-17T01:00:00.000'],
    adopted: [null, '2026-11-17T01:00:00.000'],
  },
  {
    fault: 'a start nothing can read',
    dates: ['2026-11-17', '2026-12-31T23:59:00.000'],
    adopted: [null, '2026-12-31T23:59:00.000'],
  },
  {
    fault: 'an end nothing can read',
    dates: ['2026-11-17T01:00:00.000', '2026-12-31'],
    adopted: ['2026-11-17T01:00:00.000', null],
  },
  { fault: 'neither date readable', dates: ['2026-11-17', 20261231 as unknown as string], adopted: [null, null] },
])('an event with $fault is adopted with the most of its dates that pass', ({ dates, adopted = dates }) => {
  const [start = null, end = null] = dates;
  const ev = adoptable(event({ start, end }));

  expect(ev).toEqual(event({ start: adopted[0], end: adopted[1] }));
  expect(eventProblems([ev])).toEqual([]);
});
