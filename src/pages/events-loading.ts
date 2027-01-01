/**
 * When the Events page loads what it draws: as the reader asks, every ten minutes and as the connection comes back. And
 * the clock it draws that by, which ticks on the same timer.
 */

import { useEffect, useState } from 'preact/hooks';

import { fetchOrCached } from '../core/fetch-ok.mts';
import type { EventStore } from '../event-store.js';
import { ENTRIES_BY_EVENT } from '../generated.js';
import type { RouteIndex } from '../types.js';

/**
 * How often to recompute the relative labels against the wall clock, and — every `REFETCH_EVERY` ticks — pull the feed
 * again. Pages serves the feed with `cache-control: max-age=600`, so the ten minutes these multiply to is the soonest a
 * refetch can reach the network rather than the browser cache. For a tab left open all day.
 */
const TICK_MS = 60_000;
const REFETCH_EVERY = 10;

/** How long the Refresh button goes on saying that the events are up to date. */
const REFRESHED_MS = 2000;

/**
 * The route and waypoint counts per event. Unchecked, and the return type therefore a claim about a file this
 * repository generates rather than one this function verified — `validate-gpx.mts` is what holds the file and the GPX
 * tree in step. A card tolerates a miss either way: an event the index does not name simply gets no map link.
 */
async function fetchRouteIndex(): Promise<RouteIndex> {
  return (await fetchOrCached(ENTRIES_BY_EVENT)).json();
}

/**
 * The loads and the clock. `landed` is called as each load ends. The timer goes on calling the one the page opened
 * with, so `landed` must go by refs, setters and the store rather than by what a render has worked out.
 */
export function useLoading(store: EventStore, landed: () => void) {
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

    landed();
  }

  /** Load the events again for a reader who asked. A load that missed a file leaves the count line to say so. */
  async function refresh() {
    setRefreshing('Refreshing…');
    await load(store.refresh());
    setRefreshing(store.complete ? 'Up to date' : 'Refresh');
  }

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

  return { now, routeIndex, refreshing, load, refresh };
}
