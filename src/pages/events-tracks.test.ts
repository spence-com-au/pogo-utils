/** What the Events page's Tracks view calls its bars and its rows, and where a search and Tab scroll it to. */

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
  // Twitch Drops is among the types hidden until the reader says otherwise.
  localStorage.setItem(KEYS.hiddenTypes, '[]');

  const store = await storeOf(
    eventOf('Kanto'),
    eventOf('Mewtwo', { eventType: 'raid-day' }),
    eventOf('Johto'),
    eventOf('Hoenn', { eventType: 'meetup' }),
    eventOf('Drops', { eventType: 'twitch-drops' }),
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

  expect(view.getElementsByTagName('p')[0]?.textContent).toBe('4 events · 1 more in Cards');
  expect(rows.map((row) => [...row.childNodes].map(({ textContent }) => textContent))).toEqual([
    ['Events'],
    ['Kanto', 'Johto'],
    ['Raid Day'],
    ['Mewtwo'],
    ['Twitch Drops'],
    ['Drops'],
  ]);
});

/**
 * A bar of the timeline as a browser lays it out, `width` pixels long from `at`, with its name `beside` it or along it.
 * A browser gives the place of a name beside a bar from where the bar starts.
 */
const barAt = (at: number, width: number, name: number, beside?: 'left' | 'right') => ({
  offsetLeft: at,
  offsetWidth: width,
  firstElementChild: {
    className: beside ? 'beside' : 'name',
    offsetLeft: beside === 'left' ? -name : width,
    offsetWidth: name,
  },
});

/** The timeline scrolled to `scrollLeft`, which shows 400px of it beside the names of the rows, and a search of it. */
function timelineAt(scrollLeft: number, bars: readonly object[]) {
  const timeline = { scrollLeft, clientWidth: 532, bars, querySelectorAll: () => timeline.bars };
  const date = { textContent: '1', addEventListener: vi.fn<(type: string, resize: (size: object) => void) => void>() };

  const Timeline = ({ search }: { search: string }) => {
    const { timelineRef, dateRef } = useTimeline({ ...opened, search });

    timelineRef.current = timeline as never;
    dateRef.current = date as never;

    return null;
  };

  const root = drawn(h(Timeline, { search: '' }));

  return {
    timeline,

    /** Where the timeline is once `search` is in the box. */
    scrolled: (search: string) => {
      render(h(Timeline, { search }), root);

      return timeline.scrollLeft;
    },

    /** Has the text come out at twice its size, which the next drawing lays the bars out for, as `larger`. */
    enlarge: (larger: readonly object[]) => {
      timeline.bars = larger;
      date.addEventListener.mock.calls[0]?.[1]({ width: 22 });
    },
  };
}

test('a search scrolls to its first bar, and clearing it scrolls back unless the reader has scrolled since', () => {
  const { timeline, scrolled } = timelineAt(200, [barAt(1400, 80, 60), barAt(1000, 80, 60)]);

  expect(scrolled('kanto')).toBe(1000);
  expect(scrolled('')).toBe(200);

  expect(scrolled('kanto')).toBe(1000);
  timeline.scrollLeft = 700;
  expect(scrolled('')).toBe(700);

  // One of them is in view already.
  timeline.bars = [barAt(1000, 80, 60), ...timeline.bars];
  expect(scrolled('johto')).toBe(700);
});

// Each is searched for from far off, and from where its bar is in view and its name is not.
test.each([
  ['along its bar', barAt(1000, 600, 200), 1595, 1000],
  ['after its bar', barAt(1000, 80, 200, 'right'), 605, 1000],
  ['before its bar', barAt(1000, 80, 200, 'left'), 1020, 800],
  ['after its bar, whole, where the two do not both fit', barAt(1000, 240, 300, 'right'), 800, 1140],
  ['before its bar, whole, where the two do not both fit', barAt(1000, 240, 300, 'left'), 1020, 700],
  ['after its bar, beside 7px of the bar, where it only just fits', barAt(1000, 80, 400, 'right'), 605, 1073],
  ['before its bar, beside 7px of the bar, where it only just fits', barAt(1000, 80, 400, 'left'), 1020, 607],
  ['after its bar, beside 7px of the bar, where it does not fit', barAt(1000, 80, 500, 'right'), 605, 1073],
  ['before its bar, beside 7px of the bar, where it does not fit', barAt(1000, 80, 500, 'left'), 1020, 607],
])('a search scrolls to a name %s', (_, bar, near, to) => {
  expect(timelineAt(200, [bar]).scrolled('kanto')).toBe(to);
  expect(timelineAt(near, [bar]).scrolled('kanto')).toBe(to);
});

test.each([
  ['along its bar, wherever on it', 1300, [barAt(1000, 600, 200)]],
  ['along its bar, and too long to fit', 1100, [barAt(1000, 600, 500)]],
  ['after its bar', 900, [barAt(1000, 80, 200, 'right')]],
  ['before its bar', 700, [barAt(1000, 80, 200, 'left')]],
  ['after a bar that is partly in view', 1060, [barAt(1000, 80, 200, 'right')]],
  ['of a later match', 1900, [barAt(1000, 80, 200, 'right'), barAt(2000, 80, 200, 'right')]],
])('a search leaves the timeline where it shows the whole name %s', (_, at, bars) => {
  expect(timelineAt(at, bars).scrolled('kanto')).toBe(at);
});

test('a search scrolls to the first match where the names of several are all out of sight', () => {
  const bars = [barAt(1500, 80, 200, 'left'), barAt(1000, 80, 200, 'left'), barAt(1350, 80, 200, 'right')];

  // The last two are in view, each with its name off an edge.
  expect(timelineAt(1050, bars).scrolled('kanto')).toBe(800);
});

test('a search scrolls on to a name that larger text moves, unless the reader has scrolled since', () => {
  const [small, large] = [[barAt(1000, 80, 100, 'right')], [barAt(1000, 80, 200, 'left')]];
  const left = timelineAt(200, small);

  expect(left.scrolled('kanto')).toBe(1000);
  left.enlarge(large);
  expect(left.scrolled('kanto')).toBe(800);

  // Clearing it still goes back to where the timeline was before the search.
  expect(left.scrolled('')).toBe(200);

  const moved = timelineAt(200, small);

  moved.scrolled('kanto');
  moved.timeline.scrollLeft = 1500;
  moved.enlarge(large);
  expect(moved.scrolled('kanto')).toBe(1500);
});

test('Tab scrolls to where the name of the bar it reaches can be read, and no other key scrolls', async () => {
  const tracks = await tracksOf([feedEvent('days2', 1)]);
  const scroller = [...tracks.getElementsByTagName('div')].find((one) => one.getAttribute('class') === 'tracks-scroll');

  const reached = Object.assign(barAt(1000, 80, 200, 'right'), { scrollIntoView: vi.fn() });
  const bars = [barAt(300, 80, 60), reached];

  // The bar is in view at the right edge, where the browser leaves it, and its name is past that.
  const timeline = {
    scrollLeft: 680,
    clientWidth: 532,
    querySelectorAll: (which: string) => (which === '.bar:focus' ? [reached] : bars),
  };

  const letGo = (code: string) => {
    send(scroller as Element, { type: 'keyup', code, target: reached, currentTarget: timeline });

    return timeline.scrollLeft;
  };

  expect(letGo('ArrowLeft')).toBe(680);
  expect(reached.scrollIntoView).not.toHaveBeenCalled();

  expect(letGo('Tab')).toBe(1000);
  expect(reached.scrollIntoView).toHaveBeenCalledOnce();
});
