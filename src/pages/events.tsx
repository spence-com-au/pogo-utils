/**
 * The events calendar page. Draws Leek Duck's event list from `data/events-feed.json` — the copy of ScrapedDuck's JSON
 * mirror that `scripts/vend-feed.mts` refreshes on a schedule — merged with `data/events.json`, a repo-defined list in
 * the same shape whose entries override a feed event of the same `eventID` or add one the feed does not carry.
 * `EventStore` in `src/event-store.ts` loads and merges the two, and either source failing still renders the other.
 * `data/entries-by-event.json` says which events have routes here, so a card can link through to them on the map.
 *
 * Three views over the same data: a card list grouped by status, a month listed as the days events start and end on,
 * and a Tracks timeline laying events out as horizontal bars in fixed category rows. The search box, type filters and
 * dismissals apply to all three.
 */

import { Fragment, type ComponentChildren, type HTMLAttributes, type RefObject, type TargetedEvent } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { byCodeUnit } from '../code-unit.js';
import { routeSummary } from '../event-feed.js';
import { hiddenFor, hiddenToEdit, type Prefs, type View } from '../event-prefs.js';
import {
  addDays,
  agendaOf,
  bySoonestEnd,
  DAY_MS,
  earlierMonthOf,
  layoutTracks,
  listedIn,
  nextMonthOf,
  overlaps,
  relative,
  startOfDay,
  statusOf,
  timeRange,
  TRACK_MAX_DAYS,
  trackBar,
  typeClass,
  windowOf,
  type AgendaEntry,
  type ParsedEvent,
  type StatusKind,
} from '../event-schedule.js';
import {
  admits,
  eventNamed,
  foldsFor,
  isDismissed,
  isNew as isNewIn,
  isRevealed as isRevealedIn,
  matches,
  matchesHiddenByType,
  newlyVisible as newlyVisibleIn,
  NOTHING_REVEALED,
  useEventStore,
  type Reveals,
} from '../event-store.js';
import { fetchOrCached } from '../core/fetch-ok.mts';
import { keepFocus, showTabbedTo, usePinned, useUndoExpiry } from '../focus.js';
import { ENTRIES_BY_EVENT } from '../generated.js';
import { useKept } from '../kept.js';
import { dateFormat } from '../locale.js';
import { usePicture } from '../picture.js';
import { isRepeated } from '../popover.js';
import { replaceHeld, replaceQuery, toHash, writeTitle } from '../router.js';

import type { RouteIndex } from '../types.js';
import { Subscribe } from './events-subscribe.js';

/**
 * How often to recompute the relative labels against the wall clock, and — every `REFETCH_EVERY` ticks — pull the feed
 * again. Pages serves the feed with `cache-control: max-age=600`, so the ten minutes these multiply to is the soonest
 * a refetch can reach the network rather than the browser cache. For a tab left open all day.
 */
const TICK_MS = 60_000;
const REFETCH_EVERY = 10;

/** How long the Refresh button goes on saying that the events are up to date. */
const REFRESHED_MS = 2000;

/** How long after the last dismissal the cards offering to undo one stay. */
const UNDO_MS = 5000;

/**
 * How near an event's start or end has to be for the card's label to read as urgent — the `soon` class. A day covers
 * the "today or tonight" window a reader would actually change their plans over.
 */
const SOON_MS = DAY_MS;

/**
 * The largest per-card delay step in the grid's entry animation, in card positions. Past this the cards share the last
 * step, so a bucket of sixty does not leave its tail arriving a second and a half late.
 */
const STAGGER_MAX = 14;

const monthFmt = dateFormat({ month: 'long', year: 'numeric' });
const monthNameFmt = dateFormat({ month: 'long' });
const dayFmt = dateFormat({ month: 'short', day: 'numeric' });
const dayYearFmt = dateFormat({ month: 'short', day: 'numeric', year: 'numeric' });
const weekdayFmt = dateFormat({ weekday: 'short' });
const longDayFmt = dateFormat({ weekday: 'long', month: 'long', day: 'numeric' });
const hourFmt = dateFormat({ hour: 'numeric' });
const minuteFmt = dateFormat({ hour: 'numeric', minute: '2-digit' });

/**
 * The format for a time of day, leaving the minutes off on the hour — "6 am" rather than "6:00 am" — since nearly every
 * event starts and ends on one. Given both ends of a range, so that the two read in the same style. Only on a 12-hour
 * clock, whose am and pm say it is a time: on a 24-hour one the hour alone is a bare "20".
 */
const clockFor = (...times: Date[]) =>
  hourFmt.resolvedOptions().hour12 === true && times.every((time) => time.getMinutes() === 0) ? hourFmt : minuteFmt;

/**
 * The cards view's status buckets, in the order they are drawn. An array rather than an object keyed by kind, the
 * order being the point and an object saying it only by insertion — and `Object.entries` answers a `string` key
 * whatever the object's own keys are, where a row carrying its own kind narrows to one of the four.
 */
const GROUPS: readonly { kind: StatusKind; label: string }[] = [
  { kind: 'active', label: 'Happening now' },
  { kind: 'upcoming', label: 'Upcoming' },
  { kind: 'tbd', label: 'Date unknown' },
  { kind: 'ended', label: 'Recently ended' },
];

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

/**
 * The three reveals at the foot of the filter panel, each with its label and whether it is only offered to the cards
 * view. Both bucket reveals only mean anything there: the calendar and tracks views show a fixed window regardless,
 * and neither can draw a dateless event at all, there being no day to put it on.
 */
const REVEALS = [
  { name: 'showPast', label: 'Ended', cardsOnly: true },
  { name: 'showUndated', label: 'Undated', cardsOnly: true },
  { name: 'showHidden', label: 'Dismissed', cardsOnly: false },
] as const satisfies readonly { name: keyof Reveals; label: string; cardsOnly: boolean }[];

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
 * A card's picture, which takes itself off the card when it fails to load rather than leaving the browser's
 * broken-image glyph. Its own component so the failure is state rather than a node removing itself from a tree the
 * reconciler believes it still owns. Cards are keyed by event ID, so the refetch hands this same instance a rehosted
 * image under an unchanged event.
 */
function Thumb({ src }: { src: string }) {
  const { missing, onError } = usePicture(src);

  return missing ? null : <img class="thumb" loading="lazy" src={src} alt="" onError={onError} />;
}

/**
 * How many events a view shows, the figure its count line leads with. One string, so that a screen reader reads out the
 * noun with a number that changes.
 */
const EventCount = ({ of }: { of: number }) => <b>{`${of} event${of === 1 ? '' : 's'}`}</b>;

/**
 * An event's row in the calendar or its bar on the tracks: a link to its source page, taking the `opening` handlers a
 * card's link takes, or a `<span>` for an event whose link `webLink` dropped — the reason the cards view leaves its
 * overlay out. An `<a>` with no `href` would still be drawn as something to click, yet take no focus and open nothing.
 */
function eventBar(
  ev: ParsedEvent,
  bar: Pick<HTMLAttributes<HTMLElement>, 'class' | 'style' | 'title'>,
  children: ComponentChildren,
  opened: Pick<HTMLAttributes<HTMLAnchorElement>, 'onClick' | 'onAuxClick'>,
) {
  return ev.link === undefined ? (
    <span key={ev.eventID} {...bar}>
      {children}
    </span>
  ) : (
    <a key={ev.eventID} {...bar} {...opened} href={ev.link} target="_blank" rel="noopener">
      {children}
    </a>
  );
}

/**
 * The route and waypoint counts per event. Unchecked, and the return type therefore a claim about a file this
 * repository generates rather than one this function verified — `validate-gpx.mts` is what holds the file and the GPX
 * tree in step. A card tolerates a miss either way: an event the index does not name simply gets no map link.
 */
async function fetchRouteIndex(): Promise<RouteIndex> {
  return (await fetchOrCached(ENTRIES_BY_EVENT)).json();
}

/** What finds an event's card in the grid. */
const slotOf = ({ eventID }: ParsedEvent) => `[data-event="${CSS.escape(eventID)}"]`;

/** The search a fragment carries, which is typed into the box as the page opens. */
const searchIn = (fragment: string) => new URLSearchParams(fragment).get('q') ?? '';

export default function EventsPage({ query: fragment }: { query: string }) {
  /**
   * The feed and the reader's saved choices, shared with the notifications in the top bar so that a card's New mark and
   * its notification are one fact: clearing either redraws both. The page redraws whenever the store changes.
   */
  const store = useEventStore();

  /**
   * The reader's saved choices, held as the one mutable object the store hands out: `hiddenToEdit` answers a set the
   * caller adds to and deletes from. So this is a reference rather than state, and a change is drawn once `commit` has
   * saved it, or the store's own method where it has one, as for a dismissal. Re-read from storage as the page opens,
   * for the view: the store takes in everything else another browser tab saves as it is saved.
   */
  const [prefs] = useState(() => store.reloadPrefs());

  /**
   * Write one preference back and redraw this page and the top bar. Named rather than keyed so a call site cannot pair
   * a key with the wrong value.
   */
  const commit = (name: Parameters<typeof store.commit>[0]) => store.commit(name);

  /**
   * The feed entries the page is drawing, sorted by start, and how the load that fetched them went. `generation` is
   * which awaited load the cards on screen came with, which is what their entry animation is keyed by. A CSS animation
   * runs when its element mounts, so a new number builds a new grid and plays it while the same number leaves the grid
   * alone, and the focus on a card in it — which is what keeps the minute's re-render from twitching every card as the
   * relative labels move, and the ten-minute refetch from throwing the reader off the card they are on.
   */
  const { events, failed, awaited, generation } = store;

  /**
   * How many routes and waypoints each event has here and the countries they are in, by `eventID`. Empty until the
   * index has loaded, and left as it is by a fetch that fails — see `load`, which tolerates any one of the three
   * sources going missing.
   */
  const [routeIndex, setRouteIndex] = useState<RouteIndex>({});

  /**
   * What the Refresh button says, which goes by its press alone: the page fetches the events by itself too, and a
   * button nobody pressed should not change.
   */
  const [refreshing, setRefreshing] = useState<'Refresh' | 'Refreshing…' | 'Up to date'>('Refresh');

  useEffect(() => {
    if (refreshing !== 'Up to date') {
      return;
    }

    const rest = setTimeout(() => setRefreshing('Refresh'), REFRESHED_MS);

    return () => clearTimeout(rest);
  }, [refreshing]);

  /** Recomputed every minute, which is what keeps the relative labels honest without anything else being redrawn. */
  const [now, setNow] = useState(() => new Date());

  /**
   * Whether an `?event=` link has shown the cards over the saved view. Only the cards can be made to draw any event, so
   * that is where a link lands. Held for the visit rather than saved, so the next one opens on the reader's choice.
   */
  const [arrived, setArrived] = useState(false);
  const view = arrived ? 'cards' : prefs.view;

  /** What was last typed in the search box, which the address carries too, or a link's event's name as it landed. */
  const [entered, setEntered] = useState(() => searchIn(fragment));

  /** The status buckets folded since the page was last narrowed, which stand in for the saved ones while it is. */
  const [foldedSince, setFoldedSince] = useState<ReadonlySet<StatusKind>>(new Set());

  // A session's choices rather than saved preferences; `prefs` is what survives a reload.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [reveals, setReveals] = useKept<Reveals>('reveals', NOTHING_REVEALED);

  /**
   * The types unhidden for this visit, by an `?event=` link to land on its event or by **Show them** over a search, let
   * through on every view while storage goes on hiding them. Held here rather than taken out of the stored set, which
   * every chip writes back whole, so no click can save them.
   */
  const [unhidden, setUnhidden] = useState<ReadonlySet<string>>(new Set());

  /**
   * The ID of the event that link landed on while the reader has left the search box as the link filled it, which
   * narrows the page to it: the names of other events can hold its own, as "Super Mega Raid Day" holds "Raid Day".
   */
  const [linked, setLinked] = useState<string | null>(null);

  /** That event as the last load has it, which a rename since the link landed has given another ID and name. */
  const linkedEvent = linked === null ? undefined : eventNamed(events, linked);

  /** What the search box holds, which for that event is the name it goes by now. */
  const search = linkedEvent?.name ?? entered;

  useLayoutEffect(() => writeTitle('events', search));

  /**
   * Whether the reader has narrowed the page to the events the header reports as new, by pressing that count. Read
   * live rather than as a snapshot of the IDs, so a card opened or marked as seen drops out as its mark does.
   */
  const [onlyNew, setOnlyNew] = useKept('onlyNew', false);

  /** Whether the reader has narrowed the cards to the dismissed events, by pressing the summary's count of them. */
  const [onlyDismissed, setOnlyDismissed] = useKept('onlyDismissed', false);

  /**
   * The IDs of the events just dismissed, whose cards stay, faded and with a button to undo that, for a few seconds or
   * until the reader changes what the page shows. All of them rather than the last alone, as a card that went at the
   * next dismissal would move the ones after it up under the finger. Not saved, so a reload takes them away.
   */
  const [undoable, setUndoable] = useState<ReadonlySet<string>>(new Set());

  // They go together, timed from the last dismissal, so that none goes while the reader is still dismissing others.
  useUndoExpiry(undoable, undoable.size === 0 ? null : UNDO_MS, () => setUndoable(new Set()));

  /**
   * The month the calendar view is showing, or the current one until the reader steps off it. `showMonth` keeps it with
   * the history entry, as `keepScroll` keeps the scroll, which is a place in that month and no other. A reload goes by
   * that. Back goes by what `useKept` keeps, since a held key can leave the entry a few months behind. A count of
   * months from year 0 rather than a `Date`, which a reader who has flown west since would find in the month before.
   */
  const [calMonth, setCalMonth] = useKept(
    'calMonth',
    (history.state as { month?: number | null } | null)?.month ?? null,
  );

  const thisMonth = now.getFullYear() * 12 + now.getMonth();

  // What the calendar view has unfolded: the events covering the whole month, the days whose own list of what runs
  // through them is, each as the time it starts at, and the days before today.
  const [showAllMonth, setShowAllMonth] = useKept('showAllMonth', false);
  const [showAllDay, setShowAllDay] = useKept<readonly number[]>('showAllDay', []);
  const [showEarlier, setShowEarlier] = useKept('showEarlier', false);

  /**
   * An `?event=` the fragment named and the feed had not yet arrived to apply. Held rather than re-read so the arrival
   * is spent once: a ten-minute re-fetch must not re-apply it over whatever the reader has since typed.
   */
  const pending = useRef<string | null>(null);

  /** Whether that link named an event neither file lists, which the count line says until the reader moves on. */
  const [unlisted, setUnlisted] = useState(false);

  const toolbarRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const subscribeRef = useRef<HTMLDialogElement>(null);
  const missedRef = useRef<HTMLParagraphElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const datesRef = useRef<HTMLDivElement>(null);
  const dateRef = useRef<HTMLSpanElement>(null);

  /** Whether the month about to be drawn was opened from the foot of the last one; spent as it is drawn. */
  const fromFoot = useRef(false);

  /** What the cards view is drawing under beyond the saved filters, which the top bar's count reads too. */
  const filter = { reveals, search, now, unhidden, routeIndex };

  /** The same with the dismissed events let through, whichever way the "Dismissed" chip is set. */
  const withDismissed = { ...filter, reveals: { ...reveals, showHidden: true } };

  /** Whether an event is the one a link landed on, or any while none is. */
  const isLinked = (ev: ParsedEvent) => linked === null || ev === linkedEvent;

  /** Whether an event passes the new and dismissed events filters, each while it is on, and is the one linked to. */
  const isNarrowedTo = (ev: ParsedEvent) =>
    isLinked(ev) && (!filteringNew || isNew(ev)) && (!filteringDismissed || isDismissed(prefs, ev));

  /**
   * Whether an event survives the type-filter, dismissal and search-term filters of the view that is open, and the new
   * and dismissed events filters while they are on. `newlyVisible` is not built on this, so narrowing the page does not
   * change the count the reader pressed to narrow it, nor the top bar's.
   */
  const isVisible = (ev: ParsedEvent) =>
    admits(ev, prefs, hiddenFor(prefs, view), filteringDismissed ? withDismissed : filter) && isNarrowedTo(ev);

  /**
   * Whether an event's card is there only to offer to undo its dismissal. Not where the page shows it all the same, for
   * the dismissed events being shown or for having been restored since from somewhere else.
   */
  const isUndoable = (ev: ParsedEvent) =>
    undoable.has(ev.eventID) &&
    !isVisible(ev) &&
    admits(ev, prefs, hiddenFor(prefs, view), withDismissed) &&
    isNarrowedTo(ev);

  /** Whether the reader has revealed the status bucket this event falls in. */
  const isRevealed = (ev: ParsedEvent) => isRevealedIn(ev, filter);

  /** Whether the event has turned up since the reader last acknowledged what was on the page. */
  const isNew = (ev: ParsedEvent) => isNewIn(prefs, ev);

  /**
   * The handlers that acknowledge an event as a link opens it, from a card, a calendar row or a tracks bar alike.
   * `target="_blank"` leaves the reader on this page, so an event they have just gone and read would otherwise still be
   * announcing itself as new when they come back.
   *
   * `auxclick` as well as `click` because a middle click — how a reader opens something in a background tab without
   * losing their place — fires only the second of the two.
   */
  const opening = (ev: ParsedEvent) => {
    const acknowledge = (event: MouseEvent) => {
      // The second press of a double one opens nothing: the first may have been on something else here, such as the
      // button at the calendar's foot, which moves the page and leaves a row under the pointer.
      if (isRepeated(event)) {
        event.preventDefault();

        return;
      }

      // Left and middle are the two that open the link. Chrome reports a right click as an `auxclick` too, and that
      // opens a menu rather than the event.
      if (event.button > 1 || !isNew(ev)) {
        return;
      }

      store.acknowledge([ev]);
    };

    return { onClick: acknowledge, onAuxClick: acknowledge };
  };

  /**
   * The events the reader is being told are new, which is also what the top bar lists while nothing is searched for:
   * unacknowledged, and among those the ones the cards view admits.
   */
  const newlyVisible = () => newlyVisibleIn(events, prefs, filter).filter(isLinked);

  /** Change the search, which opens every status bucket again, so that none hides what it finds. */
  function searchFor(text: string) {
    setEntered(text);
    setFoldedSince(new Set());
  }

  /**
   * A link from the Map page arrives as `#/events?event=<eventID>` and lands by searching for that event's name.
   * Reusing the search box rather than scrolling to the card leaves the term visible, and emptying it is how a reader
   * already knows to get the other cards back. Until they edit it, only that event is shown. The event is always there
   * to find, the linter rejecting a `<pgr:event>` naming an ID neither `data/events.json` nor the feed carries, though
   * it may be gone by the time a link kept elsewhere, such as a bookmark, is followed.
   */
  function applyPending(against: readonly ParsedEvent[]) {
    const id = pending.current;
    const match = id === null ? undefined : eventNamed(against, id);

    if (match === undefined) {
      return;
    }

    pending.current = null;

    /**
     * Unhide its type, or a reader with that filter off would follow the link and be shown nothing. Not persisted:
     * this is for the one arrival. A card dismissed individually stays dismissed, that being a decision about the
     * event rather than a blanket rule.
     */
    setUnhidden(new Set([match.eventType]));
    searchFor(match.name);
    setLinked(match.eventID);
    setArrived(true);

    // Reveal its status bucket for the same reason: the Map page keeps linking an event for up to a day after it ends
    // here. The clock rather than `now`, which can lag it, so an event that has just ended is not missed.
    const kind = statusOf(match, new Date()).kind;

    // The dismissed events too where it is one, since the Map sends the reader here to restore it.
    setReveals((was) => ({
      showPast: was.showPast || kind === 'ended',
      showUndated: was.showUndated || kind === 'tbd',
      showHidden: was.showHidden || isDismissed(prefs, match),
    }));

    // Arriving acknowledges the event, so the new events filter would hide the very card the link was followed to, as
    // the dismissed events filter would one still showing.
    setOnlyNew(false);
    setOnlyDismissed(false);

    // Arriving on the event is reading it, as opening its card is. A notification's link relies on this to take itself
    // off the list, and a shared link would otherwise leave the card marking an event the reader is looking at as new.
    if (isNew(match)) {
      store.acknowledge([match]);
    }
  }

  /**
   * The events and the route index, concurrently, tolerating either failing: a missing index costs the cards their map
   * link, the search its countries and nothing else. The events are the store's, which the top bar has usually loaded
   * already by the time this page opens — so opening the page reuses that load, and only Refresh, the ten-minute tick,
   * a retry after a load that missed a file and a link to an event not among them fetch them again.
   */
  async function load(eventsLoad: Promise<void>) {
    const [, index] = await Promise.allSettled([eventsLoad, fetchRouteIndex()]);

    if (index.status === 'fulfilled') {
      setRouteIndex(index.value);
    }

    applyPending(store.events);

    // A link that lands on nothing is spent too, unless the load missed a file, which may be the one its event is in.
    if (pending.current !== null && store.complete) {
      pending.current = null;
      setUnlisted(true);
    }
  }

  /** Load the events again for a reader who asked. A load that missed a file leaves the count line to say so. */
  async function refresh() {
    setRefreshing('Refreshing…');
    await load(store.refresh());
    setRefreshing(store.complete ? 'Up to date' : 'Refresh');
  }

  // The fragment's `?event=` is read before the first fetch, so the arrival is applied as soon as there is a feed to
  // find the event in. A link followed from this page changes only the fragment, so this lands that too.
  useEffect(() => {
    pending.current = new URLSearchParams(fragment).get('event');
    setUnlisted(false);

    if (pending.current === null) {
      searchFor(searchIn(fragment));
      setLinked(null);
    }

    applyPending(events);

    // The events here may be from before the link's was added, so a fresh load is what says whether it is listed.
    void load(pending.current === null ? store.ensureLoaded() : store.load());

    // A load still going applies the arrival once it ends, which would acknowledge an event the reader has left unseen.
    return () => {
      pending.current = null;
    };
  }, [fragment]);

  /**
   * Hand the cards view's filters to the store while the page is open, so the top bar counts under the same ones bar
   * the search, and take them back as it closes. The types unhidden for the visit go with them, so every other tab
   * counts under what is stored.
   */
  useEffect(() => {
    store.publish(filter);
  }, [reveals, search, now, unhidden]);

  useEffect(() => () => store.publish(null), []);

  /**
   * An import from the top bar's settings has written over storage, which the store has re-read already. What is left
   * is the page's own: a change this wholesale cannot leave a session reveal or an unhidden type widening the page.
   * Skipped on the first render, so opening the page after an import keeps the defaults it opened with rather than
   * resetting them for an import it never saw.
   */
  const restores = useRef(store.restores);

  useEffect(() => {
    if (store.restores !== restores.current) {
      restores.current = store.restores;
      setReveals(NOTHING_REVEALED);
      setUnhidden(new Set());
    }
  }, [store.restores]);

  /**
   * Scroll the start of the events to just under the pinned toolbar, where the reader is past it, or to the top of a
   * window too short to have it pinned. The toolbar is measured each time because it wraps on a phone and grows with
   * the filters open.
   */
  function toStart() {
    const start = mainRef.current?.getBoundingClientRect().top ?? 0;
    const covered = Math.max(0, toolbarRef.current?.getBoundingClientRect().bottom ?? 0);

    if (start < covered) {
      scrollBy({ top: start - covered });
    }
  }

  /**
   * A month opened from the foot of the last one starts at its own bar, where the page would otherwise stay as far down
   * as that foot was. The arrows and Today are in the bar, so a reader pressing one of those is there already.
   *
   * A layout effect, so the month is never painted at the old depth. Focus stays on the button at the foot, so that
   * pressing it again from the keyboard opens the month after.
   */
  useLayoutEffect(() => {
    if (fromFoot.current) {
      fromFoot.current = false;
      toStart();
    }
  }, [calMonth]);

  /** The types the chips draw as off and the tracks drop a row for: the stored set, less the ones unhidden for now. */
  const hidden = new Set([...hiddenFor(prefs, view)].filter((eventType) => !unhidden.has(eventType)));

  /** What the reader picks in the pinned toolbar, which each draw a new list, opened at its start. */
  const asked = JSON.stringify([view, search.trim(), reveals, [...hidden]]);
  const lastAsked = useRef(asked);

  useLayoutEffect(() => {
    if (asked !== lastAsked.current) {
      lastAsked.current = asked;
      setUndoable(new Set());
      toStart();
    }
  }, [asked]);

  usePinned(toolbarRef);

  const textScale = useTextScale(dateRef, view === 'tracks' && generation > 0);

  /** How far along the timeline and the dates over it were last put. */
  const along = useRef(0);

  /**
   * Keeps the timeline and the dates over it together, whichever of the two the reader scrolls. The one brought along
   * then reports a scroll too, which is known by its place and left alone: the other may have moved on by then, and
   * would be dragged back.
   */
  function scrollTogether({ currentTarget }: TargetedEvent<HTMLDivElement>) {
    const other = currentTarget === datesRef.current ? timelineRef.current : datesRef.current;

    if (other !== null && currentTarget.scrollLeft !== along.current) {
      other.scrollLeft = currentTarget.scrollLeft;
      along.current = other.scrollLeft;
    }
  }

  /** Where the timeline was before the search in the box, and where the search left it. */
  const searched = useRef<{ from: number; to: number } | null>(null);

  // Read before the timeline is drawn again, since one a search leaves shorter may not reach as far.
  const scrolled = timelineRef.current?.scrollLeft ?? 0;

  /**
   * Scroll the timeline to the first bar a search finds, where none of them is in view: a bar can be months off, and
   * the reader would be told of matches over an empty grid. Only as the search or what it is held against changes, so
   * a reader who has since scrolled away is left there. By `scrollLeft`, as `scrollIntoView` could move the page too.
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

    // A bar's `offsetLeft` is measured from where the pinned names end, so it is also the scroll that puts it there.
    const bars = Array.from(timeline.querySelectorAll<HTMLElement>('.bar'), ({ offsetLeft, offsetWidth }) => ({
      from: offsetLeft,
      to: offsetLeft + offsetWidth,
    }));

    const from = timeline.scrollLeft;
    const to = from + timeline.clientWidth - TRACK_LABEL_PX;

    if (bars.length > 0 && !bars.some((bar) => bar.from < to && bar.to > from)) {
      timeline.scrollLeft = Math.min(...bars.map((bar) => bar.from));
    }

    searched.current = { from: own, to: timeline.scrollLeft };
  }, [search, view, generation, unhidden]);

  /**
   * Re-render every minute so relative labels stay honest, and re-fetch every tenth to catch new events. A tab coming
   * back into view re-renders straight away rather than waiting out its minute, a background tab having its timers
   * throttled. The feed waits for the next re-fetch tick either way, unless the last load missed a file: then it is
   * tried again as the connection comes back, and as the tab does, `online` saying only that there is a network.
   */
  useEffect(() => {
    let tick = 0;

    const timer = setInterval(() => {
      tick += 1;

      store.followZone();
      setNow(new Date());

      if (tick % REFETCH_EVERY === 0) {
        void load(store.load());
      }
    }, TICK_MS);

    const retry = () => {
      if (store.loading || !store.complete) {
        void load(store.retry());
      }
    };

    const woken = () => {
      if (!document.hidden) {
        setNow(new Date());
        retry();
      }
    };

    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', woken);

    return () => {
      clearInterval(timer);
      window.removeEventListener('online', retry);
      document.removeEventListener('visibilitychange', woken);
    };
  }, []);

  /** Switch views, saved so the page opens on this one next time. */
  function setView(next: View) {
    setArrived(false);
    prefs.view = next;
    commit('view');
  }

  /**
   * Open a month on the calendar, or the current one for `null`, and have Back and a reload return to it. The current
   * one is held as `null` when stepped to as well, so that the page follows the date into the next.
   */
  function showMonth(month: number | null) {
    const held = month === thisMonth ? null : month;

    setCalMonth(held);
    replaceHeld({ month: held });
  }

  /**
   * Switch which hidden-type set the chips edit and the views read. Persisted because the sets it chooses between are:
   * a scope falling back to global on reload would leave per-view filtering saved and silently out of force, which is
   * worse than not having offered it.
   */
  function setScope(next: Prefs['filterScope']) {
    prefs.filterScope = next;
    commit('filterScope');
  }

  function toggleType(eventType: string) {
    const stored = hiddenFor(prefs, view);

    // An unhidden type's chip shows as on whatever storage says, so a click on it turns it off. Where storage hides the
    // type already, dropping the un-hide is all that takes.
    if (unhidden.has(eventType)) {
      setUnhidden(new Set([...unhidden].filter((type) => type !== eventType)));

      if (stored.has(eventType)) {
        return;
      }
    }

    const edited = hiddenToEdit(prefs, view);

    if (!edited.delete(eventType)) {
      edited.add(eventType);
    }

    // Named from the scope rather than the set, so the two cannot disagree about where a click just went — the one way
    // a chip could take effect and then not survive a reload.
    commit(prefs.filterScope === 'view' ? 'hiddenByView' : 'hiddenTypes');
  }

  function toggleGroup(kind: StatusKind) {
    // Not saved, since this folds what the page is narrowed to and lasts only until that changes.
    if (narrowed) {
      const edited = new Set(foldedSince);

      if (!edited.delete(kind)) {
        edited.add(kind);
      }

      setFoldedSince(edited);

      return;
    }

    if (!prefs.collapsed.delete(kind)) {
      prefs.collapsed.add(kind);
    }

    commit('collapsed');
  }

  function toggleReveal(name: keyof Reveals) {
    setReveals((was) => ({ ...was, [name]: !was[name] }));
  }

  /**
   * Acknowledge exactly the events the header just reported, so the number always falls to zero.
   *
   * That population is what the cards view draws, which the other two cannot match — the calendar paints one month and
   * the tracks only the types `TRACKS` has a row for. Cards is the one worth making exact, being the only view whose
   * own total sits in the same header.
   *
   * Revealing a hidden type months later therefore surfaces a batch of marks, which is right: those events genuinely
   * are ones the reader has never been shown, and this clears them in one press.
   */
  function markAllSeen() {
    keepFocus('.controls .active');
    store.acknowledge(newlyVisible());
  }

  /**
   * The type chips, from the categories the event feed currently carries. Each is keyed by the `eventType` slug,
   * which is what the type filters store and the colours are keyed by, and labelled with the human `heading` — so the
   * pairing is read off the events rather than kept as a second list that could drift. An event the event feed gives no
   * heading still gets a chip, labelled with its slug as the badge on its card is, until one of its type carries a
   * heading to put there instead.
   *
   * The entries are sorted by label rather than the keys, so the chips read alphabetically as a reader sees them, and
   * the comparator is spelled out because a bare `.sort()` over pairs would stringify each one whole.
   */
  const labels = new Map<string, string>();

  for (const ev of events) {
    const label = labels.get(ev.eventType);

    if (label === undefined || (label === ev.eventType && ev.heading)) {
      labels.set(ev.eventType, ev.heading || ev.eventType);
    }
  }

  const types = [...labels].sort(([, a], [, b]) => byCodeUnit(a, b));

  // Of the types with a chip to turn them on, where the hidden set can name some the feed does not carry now.
  const off = types.filter(([eventType]) => hidden.has(eventType)).length;

  const newly = newlyVisible().length;

  /**
   * The filter is only in force while there is something new to narrow to: the count that turns it off is hidden at
   * zero, and would leave the page reading "No events to show" with no control to undo it. Turned off for good once
   * the count reaches zero, so an event a later refetch brings does not narrow the page again unasked; the check above
   * covers the render before that lands.
   */
  const filteringNew = onlyNew && newly > 0;

  useEffect(() => {
    if (newly === 0) {
      setOnlyNew(false);
    }
  }, [newly]);

  /**
   * Counted over the feed rather than the stored set, which keeps the ID of every event ever dismissed: one that has
   * since left the feed is nothing "Dismissed" could bring back. And only the ones the cards would draw once narrowed
   * to them, for the reason `isRevealed` gives: a dismissed event that has since ended, or whose type is now hidden,
   * would otherwise leave the count pressing through to "No events to show".
   */
  const dismissedCount = events.filter(
    (ev) =>
      isLinked(ev) &&
      isDismissed(prefs, ev) &&
      admits(ev, prefs, hiddenFor(prefs, 'cards'), withDismissed) &&
      isRevealed(ev),
  ).length;

  /**
   * In force on the cards alone, the only view whose summary carries the count that turns it off, and for the same
   * reason as `filteringNew` only while that count is there to press.
   */
  const filteringDismissed = onlyDismissed && view === 'cards' && dismissedCount > 0;

  useEffect(() => {
    if (dismissedCount === 0) {
      setOnlyDismissed(false);
    }
  }, [dismissedCount]);

  /** Whether the page is narrowed by a search or by one of those counts, any of which can leave a view with nothing. */
  const narrowed = search.trim() !== '' || filteringNew || filteringDismissed;

  /** The status buckets folded under their headings. */
  const folds = foldsFor(prefs, narrowed, foldedSince);

  /**
   * One card. The overlay link covers it, so every other control has to be a sibling of that link.
   *
   * A function returning markup rather than a component, which is load-bearing: a component declared inside another is
   * a new function identity on every render, which the reconciler reads as a different type — it threw away all sixty
   * cards on every keystroke in the search box, re-requesting sixty `cdn.leekduck.com` thumbnails each time. Called
   * directly it contributes no component boundary, so the keyed `<article>` is diffed against the last render's.
   */
  function renderCard(ev: ParsedEvent, index: number) {
    const status = statusOf(ev, now);
    const dismissed = isDismissed(prefs, ev);
    const undoing = isUndoable(ev);
    const fresh = isNew(ev);
    const here = routeIndex[ev.eventID];
    const summary = here ? routeSummary(here) : null;

    return (
      <article
        key={ev.eventID}
        data-event={ev.eventID}
        class={`card ${status.kind}${dismissed ? ' dismissed' : ''}${undoing ? ' undoable' : ''}${typeClass(ev.eventType)}`}
        style={{ '--i': String(Math.min(index, STAGGER_MAX)) }}
      >
        {/*
         * A transparent overlay link makes the whole card open the event's source page while keeping the dismiss button
         * a sibling rather than a child: an anchor may not contain interactive content. Left out for an event whose
         * link `webLink` dropped, rather than drawn as an overlay that opens nothing, and for one just dismissed, where
         * the second tap of a double tap on the × would open it.
         */}
        {ev.link !== undefined && !undoing && (
          <a
            class="card-link"
            href={ev.link}
            target="_blank"
            rel="noopener"
            aria-label={`Open “${ev.name}”`}
            {...opening(ev)}
          />
        )}

        {/*
         * A card just dismissed has **Undo** over the middle of it, away from where the × was, or the second tap of a
         * double tap would undo the first. Keyed, so that it is not the × made over, which would keep the focus and so
         * dismiss and restore the event for as long as Enter is held.
         *
         * Any other dismissed card only appears while "Dismissed" is on; there the same corner button restores it
         * rather than dismissing it again.
         */}
        {undoing ? (
          <button
            key="undo"
            type="button"
            class="navbtn undo"
            aria-label={`Undo dismissing “${ev.name}”`}
            onClick={() => {
              keepFocus(slotOf(ev), '.dismiss');
              store.undismiss(ev);
            }}
          >
            Undo
          </button>
        ) : (
          <button
            type="button"
            class="dismiss"
            title={dismissed ? 'Restore this event' : 'Dismiss this event'}
            aria-label={`${dismissed ? 'Restore' : 'Dismiss'} “${ev.name}”`}
            onClick={() => {
              if (dismissed) {
                keepFocus('.controls .active, .dismiss');
                store.undismiss(ev);
              } else {
                keepFocus(slotOf(ev), '.undo');
                setUndoable(new Set([...undoable, ev.eventID]));
                store.dismiss(ev);
              }
            }}
          >
            {dismissed ? '↩' : '×'}
          </button>
        )}

        {/*
         * The mark for an event that has appeared since the reader last acknowledged the page, and the button that
         * clears it. A sibling of the overlay link for the same reason the dismiss button is one: that link covers the
         * card and would swallow the click. It takes the opposite corner, so the card's two controls read as a pair —
         * and the left edge is already the status stripe.
         */}
        {fresh && (
          <button
            type="button"
            class="new-mark"
            inert={undoing}
            title="Mark as seen"

            // Leads with the word on the button, which is what a voice command names it by.
            aria-label={`New: mark “${ev.name}” as seen`}

            onClick={() => {
              keepFocus('.card', '.card-link, .dismiss, .undo');
              store.acknowledge([ev]);
            }}
          >
            New
          </button>
        )}

        {ev.image && <Thumb src={ev.image} />}

        <div class="body" inert={undoing}>
          <span class="badge">{ev.heading || ev.eventType}</span>
          <h3>{ev.name}</h3>
          <p class="when">{timeRange(ev, now)}</p>

          {/*
           * An event already over is never urgent however recently it ended, so only a pending edge takes the `soon`
           * accent.
           */}
          {status.at && (
            <p class={status.kind !== 'ended' && status.at.getTime() - now.getTime() < SOON_MS ? 'rel soon' : 'rel'}>
              {status.kind === 'upcoming' ? 'Starts' : status.kind === 'ended' ? 'Ended' : 'Ends'}{' '}
              {relative(status.at, now)}
            </p>
          )}

          {/*
           * What this repository added for the event, linking through to it on the map. Last, so that the absolute
           * dates and the relative ones stay together above it. The query is what lands the link on the entry rather
           * than on the whole list of routes. The stylesheet puts the Map tab's own glyph in front, so the destination
           * is named the same way twice; the accessible name says it in words instead.
           */}
          {summary !== null && (
            <a
              class="routes"
              href={toHash('map', `event=${encodeURIComponent(ev.eventID)}`)}
              title="Show on the map"
              aria-label={`Show ${summary} for “${ev.name}” on the map`}
            >
              {summary}
            </a>
          )}
        </div>
      </article>
    );
  }

  /**
   * One event on the calendar: its name, and when on that day it starts or ends. A function rather than a component for
   * the reason `renderCard` is one: declared in here, a component is a fresh type on every render and the whole month
   * is rebuilt rather than diffed.
   *
   * The New mark is a label rather than the card's button, because the row is a link and a button cannot sit inside
   * one; opening the row clears it, as the header's button does. That an event is dismissed is a label for the same
   * reason, and restoring it is left to the cards. Each label starts with a space, without which a screen reader runs
   * it into the word before it.
   *
   * On the page the swatch alone gives the event's type, so it is in words in the tip and for a screen reader.
   */
  function renderRow(ev: ParsedEvent, when: string) {
    const dismissed = isDismissed(prefs, ev);
    const type = ev.heading || ev.eventType;

    return eventBar(
      ev,
      {
        class: `agenda-row ${statusOf(ev, now).kind}${dismissed ? ' dismissed' : ''}${typeClass(ev.eventType)}`,
        title: `${type} · ${timeRange(ev, now)}`,
      },
      <>
        <span class="agenda-name">
          {ev.name}
          {isNew(ev) && (
            <>
              {' '}
              <span class="agenda-new">New</span>
            </>
          )}
          {dismissed && (
            <>
              {' '}
              <span class="agenda-dismissed">Dismissed</span>
            </>
          )}
        </span>
        <span class="sr">{type}</span>
        <span class="agenda-when">{when}</span>
      </>,
      opening(ev),
    );
  }

  /** The cards view: a bucket per status, each a grid of cards. */
  function cards() {
    const buckets: Record<StatusKind, ParsedEvent[]> = { active: [], upcoming: [], tbd: [], ended: [] };

    // Less the cards just dismissed, which are there only to undo that.
    const counts: Record<StatusKind, number> = { active: 0, upcoming: 0, tbd: 0, ended: 0 };
    let shown = 0;

    for (const ev of events) {
      const visible = isVisible(ev);

      if (!(visible || isUndoable(ev)) || !isRevealed(ev)) {
        continue;
      }

      const { kind } = statusOf(ev, now);

      buckets[kind].push(ev);
      counts[kind] += Number(visible);
      shown += Number(visible);
    }

    // Each bucket reads best from what is nearest to now. `events` is sorted by start, which is that order for upcoming
    // alone.
    buckets.active.sort(bySoonestEnd);
    buckets.ended.sort(bySoonestEnd).reverse();

    return {
      draws: isRevealed,

      /**
       * The dismissed count is a toggle narrowing the cards to the dismissed events, `aria-pressed` saying which way it
       * is set.
       */
      count: (
        <>
          {shown ? <EventCount of={shown} /> : 'No events to show'}
          {counts.active > 0 && ` · ${counts.active} happening now`}
          {dismissedCount > 0 && (
            <>
              {' '}
              <button
                type="button"
                aria-pressed={filteringDismissed}
                title={filteringDismissed ? 'Show every event' : 'Show only these events'}
                onClick={() => {
                  setOnlyDismissed(!filteringDismissed);
                  setFoldedSince(new Set());
                  setUndoable(new Set());
                }}
              >
                {dismissedCount} dismissed
              </button>
            </>
          )}
        </>
      ),

      /**
       * Keyed by the bucket, which an anonymous `<>` cannot be — and a bucket is what comes and goes here, only the
       * non-empty ones being drawn. Unkeyed, the four are matched by position, so a search term emptying "Happening
       * now" slides "Upcoming" into slot nought and the reconciler rebuilds its grid: measured at 0 of 62 cards reused
       * on one keystroke, each taking its thumbnail with it.
       */
      body: GROUPS.filter(({ kind }) => buckets[kind].length > 0).map(({ kind, label }) => (
        <Fragment key={kind}>
          {/*
           * The kind rides along on the heading so the stylesheet can pick out the running events. The button sits
           * inside the `<h2>` rather than replacing it, so the bucket stays a heading to navigate by as well as a
           * control that folds it.
           */}
          <h2 class={`group group-${kind}`}>
            <button
              type="button"
              class="fold"
              aria-controls={`group-${kind}`}
              aria-expanded={!folds.has(kind)}
              onClick={() => toggleGroup(kind)}
            >
              <span class="gname">
                {label} <span class="gcount">{counts[kind]}</span>
              </span>
            </button>
          </h2>
          <div key={`g-${kind}-${generation}`} id={`group-${kind}`} class="grid enter" hidden={folds.has(kind)}>
            {buckets[kind].map((ev, index) => renderCard(ev, index))}
          </div>
        </Fragment>
      )),
    };
  }

  /**
   * The calendar view: the month as the days events start and end on or run through, with the events covering the whole
   * month folded into one list above them, and in the month holding today, the days before it folded away too. What
   * runs through a day is folded away under it, but for today's.
   */
  function calendar() {
    const shown = calMonth ?? thisMonth;
    const year = Math.floor(shown / 12);
    const index = shown % 12;
    const month = new Date(year, index, 1);
    const next = new Date(year, index + 1, 1);
    const today = startOfDay(now).getTime();
    const visible = events.filter(isVisible);
    const { allMonth, days } = agendaOf(visible, month, now);
    const listed = listedIn(events, month, now);
    const draws = (ev: ParsedEvent) => listed.has(ev);
    const inMonth = visible.filter(draws).length;

    // Narrowing can empty a month that has events, so an empty one leads to the next month where something matches, or
    // back to the nearest where nothing later does.
    const matchMonth =
      narrowed && inMonth === 0 ? (nextMonthOf(visible, month, now) ?? earlierMonthOf(visible, month, now)) : null;

    // Held against every event, so that one in a past month, or that the filters hide, is not said to be nowhere.
    const found = events.some((ev) => matches(ev, filter));
    const none = !found ? 'No event matches.' : inMonth === 0 ? 'No match this month.' : 'No match today.';

    /**
     * How many of the days come before today, which are the first that many since the days run in order. Counted in the
     * month holding today alone: a month already over is nothing but earlier days, and folding the lot would leave only
     * the button.
     */
    const earlier =
      year === now.getFullYear() && index === now.getMonth() ? days.filter(({ day }) => +day < today).length : 0;

    /** A date, with the year where it is not the year of the month on show. */
    const date = (at: Date) => (at.getFullYear() === year ? dayFmt : dayYearFmt).format(at);

    /** When on its day an entry starts or ends, or both for an event that is over within the day. */
    function when({ ev: { start, end }, edge }: AgendaEntry) {
      if (edge === 'end' || start === null) {
        return end === null ? '' : `Ends ${clockFor(end).format(end)}`;
      }

      if (end === null) {
        return `Starts ${clockFor(start).format(start)}`;
      }

      return edge === 'both'
        ? clockFor(start, end).formatRange(start, end)
        : `Starts ${clockFor(start).format(start)}, ends ${date(end)}`;
    }

    /** For an event listed for running all month, or right through a day. */
    const until = ({ end }: ParsedEvent) => (end === null ? '' : `Ends ${date(end)}`);

    /** The button that folds away the list with the ID `list`, which `running` is in. */
    const fold = (label: string, list: string, running: readonly ParsedEvent[], open: boolean, press: () => void) => (
      <button type="button" class="fold" aria-controls={list} aria-expanded={open} onClick={press}>
        {label}
        <span class="agenda-count">{running.length}</span>
        <span class="swatches" aria-hidden="true">
          {running.map((ev) => (
            <span key={ev.eventID} class={`swatch${typeClass(ev.eventType)}`} />
          ))}
        </span>
      </button>
    );

    return {
      draws,
      count: (
        <>
          {monthFmt.format(month)} · <EventCount of={inMonth} />
        </>
      ),
      body: (
        <>
          <div class="calbar">
            <button type="button" class="navbtn" aria-label="Previous month" onClick={() => showMonth(shown - 1)}>
              ‹
            </button>
            <span class="callabel">{monthFmt.format(month)}</span>
            <button type="button" class="navbtn" aria-label="Next month" onClick={() => showMonth(shown + 1)}>
              ›
            </button>
            <button type="button" class="navbtn" onClick={() => showMonth(null)}>
              Today
            </button>
          </div>

          <div class="agenda">
            {allMonth.length > 0 && (
              <section class="agenda-all">
                <h2>{fold('All month', 'all-month', allMonth, showAllMonth, () => setShowAllMonth(!showAllMonth))}</h2>
                <div id="all-month" class="agenda-list" hidden={!showAllMonth}>
                  {allMonth.map((ev) => renderRow(ev, until(ev)))}
                </div>
              </section>
            )}

            {earlier > 0 && (
              <button
                type="button"
                class="agenda-earlier"
                aria-expanded={showEarlier}
                onClick={() => setShowEarlier(!showEarlier)}
              >
                {showEarlier ? 'Hide earlier days' : `Show ${earlier} earlier day${earlier === 1 ? '' : 's'}`}
              </button>
            )}

            {(showEarlier ? days : days.slice(earlier)).map(({ day, entries, running }) => {
              const isToday = +day === today;
              const allDay = `all-day-${+day}`;
              const open = isToday || showAllDay.includes(+day);

              const press = () =>
                setShowAllDay(open ? showAllDay.filter((one) => one !== +day) : [...showAllDay, +day]);

              return (
                <section
                  key={+day}
                  class={`agenda-day${isToday ? ' today' : +day < today ? ' past' : ''}`}
                  aria-current={isToday ? 'date' : undefined}
                >
                  {/* The label reads the date whole, where the block splits it over lines and leaves out the month. */}
                  <h2 class="agenda-date" aria-label={`${longDayFmt.format(day)}${isToday ? ', today' : ''}`}>
                    <span>{weekdayFmt.format(day)}</span>
                    <span class="dn">{day.getDate()}</span>
                    {isToday && <span class="pill">Today</span>}
                  </h2>
                  <div class="agenda-list">
                    {entries.map((entry) => renderRow(entry.ev, when(entry)))}
                    {running.length > 0 && (
                      <>
                        <h3 class="agenda-sub">{isToday ? 'On now' : fold('All day', allDay, running, open, press)}</h3>
                        <div id={allDay} class="agenda-list" hidden={!open}>
                          {open && running.map((ev) => renderRow(ev, until(ev)))}
                        </div>
                      </>
                    )}
                    {entries.length + running.length === 0 && (
                      <p class="agenda-none">{narrowed ? none : 'Nothing starts or ends today.'}</p>
                    )}
                  </div>
                </section>
              );
            })}

            {days.length + allMonth.length === 0 && (
              <p class="agenda-none">{narrowed ? none : 'No events this month.'}</p>
            )}

            {matchMonth !== null && (
              <button
                type="button"
                class="navbtn agenda-match"
                onClick={() => {
                  // The button goes with the month, so the focus goes to Today, which leads back.
                  keepFocus('.calbar .navbtn');
                  showMonth(matchMonth.getFullYear() * 12 + matchMonth.getMonth());
                }}
              >
                {matchMonth < month ? 'Earlier' : 'Next'} match:{' '}
                {(matchMonth.getFullYear() === year ? monthNameFmt : monthFmt).format(matchMonth)}
              </button>
            )}

            <button
              type="button"
              class="navbtn agenda-next"
              onClick={() => {
                fromFoot.current = true;
                showMonth(shown + 1);
              }}
            >
              {monthNameFmt.format(next)} ›
            </button>
          </div>
        </>
      ),
    };
  }

  /** The Tracks view: a Gantt chart, one fixed row per event type. */
  function tracks() {
    const { rangeStart, rangeStartMs, rangeEndMs, span, rows, undrawn } = layoutTracks(events, TRACKS, {
      now,
      hidden,
      carried: new Set(labels.keys()),
      isVisible,
      nameMs: ({ name }) => ((Math.ceil(textWidth(name) * textScale) + 2 * TRACK_PAD_PX) / TRACK_DAY_PX) * DAY_MS,
    });

    const width = span * TRACK_DAY_PX;
    const todayX = ((startOfDay(now).getTime() - rangeStartMs) / DAY_MS) * TRACK_DAY_PX;
    const shown = rows.reduce((sum, row) => sum + row.items.length, 0);

    // Held to the cards' own type filters as well as this view's, since the two can be set apart.
    const inCards = undrawn.filter(
      (ev) => admits(ev, prefs, hiddenFor(prefs, 'cards'), filter) && isRevealed(ev),
    ).length;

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
            const fresh = isNew(item.ev);
            const marks = `${fresh ? ' · new' : ''}${dismissed ? ' · dismissed' : ''}`;

            return eventBar(
              item.ev,
              {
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
              },
              <>
                <span class={item.beside === null ? 'name' : 'beside'}>{item.ev.name}</span>
                {/* The ring is for the eye, and not every screen reader reads a title. */}
                {fresh && (
                  <>
                    {' '}
                    <span class="sr">New</span>
                  </>
                )}
              </>,
              opening(item.ev),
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
      /** Against the longest the timeline gets rather than its length now, which a type let through can add to. */
      draws: (ev: ParsedEvent) =>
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
            onKeyUp={showTabbedTo}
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

  /** The view that is open: its count, its body and `draws`, whether it has a place for an event the filters admit. */
  const drawn = view === 'calendar' ? calendar() : view === 'tracks' ? tracks() : cards();

  /**
   * The matches of the search that the view would draw were their type not hidden, so that **Show them** brings as many
   * as the line over the view says.
   */
  const missed = matchesHiddenByType(
    events,
    prefs,
    hiddenFor(prefs, view),
    filteringDismissed ? withDismissed : filter,
  ).filter((ev) => isNarrowedTo(ev) && drawn.draws(ev));

  function showMissed() {
    setUnhidden(new Set([...unhidden, ...missed.map((ev) => ev.eventType)]));

    // The button goes once pressed, and the focus with it. The line it was in is just ahead of the events it brings,
    // where the search box would raise a phone's keyboard over them. Not `<main>`, which would take the focus at every
    // press on a gap in it, and the arrow keys from the timeline.
    missedRef.current?.focus({ preventScroll: true });
  }

  /** Whether every load so far has failed, leaving no events to draw. One that fails later keeps the last ones. */
  const unloaded = failed !== null && generation === 0;

  /** What is wrong with the events on the page or with the link to one, ahead of their count. */
  const notice =
    failed !== null
      ? 'Could not refresh the events · '
      : !store.complete
        ? 'Some events could not be loaded · '
        : unlisted && 'That event is no longer listed · ';

  /**
   * The summary stays beside a failed refresh, since a press on its dismissed count is what turns that filter off
   * again. Loading comes first so that pressing Refresh after a failure shows, and reads out, that it was tried.
   */
  const count = awaited ? (
    'Loading events…'
  ) : unloaded ? (
    'Could not load the events. Check your connection and press Refresh.'
  ) : (
    <>
      {notice}
      {drawn.count}
    </>
  );

  return (
    <>
      <header class="page">
        <h1 class="sr">Events</h1>
        {/*
         * A live region, rather than `<main>`: the count answers a search, a filter or a load in one line, where the
         * body under it changes on every keystroke and with the relative times on the minute tick.
         */}
        <p class={`sub count${unloaded ? ' err' : ''}`} aria-live="polite">
          {count}
        </p>

        {/*
         * How many events have appeared since this browser last acknowledged them, and the one control that clears them
         * all. Its own line rather than part of the count because all three views write that one themselves, and this
         * says the same thing in each of them. Hidden until there is a number to report.
         *
         * The number is a toggle narrowing every view to those events, `aria-pressed` saying which way it is set.
         */}
        <p class="sub newly" hidden={newly === 0}>
          <button
            type="button"
            class="new-count"
            aria-pressed={filteringNew}
            title={filteringNew ? 'Show every event' : 'Show only these events'}
            onClick={() => {
              setOnlyNew(!filteringNew);
              setFoldedSince(new Set());
              setUndoable(new Set());
            }}
          >
            {newly} new event{newly === 1 ? '' : 's'}
          </button>
          <button type="button" class="ghost" title="Stop marking these events as new" onClick={markAllSeen}>
            Mark all as seen
          </button>
        </p>
      </header>

      {/* Pinned as one, so the chevron opens the filters wherever the reader has scrolled to. */}
      <div class="toolbar" ref={toolbarRef}>
        <section class="controls">
          <div class="viewtoggle" role="group" aria-label="View">
            {(
              [
                ['cards', 'Cards'],
                ['calendar', 'Calendar'],
                ['tracks', 'Tracks'],
              ] as const
            ).map(([name, label]) => (
              <button
                key={name}
                type="button"
                class={view === name ? 'active' : undefined}
                aria-pressed={view === name}
                onClick={() => setView(name)}
              >
                {label}
              </button>
            ))}
          </div>

          <input
            type="search"
            placeholder="Search events…"
            autocomplete="off"
            value={search}
            onInput={(event) => {
              const typed = event.currentTarget.value;

              // A search leaves the link behind, whether its event is showing, unlisted or one a load may yet bring.
              pending.current = null;
              setUnlisted(false);
              searchFor(typed);
              setLinked(null);

              // Written here rather than from an effect, which would put the name a link searches for over the link.
              replaceQuery('events', typed.trim() && `${new URLSearchParams({ q: typed.trim() })}`);
            }}
          />
          {/* Not disabled as it works, which would drop the focus. A second press gets the load already going. */}
          <button type="button" class="refresh" onClick={() => void refresh()}>
            {refreshing}
          </button>
          {/*
           * `aria-expanded` carries the state and the title says which way a click goes, so the words stay neutral in
           * both. They count the types switched off, since some start off and a new reader has no other sign of it. The
           * chevron points the way a click moves the panel — down to open it, up to close it — and is swapped in the
           * markup rather than turned by a CSS transform so it still points the right way without the stylesheet. Its
           * size is set in attributes for the same reason.
           */}
          <div class="disclose-row">
            <button
              type="button"
              class="disclose"
              aria-controls="filters"
              aria-expanded={filtersOpen}
              title={`${filtersOpen ? 'Hide' : 'Show'} filters`}
              onClick={() => setFiltersOpen(!filtersOpen)}
            >
              Filters{off > 0 && ` · ${off} off`}
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d={filtersOpen ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
              </svg>
            </button>
          </div>
        </section>

        {/* Hidden until the handle above discloses it: everything in here narrows or widens what the views draw. */}
        <section class="filters" id="filters" aria-label="Filters" hidden={!filtersOpen}>
          {/*
           * What a chip click applies to, immediately above the chips it governs. The label is a real element and the
           * group takes `aria-labelledby` rather than repeating it in an `aria-label`, so the two cannot drift.
           */}
          <div class="scope">
            <span id="scopeLabel">Type filters apply to</span>
            <div class="viewtoggle" role="group" aria-labelledby="scopeLabel">
              {(
                [
                  ['global', 'All views'],
                  ['view', 'This view'],
                ] as const
              ).map(([scope, label]) => (
                <button
                  key={scope}
                  type="button"
                  class={prefs.filterScope === scope ? 'active' : undefined}
                  aria-pressed={prefs.filterScope === scope}
                  onClick={() => setScope(scope)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/*
           * A `group` rather than a labelled `section`, being nested inside one: two regions one wrapping the other is
           * a landmark a reader has to step past to reach the chips.
           *
           * The type chips are painted from the hidden set in force rather than their own appearance, which matters
           * because under a per-view scope that set changes with the view — a row showing the last view's would be a
           * stale legend.
           *
           * The reveals are the same chip, and buttons for the same reason: `aria-pressed` is what carries on or off to
           * a reader who cannot see the chip. Last in the row and so last in the tab order, the type chips being the
           * legend for all three views where these only widen a window.
           */}
          <div class="type-filters" role="group" aria-label="Filter events">
            {types.map(([eventType, label]) => (
              <button
                key={eventType}
                type="button"
                class={`chip${hidden.has(eventType) ? ' off' : ''}${typeClass(eventType)}`}
                aria-pressed={!hidden.has(eventType)}
                onClick={() => toggleType(eventType)}
              >
                {label}
              </button>
            ))}
            {REVEALS.map(({ name, label, cardsOnly }) => (
              <button
                key={name}
                type="button"
                class={reveals[name] ? 'chip' : 'chip off'}
                aria-pressed={reveals[name]}
                hidden={cardsOnly && view !== 'cards'}
                onClick={() => toggleReveal(name)}
              >
                {label}
              </button>
            ))}
          </div>
        </section>
      </div>

      <main ref={mainRef}>
        {/*
         * A live region, as the count is, so a reader told that a search found nothing hears what is hidden from it.
         * Drawn empty where there is nothing to say, since a screen reader follows only a region already on the page.
         */}
        <p class="missed" ref={missedRef} tabIndex={-1} aria-live="polite">
          {missed.length > 0 && (
            <>
              <span>
                {missed.length === 1
                  ? '1 more event matches, but the type filters hide it.'
                  : `${missed.length} more events match, but the type filters hide them.`}
              </span>
              <button type="button" class="navbtn" onClick={showMissed}>
                {missed.length === 1 ? 'Show it' : 'Show them'}
              </button>
            </>
          )}
        </p>

        {/* Nothing until a load has landed, as the calendar would say of today that nothing starts or ends. */}
        {generation > 0 && drawn.body}
      </main>

      <footer>
        <p>
          Events from{' '}
          <a href="https://leekduck.com/events/" target="_blank" rel="noopener">
            Leek Duck
          </a>{' '}
          via{' '}
          <a href="https://github.com/bigfoott/ScrapedDuck" target="_blank" rel="noopener">
            ScrapedDuck
          </a>
          , plus some of our own.{' '}
          <button type="button" aria-haspopup="dialog" onClick={() => subscribeRef.current?.showModal()}>
            Subscribe in your calendar
          </button>
          .
        </p>
      </footer>

      <Subscribe dialogRef={subscribeRef} />
    </>
  );
}
