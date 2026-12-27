import { describe, expect, test } from 'vitest';

import {
  addDays,
  agendaOf,
  bySoonestEnd,
  DAY_MS,
  earlierMonthOf,
  layoutTracks,
  listedIn,
  mergeEvents,
  nextMonthOf,
  overlaps,
  packLanes,
  parseDate,
  relativeDay,
  relativeUnit,
  startOfDay,
  statusOf,
  timeRange,
  TRACK_LEAD_DAYS,
  TRACK_MAX_DAYS,
  TRACK_MIN_DAYS,
  trackBar,
  typeClass,
  windowOf,
  type AgendaEntry,
  type ParsedEvent,
  type TrackItem,
} from './event-schedule.js';
import { byCodeUnit } from './code-unit.js';
import { testEveryZone } from './testing/zones.js';

import type { FeedEvent } from './types.js';

/**
 * A feed entry, defaulting every field the case does not care about. The dates are the point of almost all of these, so
 * they are what each case names.
 */
const feedEvent = (over: Partial<FeedEvent>): FeedEvent => ({
  eventID: 'id',
  name: 'An Event',
  eventType: 'event',
  heading: 'Events',
  link: 'https://example.invalid/',
  image: 'https://example.invalid/i.png',
  start: null,
  end: null,
  ...over,
});

const parsed = (over: Partial<ParsedEvent>): ParsedEvent => ({
  eventID: 'id',
  name: 'An Event',
  eventType: 'event',
  heading: 'Events',
  link: '',
  image: '',
  start: null,
  end: null,
  startHasZone: false,
  added: null,
  renamedFrom: [],
  ...over,
});

/**
 * Every date below is built from local parts rather than parsed from a string, because `startOfDay` and `addDays` are
 * local-time constructors — so a fixture built the same way is the one that reads the same in every zone. Nothing here
 * asserts an absolute instant for that reason; what it asserts is a length, a boundary or an order.
 */
const at = (year: number, month: number, day: number, hour = 0, minute = 0) =>
  new Date(year, month - 1, day, hour, minute);

test('parseDate answers null for a missing or unusable date', () => {
  expect(parseDate(null)).toBeNull();
  expect(parseDate('')).toBeNull();
  expect(parseDate('not a date')).toBeNull();
  expect(parseDate('2026-09-21T06:00:00.000Z')?.toISOString()).toBe('2026-09-21T06:00:00.000Z');
});

/** `startOfDay` lands on a local midnight whatever time of day it is handed, which is what a day of the agenda is. */
test('startOfDay drops the time of day', () => {
  const midnight = startOfDay(at(2026, 9, 21, 23));

  expect([midnight.getHours(), midnight.getMinutes(), midnight.getSeconds()]).toEqual([0, 0, 0]);
  expect(midnight.getDate()).toBe(21);
});

/**
 * `addDays` counts calendar days rather than fixed spans of milliseconds, which is what the agenda needs: a day a clock
 * change makes 23 or 25 hours long is still one day.
 */
test('addDays steps calendar days across a month and year boundary', () => {
  expect(addDays(at(2026, 1, 30), 3).getTime()).toBe(at(2026, 2, 2).getTime());
  expect(addDays(at(2026, 12, 31), 1).getTime()).toBe(at(2027, 1, 1).getTime());
  expect(addDays(at(2026, 3, 1), -1).getTime()).toBe(at(2026, 2, 28).getTime());
});

/**
 * A step is one calendar day and not 86,400,000 milliseconds, which is the whole reason this is a `Date` constructor
 * rather than arithmetic: a day a clock change makes 23 or 25 hours long is still one day, and adding a fixed span
 * across one lands at 23:00 or 01:00 and drags every later day with it.
 *
 * Walking a whole year is what reaches that, since the two readings agree on every other day — so in a zone with no DST
 * at all they cannot be told apart, and this passes for a reason rather than catching anything. `testEveryZone` is what
 * puts it in a zone that does change its clocks whatever zone the machine is in: the fixed-span reading passes at
 * `Asia/Kathmandu` and at `UTC`, and fails at the other three.
 *
 * Each step is held to the first moment of its day, which is 1 am and not midnight in Cairo on 24 April 2026.
 */
testEveryZone('addDays lands on the start of every day of a year', () => {
  let day = at(2026, 1, 1);

  for (let i = 0; i < 365; i += 1) {
    day = addDays(day, 1);
    expect(new Date(day.getTime() - 1).getDate()).not.toBe(day.getDate());
  }

  expect([day.getFullYear(), day.getMonth(), day.getDate()]).toEqual([2027, 0, 1]);
});

const NOW = at(2026, 9, 21, 12);

/**
 * The four buckets. `active` covers a running window *and* one that has started with no announced end, which is the
 * case that carries a null `at` — the only kind that does, since `tbd` carries an explicit null and the other two
 * guarantee a `Date`.
 */
test.for([
  { when: 'no dates at all', ev: {}, kind: 'tbd', at: null },
  { when: 'a start in the future', ev: { start: at(2026, 9, 22) }, kind: 'upcoming', at: at(2026, 9, 22) },
  {
    when: 'an end in the past',
    ev: { start: at(2026, 9, 1), end: at(2026, 9, 10) },
    kind: 'ended',
    at: at(2026, 9, 10),
  },
  {
    when: 'a window around now',
    ev: { start: at(2026, 9, 20), end: at(2026, 9, 22) },
    kind: 'active',
    at: at(2026, 9, 22),
  },
  { when: 'a start in the past and no end', ev: { start: at(2026, 9, 1) }, kind: 'active', at: null },
  { when: 'an end in the future and no start', ev: { end: at(2026, 9, 30) }, kind: 'active', at: at(2026, 9, 30) },
])('an event with $when is $kind', ({ ev, kind, at: edge }) => {
  expect(statusOf(parsed(ev), NOW)).toEqual({ kind, at: edge });
});

/** The edges are inclusive of the window, so an event is active on the instant it starts and on the instant it ends. */
test('an event is active at both of its own edges', () => {
  const ev = parsed({ start: at(2026, 9, 20), end: at(2026, 9, 22) });

  expect(statusOf(ev, at(2026, 9, 20)).kind).toBe('active');
  expect(statusOf(ev, at(2026, 9, 22)).kind).toBe('active');
});

test('a dated event occupies exactly its own window', () => {
  const start = at(2026, 9, 20, 6);
  const end = at(2026, 9, 22, 18);

  expect(windowOf(parsed({ start, end }))).toEqual([start.getTime(), end.getTime()]);
});

/**
 * A one-ended event is a single-day marker rather than an open-ended band, which is what stops a season with no
 * announced end painting every following day of the grid. The day is the local one its date falls on, so the assertion
 * is the length and the boundary rather than an instant.
 */
test.for([
  { kind: 'a start with no end', ev: { start: at(2026, 9, 20, 18) } },
  { kind: 'an end with no start', ev: { end: at(2026, 9, 20, 18) } },
])('$kind occupies the one day it names', ({ ev }) => {
  const win = windowOf(parsed(ev));

  if (win === null) {
    throw new Error('expected a window');
  }

  expect(win[1]).toBe(addDays(new Date(win[0]), 1).getTime());
  expect(new Date(win[0]).getHours()).toBe(0);
  expect(new Date(win[0]).getDate()).toBe(20);
  expect(win[0]).toBeLessThanOrEqual(at(2026, 9, 20, 18).getTime());
});

/** A dateless event has no window, so it can never land on the timeline or count towards a month at all. */
test('a dateless event has no window', () => {
  expect(windowOf(parsed({}))).toBeNull();
  expect(overlaps(null, 0, Number.MAX_SAFE_INTEGER)).toBe(false);
});

/**
 * The overlap is half-open at both ends, so two windows that merely touch do not overlap — which is what keeps an event
 * ending at midnight off the next day's cell.
 */
test('overlaps is half-open, so touching windows do not overlap', () => {
  const win = [1000, 2000] as const;

  expect(overlaps(win, 1500, 2500)).toBe(true);
  expect(overlaps(win, 0, 1500)).toBe(true);
  expect(overlaps(win, 0, 3000)).toBe(true);
  expect(overlaps(win, 1200, 1800)).toBe(true);
  expect(overlaps(win, 2000, 3000)).toBe(false);
  expect(overlaps(win, 0, 1000)).toBe(false);
});

test('bySoonestEnd puts an event with no end last, and keeps the order of those ending together', () => {
  const events = [
    parsed({ eventID: 'years', start: at(2026, 3, 1), end: at(2029, 9, 12) }),
    parsed({ eventID: 'open', start: at(2026, 5, 1) }),
    parsed({ eventID: 'tonight', start: at(2026, 6, 1), end: at(2026, 9, 21, 20) }),
    parsed({ eventID: 'tonight-too', start: at(2026, 9, 1), end: at(2026, 9, 21, 20) }),
    parsed({ eventID: 'week', start: at(2026, 9, 20), end: at(2026, 9, 28) }),
  ];

  events.sort(bySoonestEnd);
  expect(events.map((ev) => ev.eventID)).toEqual(['tonight', 'tonight-too', 'week', 'years', 'open']);
});

describe('agendaOf', () => {
  const MONTH = at(2026, 9, 1);

  /** A now in another month, for the cases that are not about today and would otherwise carry it as a day. */
  const ELSEWHEN = at(2026, 11, 5);

  const agenda = (events: ParsedEvent[], now = ELSEWHEN) => agendaOf(events, MONTH, now);
  const entries = (list: readonly AgendaEntry[]) => list.map(({ ev, edge }) => [ev.eventID, edge]);

  /** The agenda's days as their dates and entries, less those that something only runs through. */
  const listed = (events: ParsedEvent[], now = ELSEWHEN) =>
    agenda(events, now)
      .days.filter((day) => day.entries.length > 0 || day.running.length === 0)
      .map((day) => [day.day.getDate(), entries(day.entries)]);

  test('an event is listed on the day it starts and the day it ends', () => {
    expect(listed([parsed({ eventID: 'a', start: at(2026, 9, 3, 10), end: at(2026, 9, 9, 20) })])).toEqual([
      [3, [['a', 'start']]],
      [9, [['a', 'end']]],
    ]);
  });

  test('a one-day event is listed once', () => {
    expect(listed([parsed({ eventID: 'a', start: at(2026, 9, 12, 14), end: at(2026, 9, 12, 17) })])).toEqual([
      [12, [['a', 'both']]],
    ]);
  });

  /**
   * An event is all month exactly when it neither starts nor ends inside the month, so it is listed either there or on
   * its days and never both. The month is half-open: its first instant is inside it, the next month's first is not.
   */
  test.for([
    { runs: 'from before the month to after it', start: at(2026, 8, 1), end: at(2026, 12, 31), allMonth: true },
    { runs: 'to the next month’s first instant', start: at(2026, 8, 1), end: at(2026, 10, 1), allMonth: true },
    { runs: 'from the month’s first instant', start: at(2026, 9, 1), end: at(2026, 12, 31), allMonth: false },
    { runs: 'to the month’s last minute', start: at(2026, 8, 1), end: at(2026, 9, 30, 23, 59), allMonth: false },
  ])('an event running $runs is all month: $allMonth', ({ start, end, allMonth }) => {
    const events = [parsed({ eventID: 'a', start, end })];

    expect(agenda(events).allMonth.map((ev) => ev.eventID)).toEqual(allMonth ? ['a'] : []);
    expect(listed(events)).toHaveLength(allMonth ? 0 : 1);
  });

  /**
   * The other side of the half-open month: an end on its first instant belongs to the month before, where the event ran
   * all month, rather than being listed again as ending at midnight on the 1st of a month it never reached.
   */
  test('an event ending on the month’s first instant is listed in the month before and not this one', () => {
    const ev = parsed({ eventID: 'a', start: at(2026, 7, 1), end: at(2026, 9, 1) });

    expect(agenda([ev])).toEqual({ allMonth: [], days: [] });
    expect(agendaOf([ev], at(2026, 8, 1), ELSEWHEN).allMonth.map(({ eventID }) => eventID)).toEqual(['a']);
  });

  test('an event outside the month is left out, and a one-ended event is listed on its one day', () => {
    const result = agenda([
      parsed({ eventID: 'before', start: at(2026, 8, 1), end: at(2026, 8, 20) }),
      parsed({ eventID: 'after', start: at(2026, 10, 2), end: at(2026, 10, 3) }),
      parsed({ eventID: 'opens', start: at(2026, 9, 5, 6) }),
      parsed({ eventID: 'closes', end: at(2026, 9, 7, 20) }),
      parsed({ eventID: 'opened-long-ago', start: at(2026, 1, 1) }),
      parsed({ eventID: 'undated' }),
    ]);

    expect(result.allMonth).toEqual([]);
    expect(result.days.map((day) => [day.day.getDate(), entries(day.entries)])).toEqual([
      [5, [['opens', 'start']]],
      [7, [['closes', 'end']]],
    ]);
  });

  test('the days run in order, each listing its events in the order they start or end', () => {
    expect(
      listed([
        parsed({ eventID: 'starts', start: at(2026, 9, 12, 9), end: at(2026, 9, 20) }),
        parsed({ eventID: 'ends', start: at(2026, 8, 20), end: at(2026, 9, 12, 8) }),
        parsed({ eventID: 'hour', start: at(2026, 9, 12, 10), end: at(2026, 9, 12, 11) }),
      ]),
    ).toEqual([
      [
        12,
        [
          ['ends', 'end'],
          ['starts', 'start'],
          ['hour', 'both'],
        ],
      ],
      [20, [['starts', 'end']]],
    ]);
  });

  test('today is a day of the agenda even with nothing on it', () => {
    expect(listed([], at(2026, 9, 21, 12))).toEqual([[21, []]]);
  });

  /**
   * What runs right through a day rides on it, the soonest to end first and one with no end last, leaving out the
   * events listed elsewhere: one starting or ending that day is an entry of the day, and one covering the month is
   * under `allMonth`.
   */
  test('a day carries the events running through it, and today those with no end as well', () => {
    const { days } = agenda(
      [
        parsed({ eventID: 'open', start: at(2026, 7, 10) }),
        parsed({ eventID: 'later', start: at(2026, 9, 10), end: at(2026, 9, 28) }),
        parsed({ eventID: 'sooner', start: at(2026, 9, 15), end: at(2026, 9, 23) }),
        parsed({ eventID: 'season', start: at(2026, 6, 1), end: at(2026, 12, 1) }),
        parsed({ eventID: 'ends-today', start: at(2026, 9, 15), end: at(2026, 9, 21, 20) }),
        parsed({ eventID: 'starts-today', start: at(2026, 9, 21, 9), end: at(2026, 9, 22, 9) }),
        parsed({ eventID: 'opens-today', start: at(2026, 9, 21, 10) }),
        parsed({ eventID: 'opens-tomorrow', start: at(2026, 9, 22) }),
        parsed({ eventID: 'closes', end: at(2026, 9, 28) }),
      ],
      at(2026, 9, 21, 12),
    );

    const today = days.find((day) => day.day.getDate() === 21);

    expect(today?.running.map((ev) => ev.eventID)).toEqual(['sooner', 'later', 'open']);
    expect(entries(today?.entries ?? [])).toEqual([
      ['starts-today', 'start'],
      ['opens-today', 'start'],
      ['ends-today', 'end'],
    ]);

    const through = days.map(({ day, running }) => [day.getDate(), running.map(({ eventID }) => eventID)]);

    // The day after, and one that is on the agenda for nothing else.
    expect(through).toContainEqual([22, ['sooner', 'later']]);
    expect(through).toContainEqual([26, ['later']]);
  });

  /** One that ends as a month begins finished the month before. */
  test('a month lists each event that starts, ends or runs in it', () => {
    const now = at(2026, 9, 21, 12);
    const events = [
      parsed({ eventID: 'open', start: at(2026, 7, 10) }),
      parsed({ eventID: 'opens-later', start: at(2026, 11, 2) }),
      parsed({ eventID: 'closes', end: at(2026, 10, 7) }),
      parsed({ eventID: 'closes-at-midnight', end: at(2026, 10, 1) }),
      parsed({ eventID: 'season', start: at(2026, 6, 1), end: at(2026, 12, 1) }),
      parsed({ eventID: 'day', start: at(2026, 9, 3, 10), end: at(2026, 9, 3, 11) }),
      parsed({ eventID: 'undated' }),
    ];

    const months = [7, 8, 9, 10, 11, 12].map((monthOfYear) =>
      [...listedIn(events, at(2026, monthOfYear, 1), now)].map(({ eventID }) => eventID).sort(byCodeUnit),
    );

    expect(months).toEqual([
      ['open', 'season'],
      ['season'],
      ['day', 'open', 'season'],
      ['closes', 'season'],
      ['opens-later', 'season'],
      [],
    ]);
  });
});

test.for([
  {
    which: 'the earliest of those after it',
    starts: [
      [2027, 3],
      [2027, 1],
    ],
    next: at(2027, 1, 1),
  },
  { which: 'the month after for one that runs past the end', starts: [[2026, 12]], next: at(2027, 1, 1) },
  { which: 'none where they are all over', starts: [[2026, 10]], next: null },
  { which: 'none where there are none', starts: [], next: null },
])('the next month of the events is $which', ({ starts, next }) => {
  const events = starts.map(([year = 0, month = 1]) =>
    parsed({ start: at(year, month, 20), end: at(year, month + 1, 10) }),
  );

  expect(nextMonthOf([...events, parsed({ eventID: 'undated' })], at(2026, 12, 1), at(2026, 12, 15))).toEqual(next);
});

/** The two months the calendar lists it in: the one it started in, then the one holding today. */
test('the next month of an event running with no end is the one it started in, then this one', () => {
  const next = [9, 10, 11, 12].map((month) =>
    nextMonthOf([parsed({ start: at(2026, 10, 20) })], at(2026, month, 1), at(2026, 12, 15)),
  );

  expect(next).toEqual([at(2026, 10, 1), at(2026, 12, 1), at(2026, 12, 1), null]);
});

test.for([
  {
    which: 'the last of those before it',
    starts: [
      [2026, 12],
      [2027, 1],
      [2027, 6],
    ],
    earlier: at(2027, 1, 1),
  },
  { which: 'the one holding today', starts: [[2026, 12]], earlier: at(2026, 12, 1) },
  { which: 'none where they were over before this month', starts: [[2026, 11]], earlier: null },
  { which: 'none where they are all later', starts: [[2027, 6]], earlier: null },
])('the earlier month of the events is $which', ({ starts, earlier }) => {
  const events = starts.map(([year = 0, month = 1]) =>
    parsed({ start: at(year, month, 20), end: at(year, month, 22) }),
  );

  expect(earlierMonthOf(events, at(2027, 4, 1), at(2026, 12, 15))).toEqual(earlier);
});

/** An item whose bar holds its name, or whose name reaches on to `to`. */
const laned = (startMs: number, endMs: number, to = endMs): TrackItem => ({
  ev: parsed({}),
  startMs,
  endMs,
  lane: 0,
  drawn: [startMs, to],
  beside: to === endMs ? null : 'right',
});

/**
 * Greedy interval partitioning: the first lane whose previous bar has already ended is reused, otherwise a new one
 * opens. Three overlapping events need three lanes; a fourth starting after the first ended goes back into lane 0.
 */
test('packLanes stacks overlapping events and reuses a freed lane', () => {
  const items = [laned(0, 30), laned(10, 40), laned(20, 50), laned(30, 60)];

  expect(packLanes(items)).toBe(3);
  expect(items.map((it) => it.lane)).toEqual([0, 1, 2, 0]);
});

/** A lane is free on the instant its previous bar ends, since a window is half-open at that end. */
test('packLanes reuses a lane for an event starting as the last one ends', () => {
  const items = [laned(0, 10), laned(10, 20)];

  expect(packLanes(items)).toBe(1);
  expect(items.map((it) => it.lane)).toEqual([0, 0]);
});

/** The event has ended, but the lane is not free while its name runs on past the start of the next. */
test('packLanes keeps a lane until the name beside a short bar ends', () => {
  const items = [laned(0, 10, 45), laned(20, 60), laned(50, 90)];

  expect(packLanes(items)).toBe(2);
  expect(items.map((it) => it.lane)).toEqual([0, 1, 0]);
});

test('packLanes needs no lanes for no events', () => {
  expect(packLanes([])).toBe(0);
});

describe('layoutTracks', () => {
  const LAYOUT_NOW = at(2026, 1, 10, 12);

  const TRACKS = [
    { type: 'event', label: 'Events' },
    { type: 'research', label: 'Research' },
  ];

  const layout = (
    events: ParsedEvent[],
    over: Partial<{ hidden: Set<string>; carried: Set<string>; isVisible: (ev: ParsedEvent) => boolean }> = {},
  ) =>
    layoutTracks(events, TRACKS, {
      now: LAYOUT_NOW,
      hidden: new Set(),
      carried: new Set(['event', 'research', 'go-battle-league']),
      isVisible: () => true,
      nameMs: () => 3 * DAY_MS,
      ...over,
    });

  /**
   * An event placed by whole days from the range's start. The range is `DAY_MS` multiples long however many hours the
   * local days in it have, so calendar arithmetic (`addDays`) would put a boundary an hour off in a zone that changes
   * its clocks within it.
   */
  const RANGE_START_MS = addDays(startOfDay(LAYOUT_NOW), -TRACK_LEAD_DAYS).getTime();

  const days = (id: string, from: number, to: number, eventType = 'event') =>
    parsed({
      eventID: id,
      eventType,
      start: new Date(RANGE_START_MS + from * DAY_MS),
      end: new Date(RANGE_START_MS + to * DAY_MS),
    });

  test('the range starts a couple of days before today and spans at least a month', () => {
    const { rangeStart, span, rangeEndMs } = layout([]);

    expect(rangeStart.getTime()).toBe(addDays(startOfDay(LAYOUT_NOW), -TRACK_LEAD_DAYS).getTime());
    expect(span).toBe(TRACK_MIN_DAYS);
    expect(rangeEndMs - rangeStart.getTime()).toBe(TRACK_MIN_DAYS * DAY_MS);
  });

  test('a bar shorter than its name has it beside it, before it where there is no room after', () => {
    const { rows, rangeEndMs, span } = layout([
      days('short', 1, 1.25),
      days('next', 3, 9),
      days('day', 10, 11),
      days('longer', 14, 15.5),
      days('last', 29.75, 30),
      days('late', 25, 28),
    ]);

    const items = rows[0]?.items ?? [];
    const from = (ms: number) => (ms - RANGE_START_MS) / DAY_MS;

    expect(items.map(({ ev, beside, drawn }) => [ev.eventID, beside, ...drawn.map(from)])).toEqual([
      ['short', 'right', 1, 4.5],
      ['next', null, 3, 9],
      ['day', 'right', 10, 14],
      ['longer', 'right', 14, 18.5],
      ['late', null, 25, 28],
      ['last', 'left', 26.75, 30.25],
    ]);

    // The names of the first and the last each cross a bar, which is then in a lane of its own.
    expect(items.map(({ lane }) => lane)).toEqual([0, 1, 0, 0, 0, 1]);
    expect(span).toBe(TRACK_MIN_DAYS);
    expect(from(rangeEndMs)).toBe(TRACK_MIN_DAYS);
  });

  test('the range grows to the latest end, up to the maximum', () => {
    expect(layout([days('a', 0, 50)]).span).toBe(50);
    expect(layout([days('a', 0, 500)]).span).toBe(TRACK_MAX_DAYS);
  });

  test('an event ending before the range, a dateless one or one of a type without a track is skipped', () => {
    const { rows } = layout([
      days('over', -20, -10),
      parsed({ eventID: 'undated' }),
      days('league', 0, 1, 'go-battle-league'),
      days('kept', 0, 1),
    ]);

    expect(rows.map((row) => row.items.map((item) => item.ev.eventID))).toEqual([['kept'], []]);
  });

  /** The span is clamped where `latestEnd` is not, so this one starts past the right edge of the lane. */
  test('an event starting past the range is dropped before it can claim a lane', () => {
    const { rows } = layout([days('far', 0, 500), days('beyond', TRACK_MAX_DAYS + 5, TRACK_MAX_DAYS + 9)]);

    expect(rows[0]?.items.map((item) => item.ev.eventID)).toEqual(['far']);
    expect(rows[0]?.lanes).toBe(1);
  });

  test('an event starting on the last instant of the range is dropped, one before it kept', () => {
    const edge = TRACK_MAX_DAYS;
    const { rows } = layout([days('far', 0, 500), days('on', edge, edge + 1), days('before', edge - 1, edge)]);

    expect(rows[0]?.items.map((item) => item.ev.eventID)).toEqual(['far', 'before']);
  });

  test('an event let through that has no bar is told of, and one filtered out is not', () => {
    const { undrawn } = layout(
      [
        days('far', 0, 500),
        days('beyond', TRACK_MAX_DAYS + 5, TRACK_MAX_DAYS + 9),
        days('over', -20, -10),
        parsed({ eventID: 'undated', eventType: 'event' }),
        days('league', 0, 1, 'go-battle-league'),
        days('dismissed', TRACK_MAX_DAYS + 5, TRACK_MAX_DAYS + 9),
      ],
      { isVisible: (ev) => ev.eventID !== 'dismissed' },
    );

    expect(undrawn.map((ev) => ev.eventID)).toEqual(['beyond', 'over', 'undated', 'league']);
  });

  test('a row whose type is filtered off drops out, but one merely emptied by visibility keeps its row', () => {
    const events = [days('a', 0, 1), days('b', 0, 1, 'research')];
    const notEvent = (ev: ParsedEvent) => ev.eventType !== 'event';

    expect(layout(events, { hidden: new Set(['event']), isVisible: notEvent }).rows).toMatchObject([
      { track: { type: 'research' }, items: [{ ev: { eventID: 'b' } }] },
    ]);

    expect(layout(events, { isVisible: notEvent }).rows).toMatchObject([
      { track: { type: 'event' }, items: [], lanes: 0 },
      { track: { type: 'research' }, items: [{ ev: { eventID: 'b' } }] },
    ]);
  });

  test('a track the feed carries no event of drops out', () => {
    const { rows } = layout([days('a', 0, 1)], { carried: new Set(['event']) });

    expect(rows.map((row) => row.track.type)).toEqual(['event']);
  });

  test('overlapping events in a row are packed into lanes in order of start', () => {
    const { rows } = layout([days('b', 1, 4), days('a', 0, 3)]);

    expect(rows[0]?.items.map((item) => [item.ev.eventID, item.lane])).toEqual([
      ['a', 0],
      ['b', 1],
    ]);
    expect(rows[0]?.lanes).toBe(2);
  });
});

describe('trackBar', () => {
  const DAY_PX = 40;
  const item = (startMs: number, endMs: number) => ({ startMs, endMs });

  test('a bar sits at its start and runs for its length', () => {
    expect(trackBar(item(2 * DAY_MS, 5 * DAY_MS), 0, 30 * DAY_MS, DAY_PX)).toEqual({ left: 80, width: 120 });
  });

  test('a bar is clipped to the range at either end', () => {
    expect(trackBar(item(-3 * DAY_MS, 5 * DAY_MS), 0, 30 * DAY_MS, DAY_PX)).toEqual({ left: 0, width: 200 });
    expect(trackBar(item(28 * DAY_MS, 40 * DAY_MS), 0, 30 * DAY_MS, DAY_PX)).toEqual({ left: 1120, width: 80 });
  });

  test('a bar is never narrower than half a day', () => {
    expect(trackBar(item(DAY_MS, DAY_MS + 1000), 0, 30 * DAY_MS, DAY_PX).width).toBe(20);
  });
});

/**
 * The relative label picks the largest unit that keeps the number readable, and the sign says which side of now it
 * falls on. The boundaries are the interesting part: 59 minutes is still minutes and 60 is an hour, 23 hours is still
 * hours and 24 is a day.
 *
 * The two 90-minute rows are not a typo. `Math.round` breaks a tie towards positive infinity rather than away from
 * zero, so `-1.5` rounds to `-1` where `1.5` rounds to `2` — which is why an event 90 minutes off reads as "in 2 hours"
 * ahead of now and "1 hour ago" behind it. The asymmetry is only ever half an hour wide at a label that is coarse by
 * design, so it is recorded here rather than papered over.
 */
test.for([
  { away: 'in 30 minutes', mins: 30, value: 30, unit: 'minute' },
  { away: '30 minutes ago', mins: -30, value: -30, unit: 'minute' },
  { away: 'in 59 minutes', mins: 59, value: 59, unit: 'minute' },
  { away: 'in 60 minutes', mins: 60, value: 1, unit: 'hour' },
  { away: 'in 90 minutes', mins: 90, value: 2, unit: 'hour' },
  { away: '90 minutes ago', mins: -90, value: -1, unit: 'hour' },
  { away: '91 minutes ago', mins: -91, value: -2, unit: 'hour' },
  { away: 'in 23 hours', mins: 23 * 60, value: 23, unit: 'hour' },
  { away: 'in 24 hours', mins: 24 * 60, value: 1, unit: 'day' },
  { away: 'in 10 days', mins: 10 * 24 * 60, value: 10, unit: 'day' },
  { away: 'right now', mins: 0, value: 0, unit: 'minute' },
])('an event $away reads as $value $unit', ({ mins, value, unit }) => {
  const target = new Date(NOW.getTime() + mins * 60_000);
  expect(relativeUnit(target, NOW)).toEqual({ value, unit });
});

/**
 * A day away is a day on the calendar and not 24 hours, since Intl words one as "tomorrow" or "yesterday". Each pair is
 * read from both ends, so what is ahead of one is as far behind the other. The last four each hold a day the clocks
 * change on in New York or Sydney, where the midnights counted between are then 47 or 49 hours apart.
 */
testEveryZone('an event over a day away is counted in days on the calendar', () => {
  const pairs = [
    { from: at(2026, 12, 23, 20, 30), to: at(2026, 12, 25), days: 2 },
    { from: at(2026, 12, 28, 7, 50), to: at(2026, 12, 29, 22), days: 1 },
    { from: at(2026, 12, 28, 22), to: at(2026, 12, 30, 7, 50), days: 2 },
    { from: at(2026, 12, 23), to: at(2026, 12, 24), days: 1 },
    { from: at(2026, 12, 23), to: at(2026, 12, 24, 23, 59), days: 1 },
    { from: at(2026, 12, 23, 23, 59), to: at(2026, 12, 25), days: 2 },
    { from: at(2026, 3, 7, 20, 30), to: at(2026, 3, 9), days: 2 },
    { from: at(2026, 4, 4, 20, 30), to: at(2026, 4, 6), days: 2 },
    { from: at(2026, 10, 3, 20, 30), to: at(2026, 10, 5), days: 2 },
    { from: at(2026, 10, 31, 20, 30), to: at(2026, 11, 2), days: 2 },
  ];

  for (const { from, to, days } of pairs) {
    expect(relativeUnit(to, from), `${to} from ${from}`).toEqual({ value: days, unit: 'day' });
    expect(relativeUnit(from, to), `${from} from ${to}`).toEqual({ value: -days, unit: 'day' });
  }
});

/** Under a day the label counts minutes and hours, so an event just past midnight is minutes away and not tomorrow. */
testEveryZone('midnight between now and an event under a day away does not make it a day', () => {
  expect(relativeUnit(at(2026, 12, 24, 0, 10), at(2026, 12, 23, 23, 50))).toEqual({ value: 20, unit: 'minute' });
  expect(relativeUnit(at(2026, 12, 24), at(2026, 12, 23, 23, 59))).toEqual({ value: 1, unit: 'minute' });
  expect(relativeUnit(at(2026, 12, 24, 10), at(2026, 12, 23, 20))).toEqual({ value: 14, unit: 'hour' });
});

/** The day the clocks go back is 25 hours long, so its last hour is over 24 away from its first and still today. */
testEveryZone('an event later today is never a day away', () => {
  const tomorrow = { value: 1, unit: 'day' };

  expect(relativeUnit(at(2026, 4, 5, 23, 50), at(2026, 4, 5, 0, 10))).not.toEqual(tomorrow);
  expect(relativeUnit(at(2026, 11, 1, 23, 50), at(2026, 11, 1, 0, 10))).not.toEqual(tomorrow);
});

/** A day alone is its midnight, which is hours behind now: today is no number of hours, nor is a yesterday 23 long. */
testEveryZone('a target known only to the day is counted in days however near it is', () => {
  expect(relativeDay(at(2026, 12, 24), at(2026, 12, 24, 0, 10))).toBe('today');
  expect(relativeDay(at(2026, 12, 24), at(2026, 12, 24, 23, 50))).toBe('today');
  expect(relativeDay(at(2026, 12, 23), at(2026, 12, 24, 0, 10))).toBe('yesterday');
  expect(relativeDay(at(2026, 11, 23), at(2026, 12, 24, 10))).toBe('31 days ago');

  // The clocks go forward in Sydney on the first and in New York on the second.
  expect(relativeDay(at(2026, 10, 4), at(2026, 10, 5))).toBe('yesterday');
  expect(relativeDay(at(2026, 3, 8), at(2026, 3, 9))).toBe('yesterday');
});

/**
 * An event the feed gave no type keeps the default colour rather than wearing a `type-` class with nothing after it.
 */
test('typeClass is empty for an event with no type', () => {
  expect(typeClass('community-day')).toBe(' type-community-day');
  expect(typeClass('')).toBe('');
});

/**
 * A card's date line says a date's year only where that is not the current one, so a range running into another year
 * does not read as ending before it starts and an ordinary one stays short. Read as the year each end of the line
 * carries rather than spelled out, the rest of it following the reader's locale.
 */
test.for([
  { range: 'runs into another year', start: at(2026, 9, 12), end: at(2029, 9, 11), years: [null, '2029'] },
  { range: 'started last year', start: at(2025, 9, 25), end: at(2026, 12, 30), years: ['2025', null] },
  { range: 'falls in one other year', start: at(2027, 1, 5), end: at(2027, 1, 9), years: ['2027', '2027'] },
  { range: 'falls in this year', start: at(2026, 12, 20), end: at(2026, 12, 28), years: [null, null] },
  { range: 'has no end', start: at(2027, 1, 5), end: null, years: ['2027'] },
  { range: 'has no start', start: null, end: at(2027, 1, 9), years: ['2027'] },
])('a date line that $range has the years $years', ({ start, end, years }) => {
  const line = timeRange(parsed({ start, end }), at(2026, 12, 23));

  expect(line.split(' – ').map((date) => /20\d\d/.exec(date)?.[0] ?? null)).toEqual(years);
});

/** Written twice, a shared day reads at a glance as two, so an event of one afternoon looks as if it lasts for days. */
test.for([
  { of: 'one afternoon', start: at(2026, 12, 24, 14), end: at(2026, 12, 24, 17), days: 1 },
  { of: 'one day of another year', start: at(2027, 1, 2, 14), end: at(2027, 1, 2, 17), days: 1 },
  { of: 'one evening past midnight', start: at(2026, 12, 24, 22), end: at(2026, 12, 25, 1), days: 2 },
  { of: 'the same day of two months', start: at(2026, 11, 24, 14), end: at(2026, 12, 24, 17), days: 2 },
])('the date line of an event of $of names $days day(s)', ({ start, end, days }) => {
  expect(timeRange(parsed({ start, end }), at(2026, 12, 23)).match(/Nov|Dec|Jan/g)).toHaveLength(days);
});

/**
 * A start with a zone is converted to the reader's clock, which the venue's own reads differently from, so the line
 * says whose it is on. One with none is the same clock time everywhere and says nothing.
 */
test('a date line says it is in the reader’s time zone only where it was converted to it', () => {
  const start = at(2026, 12, 23, 10);
  const line = (over: Partial<ParsedEvent>) => timeRange(parsed({ start, ...over }), start);

  expect(line({ startHasZone: true, end: at(2026, 12, 24) })).toMatch(/ \(in your time zone\)$/);
  expect(line({ startHasZone: true })).toMatch(/^From .* \(in your time zone\)$/);
  expect(line({ end: at(2026, 12, 24) })).not.toContain('time zone');
  expect(line({})).not.toContain('time zone');
});

/**
 * This repository's own entries are merged over the feed's by `eventID`, which is what lets `data/events.json` correct
 * an upstream entry rather than duplicate it. The name is the evidence: one list, and it reads as the local spelling.
 */
test('a local entry overrides a feed entry of the same eventID', () => {
  const merged = mergeEvents(
    [feedEvent({ eventID: 'a', name: 'As upstream has it', start: '2026-09-21T06:00:00.000Z' })],
    [feedEvent({ eventID: 'a', name: 'As we have it', start: '2026-09-21T06:00:00.000Z' })],
  );

  expect(merged.map((ev) => ev.name)).toEqual(['As we have it']);
});

/**
 * The stamp is one of two things an override does not take wholesale: an entry `data/events.json` has yet to have
 * stamped keeps the feed entry's, the event being no newer for having been corrected here, and one it has stamped keeps
 * its own.
 */
test.for([
  { local: undefined, added: '2026-09-01T00:00:00.000Z' },
  { local: '2026-10-01T00:00:00.000Z', added: '2026-10-01T00:00:00.000Z' },
])('an override stamped $local is first vended at $added', ({ local, added }) => {
  const [ev] = mergeEvents(
    [{ ...feedEvent({ eventID: 'a' }), added: '2026-09-01T00:00:00.000Z' }],
    [{ ...feedEvent({ eventID: 'a' }), added: local }],
  );

  expect(ev?.added?.toISOString()).toBe(added);
});

/** The other is `renamedFrom`, which a hand-written override has no reason to repeat and every reason to keep. */
test('an override keeps the earlier IDs of the feed entry it replaces', () => {
  const [ev] = mergeEvents(
    [{ ...feedEvent({ eventID: 'revealed' }), renamedFrom: ['placeholder'] }],
    [feedEvent({ eventID: 'revealed', name: 'As we have it' })],
  );

  expect(ev?.renamedFrom).toEqual(['placeholder']);
});

test('an event with no stamp, or one that will not parse, has none', () => {
  const merged = mergeEvents([feedEvent({ eventID: 'a' }), { ...feedEvent({ eventID: 'b' }), added: 'whenever' }], []);

  expect(merged.map((ev) => ev.added)).toEqual([null, null]);
});

test('an entry the feed does not carry is added rather than dropped', () => {
  const merged = mergeEvents([feedEvent({ eventID: 'a' })], [feedEvent({ eventID: 'b' })]);
  expect(merged.map((ev) => ev.eventID).sort()).toEqual(['a', 'b']);
});

/**
 * Either side may be empty, which is what lets the page tolerate a dead feed or a missing local file and draw the
 * other.
 */
test.for([
  { missing: 'the feed', feed: [], local: [feedEvent({ eventID: 'local' })], ids: ['local'] },
  { missing: 'the local list', feed: [feedEvent({ eventID: 'feed' })], local: [], ids: ['feed'] },
  { missing: 'both', feed: [], local: [], ids: [] },
])('a merge with $missing missing still answers', ({ feed, local, ids }) => {
  expect(mergeEvents(feed, local).map((ev) => ev.eventID)).toEqual(ids);
});

/**
 * Sorted by start, with a dateless event last rather than first — `Infinity` for a missing start, so the comparison is
 * between two numbers however many of them are missing. Every date here carries a zone, so the order is the same in
 * every timezone.
 */
test('a merge sorts by start and puts the dateless events last', () => {
  const merged = mergeEvents(
    [
      feedEvent({ eventID: 'late', start: '2026-09-23T00:00:00.000Z' }),
      feedEvent({ eventID: 'undated', start: null }),
      feedEvent({ eventID: 'early', start: '2026-09-21T00:00:00.000Z' }),
      feedEvent({ eventID: 'ends-only', start: null, end: '2026-09-22T00:00:00.000Z' }),
    ],
    [],
  );

  expect(merged.map((ev) => ev.eventID)).toEqual(['early', 'late', 'undated', 'ends-only']);
});

/**
 * Whether the start carried a zone is read off the feed's own string rather than through a `Date`, because a `Date`
 * built from a naive datetime is anchored to whichever zone the machine is in. A local event is 6am wherever you are;
 * one with a zone is a single instant worldwide.
 */
test.for([
  { given: '2026-09-21T06:00:00.000', zoned: false },
  { given: '2026-09-21T06:00:00.000Z', zoned: true },
  { given: '2026-09-21T06:00:00.000z', zoned: true },
  { given: '2026-09-21T06:00:00.000+10:00', zoned: true },
  { given: '2026-09-21T06:00:00.000-0500', zoned: true },
  { given: null, zoned: false },
])('a start of $given carries a zone: $zoned', ({ given, zoned }) => {
  const [ev] = mergeEvents([feedEvent({ start: given })], []);
  expect(ev?.startHasZone).toBe(zoned);
});

/** An unusable date is a dateless event rather than an Invalid Date travelling into the renderers. */
test('a merge drops a date it cannot parse', () => {
  const [ev] = mergeEvents([feedEvent({ start: 'soon', end: 'later' })], []);

  expect(ev?.start).toBeNull();
  expect(ev?.end).toBeNull();
  expect(statusOf(parsed({ ...ev }), NOW).kind).toBe('tbd');
});

test('a merge drops a link that is not a web URL and keeps the event', () => {
  const merged = mergeEvents(
    [feedEvent({ eventID: 'bad', link: 'javascript:alert(1)' }), feedEvent({ eventID: 'good' })],
    [],
  );

  expect(Object.fromEntries(merged.map((ev) => [ev.eventID, ev.link]))).toEqual({
    bad: undefined,
    good: 'https://example.invalid/',
  });
});
