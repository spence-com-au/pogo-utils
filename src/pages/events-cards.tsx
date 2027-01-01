/** The Events page's Cards view: the events by status, and the folding of each status under its heading. */

import { Fragment } from 'preact';
import { useState } from 'preact/hooks';

import type { Prefs } from '../event-prefs.js';
import { bySoonestEnd, statusOf, type ParsedEvent, type StatusKind } from '../event-schedule.js';
import { foldsFor, isRevealed, type CardsFilter, type EventStore } from '../event-store.js';
import { Card } from './events-card.js';
import { EventCount, type EventsView } from './events-view.js';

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

/** Which status buckets are folded under their headings. For the page to hold, as the view goes when another opens. */
export function useFolds(store: EventStore, prefs: Prefs) {
  /** The status buckets folded since the page was last narrowed, which stand in for the saved ones while it is. */
  const [foldedSince, setFoldedSince] = useState<ReadonlySet<StatusKind>>(new Set());

  return {
    /** The buckets folded, by whether the page is narrowed. */
    foldsWhile: (narrowed: boolean) => foldsFor(prefs, narrowed, foldedSince),

    /** Opens every bucket again as the page is narrowed, so that none hides what it is narrowed to. */
    unfold: () => setFoldedSince(new Set()),

    toggle(kind: StatusKind, narrowed: boolean) {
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
    },
  };
}

/** The cards view: a bucket per status, each a grid of cards. */
export function cardsView({
  events,
  prefs,
  filter,
  onFold,
  onSeen,
  onDismiss,
  onUndismiss,
  onOnlyDismissed,
  generation,
  folds,
  isVisible,
  isUndoable,
  dismissedCount,
  onlyDismissed,
}: {
  events: readonly ParsedEvent[];
  prefs: Prefs;
  filter: CardsFilter;
  onFold: (kind: StatusKind) => void;
  onSeen: (ev: ParsedEvent) => void;
  onDismiss: (ev: ParsedEvent) => void;
  onUndismiss: (ev: ParsedEvent) => void;
  onOnlyDismissed: () => void;

  /** Which awaited load the events came with: a new one builds the grids again, and plays their entry animation. */
  generation: number;

  /** The status buckets folded under their headings. */
  folds: ReadonlySet<string>;

  /** Whether an event survives the filters in force. */
  isVisible: (ev: ParsedEvent) => boolean;

  /** Whether an event's card is there only to offer to undo its dismissal. */
  isUndoable: (ev: ParsedEvent) => boolean;

  /** How many dismissed events a press on their count narrows the cards to. */
  dismissedCount: number;

  /** Whether it has. */
  onlyDismissed: boolean;
}): EventsView {
  const { now } = filter;
  const buckets: Record<StatusKind, ParsedEvent[]> = { active: [], upcoming: [], tbd: [], ended: [] };

  // Less the cards just dismissed, which are there only to undo that.
  const counts: Record<StatusKind, number> = { active: 0, upcoming: 0, tbd: 0, ended: 0 };
  let shown = 0;

  for (const ev of events) {
    const visible = isVisible(ev);

    if (!(visible || isUndoable(ev)) || !isRevealed(ev, filter)) {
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
    draws: (ev) => isRevealed(ev, filter),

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
              aria-pressed={onlyDismissed}
              title={onlyDismissed ? 'Show every event' : 'Show only these events'}
              onClick={onOnlyDismissed}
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
            onClick={() => onFold(kind)}
          >
            <span class="gname">
              {label} <span class="gcount">{counts[kind]}</span>
            </span>
          </button>
        </h2>
        <div key={`g-${kind}-${generation}`} id={`group-${kind}`} class="grid enter" hidden={folds.has(kind)}>
          {buckets[kind].map((ev, index) => (
            <Card
              key={ev.eventID}
              ev={ev}
              now={now}
              prefs={prefs}
              onSeen={onSeen}
              onDismiss={onDismiss}
              onUndismiss={onUndismiss}
              index={index}
              undoing={isUndoable(ev)}
              entries={filter.routeIndex?.[ev.eventID]}
            />
          ))}
        </div>
      </Fragment>
    )),
  };
}
