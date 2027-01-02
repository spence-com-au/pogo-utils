/** The Events page's Cards view: a bucket per status, each a grid of cards, and what a card's buttons do. */

import { Fragment } from 'preact';

import { routeSummary } from '../event-feed.js';
import {
  bySoonestEnd,
  DAY_MS,
  relative,
  statusOf,
  timeRange,
  typeClass,
  type ParsedEvent,
  type StatusKind,
} from '../event-schedule.js';
import { foldsFor, isDismissed, isNew, type EventStore } from '../event-store.js';
import { keepFocus } from '../focus.js';
import { usePicture } from '../picture.js';
import { toHash } from '../router.js';
import type { Filters } from './events-filters.js';
import type { Shown } from './events-shown.js';
import { EventCount, opening, type EventsView } from './events-view.js';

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

/**
 * The cards view's status buckets, in the order they are drawn. An array rather than an object keyed by kind, the order
 * being the point and an object saying it only by insertion — and `Object.entries` answers a `string` key whatever the
 * object's own keys are, where a row carrying its own kind narrows to one of the four.
 */
const GROUPS: readonly { kind: StatusKind; label: string }[] = [
  { kind: 'active', label: 'Happening now' },
  { kind: 'upcoming', label: 'Upcoming' },
  { kind: 'tbd', label: 'Date unknown' },
  { kind: 'ended', label: 'Recently ended' },
];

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

/** What finds an event's card in the grid. */
const slotOf = ({ eventID }: ParsedEvent) => `[data-event="${CSS.escape(eventID)}"]`;

/** One card. The overlay link covers it, so every other control has to be a sibling of that link. */
function Card({
  ev,
  index,
  store,
  shown,
  filters: { undoable, setUndoable },
}: {
  ev: ParsedEvent;
  store: EventStore;
  shown: Shown;
  filters: Filters;

  /** Its place in its bucket. */
  index: number;
}) {
  const { now, routeIndex } = shown.filter;
  const status = statusOf(ev, now);
  const dismissed = isDismissed(store.prefs, ev);
  const undoing = shown.isUndoable(ev);
  const fresh = isNew(store.prefs, ev);
  const here = routeIndex?.[ev.eventID];
  const summary = here ? routeSummary(here) : null;

  return (
    <article
      data-event={ev.eventID}
      class={`card ${status.kind}${dismissed ? ' dismissed' : ''}${undoing ? ' undoable' : ''}${typeClass(ev.eventType)}`}
      style={{ '--i': String(Math.min(index, STAGGER_MAX)) }}
    >
      {/*
       * A transparent overlay link makes the whole card open the event's source page while keeping the dismiss button a
       * sibling rather than a child: an anchor may not contain interactive content. Left out for an event whose link
       * `webLink` dropped, rather than drawn as an overlay that opens nothing, and for one just dismissed, where the
       * second tap of a double tap on the × would open it.
       */}
      {ev.link !== undefined && !undoing && (
        <a
          class="card-link"
          href={ev.link}
          target="_blank"
          rel="noopener"
          aria-label={`Open “${ev.name}”`}
          {...opening(store, ev)}
        />
      )}

      {/*
       * A card just dismissed has **Undo** over the middle of it, away from where the × was, or the second tap of a
       * double tap would undo the first. Keyed, so that it is not the × made over, which would keep the focus and so
       * dismiss and restore the event for as long as Enter is held.
       *
       * Any other dismissed card only appears while "Dismissed" is on; there the same corner button restores it rather
       * than dismissing it again.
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
       * The mark for an event that has appeared since the reader last acknowledged the page, and the button that clears
       * it. A sibling of the overlay link for the same reason the dismiss button is one: that link covers the card and
       * would swallow the click. It takes the opposite corner, so the card's two controls read as a pair — and the left
       * edge is already the status stripe.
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
         * What this repository added for the event, linking through to it on the map. Last, so that the absolute dates
         * and the relative ones stay together above it. The query is what lands the link on the entry rather than on
         * the whole list of routes. The stylesheet puts the Map tab's own glyph in front, so the destination is named
         * the same way twice; the accessible name says it in words instead.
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

/** The cards view: a bucket per status, each a grid of cards. */
export function cardsView(store: EventStore, shown: Shown, filters: Filters): EventsView {
  const { events, prefs } = store;

  /**
   * Which awaited load the cards on screen came with, which is what their entry animation is keyed by. A CSS animation
   * runs when its element mounts, so a new number builds a new grid and plays it while the same number leaves the grid
   * alone, and the focus on a card in it — which is what keeps the minute's re-render from twitching every card as the
   * relative labels move, and the ten-minute refetch from throwing the reader off the card they are on.
   */
  const { generation } = store;

  const { dismissedCount, filteringDismissed, isRevealed, isVisible, isUndoable, narrowed } = shown;
  const { foldedSince, setFoldedSince, unfold, setOnlyDismissed, setUndoable } = filters;
  const buckets: Record<StatusKind, ParsedEvent[]> = { active: [], upcoming: [], tbd: [], ended: [] };

  // Less the cards just dismissed, which are there only to undo that.
  const counts: Record<StatusKind, number> = { active: 0, upcoming: 0, tbd: 0, ended: 0 };
  let total = 0;

  for (const ev of events) {
    const visible = isVisible(ev);

    if (!(visible || isUndoable(ev)) || !isRevealed(ev)) {
      continue;
    }

    const { kind } = statusOf(ev, shown.filter.now);

    buckets[kind].push(ev);
    counts[kind] += Number(visible);
    total += Number(visible);
  }

  // Each bucket reads best from what is nearest to now. `events` is sorted by start, which is that order for upcoming
  // alone.
  buckets.active.sort(bySoonestEnd);
  buckets.ended.sort(bySoonestEnd).reverse();

  /** The status buckets folded under their headings. */
  const folds = foldsFor(prefs, narrowed, foldedSince);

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

    store.commit('collapsed');
  }

  return {
    // Of any status, each of which a reveal shows.
    draws: () => true,

    /**
     * The dismissed count is a toggle narrowing the cards to the dismissed events, `aria-pressed` saying which way it
     * is set.
     */
    count: (
      <>
        {total ? <EventCount of={total} /> : 'No events to show'}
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
                unfold();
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
     * non-empty ones being drawn. Unkeyed, the four are matched by position, so a search term emptying "Happening now"
     * slides "Upcoming" into slot nought and the reconciler rebuilds its grid: measured at 0 of 62 cards reused on one
     * keystroke, each taking its thumbnail with it.
     */
    body: GROUPS.filter(({ kind }) => buckets[kind].length > 0).map(({ kind, label }) => (
      <Fragment key={kind}>
        {/*
         * The kind rides along on the heading so the stylesheet can pick out the running events. The button sits inside
         * the `<h2>` rather than replacing it, so the bucket stays a heading to navigate by as well as a control that
         * folds it.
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
          {buckets[kind].map((ev, index) => (
            <Card key={ev.eventID} ev={ev} index={index} store={store} shown={shown} filters={filters} />
          ))}
        </div>
      </Fragment>
    )),
  };
}
