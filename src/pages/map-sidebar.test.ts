/** What the Map's sidebar lists and how its groups open and close, and what it has the page do for a press. */

import { h, render } from 'preact';
import { useState } from 'preact/hooks';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { NOTHING_HIDDEN } from '../hidden-entries.js';
import { readFragment } from '../router.js';
import { drawn, fill, press, send } from '../testing/drawn.js';
import { rowsOf, termOf, type Loaded, type RouteEntry, type WaypointEntry } from './map-entries.js';
import type { Hiding } from './map-hiding.js';
import { useList, type List } from './map-list.js';
import { Sidebar } from './map-sidebar.js';

// Run as the sidebar is drawn, there being no frame to wait for.
vi.mock('preact/hooks', async (original) => {
  const hooks = await original<typeof import('preact/hooks')>();

  return { ...hooks, useEffect: hooks.useLayoutEffect };
});

const entry = (id: string, name: string, country: string, event = '') => ({
  id,
  name,
  fullName: `${name}, ${country}`,
  country,
  event,
});

const route = (id: string, name: string, country: string, distance: number) =>
  ({ ...entry(id, name, country), gpx: `<gpx>${name}</gpx>`, distance }) as RouteEntry;

const waypoint = (id: string, name: string, country: string, event?: string) =>
  ({ ...entry(id, name, country, event), coordStr: '1.0, 2.0' }) as WaypointEntry;

const LOADED: Loaded = {
  routes: [route('r0', 'Pier', 'Australia', 2500), route('r1', 'Pier', 'Australia', 900)],
  waypoints: [waypoint('w0', 'Museum', 'Australia', 'fossils'), waypoint('w1', 'Tower', 'Japan')],
};

const ALL_SHOWN: Hiding = { hidden: NOTHING_HIDDEN, dismissed: new Set(), showHidden: false };

/** How far down each box that scrolls is. */
let boxes: { scrollTop: number }[];

/** The rows scrolled into view, by their entry. */
let scrolledTo: (string | null)[];

let root: Element;

beforeEach(() => {
  boxes = [{ scrollTop: 0 }, { scrollTop: 0 }];
  scrolledTo = [];
  vi.stubGlobal('document', { querySelectorAll: () => boxes });
  vi.stubGlobal('window', { navigation: true });

  // One history entry a test, as what is kept of a page with its entry outlives the test.
  vi.stubGlobal('navigation', { currentEntry: { key: expect.getState().currentTestName } });

  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('requestAnimationFrame', (act: () => void) => act());
  vi.stubGlobal('location', { hash: '' });
  vi.stubGlobal('history', {
    state: null,
    replaceState: (_state: unknown, _title: string, url: string) => Object.assign(location, { hash: url }),
  });
});

afterEach(() => {
  render(null, root);
  vi.unstubAllGlobals();
});

interface Given {
  selected?: readonly string[];
  hiding?: Hiding;
  loaded?: Loaded | null;
}

/** The sidebar, with the filter and the list it is handed kept as the page keeps them. */
function opened(given: Given = {}) {
  const asked = {
    select: vi.fn(),
    hide: vi.fn(),
    say: vi.fn(),
    sayCopied: vi.fn(),
    letGo: vi.fn(),
    setShowHidden: vi.fn(),
  };

  let list: List | undefined;

  const Page = ({ selected = [], hiding = ALL_SHOWN, loaded = LOADED }: Given) => {
    const [filter, setFilter] = useState('');

    list = useList({ current: LOADED });

    const rows = rowsOf(loaded, termOf(filter), new Set(selected), hiding);

    return h(Sidebar, {
      ...asked,
      loaded: loaded !== null,
      fatal: false,
      rows,
      hiddenCount: rows.filter(({ hidden }) => hidden).length,
      selected,
      list,
      filter,
      setFilter,
      showHidden: hiding.showHidden,
    });
  };

  root = drawn(h(Page, given));

  // The elements are xmldom's, which has nothing to scroll.
  Object.assign(Object.getPrototypeOf(root), {
    scrollIntoView(this: Element) {
      scrolledTo.push(this.getAttribute('data-entry'));
    },
  });

  location.hash = '#/map';
  readFragment();

  const withClass = (name: string, within: Element = root) =>
    [...within.getElementsByTagName('*')].filter((one) => one.getAttribute('class')?.split(' ').includes(name));

  const rowOf = (id: string) => withClass('route').find((row) => row.getAttribute('data-entry') === id) as Element;
  const button = (id: string, name: string) => withClass(name, rowOf(id))[0] as Element;

  return {
    ...asked,
    rowOf,
    button,
    withClass,
    openAbove: (ids: readonly string[]) => list?.openAbove(ids),
    redraw: (next: Given) => render(h(Page, next), root),
    count: () => withClass('sub')[0]?.textContent,
    type: (text: string) => fill(root.getElementsByTagName('input')[0] as Element, text),

    /** Each group by its name and count, with a plus for one that is closed. */
    groups: () =>
      [...withClass('continent'), ...withClass('country')].map(
        (one) => `${one.getAttribute('aria-expanded') === 'true' ? '' : '+'}${one.textContent?.slice(1)}`,
      ),
    listed: () =>
      withClass('route')
        .filter((row) => !withClass('hidden').includes(row))
        .map((row) => row.getAttribute('data-entry')),
  };
}

test('every entry is listed by its country and name, in groups that start closed and open by a press', () => {
  const page = opened();

  expect(page.count()).toBe('2 routes · 2 waypoints');
  expect(page.groups()).toEqual(['+Asia1', '+Oceania3', '+Japan1', '+Australia3']);

  // The shorter of two with one name first.
  expect(page.listed()).toEqual(['w1', 'w0', 'r1', 'r0']);

  press(page.withClass('continent')[1] as Element);
  expect(page.groups()).toEqual(['+Asia1', 'Oceania3', '+Japan1', '+Australia3']);

  press(page.withClass('continent')[1] as Element);
  expect(page.groups()).toEqual(['+Asia1', '+Oceania3', '+Japan1', '+Australia3']);
});

test('typing in the filter opens the groups it leaves rows in, and emptying it all but those of what is selected', () => {
  const page = opened({ selected: ['w1'] });

  page.type('Pier ');
  expect(page.count()).toBe('2 of 4 match');
  expect(page.listed()).toEqual(['r1', 'r0']);
  expect(page.groups()).toEqual(['+Asia0', 'Oceania2', '+Japan0', 'Australia2']);
  expect(location.hash).toBe('#/map?q=Pier');
  expect(page.button('r0', 'name').getAttribute('href')).toBe('#/map?q=Pier&route=Pier%2C+Australia');

  page.type('');
  expect(page.groups()).toEqual(['Asia1', '+Oceania3', 'Japan1', '+Australia3']);
  expect(location.hash).toBe('#/map');
});

test('a press on a row selects its entry and names it in the address, and one on a button in it does not', async () => {
  const stopPropagation = vi.fn();

  vi.stubGlobal('navigator', { clipboard: { writeText: async () => {} } });
  vi.stubGlobal('window', { navigation: true, isSecureContext: true });

  const page = opened();

  press(page.rowOf('w1'));
  expect(page.select).toHaveBeenCalledExactlyOnceWith(['w1']);
  expect(location.hash).toBe('#/map?waypoint=Tower%2C+Japan');

  press(page.button('r1', 'copy'), 1, { stopPropagation });
  await vi.waitFor(() => expect(page.sayCopied).toHaveBeenCalledExactlyOnceWith(true, '“Pier” GPX'));

  press(page.button('r1', 'eye'), 0, { stopPropagation });
  expect(page.hide).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'r1', kind: 'routes' }));

  press(page.button('w0', 'event'), 1, { stopPropagation });
  expect(stopPropagation).toHaveBeenCalledTimes(3);
  expect(page.select).toHaveBeenCalledOnce();
});

test('the eye of an entry whose event is dismissed only says what would show it', () => {
  const page = opened({ hiding: { ...ALL_SHOWN, dismissed: new Set(['fossils']), showHidden: true } });

  press(page.button('w0', 'eye'), 0, { stopPropagation() {} });
  expect(page.say).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('restore the event'), true);
  expect(page.hide).not.toHaveBeenCalled();
});

test('the hidden ones are off the list until they are shown, and let go of as they are put away', () => {
  const hiding = { ...ALL_SHOWN, hidden: { ...NOTHING_HIDDEN, routes: new Set(['Pier, Australia']) } };
  const page = opened({ hiding });
  const toggle = () => page.withClass('toggle')[0] as Element;
  const show = (checked: boolean) =>
    send(toggle().getElementsByTagName('input')[0] as Element, { type: 'change', currentTarget: { checked } });

  expect(page.listed()).toEqual(['w1', 'w0']);
  expect(toggle().textContent).toBe('Show 2 hidden');

  show(true);
  expect(page.setShowHidden).toHaveBeenLastCalledWith(true);
  expect(page.letGo).not.toHaveBeenCalled();

  page.redraw({ hiding: { ...hiding, showHidden: true } });
  expect(page.listed()).toEqual(['w1', 'w0', 'r1', 'r0']);

  show(false);
  expect(page.letGo).toHaveBeenCalledExactlyOnceWith(['r0', 'r1']);
  expect(page.setShowHidden).toHaveBeenLastCalledWith(false);
});

test('the first of a selection is scrolled to, but not one the reader has come back to', () => {
  const page = opened({ loaded: null });

  expect(page.count()).toBe('Loading routes…');

  page.redraw({});
  expect(scrolledTo).toEqual([]);

  page.redraw({ selected: ['w1', 'r0'] });
  expect(page.rowOf('w1').getAttribute('class')).toContain('active');
  expect(scrolledTo).toEqual(['w1']);

  // As the reader scrolls the list, leaves the page and comes back to it.
  send([...root.getElementsByTagName('div')].find((one) => one.getAttribute('id') === 'list') as Element, {
    type: 'scroll',
    currentTarget: { scrollTop: 120 },
  });
  render(null, root);

  const again = opened({ loaded: null, selected: ['w1'] });

  again.redraw({ selected: ['w1'] });
  expect(boxes).toEqual([{ scrollTop: 120 }, { scrollTop: 120 }]);
  expect(scrolledTo).toEqual(['w1']);

  again.redraw({ selected: ['r0'] });
  expect(scrolledTo).toEqual(['w1', 'r0']);
});

test('the groups above an entry are opened as it is selected, but not before the list is back as it was left', () => {
  const page = opened();

  page.openAbove(['w1']);
  page.redraw({ selected: ['w1'] });
  expect(page.groups()).toEqual(['Asia1', '+Oceania3', 'Japan1', '+Australia3']);
  render(null, root);

  // By the address, as the files are read.
  const again = opened({ loaded: null });

  again.openAbove(['r0']);
  again.redraw({ selected: ['r0'] });
  expect(again.groups()).toEqual(['Asia1', '+Oceania3', 'Japan1', '+Australia3']);

  again.openAbove(['r0']);
  again.redraw({ selected: ['r0'] });
  expect(again.groups()).toEqual(['Asia1', 'Oceania3', 'Japan1', 'Australia3']);
});
