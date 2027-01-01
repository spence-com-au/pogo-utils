/**
 * The Events page's Tracks view: a timeline laying events out as horizontal bars, one fixed row per event type, under
 * the dates it runs over.
 */

import type { RefObject, TargetedEvent } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';

import { hiddenFor, type Prefs } from '../event-prefs.js';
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
  type ParsedEvent,
} from '../event-schedule.js';
import { admits, isDismissed, isNew, isRevealed, type CardsFilter } from '../event-store.js';
import { showTabbedTo } from '../focus.js';
import { dayFmt } from './events-dates.js';
import { EventBar, EventCount, type EventsView } from './events-view.js';

/**
 * The Tracks view's rows, in display order, keyed by the feed's `eventType` slug rather than its `heading` so the
 * match survives a wording change upstream. GO Battle League and GO Pass are deliberately absent, so an event of either
 * type never lands on the timeline — nor does one of a type the feed adds later, until it is given a row here. The
 * labels are ours where they read better than the feed's.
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
 * Tells `onScale` how many times `TRACK_TEXT_PX` the Tracks view's text is drawn at, read off `date`, the first of its
 * dates. A reader can enlarge the text and nothing else, as with the aA menu of Safari on an iPhone, and that leaves
 * the size the stylesheet gives as it was.
 */
function useTextScale(date: RefObject<HTMLElement | null>, onScale: (scale: number) => void) {
  // A layout effect, so that the size is read before the tracks are first painted.
  useLayoutEffect(() => {
    if (date.current === null) {
      return;
    }

    const size = new ResizeObserver(([entry]) => {
      if (entry) {
        onScale(entry.contentRect.width / textWidth(entry.target.textContent));
      }
    });

    size.observe(date.current);

    return () => size.disconnect();
  }, []);
}

/**
 * Keeps the timeline and the dates over it together, whichever of the two the reader scrolls. `scrollTogether` is the
 * `onScroll` of both.
 */
function useScrollTogether() {
  const timelineRef = useRef<HTMLDivElement>(null);
  const datesRef = useRef<HTMLDivElement>(null);

  /** How far along the two were last put. */
  const along = useRef(0);

  /**
   * The one brought along then reports a scroll too, which is known by its place and left alone: the other may have
   * moved on by then, and would be dragged back.
   */
  function scrollTogether({ currentTarget }: TargetedEvent<HTMLDivElement>) {
    const other = currentTarget === datesRef.current ? timelineRef.current : datesRef.current;

    if (other !== null && currentTarget.scrollLeft !== along.current) {
      other.scrollLeft = currentTarget.scrollLeft;
      along.current = other.scrollLeft;
    }
  }

  return { timelineRef, datesRef, scrollTogether };
}

/**
 * Scroll the timeline to the first bar a search finds, where none of them is in view: a bar can be months off, and the
 * reader would be told of matches over an empty grid. Only as the search or what it is held against changes, so a
 * reader who has since scrolled away is left there. By `scrollLeft`, as `scrollIntoView` could move the page too.
 *
 * Clearing the search puts the timeline back where it was, unless the reader has scrolled it since: Tracks has no Today
 * button to lead back with.
 */
function useScrollToMatch(
  timeline: RefObject<HTMLElement | null>,
  search: string,
  generation: number,
  unhidden: CardsFilter['unhidden'],
) {
  /** Where the timeline was before the search in the box, and where the search left it. */
  const searched = useRef<{ from: number; to: number } | null>(null);

  // Read before the timeline is drawn again, since one a search leaves shorter may not reach as far.
  const scrolled = timeline.current?.scrollLeft ?? 0;

  useLayoutEffect(() => {
    const box = timeline.current;

    if (box === null) {
      return;
    }

    const own = searched.current?.to === scrolled ? searched.current.from : scrolled;

    if (search.trim() === '') {
      if (searched.current !== null) {
        searched.current = null;
        box.scrollLeft = own;
      }

      return;
    }

    // A bar's `offsetLeft` is measured from where the pinned names end, so it is also the scroll that puts it there.
    const bars = Array.from(box.querySelectorAll<HTMLElement>('.bar'), ({ offsetLeft, offsetWidth }) => ({
      from: offsetLeft,
      to: offsetLeft + offsetWidth,
    }));

    const from = box.scrollLeft;
    const to = from + box.clientWidth - TRACK_LABEL_PX;

    if (bars.length > 0 && !bars.some((bar) => bar.from < to && bar.to > from)) {
      box.scrollLeft = Math.min(...bars.map((bar) => bar.from));
    }

    searched.current = { from: own, to: box.scrollLeft };
  }, [search, generation, unhidden]);
}

/** The timeline and the dates over it, as `layout` places them. */
function Timeline({
  layout: { rangeStart, rangeStartMs, rangeEndMs, span, rows },
  prefs,
  filter: { now, search, unhidden },
  generation,
  onSeen,
  onTextScale,
}: Pick<Parameters<typeof tracksView>[0], 'prefs' | 'filter' | 'generation' | 'onSeen' | 'onTextScale'> & {
  layout: ReturnType<typeof layoutTracks<(typeof TRACKS)[number]>>;
}) {
  const dateRef = useRef<HTMLSpanElement>(null);
  const { timelineRef, datesRef, scrollTogether } = useScrollTogether();

  useTextScale(dateRef, onTextScale);
  useScrollToMatch(timelineRef, search, generation, unhidden);

  const width = span * TRACK_DAY_PX;
  const todayX = ((startOfDay(now).getTime() - rangeStartMs) / DAY_MS) * TRACK_DAY_PX;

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
              ev={item.ev}
              prefs={prefs}
              onSeen={onSeen}
              class={[
                `bar ${status}${fresh ? ' new' : ''}${typeClass(item.ev.eventType)}`,
                ...(dismissed ? ['dismissed'] : []),
                ...(item.beside === null ? [] : ['short', item.beside]),
              ].join(' ')}
              title={`${item.ev.name} — ${timeRange(item.ev, now)}${marks}`}
              style={{
                left: `${bar.left}px`,
                width: `${bar.width}px`,
                top: `${TRACK_LANE_GAP + item.lane * (TRACK_BAR_H + TRACK_LANE_GAP)}px`,
                height: `${TRACK_BAR_H}px`,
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

  return (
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
        onKeyUp={showTabbedTo}
        onScroll={scrollTogether}
      >
        <div {...grid}>
          {drawnRows}
          {today}
        </div>
      </div>
    </div>
  );
}

/** The Tracks view: a Gantt chart, one fixed row per event type. */
export function tracksView({
  events,
  prefs,
  filter,
  onSeen,
  onTextScale,
  generation,
  hidden,
  carried,
  isVisible,
  textScale,
}: {
  events: readonly ParsedEvent[];
  prefs: Prefs;
  filter: CardsFilter;
  onSeen: (ev: ParsedEvent) => void;
  onTextScale: (scale: number) => void;

  /** Which awaited load the events came with. */
  generation: number;

  /** The types turned off, which have no row. */
  hidden: ReadonlySet<string>;

  /** The types the events are of, the only ones with a row. */
  carried: ReadonlySet<string>;

  /** Whether an event survives the filters in force. */
  isVisible: (ev: ParsedEvent) => boolean;

  /** How many times `TRACK_TEXT_PX` the view's text is drawn at, as `onTextScale` was last told. */
  textScale: number;
}): EventsView {
  const { now } = filter;

  const layout = layoutTracks(events, TRACKS, {
    now,
    hidden,
    carried,
    isVisible,
    nameMs: ({ name }) => ((Math.ceil(textWidth(name) * textScale) + 2 * TRACK_PAD_PX) / TRACK_DAY_PX) * DAY_MS,
  });

  const { rangeStartMs } = layout;
  const shown = layout.rows.reduce((sum, row) => sum + row.items.length, 0);

  // Held to the cards' own type filters as well as this view's, since the two can be set apart.
  const inCards = layout.undrawn.filter(
    (ev) => admits(ev, prefs, hiddenFor(prefs, 'cards'), filter) && isRevealed(ev, filter),
  ).length;

  return {
    /** Against the longest the timeline gets rather than its length now, which a type let through can add to. */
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
      <Timeline
        layout={layout}
        prefs={prefs}
        filter={filter}
        generation={generation}
        onSeen={onSeen}
        onTextScale={onTextScale}
      />
    ),
  };
}
