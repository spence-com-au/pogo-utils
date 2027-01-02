/** The Map page's list of routes and waypoints, with no page round it and no map beside it. */

import { h, render } from 'preact';
import { beforeEach, expect, test, vi } from 'vitest';

import { eventStore } from '../event-store.js';
import { drawn, press, spoken } from '../testing/drawn.js';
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
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('removeEventListener', () => {});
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
    toasts: { toast: null, say() {}, sayCopied() {} },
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

test('the triangle on a group is no part of its name', () => {
  const root = drawn(h(Page, { typed: '', selected: [] }));
  const groups = ['true', 'false'].flatMap((open) => having(root, 'button', 'aria-expanded', open));

  expect(groups.map(spoken)).toEqual(['Asia1', 'India1', 'Oceania1', 'Australia1']);
});

test('the button on a row that copies it says that it has, in the look every copy has', async () => {
  vi.stubGlobal('window', { isSecureContext: true });
  vi.stubGlobal('navigator', { clipboard: { writeText: async () => {} } });

  const page = () => h(Page, { typed: '', selected: [] });
  const root = drawn(page());
  const copy = having(root, 'button', 'aria-label', 'Pier: Copy coordinates to clipboard')[0] as Element;

  press(copy, 1, { stopPropagation() {} });

  await vi.waitFor(() => {
    render(page(), root);
    expect(copy.getAttribute('aria-label')).toBe('Copied');
  });

  expect(copy.getAttribute('class')).toBe('copy worked');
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

test('the list stays at the row it was at as a turn of the phone has its other box scroll', () => {
  const heard = new Map<string, (event: object) => void>();

  vi.stubGlobal('addEventListener', (name: string, act: (event: object) => void) => heard.set(name, act));
  vi.stubGlobal('getComputedStyle', ({ overflowY }: { overflowY: string }) => ({ overflowY }));

  /** Ten rows of 50px each, `above` them in the box that scrolls. */
  const layout = { above: 100, tall: 300 };

  const box = (overflowY: string) => ({
    overflowY,
    scrollTop: 0,
    querySelectorAll: () => rows,
    getBoundingClientRect: () => ({ top: 60, bottom: 60 + layout.tall }),
  });

  const [sidebar, list] = [box('auto'), box('visible')];
  const scrolls = () => (sidebar.overflowY === 'auto' ? sidebar : list);

  const rows = Array.from({ length: 10 }, (_, at) => ({
    getBoundingClientRect() {
      const top = 60 + layout.above + 50 * at - scrolls().scrollTop;

      return { top, bottom: top + 50, height: 50 };
    },
  }));

  vi.stubGlobal('document', { querySelectorAll: () => [sidebar, list] });

  const root = drawn(h(Page, { typed: '', selected: [] }));
  const scrollIntoView = vi.fn();

  Object.assign(having(root, 'div', 'data-entry', 'w0')[0] as Element, {
    scrollIntoView,
    getBoundingClientRect: () => rows[7]?.getBoundingClientRect(),
  });

  render(h(Page, { typed: '', selected: ['w0'] }), root);

  // The fifth row is the first in sight, 10px of it above the box.
  sidebar.scrollTop = 310;
  heard.get('scroll')?.({ target: sidebar });

  const turn = (to: typeof sidebar, above: number, tall: number) => {
    Object.assign(layout, { above, tall });
    Object.assign(scrolls(), { overflowY: 'visible', scrollTop: 0 });
    to.overflowY = 'auto';
    heard.get('resize')?.({});
  };

  turn(list, 6, 120);
  expect(list.scrollTop).toBe(216);

  // The one selected was in sight, which the shorter box has to scroll on to.
  expect(scrollIntoView).toHaveBeenCalledOnce();

  // The box that no longer scrolls is heard to be at its top, which is not where the list is.
  heard.get('scroll')?.({ target: sidebar });
  turn(sidebar, 100, 300);
  expect(sidebar.scrollTop).toBe(310);

  // A window of another size in which the same box scrolls leaves it alone.
  sidebar.scrollTop = 120;
  heard.get('resize')?.({});
  expect(sidebar.scrollTop).toBe(120);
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
