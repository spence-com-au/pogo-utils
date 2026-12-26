/**
 * Where an event sits in time: the feed's two sources merged into one list, each entry's dates parsed, and the
 * placement the three views read off it. None of it needs a DOM, which is what lets a test reach these rules without
 * one — `src/pages/events.tsx` is a page component and so unreachable outside a browser.
 */

import { HAS_ZONE, type StampedEvent, webLink } from './event-feed.js';
import { LOCALE } from './locale.js';

/**
 * A feed entry with its dates parsed — the only shape the page itself works in. Not `Event`, which would shadow the
 * DOM's own for the whole page module, where the card's acknowledge handler takes a real `MouseEvent`.
 */
export interface ParsedEvent {
  eventID: string;
  name: string;
  heading: string;
  eventType: string;
  image: string;
  start: Date | null;
  end: Date | null;

  /** The event's source page, or undefined where the feed's was not a web URL — see `webLink`. */
  link: string | undefined;

  /** Whether the feed gave `start` a zone, so the label can say it was converted to the reader's own. */
  startHasZone: boolean;

  /** When the event was first vended, or null for one not yet stamped — see `StampedEvent`. */
  added: Date | null;

  /** The IDs the event was listed under before, empty for one never renamed — see `StampedEvent`. */
  renamedFrom: readonly string[];
}

export type StatusKind = 'active' | 'upcoming' | 'tbd' | 'ended';

/**
 * Where an event sits relative to now. A discriminated union rather than one shape with an optional `at`, because the
 * edge a card counts down to is exactly what a dateless event lacks. `tbd` still carries the field as an explicit
 * null, so `status.at` is readable without first ruling that kind out.
 */
export type Status =
  { kind: 'tbd'; at: null } | { kind: 'upcoming' | 'ended'; at: Date } | { kind: 'active'; at: Date | null };

/**
 * The half-open instant interval an event occupies, `[startMs, endMs]`. A tuple rather than a `number[]` so neither
 * end has to answer for a third element, and so `win[0]` stays a `number` — `noUncheckedIndexedAccess` adds
 * `| undefined` to an array's element but not to a tuple index. Not `Window`, for the reason `ParsedEvent` is not
 * `Event`.
 */
export type Span = readonly [number, number];

/** An event with a type the Tracks view has a row for, and when it runs. */
interface Tracked {
  ev: ParsedEvent;
  startMs: number;
  endMs: number;
}

/** One event placed on a Tracks row. `lane` is written by `packLanes` afterwards: it depends on the whole row. */
export interface TrackItem extends Tracked {
  lane: number;

  /** What of its lane the bar takes, and its name too where that is drawn beside it. */
  drawn: Span;

  /** The side of its bar the name is drawn on where the bar is too short to hold it, or null where it is not. */
  beside: 'left' | 'right' | null;
}

export const DAY_MS = 86_400_000;

export function parseDate(s: string | null): Date | null {
  if (!s) {
    return null;
  }

  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/**
 * How many days `target` is from `now`, counted on the reader's calendar rather than off the hours elapsed, since Intl
 * words one as "tomorrow" or "yesterday" and each of those names a day: on Wednesday evening Friday starts in 2 days,
 * though 28 hours are left. The count is rounded because a day the clocks change on is 23 or 25 hours long.
 */
const daysTo = (target: Date, now: Date) =>
  Math.round((startOfDay(target).getTime() - startOfDay(now).getTime()) / DAY_MS);

/**
 * The largest unit that keeps a relative label's number readable, and that number — whether "in 90 minutes" reads as
 * hours. The wording is Intl's: `relative()` hands this to a `RelativeTimeFormat`.
 */
export function relativeUnit(target: Date, now: Date) {
  const mins = Math.round((target.getTime() - now.getTime()) / 60_000);
  const abs = Math.abs(mins);

  if (abs < 60) {
    return { value: mins, unit: 'minute' as const };
  }

  if (abs < 60 * 24) {
    return { value: Math.round(mins / 60), unit: 'hour' as const };
  }

  return { value: daysTo(target, now), unit: 'day' as const };
}

const relFmt = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });

/**
 * `target` worded against `now` — "in 3 days", "yesterday" — for the Events page's cards and the notifications alike.
 */
export function relative(target: Date, now: Date) {
  const { value, unit } = relativeUnit(target, now);

  return relFmt.format(value, unit);
}

/** `relative()` for a `target` known only to the day, so one today reads "today" and not the hours since midnight. */
export const relativeDay = (target: Date, now: Date) => relFmt.format(daysTo(target, now), 'day');

const DATE_TIME = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' } as const;
const dateFmt = new Intl.DateTimeFormat(LOCALE, DATE_TIME);
const dateYearFmt = new Intl.DateTimeFormat(LOCALE, { ...DATE_TIME, year: 'numeric' });

/**
 * The absolute dates as a line of prose — a range, an open start, an open end, or that there are none. Four branches
 * for four cases rather than three and a fallthrough, so the checker confirms each `date` call has a date rather than
 * taking it on trust.
 *
 * A date outside the current year says which it is in, without which 12 September to 11 September reads as a range that
 * ends before it starts. An event over within a day says it once, so that it does not read as one that lasts for days.
 *
 * A start with a zone is one instant, drawn here on the reader's clock rather than the venue's, so the line says so.
 * One with none is the same clock time everywhere, so there is nothing to say.
 */
export function timeRange(ev: ParsedEvent, now: Date) {
  const converted = ev.start && ev.startHasZone ? ' (in your time zone)' : '';
  const fmtOf = (at: Date) => (at.getFullYear() === now.getFullYear() ? dateFmt : dateYearFmt);
  const date = (at: Date) => fmtOf(at).format(at);

  if (ev.start && ev.end) {
    const range =
      daysTo(ev.end, ev.start) === 0
        ? fmtOf(ev.start).formatRange(ev.start, ev.end)
        : `${date(ev.start)} – ${date(ev.end)}`;

    return `${range}${converted}`;
  }

  if (ev.start) {
    return `From ${date(ev.start)}${converted}`;
  }

  if (ev.end) {
    return `Until ${date(ev.end)}`;
  }

  return 'Date unknown';
}

/**
 * Where an event sits relative to now. `active` covers both a running window and one started with no end.
 *
 * `tbd` is rarely the announced-but-unscheduled event it sounds like. ScrapedDuck reads an event's identity off Leek
 * Duck's list but joins its dates in from a feed that drops them days earlier, so everything under the list's
 * "Recently ended" divider reaches us dateless — on 2026-09-24 the feed's five dateless events were exactly that
 * divider's five. So `tbd` mostly means an event already over, which is why `isRevealed` keeps the bucket behind the
 * `showUndated` toggle.
 */
export function statusOf(ev: ParsedEvent, now: Date): Status {
  if (!ev.start && !ev.end) {
    return { kind: 'tbd', at: null };
  }

  if (ev.start && now < ev.start) {
    return { kind: 'upcoming', at: ev.start };
  }

  if (ev.end && now > ev.end) {
    return { kind: 'ended', at: ev.end };
  }

  return { kind: 'active', at: ev.end };
}

/**
 * The instant window an event occupies, for the Tracks timeline. A start with no end is a single-day marker rather than
 * an open-ended band that would run to the timeline's end; an end with no start is a day at its end date.
 * `start ?? end` is null exactly when both are, so the dateless case needs no guard of its own.
 */
export function windowOf(ev: ParsedEvent): Span | null {
  if (ev.start && ev.end) {
    return [ev.start.getTime(), ev.end.getTime()];
  }

  const day = ev.start ?? ev.end;

  if (day === null) {
    return null;
  }

  return [startOfDay(day).getTime(), addDays(day, 1).getTime()];
}

export function overlaps(win: Span | null, from: number, to: number) {
  return win !== null && win[0] < to && win[1] > from;
}

/**
 * The soonest to end first, and an event with no end last. Among events already running, the ones that go on for months
 * began first, so an order by start would bury the ones about to end.
 */
export function bySoonestEnd(a: ParsedEvent, b: ParsedEvent) {
  return (a.end?.getTime() ?? Infinity) - (b.end?.getTime() ?? Infinity);
}

/** How an event meets a day of the agenda: starting on it, ending on it, or both, as a one-day event does. */
export interface AgendaEntry {
  ev: ParsedEvent;
  edge: 'start' | 'end' | 'both';
}

/**
 * A day of the Calendar view's agenda: what starts or ends on it, in the order it does so, and what runs right through
 * it. Only today carries the last, so `running` is empty on every other day.
 */
export interface AgendaDay {
  day: Date;
  entries: AgendaEntry[];
  running: ParsedEvent[];
}

/**
 * A month as the Calendar view lists it: the days something starts or ends on, and the events that do neither because
 * they cover the whole month, listed once under `allMonth` rather than on every day. Regional events run for months at
 * a time, so drawn on every day of the month they buried what changes from one day to the next.
 *
 * The edges are the event's own `start` and `end` rather than its `windowOf`, which rounds a one-ended event out to
 * midnight and would lose the time the agenda prints. A one-ended event has the one edge to list and never covers a
 * month. Today is a day of the agenda whenever it falls in the month, with or without anything on it, and carries the
 * events running through it that are not already listed under `allMonth`, the soonest to end first. One that has
 * started and has no end is among them, since `statusOf` has it running, and it comes last.
 */
export function agendaOf(events: readonly ParsedEvent[], month: Date, now: Date) {
  const monthStart = new Date(month.getFullYear(), month.getMonth(), 1);
  const monthEnd = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const within = (at: Date | null): at is Date => at !== null && at >= monthStart && at < monthEnd;
  const byDay = new Map<number, AgendaDay>();
  const allMonth: ParsedEvent[] = [];

  const dayOf = (at: Date) => {
    const day = startOfDay(at);
    const known = byDay.get(day.getTime());

    if (known !== undefined) {
      return known;
    }

    const made: AgendaDay = { day, entries: [], running: [] };
    byDay.set(day.getTime(), made);

    return made;
  };

  const today = within(now) ? dayOf(now) : null;

  for (const ev of events) {
    const { start, end } = ev;
    const starts = within(start);

    // An end on the month's first instant finished the month before, which lists it under `allMonth`, so it is no entry
    // of this one: a window is open at its end, as `overlaps` has it, which is what leaves it out of the month's count.
    const ends = within(end) && end > monthStart;

    if (starts && ends && startOfDay(start).getTime() === startOfDay(end).getTime()) {
      dayOf(start).entries.push({ ev, edge: 'both' });
      continue;
    }

    if (starts) {
      dayOf(start).entries.push({ ev, edge: 'start' });
    }

    if (ends) {
      dayOf(end).entries.push({ ev, edge: 'end' });
    }

    if (start !== null && end !== null && start < monthStart && end >= monthEnd) {
      allMonth.push(ev);
    }
  }

  if (today !== null) {
    const tomorrow = addDays(today.day, 1);

    today.running = events
      .filter(({ start, end }) => start !== null && start < today.day && (end === null || end >= tomorrow))
      .filter((ev) => !allMonth.includes(ev))
      .sort(bySoonestEnd);
  }

  const edgeOf = ({ ev, edge }: AgendaEntry) => Number(edge === 'end' ? ev.end : ev.start);

  for (const day of byDay.values()) {
    day.entries.sort((a, b) => edgeOf(a) - edgeOf(b));
  }

  return { allMonth, days: [...byDay.values()].sort((a, b) => a.day.getTime() - b.day.getTime()) };
}

/**
 * The events `agendaOf` lists in `month`, which its count, `nextMonthOf` and `earlierMonthOf` go by, so none can
 * disagree with it.
 */
export function listedIn(events: readonly ParsedEvent[], month: Date, now: Date) {
  const { allMonth, days } = agendaOf(events, month, now);

  return new Set([
    ...allMonth,
    ...days.flatMap(({ entries, running }) => [...entries.map(({ ev }) => ev), ...running]),
  ]);
}

/** The first month after `month` that `agendaOf` lists any of the events in, or null where there is none. */
export function nextMonthOf(events: readonly ParsedEvent[], month: Date, now: Date) {
  const after = (from: Date) => new Date(from.getFullYear(), from.getMonth() + 1, 1);

  // Nothing is listed past the last date of any event but one running with no end, which today lists.
  const last = Math.max(Number(now), ...events.map(({ start, end }) => Number(end ?? start)));

  for (let next = after(month); next.getTime() <= last; next = after(next)) {
    if (listedIn(events, next, now).size > 0) {
      return next;
    }
  }

  return null;
}

/**
 * The last month before `month` that `agendaOf` lists any of the events in, back to the one holding `now` and no
 * further, or null where there is none.
 */
export function earlierMonthOf(events: readonly ParsedEvent[], month: Date, now: Date) {
  const before = (from: Date) => new Date(from.getFullYear(), from.getMonth() - 1, 1);
  const first = new Date(now.getFullYear(), now.getMonth(), 1);

  for (let earlier = before(month); earlier.getTime() >= first.getTime(); earlier = before(earlier)) {
    if (listedIn(events, earlier, now).size > 0) {
      return earlier;
    }
  }

  return null;
}

/**
 * The class marking an event's type, so CSS can give each its own colour (the `.type-*` rules in `events.css`). Takes
 * the stable `eventType` slug rather than the human `heading`, and is worn by the card, the calendar's row, the
 * timeline's bar and the type chip alike, which is what keeps one type reading the same colour in all four.
 */
export function typeClass(eventType: string) {
  return eventType ? ` type-${eventType}` : '';
}

/**
 * Assign each item a `lane` — a sub-row within its track — by greedy interval partitioning: reuse the first lane that
 * is clear by where the item is drawn from, otherwise open a new one. Returns the lane count, which sets the track's
 * height so overlapping events stack instead of drawing over each other.
 */
export function packLanes(items: readonly TrackItem[]) {
  const laneEnds: number[] = [];

  for (const it of [...items].sort((a, b) => a.drawn[0] - b.drawn[0])) {
    const [from, to] = it.drawn;
    const free = laneEnds.findIndex((end) => end <= from);
    const lane = free === -1 ? laneEnds.length : free;

    laneEnds[lane] = to;
    it.lane = lane;
  }

  return laneEnds.length;
}

/**
 * What of the timeline an event's bar is drawn over: clipped to the range, and never less than half a day, which is as
 * narrow as a bar can be and still be pressed.
 */
function barSpan({ startMs, endMs }: Omit<Tracked, 'ev'>, range: Span): Span {
  const from = Math.max(startMs, range[0]);

  return [from, Math.max(from + DAY_MS / 2, Math.min(endMs, range[1]))];
}

/**
 * An event as it is drawn. A bar of a day or less has no room for a name, so that goes beside it, `nameMs` of the
 * timeline long: after it, or before it where it would run past the end of the range and widen the timeline.
 */
function placed(item: Tracked, range: Span, nameMs: number): TrackItem {
  const [from, to] = barSpan(item, range);

  if (to - from > DAY_MS) {
    return { ...item, lane: 0, drawn: [from, to], beside: null };
  }

  return to + nameMs <= range[1]
    ? { ...item, lane: 0, drawn: [from, to + nameMs], beside: 'right' }
    : { ...item, lane: 0, drawn: [from - nameMs, to], beside: 'left' };
}

/**
 * The Tracks timeline runs from `TRACK_LEAD_DAYS` before today to the latest event end, clamped to between
 * `TRACK_MIN_DAYS` and `TRACK_MAX_DAYS` long.
 */
export const TRACK_LEAD_DAYS = 2;
export const TRACK_MIN_DAYS = 30;
export const TRACK_MAX_DAYS = 120;

export interface TrackRow<R extends { type: string }> {
  track: R;
  items: TrackItem[];
  lanes: number;
}

/**
 * What the Tracks view draws: its span, and one row per track that survives the filters, each with its events packed
 * into lanes. And what it does not: `undrawn` is each event `isVisible` admits that has no bar, for the page to say so.
 *
 * A type with no track (GO Battle League, GO Pass) has no row, so it is dropped; an event ending before the window's
 * left edge is skipped. A track whose type is in `hidden` drops out entirely: a row is one `eventType`, which is what
 * the chips switch, so there is no still-visible part of it to keep. So does a track `carried` does not name, so a row
 * exists only where a chip can switch it off. A track emptied by dismissals or a search term (`isVisible`) keeps its
 * row.
 *
 * The right edge needs a guard of its own, mirroring the `win[1] <= rangeStartMs` one: `span` is clamped to
 * `TRACK_MAX_DAYS` where `latestEnd` is not, so an event starting past `rangeEndMs` would clip to a negative width and
 * draw at the minimum width past the lane's right edge, counted in the tally. It is dropped before `packLanes` so it
 * cannot claim a lane and raise the row's height for a bar nobody can see.
 */
export function layoutTracks<R extends { type: string }>(
  events: readonly ParsedEvent[],
  tracks: readonly R[],
  {
    now,
    hidden,
    carried,
    isVisible,
    nameMs,
  }: {
    now: Date;
    hidden: ReadonlySet<string>;
    carried: ReadonlySet<string>;
    isVisible: (ev: ParsedEvent) => boolean;

    /** How much of the timeline an event's name takes up, written out. */
    nameMs: (ev: ParsedEvent) => number;
  },
) {
  const rangeStart = addDays(startOfDay(now), -TRACK_LEAD_DAYS);
  const rangeStartMs = rangeStart.getTime();
  const byType = new Map(tracks.map((track) => [track.type, { track, items: [] as Tracked[] }]));
  const filteredTypes = new Set<string>();
  let latestEnd = rangeStartMs + TRACK_MIN_DAYS * DAY_MS;

  for (const ev of events) {
    const row = byType.get(ev.eventType);

    if (!row) {
      continue;
    }

    if (hidden.has(ev.eventType)) {
      filteredTypes.add(ev.eventType);
    }

    if (!isVisible(ev)) {
      continue;
    }

    const win = windowOf(ev);

    if (win === null || win[1] <= rangeStartMs) {
      continue;
    }

    latestEnd = Math.max(latestEnd, win[1]);
    row.items.push({ ev, startMs: win[0], endMs: win[1] });
  }

  const span = Math.min(TRACK_MAX_DAYS, Math.max(TRACK_MIN_DAYS, Math.ceil((latestEnd - rangeStartMs) / DAY_MS)));
  const rangeEndMs = rangeStartMs + span * DAY_MS;

  const rows = [...byType.values()].flatMap(({ track, items }): TrackRow<R>[] => {
    if (filteredTypes.has(track.type) || !carried.has(track.type)) {
      return [];
    }

    const inRange = items
      .filter((item) => item.startMs < rangeEndMs)
      .sort((a, b) => a.startMs - b.startMs)
      .map((item) => placed(item, [rangeStartMs, rangeEndMs], nameMs(item.ev)));

    return [{ track, items: inRange, lanes: packLanes(inRange) }];
  });

  const drawn = new Set(rows.flatMap(({ items }) => items.map(({ ev }) => ev)));
  const undrawn = events.filter((ev) => isVisible(ev) && !drawn.has(ev));

  return { rangeStart, rangeStartMs, rangeEndMs, span, rows, undrawn };
}

/** A bar's left edge and width in pixels, clipped to the range and never narrower than half a day's column. */
export function trackBar(item: Omit<Tracked, 'ev'>, rangeStartMs: number, rangeEndMs: number, dayPx: number) {
  const [from, to] = barSpan(item, [rangeStartMs, rangeEndMs]);

  return { left: ((from - rangeStartMs) / DAY_MS) * dayPx, width: ((to - from) / DAY_MS) * dayPx };
}

function normalise(raw: readonly StampedEvent[]): ParsedEvent[] {
  return raw.map((e) => ({
    eventID: e.eventID,
    name: e.name,
    heading: e.heading,
    eventType: e.eventType,
    link: webLink(e.link),
    image: e.image,
    start: parseDate(e.start),
    end: parseDate(e.end),
    startHasZone: typeof e.start === 'string' && HAS_ZONE.test(e.start),
    added: parseDate(e.added ?? null),
    renamedFrom: e.renamedFrom ?? [],
  }));
}

/**
 * The two feeds as one list, sorted by start, with this repository's own entries last so one overrides a feed event of
 * the same `eventID` rather than duplicating it. Either side may be empty, which is what lets the page tolerate a dead
 * feed or a missing local file. A dateless event sorts to the end on `Infinity`, where the cards view wants it.
 *
 * The Map is annotated because a bare `new Map()` is a `Map<any, any>` that `set` does not refine, so `normalise`
 * would check nothing at all about what it was handed.
 */
export function mergeEvents(feed: readonly StampedEvent[], local: readonly StampedEvent[]): ParsedEvent[] {
  const byEventId = new Map<string, StampedEvent>();

  // An override the vend has yet to stamp keeps the stamp of the feed entry it replaces, the event being no newer for
  // having been corrected here, and its earlier IDs too, the event having had them all the same.
  for (const e of [...feed, ...local]) {
    const replaced = byEventId.get(e.eventID);

    byEventId.set(e.eventID, {
      ...e,
      added: e.added ?? replaced?.added,
      renamedFrom: e.renamedFrom ?? replaced?.renamedFrom,
    });
  }

  return normalise([...byEventId.values()]).sort(
    (a, b) => (a.start?.getTime() ?? Infinity) - (b.start?.getTime() ?? Infinity),
  );
}
