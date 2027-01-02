/** The Events page's Tracks view: a timeline of the events as horizontal bars, in one fixed row per event type. */

import type { RefObject, TargetedEvent, TargetedKeyboardEvent } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';

import { hiddenFor } from '../event-prefs.js';
import {
  addDays,
  DAY_MS,
  layoutTracks,
  overlaps,
  startOfDay,
  statusOf,
  timeRange,
  TRACK_MAX_DAYS,
  trackBar,
  typeClass,
  windowOf,
} from '../event-schedule.js';
import { admits, isDismissed, isNew, type EventStore } from '../event-store.js';
import { showTabbedTo } from '../focus.js';
import { dateFormat } from '../locale.js';
import type { Shown } from './events-shown.js';
import { EventBar, EventCount, type EventsView } from './events-view.js';

const dayFmt = dateFormat({ month: 'short', day: 'numeric' });

/**
 * The Tracks view's rows, in display order, keyed by the feed's `eventType` slug rather than its `heading` so the match
 * survives a wording change upstream. GO Battle League and GO Pass are deliberately absent, so an event of either type
 * never lands on the timeline — nor does one of a type the feed adds later, until it is given a row here. The labels
 * are ours where they read better than the feed's.
 */
const TRACKS = [
  { type: 'choose-your-path', label: 'Choose Your Path' },
  { type: 'community-day', label: 'Community Day' },
  { type: 'event', label: 'Events' },
  { type: 'pokemon-go-tour', label: 'GO Tour' },
  { type: 'max-battles', label: 'Max Battles' },
  { type: 'max-mondays', label: 'Max Mondays' },
  { type: 'raid-battles', label: 'Raid Battles' },
  { type: 'raid-day', label: 'Raid Day' },
  { type: 'raid-hour', label: 'Raid Hour' },
  { type: 'regional-event', label: 'Regional Event' },
  { type: 'research', label: 'Research' },
  { type: 'season', label: 'Season' },
  { type: 'pokemon-spotlight-hour', label: 'Spotlight Hour' },
  { type: 'timed-research', label: 'Timed Research' },
  { type: 'twitch-drops', label: 'Twitch Drops' },
  { type: 'wild-area', label: 'Wild Area' },
];

// Tracks view geometry. TRACK_DAY_PX is the single source for a day column's width: the bars are positioned in pixels
// from it, and the same value is handed to CSS as the --track-day custom property for the gridline background, so the
// two cannot drift. TRACK_LABEL_PX, the pinned left column's width, is handed over as --track-label for the scroll
// padding in the same way. The timeline runs from a couple of days before today to the latest event end, clamped to a
// sane span (see `layoutTracks`).
const TRACK_DAY_PX = 40;
const TRACK_BAR_H = 22;
const TRACK_LANE_GAP = 4;
const TRACK_LABEL_PX = 132;

/** How many days apart the dates are. A phone fits five days across, so two keeps a whole date in sight on one. */
const TRACK_DATE_DAYS = 2;

/** The size of a name or a date, and the space either side of a name, handed over as `--bar-text` and `--bar-pad`. */
const TRACK_TEXT_PX = 11;
const TRACK_PAD_PX = 7;

/** How wide each name or date comes out at `TRACK_TEXT_PX`: measured once, as every redraw lays the tracks out. */
const textWidths = new Map<string, number>();

/** How wide a name or a date comes out at `TRACK_TEXT_PX`, in pixels. */
function textWidth(text: string) {
  let width = textWidths.get(text);

  if (width === undefined) {
    const context = document.createElement('canvas').getContext('2d');

    if (context !== null) {
      context.font = `${TRACK_TEXT_PX}px ${getComputedStyle(document.body).fontFamily}`;
    }

    width = context?.measureText(text).width ?? text.length * TRACK_TEXT_PX;
    textWidths.set(text, width);
  }

  return width;
}

/**
 * How many times `TRACK_TEXT_PX` the Tracks view's text is drawn at, read off `date`, the first of its dates, while the
 * view is `open`. A reader can enlarge the text and nothing else, as with the aA menu of Safari on an iPhone, and that
 * leaves the size the stylesheet gives as it was.
 */
function useTextScale(date: RefObject<HTMLElement | null>, open: boolean) {
  const [scale, setScale] = useState(1);

  // A layout effect, so that the size is read before the tracks are first painted.
  useLayoutEffect(() => {
    if (date.current === null) {
      return;
    }

    const size = new ResizeObserver(([entry]) => {
      if (entry) {
        setScale(entry.contentRect.width / textWidth(entry.target.textContent));
      }
    });

    size.observe(date.current);

    return () => size.disconnect();
  }, [open]);

  return scale;
}

/**
 * Where along the timeline a bar is, where its name can be read and how much of that the name takes, with the space
 * either side of it. `stop` is the scroll that shows the two best, in the `room` there is beside the row names.
 */
function placeOf(element: HTMLElement, room: number) {
  // An `offsetLeft` is measured from where the pinned names end, so it is also the scroll that puts a bar there.
  const bar = { from: element.offsetLeft, to: element.offsetLeft + element.offsetWidth };
  const name = element.firstElementChild as HTMLElement;

  // A name along its bar keeps to the part of the bar in sight, so it can be read wherever enough of the bar is.
  if (name.className === 'name') {
    return { bar, name: bar, takes: name.offsetWidth + 2 * TRACK_PAD_PX, stop: bar.from };
  }

  const from = bar.from + name.offsetLeft;
  const to = from + name.offsetWidth;

  // Where the two do not both fit the name comes first, all but an edge of the bar: without it, the name would stand
  // under dates that are not the event's. The edge is as wide as the space at the name's far end and takes its place,
  // so a name that fits with its spaces stays whole. One that does not shows the part next to its bar.
  const stop =
    from < bar.from
      ? Math.max(from, bar.from + TRACK_PAD_PX - room)
      : Math.min(bar.to - TRACK_PAD_PX, Math.max(bar.from, to - room));

  return { bar, name: { from, to }, takes: name.offsetWidth, stop };
}

/**
 * Scrolls the timeline to the first of the bars `which` matches, where none of them is in view with its name. By
 * `scrollLeft`, as `scrollIntoView` could move the page too.
 */
function showFirst(timeline: HTMLElement, which: string) {
  const from = timeline.scrollLeft;
  const room = timeline.clientWidth - TRACK_LABEL_PX;
  const inSight = (span: { from: number; to: number }) => Math.min(span.to, from + room) - Math.max(span.from, from);

  const places = Array.from(timeline.querySelectorAll<HTMLElement>(which), (bar) => placeOf(bar, room));
  const first = places.sort((a, b) => a.bar.from - b.bar.from)[0];

  // The space on one side of a name can be cut, and the name still be whole.
  const isRead = ({ bar, name, takes }: (typeof places)[number]) =>
    inSight(bar) > 0 && inSight(name) >= Math.min(takes, room) - TRACK_PAD_PX;

  if (first && !places.some(isRead)) {
    timeline.scrollLeft = first.stop;
  }
}

/**
 * Brings the bar Tab has reached into view with its name. `showTabbedTo` goes by the box of the link, and a name beside
 * its bar is drawn outside that.
 */
function showTabbedToName(event: TargetedKeyboardEvent<HTMLElement>) {
  showTabbedTo(event);

  if (event.code === 'Tab') {
    showFirst(event.currentTarget, '.bar:focus');
  }
}

/**
 * How far along the timeline is scrolled, while the Tracks view is `open` and drawn for the `generation` of events a
 * load brought, and how large its text comes out.
 */
export function useTimeline({
  open,
  generation,
  search,
  unhidden,
}: {
  open: boolean;
  generation: number;
  search: string;
  unhidden: ReadonlySet<string>;
}) {
  const timelineRef = useRef<HTMLDivElement>(null);
  const datesRef = useRef<HTMLDivElement>(null);
  const dateRef = useRef<HTMLSpanElement>(null);

  const textScale = useTextScale(dateRef, open && generation > 0);

  /** How far along the timeline and the dates over it were last put. */
  const along = useRef(0);

  /** Where the timeline was before the search in the box, and where the search left it. */
  const searched = useRef<{ from: number; to: number } | null>(null);

  // Read before the timeline is drawn again, since one a search leaves shorter may not reach as far.
  const scrolled = timelineRef.current?.scrollLeft ?? 0;

  /**
   * Scroll the timeline to the first bar a search finds, where none of them is in view with its name: a bar can be
   * months off, and the reader would be told of matches over an empty grid, or shown a bar that could be any event.
   * Only as the search or what it is held against changes, so a reader who has since scrolled away is left there.
   *
   * Clearing the search puts the timeline back where it was, unless the reader has scrolled it since: Tracks has no
   * Today button to lead back with.
   */
  useLayoutEffect(() => {
    const timeline = timelineRef.current;

    if (timeline === null) {
      searched.current = null;
      along.current = 0;

      return;
    }

    const own = searched.current?.to === scrolled ? searched.current.from : scrolled;

    if (search.trim() === '') {
      if (searched.current !== null) {
        searched.current = null;
        timeline.scrollLeft = own;
      }

      return;
    }

    showFirst(timeline, '.bar');
    searched.current = { from: own, to: timeline.scrollLeft };
  }, [search, open, generation, unhidden]);

  /**
   * Larger text can move a name to the other side of its bar, and how large it is comes only after the tracks are first
   * laid out. So a search scrolls again for it, unless the reader has scrolled since.
   */
  useLayoutEffect(() => {
    const timeline = timelineRef.current;

    if (timeline !== null && searched.current?.to === scrolled) {
      showFirst(timeline, '.bar');
      searched.current.to = timeline.scrollLeft;
    }
  }, [textScale]);

  return {
    timelineRef,
    datesRef,
    textScale,

    /** The first of the dates, whose width says how large the text is. */
    dateRef,

    /**
     * Keeps the timeline and the dates over it together, whichever of the two the reader scrolls. The one brought along
     * then reports a scroll too, which is known by its place and left alone: the other may have moved on by then, and
     * would be dragged back.
     */
    scrollTogether: ({ currentTarget }: TargetedEvent<HTMLDivElement>) => {
      const other = currentTarget === datesRef.current ? timelineRef.current : datesRef.current;

      if (other !== null && currentTarget.scrollLeft !== along.current) {
        other.scrollLeft = currentTarget.scrollLeft;
        along.current = other.scrollLeft;
      }
    },
  };
}

/** The Tracks view: a Gantt chart, one fixed row per event type. */
export function tracksView(
  store: EventStore,
  { filter, hidden, isRevealed, isVisible }: Shown,
  { timelineRef, datesRef, dateRef, textScale, scrollTogether }: ReturnType<typeof useTimeline>,
): EventsView {
  const { events, prefs } = store;
  const { now } = filter;

  const { rangeStart, rangeStartMs, rangeEndMs, span, rows, undrawn } = layoutTracks(events, TRACKS, {
    now,
    hidden,
    carried: new Set(events.map(({ eventType }) => eventType)),
    isVisible,
    nameMs: ({ name }) => ((Math.ceil(textWidth(name) * textScale) + 2 * TRACK_PAD_PX) / TRACK_DAY_PX) * DAY_MS,
  });

  const width = span * TRACK_DAY_PX;
  const todayX = ((startOfDay(now).getTime() - rangeStartMs) / DAY_MS) * TRACK_DAY_PX;
  const shown = rows.reduce((sum, row) => sum + row.items.length, 0);

  // Held to the cards' own type filters as well as this view's, since the two can be set apart.
  const inCards = undrawn.filter((ev) => admits(ev, prefs, hiddenFor(prefs, 'cards'), filter) && isRevealed(ev)).length;

  const drawnRows = rows.flatMap(({ track, items, lanes }) => {
    // The least the row is tall. Larger text can put its name on more lines than that holds, and the lane follows.
    const height = Math.max(1, lanes) * (TRACK_BAR_H + TRACK_LANE_GAP) + TRACK_LANE_GAP;

    return [
      <div key={`l-${track.type}`} class="track-label" style={{ minHeight: `${height}px` }}>
        {track.label}
      </div>,
      <div key={`r-${track.type}`} class="track-lane" style={{ width: `${width}px` }}>
        {items.map((item) => {
          const bar = trackBar(item, rangeStartMs, rangeEndMs, TRACK_DAY_PX);
          const status = statusOf(item.ev, now).kind;
          const dismissed = isDismissed(prefs, item.ev);
          const fresh = isNew(prefs, item.ev);
          const marks = `${fresh ? ' · new' : ''}${dismissed ? ' · dismissed' : ''}`;

          return (
            <EventBar
              key={item.ev.eventID}
              store={store}
              ev={item.ev}
              bar={{
                class: [
                  `bar ${status}${fresh ? ' new' : ''}${typeClass(item.ev.eventType)}`,
                  ...(dismissed ? ['dismissed'] : []),
                  ...(item.beside === null ? [] : ['short', item.beside]),
                ].join(' '),
                title: `${item.ev.name} — ${timeRange(item.ev, now)}${marks}`,
                style: {
                  left: `${bar.left}px`,
                  width: `${bar.width}px`,
                  top: `${TRACK_LANE_GAP + item.lane * (TRACK_BAR_H + TRACK_LANE_GAP)}px`,
                  height: `${TRACK_BAR_H}px`,
                },
              }}
            >
              <span class={item.beside === null ? 'name' : 'beside'}>{item.ev.name}</span>
              {/* The ring is for the eye, and not every screen reader reads a title. */}
              {fresh && (
                <>
                  {' '}
                  <span class="sr">New</span>
                </>
              )}
            </EventBar>
          );
        })}
      </div>,
    ];
  });

  /** The columns, which the dates and the rows under them are each laid out in. */
  const grid = {
    class: 'tracks-inner',
    style: {
      'gridTemplateColumns': `${TRACK_LABEL_PX}px ${width}px`,
      '--track-day': `${TRACK_DAY_PX}px`,
      '--bar-text': `${TRACK_TEXT_PX}px`,
      '--bar-pad': `${TRACK_PAD_PX}px`,
    },
  };

  const today = <div class="track-today" style={{ left: `${TRACK_LABEL_PX + todayX}px` }} />;

  return {
    // Against the longest the timeline gets rather than its length now, which a type let through can add to.
    draws: (ev) =>
      TRACKS.some(({ type }) => type === ev.eventType) &&
      overlaps(windowOf(ev), rangeStartMs, rangeStartMs + TRACK_MAX_DAYS * DAY_MS),

    count: (
      <>
        {shown ? <EventCount of={shown} /> : 'No events to show'}
        {inCards > 0 && ` · ${inCards} ${shown ? 'more ' : ''}in Cards`}
      </>
    ),
    body: (
      <div class="tracks">
        <div class="tracks-dates" ref={datesRef} tabIndex={-1} onScroll={scrollTogether}>
          <div {...grid}>
            <div class="track-corner">Tracks</div>
            <div class="track-axis" style={{ width: `${width}px` }}>
              {/* The daily gridline comes from the CSS background. */}
              {Array.from({ length: Math.ceil(span / TRACK_DATE_DAYS) }, (_, at) => (
                <span
                  key={at}
                  ref={at === 0 ? dateRef : undefined}
                  class="axis-tick"
                  style={{ left: `${at * TRACK_DATE_DAYS * TRACK_DAY_PX}px` }}
                >
                  {dayFmt.format(addDays(rangeStart, at * TRACK_DATE_DAYS))}
                </span>
              ))}
            </div>
            {today}
          </div>
        </div>
        <div
          class="tracks-scroll"
          ref={timelineRef}
          style={{ '--track-label': `${TRACK_LABEL_PX}px` }}
          onKeyUp={showTabbedToName}
          onScroll={scrollTogether}
        >
          <div {...grid}>
            {drawnRows}
            {today}
          </div>
        </div>
      </div>
    ),
  };
}
