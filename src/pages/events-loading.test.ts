/** When the Events page loads its events again, and what its Refresh button says of it, without the page. */

import { h, render } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { EventStore } from '../event-store.js';
import { drawn } from '../testing/drawn.js';
import { feedEvent } from '../testing/events.js';
import { installFakeStorage } from '../testing/storage.js';
import { useLoading } from './events-loading.js';

/** The browser the page is open in, which says when the connection is back. */
let browser: EventTarget;

beforeEach(() => {
  installFakeStorage();
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockReturnValue();
  browser = new EventTarget();
  vi.stubGlobal('window', browser);
  vi.stubGlobal('document', browser);
  vi.stubGlobal('fetch', async () => Response.json({ One: { routes: 1, waypoints: 0, countries: ['India'] } }));
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
});

/** The loads of a page whose lists answer as `lists` has them, which a test changes. None is asked for as it opens. */
function opened(lists: { local: boolean }) {
  let loading: ReturnType<typeof useLoading> | undefined;

  const fetchList = vi.fn(async (url: string) => {
    if (!lists.local && !url.endsWith('events-feed.json')) {
      throw new Error('Failed to fetch');
    }

    return url.endsWith('events-feed.json') ? [feedEvent('One')] : [];
  });

  const store = new EventStore(fetchList);
  const landed = vi.fn();

  const Page = () => {
    loading = useLoading(store, landed);

    return null;
  };

  const root = drawn(h(Page, {}));

  /** The page drawn again, which its effects run ahead of. */
  const page = () => {
    render(h(Page, {}), root);

    return loading as ReturnType<typeof useLoading>;
  };

  page();
  onTestFinished(() => render(null, root));

  return {
    page,
    store,
    landed,

    /** How many times the pair of lists has been fetched. */
    loads: () => fetchList.mock.calls.length / 2,
  };
}

test('the events load again every ten minutes, and as the connection comes back where a list is missing', async () => {
  const lists = { local: true };
  const { page, store, landed, loads } = opened(lists);

  await store.load();
  expect(loads()).toBe(1);

  await vi.advanceTimersByTimeAsync(9 * 60_000);
  expect(loads()).toBe(1);
  expect(landed).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(60_000);
  expect(loads()).toBe(2);
  expect(landed).toHaveBeenCalledOnce();
  expect(page().routeIndex.One?.routes).toBe(1);

  // Nothing is missing, so there is nothing to ask for.
  browser.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(0);
  expect(landed).toHaveBeenCalledOnce();

  lists.local = false;
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(loads()).toBe(3);

  lists.local = true;
  browser.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(0);
  expect(loads()).toBe(4);
  expect(store.complete).toBe(true);
});

test('Refresh says the events are up to date for two seconds, and not where a list is missing', async () => {
  const lists = { local: true };
  const { page } = opened(lists);
  const label = () => page().refreshing;

  /** What the button says as it is pressed, and once the load has ended. */
  const refreshed = async () => {
    const done = page().refresh();
    const during = label();

    await done;

    return [during, label()];
  };

  expect(label()).toBe('Refresh');
  expect(await refreshed()).toEqual(['Refreshing…', 'Up to date']);

  // Drawn once more first, for the effect that starts the two seconds to run.
  label();
  await vi.advanceTimersByTimeAsync(1999);
  expect(label()).toBe('Up to date');
  await vi.advanceTimersByTimeAsync(1);
  expect(label()).toBe('Refresh');

  lists.local = false;
  expect(await refreshed()).toEqual(['Refreshing…', 'Refresh']);
});
