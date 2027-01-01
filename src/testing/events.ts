/** The Events page's store and filters without the page, for a test of one of its parts by itself. */

import type { View } from '../event-prefs.js';
import { EventStore, NOTHING_REVEALED, type CardsFilter } from '../event-store.js';
import type { Filters } from '../pages/events-filters.js';
import { shownOf } from '../pages/events-shown.js';
import type { FeedEvent } from '../types.js';

/** An event of a day in January 2099, or of whatever `over` says. */
export const feedEvent = (name: string, over: Partial<FeedEvent> = {}): FeedEvent => ({
  eventID: name,
  name,
  eventType: 'event',
  heading: 'Events',
  link: 'https://example.invalid/',
  image: '',
  start: '2099-01-10T10:00:00.000',
  end: '2099-01-10T20:00:00.000',
  ...over,
});

/** A store that has loaded `feed`. */
export async function storeOf(...feed: FeedEvent[]) {
  const store = new EventStore(async (url) => (url.endsWith('events-feed.json') ? feed : []));

  await store.load();

  return store;
}

/**
 * What `view` shows of a store's events at noon on 5 January 2099, with nothing in the search box and none of the
 * visit's own filters on, but for what `filter` and `filters` say.
 */
export function shownIn(
  store: EventStore,
  view: View,
  filter: Partial<CardsFilter> = {},
  filters: Partial<Pick<Filters, 'onlyNew' | 'onlyDismissed' | 'undoable'>> = {},
) {
  const unhidden = filter.unhidden ?? new Set();

  return shownOf(store, {
    view,
    filter: { reveals: NOTHING_REVEALED, search: '', now: new Date(2099, 0, 5, 12), ...filter },
    filters: { onlyNew: false, onlyDismissed: false, undoable: new Set(), ...filters, unhidden },
    isLinked: () => true,
  });
}
