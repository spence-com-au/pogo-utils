/** The Map page's list of routes and waypoints, with no page round it and no map beside it. */

import { h, render } from 'preact';
import { beforeEach, expect, test, vi } from 'vitest';

import { eventStore } from '../event-store.js';
import { drawn, press } from '../testing/drawn.js';
import { grouped, type Loaded, type Row } from './map-entries.js';
import { useList, useListUpdates } from './map-list.js';
import { Sidebar } from './map-sidebar.js';

// Run as the list is drawn, there being no frame to wait for.
vi.mock('preact/hooks', async (original) => {
  const hooks = await original<typeof import('preact/hooks')>();

  return { ...hooks, useEffect: hooks.useLayoutEffect };
});

const row = (id: string, name: string, country: string, hit = true): Row => ({
  id,
  kind: 'waypoints',
  name,
  title: name,
  fullName: `${name}, ${country}`,
  country,
  dist: 0,
  event: '',
  hidden: false,
  dismissed: false,
  drawn: true,
  hit,
  gpx: null,
  coordStr: '1,1',
});

const LOADED = {
  routes: [],
  waypoints: [
    { id: 'w0', country: 'Australia' },
    { id: 'w1', country: 'India' },
  ],
} as unknown as Loaded;

beforeEach(() => {
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', { querySelectorAll: () => [] });
  vi.stubGlobal('requestAnimationFrame', () => {});
});

const [select, hide] = [vi.fn(), vi.fn()];

/** The sidebar over a pier in Australia and a fort in India, with what is typed in its filter and what is selected. */
function Page({ typed, selected }: { typed: string; selected: readonly string[] }) {
  const list = useList({ current: LOADED });
  const all = [
    row('w0', 'Pier', 'Australia', 'pier'.includes(typed)),
    row('w1', 'Fort', 'India', 'fort'.includes(typed)),
  ];
  const groups = grouped(all);

  useListUpdates(list, LOADED, { selected }, typed, all, groups);

  return h(Sidebar, {
    files: { loaded: LOADED, fatal: false },
    filter: typed,
    setFilter() {},
    all,
    groups,
    list,
    selection: { chosen: new Set(selected), select, letGo() {} },
    hiding: { hiddenCount: 0, showHidden: false, setShowHidden() {}, hide },
    toasts: { say() {}, sayCopied() {} },
  });
}

/** The elements of a name on the page whose attribute is `value`. */
const having = (root: Element, tag: string, attribute: string, value: string) =>
  [...root.getElementsByTagName(tag)].filter((one) => one.getAttribute(attribute) === value);

test('the filter opens the groups of what it finds, and emptied leaves open those of what is selected', () => {
  const root = drawn(h(Page, { typed: '', selected: [] }));

  const open = () =>
    having(root, 'button', 'aria-expanded', 'true').map((group) => group.getElementsByTagName('span')[1]?.textContent);

  const draw = (typed: string, selected: readonly string[]) => {
    render(h(Page, { typed, selected }), root);

    // Again, for the groups it opened as it was drawn.
    render(h(Page, { typed, selected }), root);
  };

  expect(open()).toEqual([]);

  draw('fort', []);
  expect(open()).toEqual(['Asia', 'India']);

  draw('', ['w0']);
  expect(open()).toEqual(['Oceania', 'Australia']);
  expect(having(root, 'a', 'aria-current', 'true').map((name) => name.textContent)).toEqual(['Pier']);

  press(having(root, 'button', 'data-country', 'Australia')[0] as Element);
  expect(open()).toEqual(['Oceania']);
});

test('the row selected is scrolled to again as the events load, unless the reader has scrolled since', () => {
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => run());

  const root = drawn(h(Page, { typed: '', selected: [] }));
  const scrollIntoView = vi.fn();
  let top = 700;

  Object.assign(having(root, 'div', 'data-entry', 'w0')[0] as Element, {
    scrollIntoView,
    getBoundingClientRect: () => ({ top }),
  });

  const selected = ['w0'];
  const draw = () => render(h(Page, { typed: '', selected }), root);

  draw();
  expect(scrollIntoView).toHaveBeenCalledOnce();

  // Drawn again for something else, which leaves the list as it is.
  draw();
  expect(scrollIntoView).toHaveBeenCalledOnce();

  eventStore.events = [];
  draw();
  expect(scrollIntoView).toHaveBeenCalledTimes(2);

  top = 400;
  eventStore.events = [];
  draw();
  expect(scrollIntoView).toHaveBeenCalledTimes(2);
});

test('a press on a row selects its entry, and one on the eye in it only hides the entry', () => {
  const root = drawn(h(Page, { typed: '', selected: [] }));
  const pier = having(root, 'div', 'data-entry', 'w0')[0] as Element;

  press(pier);
  expect(select).toHaveBeenCalledExactlyOnceWith(['w0']);

  const stopPropagation = vi.fn();

  press(having(pier, 'button', 'class', 'eye')[0] as Element, 0, { stopPropagation });
  expect(hide).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'w0', kind: 'waypoints' }));
  expect(stopPropagation).toHaveBeenCalledOnce();
});
