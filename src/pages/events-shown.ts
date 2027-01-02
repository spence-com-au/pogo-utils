/**
 * Which events the Events page shows: the saved filters, the visit's own and the event a link landed on, put together
 * once a render for the header, the filters and whichever view is open.
 */

import { hiddenFor, type View } from '../event-prefs.js';
import { statusOf, type ParsedEvent } from '../event-schedule.js';
import {
  admits,
  isDismissed,
  isNew,
  isRevealed as isRevealedIn,
  matchesKeptOut,
  newlyVisible,
  type CardsFilter,
  type EventStore,
} from '../event-store.js';
import type { Filters } from './events-filters.js';

export function shownOf(
  { events, prefs }: Pick<EventStore, 'events' | 'prefs'>,
  {
    view,
    filter,
    filters: { unhidden, onlyNew, onlyDismissed, undoable },
    isLinked,
  }: {
    view: View;
    filters: Pick<Filters, 'unhidden' | 'onlyNew' | 'onlyDismissed' | 'undoable'>;

    /** What the cards view is drawing under beyond the saved filters, which the top bar's count reads too. */
    filter: CardsFilter;

    /** Whether an event is the one a link landed on, or any while none is. */
    isLinked: (ev: ParsedEvent) => boolean;
  },
) {
  /** The same with the dismissed events let through, whichever way the "Dismissed" chip is set. */
  const withDismissed = { ...filter, reveals: { ...filter.reveals, showHidden: true } };

  /** Whether the reader has revealed the status bucket this event falls in. */
  const isRevealed = (ev: ParsedEvent) => isRevealedIn(ev, filter);

  /**
   * The events the reader is being told are new, which is also what the top bar lists while nothing is searched for:
   * unacknowledged, and among those the ones the cards view admits.
   */
  const newly = newlyVisible(events, prefs, filter).filter(isLinked);

  /**
   * The filter is only in force while there is something new to narrow to: the count that turns it off is hidden at
   * zero, and would leave the page reading "No events to show" with no control to undo it.
   */
  const filteringNew = onlyNew && newly.length > 0;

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

  /** What the filters of the view that is open hold an event against. */
  const held = filteringDismissed ? withDismissed : filter;

  /** Whether an event passes the new and dismissed events filters, each while it is on, and is the one linked to. */
  const isNarrowedTo = (ev: ParsedEvent) =>
    isLinked(ev) && (!filteringNew || isNew(prefs, ev)) && (!filteringDismissed || isDismissed(prefs, ev));

  /**
   * Whether an event survives the type-filter, dismissal and search-term filters of the view that is open, and the new
   * and dismissed events filters while they are on. `newly` is not built on this, so narrowing the page does not change
   * the count the reader pressed to narrow it, nor the top bar's.
   */
  const isVisible = (ev: ParsedEvent) => admits(ev, prefs, hiddenFor(prefs, view), held) && isNarrowedTo(ev);

  return {
    filter,
    newly,
    filteringNew,
    dismissedCount,
    filteringDismissed,
    isRevealed,
    isVisible,

    /**
     * Whether an event's card is there only to offer to undo its dismissal. Not where the page shows it all the same,
     * for the dismissed events being shown or for having been restored since from somewhere else.
     */
    isUndoable: (ev: ParsedEvent) =>
      undoable.has(ev.eventID) &&
      !isVisible(ev) &&
      admits(ev, prefs, hiddenFor(prefs, view), withDismissed) &&
      isNarrowedTo(ev),

    /** The types the chips draw as off and the tracks drop a row for: the stored set, less those unhidden for now. */
    hidden: new Set([...hiddenFor(prefs, view)].filter((eventType) => !unhidden.has(eventType))),

    /** The matches of the search that only their type or their status keeps out of the view that is open. */
    keptOut: matchesKeptOut(events, prefs, view, held).filter(isNarrowedTo),

    /** Whether the page is narrowed by a search or by one of those counts, which can leave a view with nothing. */
    narrowed: filter.search.trim() !== '' || filteringNew || filteringDismissed,
  };
}

/** What the page shows, as the views are handed it. */
export type Shown = ReturnType<typeof shownOf>;

/**
 * What hides the matches of a search that `view` leaves out: the types that are off, whether any has ended or has no
 * date, and the line that says so. Status counts in the cards alone, as no other view goes by it.
 */
export function hidersOf(
  missed: readonly ParsedEvent[],
  { hidden, isRevealed, filter }: Pick<Shown, 'hidden' | 'isRevealed' | 'filter'>,
  view: View,
) {
  const types = missed.map((ev) => ev.eventType).filter((type) => hidden.has(type));
  const unrevealed = view === 'cards' ? missed.filter((ev) => !isRevealed(ev)) : [];
  const undated = unrevealed.filter((ev) => statusOf(ev, filter.now).kind === 'tbd').length;
  const ended = unrevealed.length - undated;
  const one = missed.length === 1;

  const why =
    types.length > 0
      ? `the ${unrevealed.length > 0 ? '' : 'type '}filters hide ${one ? 'it' : 'them'}`
      : undated === 0
        ? `${one ? 'it has' : 'they have'} ended`
        : ended === 0
          ? `${one ? 'it has' : 'they have'} no date`
          : 'the filters hide them';

  return {
    types,
    ended: ended > 0,
    undated: undated > 0,
    line: `${one ? '1 more event matches' : `${missed.length} more events match`}, but ${why}.`,
  };
}
