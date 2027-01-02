/** The PGSharp backup and the display filter the Integrations page builds, and what it says came of each. */

import { h, options, render } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import IntegrationsPage from './integrations.js';
import { read } from '../core/hlxbkup.mts';
import { KEYS } from '../event-prefs.js';
import { eventStore } from '../event-store.js';
import { HIDDEN_KEYS } from '../hidden-entries.js';
import { FILTER_DEFAULTS } from '../livepokemap/filter-format.js';
import { DEFAULT_BACKUP_PASSWORD } from '../pgsharp/password.js';
import { MARK_KEYS } from '../pokedex/marks.js';
import { drawn, press } from '../testing/drawn.js';
import { allMarked } from '../testing/marks.js';
import { installFakeStorage, type FakeStorage } from '../testing/storage.js';

const dom = vi.hoisted(() => ({
  copyText: vi.fn<(text: string) => Promise<boolean>>(),
  download: vi.fn<(bytes: Uint8Array) => void>(),
}));

vi.mock('../dom.js', async (original) => ({ ...(await original<object>()), ...dom }));

// What the page does once it is drawn, which wants a browser and is not what its buttons do.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useEffect() {} }));

// A browser's parser answers `querySelector`, which the one here does not.
vi.mock('../gpx.js', async (original) => ({
  ...(await original<object>()),
  parseGpxDocument: (await import('../testing/xml.js')).parseXml,
}));

const gpx = (body: string) => `<gpx xmlns:pgr="https://spence.com.au/pogo-utils/gpx/1">${body}</gpx>`;

/** A waypoint and a route of the same name, added for an event where `event` names one. */
const both = (name: string, country: string, event = '') => {
  const about = `<name>${name}</name><extensions><pgr:country>${country}</pgr:country>${event}</extensions>`;

  return (
    `<wpt lat="1" lon="1">${about}</wpt>` +
    `<trk>${about}<trkseg><trkpt lat="1" lon="1"/><trkpt lat="1" lon="2"/></trkseg></trk>`
  );
};

/** What the server has, by the name of the file. */
const FILES: Readonly<Record<string, string>> = {
  'gpx-paths.json': '["data/Australia.gpx", "data/India.gpx"]',
  'Australia.gpx': gpx(both('Pier', 'Australia') + both('Museum', 'Australia', '<pgr:event>fossils</pgr:event>')),
  'India.gpx': gpx(both('Fort', 'India')),
  'events-feed.json': '[]',
  'events.json': '[]',
  'form-types.json': '{}',
};

/** Has the server hand over `files`, and refuse any other. */
const serve = (files: Readonly<Record<string, string | undefined>>) =>
  vi.stubGlobal('fetch', async (url: string) => {
    const text = files[url.replace(/.*\//, '')];

    return text === undefined ? new Response(null, { status: 503 }) : new Response(text);
  });

let storage: FakeStorage;
let root: Element;

beforeEach(() => {
  storage = installFakeStorage();
  serve(FILES);
});

afterEach(() => {
  render(null, root);
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

/** The button of the panel with that id, and what the line under it says. */
function opened(id: string) {
  // The one store outlives a test, and a dismissal is among what it read in the last.
  eventStore.reloadPrefs();

  root = drawn(h(IntegrationsPage, { query: '' }));

  const panel = [...root.getElementsByTagName('div')].find((one) => one.getAttribute('id') === id) as Element;
  const status = [...panel.getElementsByTagName('div')].find((one) => one.getAttribute('role') === 'status');
  const button = panel.getElementsByTagName('button')[0] as Element;

  return {
    button,
    press: () => press(button),

    /** Waits for the line to say `what`, the page being drawn again as in a browser for what came of the press. */
    says: (what: string | RegExp) => {
      options.debounceRendering = queueMicrotask;

      // Sealing a PGSharp backup takes a few tenths of a second, and longer on a busy machine.
      return vi.waitFor(() => expect(status?.textContent).toMatch(what), { timeout: 10_000 });
    },
  };
}

/** The names of the waypoints and the routes in the PGSharp backup last downloaded. */
async function downloaded() {
  const bytes = await read(dom.download.mock.lastCall?.[0] as Uint8Array, DEFAULT_BACKUP_PASSWORD);
  const { points, routes } = JSON.parse(new TextDecoder().decode(bytes)).personal.sections;

  return [points, routes].map(({ items }) => items.map(({ name }: { name: string }) => name));
}

test('a PGSharp backup leaves out what is hidden on the Map or dismissed on Events, and the page counts it', async () => {
  storage.setItem(HIDDEN_KEYS.waypoints, JSON.stringify(['Pier, Australia']));
  storage.setItem(HIDDEN_KEYS.routes, JSON.stringify(['Fort, India']));
  storage.setItem(KEYS.dismissed, JSON.stringify(['fossils']));

  const backup = opened('panel-pgsharp');

  backup.press();
  await backup.says(/^Downloaded 1 waypoint, 1 route and \d+ feed filters \(4 hidden or dismissed left out\)\.$/);
  expect(await downloaded()).toEqual([['🇮🇳 Fort, India'], ['🇦🇺 Pier, Australia']]);
});

test.each([
  ['data/gpx-paths.json: 503', { 'gpx-paths.json': undefined }],
  ['data/India.gpx: 503', { 'India.gpx': undefined }],
  ['data/India.gpx: <wpt> has no <name>', { 'India.gpx': gpx('<wpt lat="1" lon="1"/>') }],
  ['data/form-types.json: 503', { 'form-types.json': undefined }],
])('a PGSharp backup stopped by “%s” logs that, downloads nothing and can be tried again', async (reason, files) => {
  const logged = vi.spyOn(console, 'error').mockReturnValue();

  serve({ ...FILES, ...files });

  const backup = opened('panel-pgsharp');

  backup.press();
  await backup.says('Could not build the backup. Check your connection and press Download again.');
  expect(logged.mock.calls).toEqual([[reason]]);
  expect(dom.download).not.toHaveBeenCalled();

  serve(FILES);
  backup.press();
  await backup.says('Downloaded 3 waypoints, 3 routes');
});

test('the display filter copied lists the species with a shiny to mark, and with none left nothing is copied', async () => {
  const every = [...allMarked('shiny').shiny];

  dom.copyText.mockResolvedValue(true);

  // All but Bulbasaur's.
  storage.setItem(MARK_KEYS.shiny, JSON.stringify(every.filter((key) => key !== '1')));

  const filter = opened('panel-livepokemap');

  filter.press();
  await filter.says('Copied 1 species.');
  expect(filter.button.textContent).toBe('Copied');
  expect(filter.button.getAttribute('class')).toBe('run worked');
  expect(JSON.parse(dom.copyText.mock.lastCall?.[0] ?? '').config.speciesFilterList).toEqual([1]);

  storage.setItem(MARK_KEYS.shiny, JSON.stringify(every));
  filter.press();
  await filter.says('Nothing to copy: you have marked every shiny that spawns in the wild.');
  expect(dom.copyText).toHaveBeenCalledOnce();
});

test('the page names all that Live PokeMap always shows beside the species in the filter copied', () => {
  const words: Readonly<Record<string, string[]>> = {
    alwaysShowPerfect: ['100%'],
    alwaysShowSize: ['XXL', 'XXS'],
    alwaysShowZero: [' 0%'],
    alwaysShowRare: ['rare'],
  };
  const always = Object.entries(FILTER_DEFAULTS).filter(([field, on]) => field.startsWith('alwaysShow') && on === true);
  const said = drawn(h(IntegrationsPage, { query: 'tab=livepokemap' })).textContent;

  // One Live PokeMap adds has no word here, and wants one on the page.
  for (const [field] of always) {
    for (const word of words[field] ?? [field]) {
      expect(said).toMatch(new RegExp(`apart from [^.]*${word}[^.]*, which Live PokeMap always shows`));
    }
  }
});

test('a copy the browser refuses is said to have failed', async () => {
  dom.copyText.mockResolvedValue(false);

  const filter = opened('panel-livepokemap');

  filter.press();
  await filter.says('Could not copy. This page needs HTTPS, or a browser that allows copying.');
  expect(filter.button.textContent).toBe('Copy to clipboard');
  expect(filter.button.getAttribute('class')).toBe('run');
});
