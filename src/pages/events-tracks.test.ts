/** What the Events page's Tracks view calls its bars and its rows, and where a search scrolls it to. */

import { Fragment, h, render } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import EventsPage from './events.js';
import { KEYS } from '../event-prefs.js';
import { eventStore } from '../event-store.js';
import { drawn, send } from '../testing/drawn.js';
import { feedEvent as eventOf, shownIn, storeOf } from '../testing/events.js';
import { installFakeStorage } from '../testing/storage.js';
import { tracksView, useTimeline } from './events-tracks.js';

// The page's effects load the events and watch the window, which want a browser, and drawing it again would run them.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useEffect() {} }));

beforeEach(() => {
  installFakeStorage();

  vi.stubGlobal('history', { state: null });
  vi.stubGlobal('window', {});

  // The page measures names on a canvas. This one draws nothing, so each is given a width by its length.
  vi.stubGlobal('document', {
    baseURI: 'https://example.invalid/',
    createElement: () => ({ getContext: () => null }),
  });

  // Nor is anything laid out, so a test sends what the page watches the width it has come out at.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly report: (entries: readonly object[]) => void;

      constructor(report: (entries: readonly object[]) => void) {
        this.report = report;
      }

      observe(target: Element) {
        target.addEventListener('resize', (contentRect) => this.report([{ target, contentRect }]));
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A feed entry running now, for `days` more. */
const feedEvent = (eventID: string, days: number) => ({
  eventID,
  name: `Event ${eventID}`,
  eventType: 'event',
  heading: 'Events',
  link: 'https://example.invalid/',
  image: '',
  start: new Date(Date.now() - 86_400_000).toISOString(),
  end: new Date(Date.now() + days * 86_400_000).toISOString(),
});

/** The view as it is drawn for `feed`. */
async function tracksOf(feed: readonly object[]) {
  vi.stubGlobal('fetch', async (url: string) => Response.json(url.endsWith('events-feed.json') ? feed : []));
  localStorage.setItem(KEYS.view, JSON.stringify('tracks'));
  await eventStore.load();

  return drawn(h(EventsPage, { query: '' }));
}

const barsIn = (tracks: Element) =>
  [...tracks.getElementsByTagName('a')].filter((link) => link.getAttribute('class')?.startsWith('bar '));

test('the bar of a new event says so in its name and its title', async () => {
  localStorage.setItem(KEYS.seen, JSON.stringify({ through: null, ids: ['seen'] }));

  const bars = barsIn(await tracksOf([feedEvent('seen', 20), feedEvent('new', 20), feedEvent('short', 0.1)]));

  expect(bars.map((bar) => bar.textContent)).toEqual(['Event seen', 'Event new New', 'Event short New']);
  expect(bars.map((bar) => bar.getAttribute('title')?.endsWith(' · new'))).toEqual([false, true, true]);
});

test('a name goes along its bar, or beside one that is shorter than it', async () => {
  // Each name is 135px wide here, and a day 40px.
  const bars = barsIn(await tracksOf([feedEvent('long1', 20), feedEvent('days2', 1)]));
  const names = bars.map((bar) => bar.firstChild as Element);

  expect(names.map((name) => [name.textContent, name.getAttribute('class')])).toEqual([
    ['Event long1', 'name'],
    ['Event days2', 'beside'],
  ]);
});

test('a name that larger text makes longer than its bar goes beside it', async () => {
  const tracks = await tracksOf([feedEvent('long1', 20), feedEvent('days4', 3)]);
  const places = () => barsIn(tracks).map((bar) => (bar.firstChild as Element).getAttribute('class'));
  const date = [...tracks.getElementsByTagName('span')].find((one) => one.getAttribute('class') === 'axis-tick');

  expect(places()).toEqual(['name', 'name']);

  // The first date at twice the 11px a letter is wide here, so a name is 256px wide on a bar of 160px.
  send(date as Element, { type: 'resize', width: (date as Element).textContent.length * 22 });
  expect(places()).toEqual(['name', 'beside']);
});

/** What `useTimeline` is given while the view is open with `search` in the box. */
const opened = { open: true, generation: 1, unhidden: new Set<string>() };

test('an event goes in the row of its type, and one of a type with no row is counted as in Cards', async () => {
  const store = await storeOf(
    eventOf('Kanto'),
    eventOf('Mewtwo', { eventType: 'raid-day' }),
    eventOf('Johto'),
    eventOf('Hoenn', { eventType: 'meetup' }),
  );

  const view = drawn(
    h(() => {
      const timeline = useTimeline({ ...opened, search: '' });
      const { count, body } = tracksView(store, shownIn(store, 'tracks'), timeline);

      return h(Fragment, {}, h('p', {}, count), body);
    }, {}),
  );

  const rows = [...view.getElementsByTagName('div')].filter((one) =>
    /^track-(label|lane)$/.test(one.getAttribute('class') ?? ''),
  );

  expect(view.getElementsByTagName('p')[0]?.textContent).toBe('3 events · 1 more in Cards');
  expect(rows.map((row) => [...row.childNodes].map(({ textContent }) => textContent))).toEqual([
    ['Events'],
    ['Kanto', 'Johto'],
    ['Raid Day'],
    ['Mewtwo'],
  ]);
});

test('a search scrolls to its first bar, and clearing it scrolls back unless the reader has scrolled since', () => {
  /** The bars there are to find, and the timeline, which shows 400px of them beside the names of the rows. */
  let bars = [1400, 1000].map((offsetLeft) => ({ offsetLeft, offsetWidth: 80 }));
  const timeline = { scrollLeft: 200, clientWidth: 532, querySelectorAll: () => bars };

  const Timeline = ({ search }: { search: string }) => {
    useTimeline({ ...opened, search }).timelineRef.current = timeline as never;

    return null;
  };

  const root = drawn(h(Timeline, { search: '' }));

  const scrolled = (search: string) => {
    render(h(Timeline, { search }), root);

    return timeline.scrollLeft;
  };

  expect(scrolled('kanto')).toBe(1000);
  expect(scrolled('')).toBe(200);

  expect(scrolled('kanto')).toBe(1000);
  timeline.scrollLeft = 700;
  expect(scrolled('')).toBe(700);

  // One of them is in view already.
  bars = [{ offsetLeft: 1000, offsetWidth: 80 }, ...bars];
  expect(scrolled('johto')).toBe(700);
});
