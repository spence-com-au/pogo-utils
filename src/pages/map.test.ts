/**
 * What hiding a route or a waypoint takes off the Map page, and what brings it back: an entry's layer on the map and
 * its row in the list go and come together. Also what the page draws and says where its files do not load. Leaflet
 * draws nothing here, and is asked only which layers it was given.
 */

import type * as L from 'leaflet';

import { Element as XmlElement } from '@xmldom/xmldom';
import { h, options, render } from 'preact';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import MapPage from './map.js';
import { KEYS } from '../event-prefs.js';
import { eventStore } from '../event-store.js';
import { HIDDEN_KEYS } from '../hidden-entries.js';
import { readFragment } from '../router.js';
import { drawn, press, send } from '../testing/drawn.js';
import { credit, FITTED, happen, onMap, view, WHEEL_WAIT } from '../testing/leaflet.js';
import { installFakeStorage, type FakeStorage } from '../testing/storage.js';

vi.mock('leaflet', () => import('../testing/leaflet.js'));
vi.mock('../still-map.js', () => ({ goStraight() {} }));

// Run as the page is drawn, there being no frame to wait for.
vi.mock('preact/hooks', async (original) => {
  const hooks = await original<typeof import('preact/hooks')>();

  return { ...hooks, useEffect: hooks.useLayoutEffect };
});

// A browser's parser answers `querySelector`, which the one here does not.
vi.mock('../gpx.js', async (original) => ({
  ...(await original<object>()),
  parseGpxDocument: (await import('../testing/xml.js')).parseXml,
}));

const GPX = `<gpx xmlns="http://www.topografix.com/GPX/1/1" xmlns:pgr="https://spence.com.au/pogo-utils/gpx/1">
  <wpt lat="1" lon="1"><name>Pier</name><extensions><pgr:country>Australia</pgr:country></extensions></wpt>
  <wpt lat="2" lon="2"><name>Museum</name><extensions>
    <pgr:country>Australia</pgr:country><pgr:event>fossils</pgr:event>
  </extensions></wpt>
  <trk><name>Pier</name><extensions><pgr:country>Australia</pgr:country></extensions>
    <trkseg><trkpt lat="1" lon="1"/><trkpt lat="1" lon="2"/></trkseg></trk>
</gpx>`;

/** What the server has, by the name of the file. */
const FILES: Readonly<Record<string, string>> = {
  'gpx-paths.json': '["data/Australia.gpx"]',
  'Australia.gpx': GPX,
  'events-feed.json': '[{"eventID": "new-year", "name": "New Year", "eventType": "event"}]',
  'events.json': '[]',
};

/** A list with a second file in it, ahead of the one above. */
const TWO_FILES = { 'gpx-paths.json': '["data/India.gpx", "data/Australia.gpx"]' };

const PIER = 'Pier, Australia';

/** Has the server hand over `files`, and refuse any other. */
const serve = (files: Readonly<Record<string, string>>) =>
  vi.stubGlobal('fetch', async (url: string) => {
    const text = files[url.replace(/.*\//, '')];

    return text === undefined ? new Response(null, { status: 503 }) : new Response(text);
  });

let storage: FakeStorage;
let root: Element;

beforeEach(() => {
  storage = installFakeStorage();
  onMap.clear();

  // Close enough for a route's line to be seen.
  Object.assign(view, { zoom: 10, centre: { lat: 0, lng: 0 }, size: { x: 0, y: 0 }, popup: false });

  const nothing = () => {};

  // For the list to go to the row of what is selected.
  Object.assign(XmlElement.prototype, { scrollIntoView: nothing, getBoundingClientRect: () => ({ top: 0 }) });

  vi.stubGlobal('document', {
    baseURI: 'https://example.invalid/',
    activeElement: null,
    addEventListener: nothing,
    removeEventListener: nothing,
    createElement: () => ({}),
    querySelectorAll: () => [],
  });
  vi.stubGlobal('window', {});
  vi.stubGlobal('history', { state: null, replaceState: nothing });
  vi.stubGlobal('addEventListener', nothing);
  vi.stubGlobal('removeEventListener', nothing);
  vi.stubGlobal('requestAnimationFrame', nothing);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      disconnect() {}
    },
  );
  serve(FILES);
});

afterEach(async () => {
  // Left open, it would be drawn again as the next test's events load, and put its layers on the map.
  render(null, root);

  // The map goes a little after the page, and asks for a frame to do it in.
  vi.useRealTimers();
  await new Promise((done) => setTimeout(done, WHEEL_WAIT));

  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The page at the fragment `query`, once its files have been read or have failed to load. */
async function opened(query = '') {
  // The one store outlives a test, and a dismissal is among what it read in the last.
  eventStore.reloadPrefs();

  root = drawn(h(MapPage, { query }));

  const banner = () =>
    [...root.getElementsByTagName('div')].find(
      (one) => one.getAttribute('role') === 'alert' && !one.hasAttribute('hidden'),
    );

  /** Waits for `check` to pass, the page being drawn again as in a browser for what its files hold. */
  const until = (check: () => void) => {
    options.debounceRendering = (redraw) => queueMicrotask(redraw);

    return vi.waitFor(check);
  };

  // The first link is the credit at the foot of the list, and any other is in a row of it.
  await until(() => expect(banner() ?? root.getElementsByTagName('a')[1]).toBeDefined());

  const withClass = (tag: string, name: string) =>
    [...root.getElementsByTagName(tag)].filter((one) => one.getAttribute('class')?.split(' ').includes(name));

  const nameOf = (row: Element) =>
    `${row.getElementsByTagName('a')[0]?.textContent} ${withClass('div', 'waypoint').includes(row) ? 'waypoint' : 'route'}`;

  return {
    until,
    banner: () => banner()?.textContent,
    toast: () => [...root.getElementsByTagName('div')].find((one) => one.getAttribute('id') === 'toast')?.textContent,
    tryAgain: () => [...root.getElementsByTagName('button')].find((one) => one.textContent === 'Try again'),
    count: () => withClass('div', 'sub')[0]?.textContent,
    onMap: () => [...onMap.values()].sort(),
    listed: () => {
      const [out, faded] = [withClass('div', 'hidden'), withClass('div', 'faded')];

      return withClass('div', 'route')
        .filter((row) => !out.includes(row))
        .map((row) => `${nameOf(row)}${faded.includes(row) ? ', faded' : ''}`)
        .sort();
    },
    selected: () =>
      withClass('div', 'route')
        .filter((row) => [...row.getElementsByTagName('a')].some((link) => link.hasAttribute('aria-current')))
        .map(nameOf),
    toggle: () => withClass('label', 'toggle')[0]?.textContent,
    undo: () => withClass('button', 'undo').at(-1),
    showAll: () => withClass('button', 'show-all')[0],
    follow: (to: string) => render(h(MapPage, { query: to }), root),
    open: () => ['continent', 'country'].forEach((group) => press(withClass('button', group)[0] as Element)),

    /** The name of the stop just before the Undo in the sidebar, for a keyboard. */
    beforeUndo: () => {
      const stops = [...(root.getElementsByTagName('aside')[0]?.getElementsByTagName('*') ?? [])].filter(
        ({ tagName }) => ['a', 'button', 'input'].includes(tagName),
      );

      const stop = stops[stops.findIndex((one) => one.getAttribute('class') === 'undo') - 1];

      return stop?.getAttribute('aria-label') ?? stop?.parentNode?.textContent;
    },
    show: (checked: boolean) =>
      send(withClass('label', 'toggle')[0]?.getElementsByTagName('input')[0] as Element, {
        type: 'change',
        currentTarget: { checked },
      }),
    pressEye: (name: string) => {
      const row = withClass('div', 'route').find((one) => nameOf(one) === name);

      press(withClass('button', 'eye').find((eye) => eye.parentNode?.parentNode === row) as Element, 0, {
        stopPropagation() {},
      });
    },
  };
}

test('a route and a waypoint of one name are told apart by the names of their links and of their eyes', async () => {
  await opened();

  const named = ['a', 'button'].flatMap((tag) =>
    [...root.getElementsByTagName(tag)].map((one) => one.getAttribute('aria-label')),
  );

  for (const kind of ['route', 'waypoint']) {
    expect(named).toContain(`Pier, ${kind}`);
    expect(named).toContain(`Pier, ${kind}: Hide, and leave out of the PGSharp backup`);
  }
});

test('the map, which the keyboard moves and zooms, has a role and a name', async () => {
  await opened();

  const map = [...root.getElementsByTagName('div')].find((one) => one.getAttribute('id') === 'map');

  expect([map?.getAttribute('role'), map?.getAttribute('aria-label')]).toEqual(['region', 'Map']);
});

test('a hidden entry goes from the map and the list, and comes back faded to be put back', async () => {
  const page = await opened();

  expect(page.onMap()).toEqual(['route', 'waypoint', 'waypoint']);
  expect(page.listed()).toEqual(['Museum waypoint', 'Pier route', 'Pier waypoint']);
  expect(page.toggle()).toBeUndefined();

  page.pressEye('Pier route');
  expect(page.onMap()).toEqual(['waypoint', 'waypoint']);
  expect(page.listed()).toEqual(['Museum waypoint', 'Pier waypoint']);
  expect(page.toggle()).toBe('Show 1 hidden');

  page.show(true);
  expect(page.onMap()).toEqual(['route', 'waypoint', 'waypoint']);
  expect(page.listed()).toEqual(['Museum waypoint', 'Pier route, faded', 'Pier waypoint']);

  page.pressEye('Pier route');
  expect(page.listed()).toEqual(['Museum waypoint', 'Pier route', 'Pier waypoint']);
  expect(page.toggle()).toBeUndefined();

  // Not drawn faded in place, as it would be with the hidden ones still shown.
  page.pressEye('Pier route');
  expect(page.onMap()).toEqual(['waypoint', 'waypoint']);
});

test('Undo puts an entry just hidden back, and goes a few seconds later unless the reader is on it', async () => {
  const page = await opened();

  page.pressEye('Pier route');
  press(page.undo() as Element, 0);
  expect(page.onMap()).toEqual(['route', 'waypoint', 'waypoint']);
  expect(page.listed()).toEqual(['Museum waypoint', 'Pier route', 'Pier waypoint']);
  expect(storage.getItem(HIDDEN_KEYS.routes)).toBe('[]');
  expect(page.undo()).toBeUndefined();

  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());

  /** The Undo the reader has the pointer or the focus on. */
  let on: object | null = {};

  Object.assign(document, { querySelector: () => on });
  page.pressEye('Pier route');

  // For what the timer changes, a press being all that is drawn otherwise.
  options.debounceRendering = (redraw) => redraw();

  vi.advanceTimersByTime(60_000);
  expect(page.undo()).toBeDefined();

  on = null;
  vi.advanceTimersByTime(5000);
  expect(page.undo()).toBeUndefined();
  expect(page.listed()).toEqual(['Museum waypoint', 'Pier waypoint']);
});

test('a keyboard has Undo next after the row its focus goes to as one is hidden, or after the filter', async () => {
  const page = await opened();
  const eye = 'Hide, and leave out of the PGSharp backup';

  page.open();

  // The first of the three, for which the focus goes to the next.
  page.pressEye('Museum waypoint');
  expect(page.beforeUndo()).toBe(`Pier, waypoint: ${eye}`);
  press(page.undo() as Element, 0);
  expect(page.beforeUndo()).toBeUndefined();

  // The last, for which it goes to the one before.
  page.pressEye('Pier route');
  expect(page.beforeUndo()).toBe(`Pier, waypoint: ${eye}`);

  // With the hidden ones shown, the entry stays and so does the focus on its own eye.
  page.show(true);
  expect(page.beforeUndo()).toBeUndefined();
  page.show(false);

  page.pressEye('Museum waypoint');
  page.pressEye('Pier waypoint');
  expect(page.beforeUndo()).toBe('Show 3 hidden');
});

test('what was hidden before, or was added for a dismissed event, is not drawn as the page opens', async () => {
  storage.setItem(HIDDEN_KEYS.waypoints, JSON.stringify([PIER]));
  storage.setItem(KEYS.dismissed, JSON.stringify(['fossils']));

  const page = await opened();

  expect(page.onMap()).toEqual(['route']);
  expect(page.listed()).toEqual(['Pier route']);
  expect(page.toggle()).toBe('Show 2 hidden');
});

test('a link to a hidden entry shows that one alone, until it is let go', async () => {
  storage.setItem(HIDDEN_KEYS.routes, JSON.stringify([PIER]));
  storage.setItem(HIDDEN_KEYS.waypoints, JSON.stringify([PIER]));

  const page = await opened(`route=${encodeURIComponent(PIER)}`);

  expect(page.listed()).toEqual(['Museum waypoint', 'Pier route, faded']);
  expect(page.onMap()).toEqual(['end', 'route', 'start', 'waypoint']);

  page.show(true);
  page.show(false);
  expect(page.listed()).toEqual(['Museum waypoint']);
  expect(page.onMap()).toEqual(['waypoint']);
});

test.each([
  ['an event with no entries', 'event=new-year', 'No routes or waypoints for “New Year”', 'Pier waypoint'],
  ['an ID that no event has', 'event=gone', 'No routes or waypoints for that event', 'Museum waypoint'],
  ['a route that is not there', 'route=Gone', 'No route or waypoint called “Gone”', 'Pier waypoint'],
  ['a waypoint that is not there', 'waypoint=Gone', 'No route or waypoint called “Gone”', 'Pier route'],
])('a link to %s says so and leaves nothing of the one before it', async (_, link, said, before) => {
  const links: Readonly<Record<string, string>> = {
    'Museum waypoint': 'event=fossils',
    'Pier route': `route=${encodeURIComponent(PIER)}`,
    'Pier waypoint': `waypoint=${encodeURIComponent(PIER)}`,
  };

  // The address that `drawn` has the browser at, which the page has to be at to write its title.
  vi.stubGlobal('location', { hash: '' });
  readFragment();

  const page = await opened(links[before]);

  expect(page.selected()).toEqual([before]);
  expect(document.title).toBe(`${before.split(' ')[0]} · Map`);

  vi.stubGlobal('requestAnimationFrame', (act: () => void) => act());
  Object.assign(view, { told: null, popup: true });
  page.follow(link);
  await page.until(() => expect(page.toast()).toBe(said));

  expect(page.selected()).toEqual([]);
  expect(document.title).toBe('Map');
  expect([view.told, view.popup]).toEqual(['fitted', false]);
});

test('the dots at the ends of a selected route are over every waypoint, one shown again among them', async () => {
  storage.setItem(HIDDEN_KEYS.waypoints, JSON.stringify([PIER]));

  const page = await opened(`route=${encodeURIComponent(PIER)}`);

  expect([...onMap.values()].slice(-2)).toEqual(['start', 'end']);

  page.show(true);
  expect(page.onMap()).toEqual(['end', 'route', 'start', 'waypoint', 'waypoint']);
  expect([...onMap.values()].slice(-2)).toEqual(['start', 'end']);
});

test('the count goes by what is shown, and says so where everything is hidden', async () => {
  storage.setItem(HIDDEN_KEYS.waypoints, JSON.stringify([PIER]));
  storage.setItem(KEYS.dismissed, JSON.stringify(['fossils']));

  const page = await opened();

  expect(page.count()).toBe('1 route');

  page.pressEye('Pier route');
  expect(page.count()).toBe('All hidden');

  page.show(true);
  expect(page.count()).toBe('1 route · 2 waypoints');
});

test.each([
  ['goes to every entry', false],
  ['stays where the reader has moved it', true],
])('the map %s as its files arrive', async (_, moves) => {
  vi.stubGlobal('requestAnimationFrame', (act: () => void) => act());

  const page = opened();
  const opening = view.told;

  if (moves) {
    happen('movestart');
  }

  await page;
  expect(view.told).toEqual(moves ? opening : 'fitted');
});

/** The map at rest where it was fitted, and told nothing since. */
const AT_REST = { zoom: FITTED, centre: { lat: 0, lng: 0 }, popup: false, told: null };

test.each([
  ['every entry', ''],
  ["an event's several entries", 'event=fossils'],
])('a map with %s in view has them in view again at each size it is turned to', async (_, query) => {
  const ofEvent = '<pgr:country>Australia</pgr:country><pgr:event>fossils</pgr:event>';

  // The first of the waypoints as well as the second.
  serve({ ...FILES, 'Australia.gpx': GPX.replace('<pgr:country>Australia</pgr:country>', ofEvent) });
  vi.stubGlobal('requestAnimationFrame', (act: () => void) => act());

  const page = await opened(query);

  expect(page.selected()).toHaveLength(query === '' ? 0 : 2);
  expect(view.told).toBe('fitted');

  for (const turn of ['to one side', 'and back']) {
    Object.assign(view, AT_REST);
    happen('resize');
    expect(view.told, turn).toBe('fitted');
  }
});

test.each([
  ['the reader has moved', { centre: { lat: 35, lng: 139 } }],
  ['the reader has zoomed', { zoom: 7 }],
  ['has a popup open', { popup: true }],
])('a map that %s is left where it is as its size changes, until Show all', async (_, since) => {
  vi.stubGlobal('requestAnimationFrame', (act: () => void) => act());

  const page = await opened();

  Object.assign(view, AT_REST, since);
  happen('resize');
  expect(view.told).toBeNull();

  press(page.showAll() as Element);
  expect(view.told).toBe('fitted');

  Object.assign(view, AT_REST);
  happen('resize');
  expect(view.told).toBe('fitted');
});

/** The view the map was last told of. */
const told = () => (Array.isArray(view.told) ? view.told.slice(0, 2) : view.told);

/** Has the map come to rest at the view it was last told of, or at another that the reader has moved it to. */
function rest(moved?: Pick<typeof view, 'centre' | 'zoom'>) {
  const [centre, zoom] = Array.isArray(view.told) ? view.told : [AT_REST.centre, FITTED + view.size.y / 100];

  Object.assign(view, { centre, zoom, ...moved });
  happen('movestart');
  happen('moveend');
}

const UPRIGHT = { x: 0, y: 0 };
const TURNED = { x: 0, y: 100 };

const LEFT_WITH = [
  ['every entry', ''],
  ["an event's several entries", 'event=fossils'],
  ['a place', `waypoint=${encodeURIComponent('Museum, Australia')}`],
] as const;

let entries = 0;

/** The history entry the page is at, whose key no other test has, as the views kept with one outlast a test. */
const entry = { key: '' };

const newEntry = () => void (entry.key = `entry ${(entries += 1)}`);

/** Has history entries to keep the map's view with, and both waypoints be of the event. */
function keeping() {
  const ofEvent = '<pgr:country>Australia</pgr:country><pgr:event>fossils</pgr:event>';

  serve({ ...FILES, 'Australia.gpx': GPX.replace('<pgr:country>Australia</pgr:country>', ofEvent) });
  vi.stubGlobal('window', { navigation: true });
  vi.stubGlobal('navigation', { currentEntry: entry });
  vi.stubGlobal('requestAnimationFrame', (act: () => void) => act());
  newEntry();
}

/** Leaves the page for the history entry it is now at, on a phone held so that the map has `size`. */
async function comeTo(query: string, size: typeof view.size) {
  render(null, root);
  Object.assign(view, { size, popup: false });
  await opened(query);
}

test('the map is where it was left on coming back to its history entry, and has every entry in view at another', async () => {
  keeping();
  await opened();
  expect(view.told).toBe('fitted');

  const centre = { lat: 35, lng: 139 };

  Object.assign(view, { zoom: 7, centre });
  happen('movestart');
  happen('moveend');
  render(null, root);

  await opened();
  expect(view.told).toEqual([centre, 7]);
  render(null, root);

  newEntry();
  await opened();
  expect(view.told).toBe('fitted');
});

test.each(LEFT_WITH)('a map left with %s in view has the same in view for a phone turned since', async (_, query) => {
  keeping();
  view.size = TURNED;
  await opened(query);

  const turned = told();

  newEntry();
  await comeTo(query, UPRIGHT);
  rest();
  await comeTo(query, UPRIGHT);
  rest();
  view.size = TURNED;
  happen('resize');
  expect(told(), 'turned after coming back').toEqual(turned);

  newEntry();
  await comeTo(query, UPRIGHT);
  rest();
  await comeTo(query, TURNED);
  expect(told(), 'turned before coming back').toEqual(turned);
});

test.each(LEFT_WITH)('a map moved from %s is where the reader left it, turned or not', async (_, query) => {
  const moved = { centre: { lat: 35, lng: 139 }, zoom: 7 };

  keeping();
  await opened(query);
  rest();
  rest(moved);

  await comeTo(query, UPRIGHT);
  expect(told()).toEqual([moved.centre, 7]);

  rest();
  view.size = TURNED;
  happen('resize');
  expect(told()).toEqual([moved.centre, 7]);
});

test('a map fitted to every entry is so again for a phone turned after an entry was pressed and let go of', async () => {
  keeping();
  view.size = TURNED;
  await opened();
  rest();

  const [line] = [...onMap].find(([, kind]) => kind === 'route') ?? [];

  (line as L.Polyline).fire('click', { latlng: AT_REST.centre });
  expect([told(), view.popup]).toEqual(['fitted', true]);
  rest();

  await comeTo('', TURNED);
  Object.assign(view, { told: null, size: UPRIGHT });
  happen('resize');
  expect(told()).toBe('fitted');
});

test('leaving the page removes the map only once a zoom that the mouse wheel asked for would have begun', async () => {
  vi.stubGlobal('requestAnimationFrame', (act: () => void) => act());
  await opened();

  vi.useFakeTimers({ toFake: ['setTimeout'] });

  // The map of the test before can have gone meanwhile.
  view.removed = false;
  render(null, root);

  vi.advanceTimersByTime(WHEEL_WAIT - 1);
  expect(view.removed).toBe(false);

  vi.advanceTimersByTime(1);
  expect(view.removed).toBe(true);

  // What that zoom then has happen to the map, its first move among them.
  happen('movestart');
  happen('moveend');
});

test('each link in the credit on the map opens a new tab, as the one at the foot of the list does', async () => {
  await opened();

  for (const html of Object.values(credit)) {
    expect(html).toMatch(/^[^<]*<a [^>]*target="_blank"[^>]*>/);
  }
});

test('a route has a mark while its line is too small to see, unless it is selected or hidden', async () => {
  const zoomTo = (zoom: number) => {
    view.zoom = zoom;
    view.ended.forEach((act) => act());
  };

  view.zoom = 2;

  const page = await opened();

  expect(page.onMap()).toEqual(['mark', 'route', 'waypoint', 'waypoint']);

  zoomTo(10);
  expect(page.onMap()).toEqual(['route', 'waypoint', 'waypoint']);

  zoomTo(2);
  expect(page.onMap()).toEqual(['mark', 'route', 'waypoint', 'waypoint']);

  page.pressEye('Pier route');
  expect(page.onMap()).toEqual(['waypoint', 'waypoint']);

  // As the zoom ends after the route was hidden, which the marks go by too.
  zoomTo(2);
  expect(page.onMap()).toEqual(['waypoint', 'waypoint']);

  page.show(true);
  expect(page.onMap()).toEqual(['mark', 'route', 'waypoint', 'waypoint']);
});

test('a route selected where its line is too small to see has its Start and End dots and no mark', async () => {
  view.zoom = 2;

  const page = await opened(`route=${encodeURIComponent(PIER)}`);

  expect(page.onMap()).toEqual(['end', 'route', 'start', 'waypoint', 'waypoint']);
});

test('every route mark is over every line and under every waypoint', async () => {
  const pier = /<trk>.*<\/trk>/s.exec(GPX)?.[0] ?? '';
  const two = GPX.replace(pier, pier + pier.replace('Pier', 'Museum'));

  serve({ ...FILES, 'Australia.gpx': two });
  view.zoom = 2;
  await opened();

  const order = ['route', 'route', 'mark', 'mark', 'waypoint', 'waypoint'];

  expect([...onMap.values()]).toEqual(order);

  view.ended.forEach((act) => act());
  expect([...onMap.values()]).toEqual(order);
});

test('a file that does not load is named by its country, and the others are still drawn', async () => {
  vi.spyOn(console, 'error').mockReturnValue();
  serve({ ...FILES, ...TWO_FILES });

  const page = await opened();

  expect(page.onMap()).toEqual(['route', 'waypoint', 'waypoint']);
  expect(page.listed()).toEqual(['Museum waypoint', 'Pier route', 'Pier waypoint']);
  expect(page.banner()).toBe('×Could not load India, so its places are missing. Reload the page to try again.');
});

test('a file refused for what is in it is named with the reason, and not as one that did not load', async () => {
  serve({ ...FILES, ...TWO_FILES, 'India.gpx': '<gpx><wpt lat="3" lon="3"><name>Fort</name></wpt></gpx>' });

  const page = await opened();

  expect(page.onMap()).toEqual(['route', 'waypoint', 'waypoint']);
  expect(page.listed()).toEqual(['Museum waypoint', 'Pier route', 'Pier waypoint']);
  expect(page.banner()).toBe('×1 file rejected — fix the GPX metadata:data/India.gpx — <wpt> has no <pgr:country>');
});

test.each([
  ['the list of files', {}],
  ['every file in the list', TWO_FILES],
])('where %s does not load, the page says so and Try again loads the map', async (_, files) => {
  vi.spyOn(console, 'error').mockReturnValue();
  serve(files);

  const page = await opened();

  expect(page.onMap()).toEqual([]);
  expect(page.listed()).toEqual([]);
  expect(page.banner()).toContain('Could not load the routes and waypoints.');
  expect(page.tryAgain()).toBeDefined();

  serve(FILES);
  press(page.tryAgain() as Element);
  await page.until(() => expect(page.listed()).toEqual(['Museum waypoint', 'Pier route', 'Pier waypoint']));
  expect(page.onMap()).toEqual(['route', 'waypoint', 'waypoint']);
  expect(page.banner()).toBeUndefined();
});
