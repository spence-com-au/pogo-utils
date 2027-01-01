/** Which events the Events page shows, whichever view is open, and the two counts that narrow it. */

import { useEffect } from 'preact/hooks';

import { hiddenFor, type Prefs, type View } from '../event-prefs.js';
import type { ParsedEvent } from '../event-schedule.js';
import {
  admits,
  isDismissed,
  isNew,
  isRevealed,
  matchesHiddenByType,
  newlyVisible,
  type CardsFilter,
} from '../event-store.js';
import { useKept } from '../kept.js';

/**
 * What of `events` the page shows in `view` under `filter`. `isLinked` is whether an event is the one a link has
 * narrowed the page to.
 */
export function useShown(
  events: readonly ParsedEvent[],
  prefs: Prefs,
  view: View,
  filter: CardsFilter,
  isLinked: (ev: ParsedEvent) => boolean,
) {
  /**
   * Whether the reader has narrowed the page to the events the header reports as new, by pressing that count. Read
   * live rather than as a snapshot of the IDs, so a card opened or marked as seen drops out as its mark does.
   */
  const [onlyNew, setOnlyNew] = useKept('onlyNew', false);

  /** Whether the reader has narrowed the cards to the dismissed events, by pressing the summary's count of them. */
  const [onlyDismissed, setOnlyDismissed] = useKept('onlyDismissed', false);

  /** The same filter with the dismissed events let through, whichever way the "Dismissed" chip is set. */
  const withDismissed = { ...filter, reveals: { ...filter.reveals, showHidden: true } };

  /**
   * The events the reader is being told are new, which is also what the top bar lists while nothing is searched for:
   * unacknowledged, and among those the ones the cards view admits.
   */
  const newly = newlyVisible(events, prefs, filter).filter(isLinked);

  /**
   * The filter is only in force while there is something new to narrow to: the count that turns it off is hidden at
   * zero, and would leave the page reading "No events to show" with no control to undo it. Turned off for good once
   * the count reaches zero, so an event a later refetch brings does not narrow the page again unasked; the check above
   * covers the render before that lands.
   */
  const filteringNew = onlyNew && newly.length > 0;

  useEffect(() => {
    if (newly.length === 0) {
      setOnlyNew(false);
    }
  }, [newly.length]);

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
      isRevealed(ev, filter),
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

  /** Whether an event passes the new and dismissed events filters, each while it is on, and is the one linked to. */
  const isNarrowedTo = (ev: ParsedEvent) =>
    isLinked(ev) && (!filteringNew || isNew(prefs, ev)) && (!filteringDismissed || isDismissed(prefs, ev));

  const inForce = filteringDismissed ? withDismissed : filter;

  /**
   * Whether an event survives the type-filter, dismissal and search-term filters of the view that is open, and the new
   * and dismissed events filters while they are on. `newly` is not built on this, so narrowing the page does not change
   * the count the reader pressed to narrow it, nor the top bar's.
   */
  const isVisible = (ev: ParsedEvent) => admits(ev, prefs, hiddenFor(prefs, view), inForce) && isNarrowedTo(ev);

  /**
   * Whether an event would show but for its dismissal. Not where the page shows it all the same, for the dismissed
   * events being shown or for having been restored since from somewhere else.
   */
  const isHeldBack = (ev: ParsedEvent) =>
    !isVisible(ev) && admits(ev, prefs, hiddenFor(prefs, view), withDismissed) && isNarrowedTo(ev);

  /** The matches of the search that nothing but their type keeps out of the view. */
  const hiddenByType = matchesHiddenByType(events, prefs, hiddenFor(prefs, view), inForce).filter(isNarrowedTo);

  /** Whether the page is narrowed by a search or by one of those counts, any of which can leave a view with nothing. */
  const narrowed = filter.search.trim() !== '' || filteringNew || filteringDismissed;

  return {
    newly,
    filteringNew,
    setOnlyNew,
    dismissedCount,
    filteringDismissed,
    setOnlyDismissed,
    isVisible,
    isHeldBack,
    hiddenByType,
    narrowed,
  };
}
