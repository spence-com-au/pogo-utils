/** What each page has the browser tab titled for what a link opens on it. */

import { h, render } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { PAGE_CHUNKS } from '../page-chunks.js';
import { PAGES, type Page } from '../page-table.js';
import { readFragment } from '../router.js';
import { emptyState, toFragment } from '../search/query.js';
import { drawn } from '../testing/drawn.js';
import { treeOf } from '../testing/search.js';
import { installFakeStorage } from '../testing/storage.js';
import { parseXml } from '../testing/xml.js';

// A map that draws nothing: whatever is asked of it answers with itself, to be asked for more.
vi.mock('leaflet', () => {
  const map: unknown = new Proxy(() => {}, { get: () => map, apply: () => map });

  return { Popup: map, map, tileLayer: map, polyline: map, circleMarker: map, featureGroup: map };
});

vi.mock('../still-map.js', () => ({ goStraight() {} }));

const waypoint = (name: string, event = '') =>
  `<wpt lat="28" lon="77"><name>${name}</name><extensions><pgr:country>India</pgr:country>${event}</extensions></wpt>`;

const RAID_DAY = '<pgr:event>raid-day</pgr:event>';

/** What the site serves: one event, and one file of places with two that were added for it. */
const FILES: Readonly<Record<string, () => Response>> = {
  'events-feed.json': () => Response.json([{ eventID: 'raid-day', name: 'Raid Day', eventType: 'raid-day' }]),
  'events.json': () => Response.json([]),
  'gpx-paths.json': () => Response.json(['data/India.gpx']),
  'India.gpx': () =>
    new Response(
      `<gpx xmlns:pgr="https://spence.com.au/pogo-utils/gpx/1">${waypoint('Lodhi Garden')}
      ${waypoint('Red Fort', RAID_DAY)}${waypoint('India Gate', RAID_DAY)}</gpx>`,
    ),
};

beforeEach(() => {
  installFakeStorage();

  // What the pages ask of the browser as they open. Nothing is laid out, and no frame is drawn.
  const browser = {
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({}),
    baseURI: 'https://example.invalid/',
  };

  vi.stubGlobal('document', browser);
  vi.stubGlobal('window', browser);
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('removeEventListener', () => {});
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('history', { state: null, replaceState() {} });
  vi.stubGlobal('HTMLElement', EventTarget);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'DOMParser',
    class {
      parseFromString = (text: string) => Object.assign(parseXml(text), browser);
    },
  );
  vi.stubGlobal('fetch', async (url: string) => FILES[url.replace(/.*\//, '')]?.() ?? Response.error());
});

/** Opens a page as a link with this query does, answering what draws it again, which runs its effects. */
async function open(name: Page, query: string) {
  const { default: Component } = await PAGE_CHUNKS[name]();

  // The address `drawn` has the browser at.
  vi.stubGlobal('location', { hash: '' });
  readFragment();

  const page = drawn(h(Component, { query }));

  onTestFinished(() => render(null, page));

  return () => render(h(Component, { query }), page);
}

const searchFor = (text: string) => toFragment({ ...emptyState(), tree: treeOf(text) });

// Each writes it itself, or the title of the page before would stay.
test.each(PAGES)('$name with nothing open on it goes by its own title', async ({ name, title }) => {
  await open(name, '');
  expect(document.title).toBe(title);
});

test.each<[Page, string, string]>([
  ['search', searchFor('shiny'), 'Shiny · Search Strings'],
  ['search', searchFor('filter(Legacy moves)'), 'Legacy moves · Search Strings'],
  ['pokedex', 'n=25&q=pika', 'Pikachu · Pokédex'],
  ['pokedex', 'm=xxl&g=1&q=char', 'XXL · Kanto · char · Pokédex'],
  ['events', 'q=raid', 'raid · Events'],
  ['map', 'q=delhi', 'delhi · Map'],
])('%s opened at `%s` is titled %s', async (page, query, title) => {
  await open(page, query);
  expect(document.title).toBe(title);
});

test.each<[Page, string, string]>([
  ['events', 'event=raid-day', 'Raid Day · Events'],
  ['map', 'event=raid-day', 'Raid Day · Map'],
  ['map', 'waypoint=Lodhi+Garden,+India', 'Lodhi Garden · Map'],
])('%s opened at `%s` is titled %s once that has loaded', async (page, query, title) => {
  const redraw = await open(page, query);

  expect(document.title).toBe(page === 'map' ? 'Map' : 'Events');

  await vi.waitFor(() => {
    redraw();
    expect(document.title).toBe(title);
  });
});
