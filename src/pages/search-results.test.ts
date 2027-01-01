/**
 * Which rows of cards the results grid draws for where it sits against the window: the rows in view and a few past
 * each edge, and never none while it has a row, since a grid drawing no card has none to measure itself by. And that
 * measuring what it drew comes to an end, whatever heights its cards have. And that the card at the reader's place in
 * the grid is found again once its rows change, that a press beside an open list goes no further than shutting it, what
 * a second press on a sort's ✕ does, where a step in the detail dialog goes and what it says to a screen reader. And
 * that a search typed before there are Pokémon to show has its history entry to itself.
 */

import { Element as XmlElement } from '@xmldom/xmldom';
import { h, render } from 'preact';
import { useState } from 'preact/hooks';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';

import { inventoryStore } from '../inventory-store.js';
import { readFragment } from '../router.js';
import { judging } from '../search/judge.js';
import type { SortKey } from '../search/view.js';
import { drawn, press, send } from '../testing/drawn.js';
import { byForm, JUDGE, NOW, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { crossesOf, pressCross, windowHeld } from '../testing/presses.js';
import { all, keys, treeOf } from '../testing/search.js';
import type { Row } from '../tools/inventory/snapshot.mts';
import {
  anchorAt,
  Detail,
  downTo,
  Grouping,
  hasNeighbours,
  linesInView,
  nextLines,
  Results,
  shapeOf,
  Sorting,
  StandInCopy,
} from './search-results.js';

// What else shuts a list listens to more of a page than `drawn` has.
vi.mock('../popover.js', async (original) => ({
  ...(await original<typeof import('../popover.js')>()),
  useDismiss() {},
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A window 900 pixels high over a grid of 1,000 rows 250 pixels apart. */
const at = (top: number, lines = 1000) => linesInView(top, 900, 250, lines);

test('draws the rows in view and four past each edge', () => {
  expect(at(100)).toEqual({ first: 0, last: 8 });
  expect(at(-25_000)).toEqual({ first: 96, last: 108 });
});

test('draws the nearest row of a grid far below the window, so it still has a card to measure', () => {
  expect(at(5000)).toEqual({ first: 0, last: 1 });
});

test('draws the last row of a grid far above the window, and of one a new search has cut short', () => {
  expect(at(-1_000_000)).toEqual({ first: 999, last: 1000 });
  expect(at(-25_000, 3)).toEqual({ first: 2, last: 3 });
});

test('draws nothing of a grid with no rows', () => {
  expect(at(0, 0)).toEqual({ first: 0, last: 0 });
});

test('finds the card at the reader’s place again as the columns and the row height change', () => {
  const upright = { height: 250, columns: 2 };
  const onItsSide = { height: 300, columns: 3 };

  // Half way down the row of cards 257 and 258, the first of which is the second of its row in three columns.
  const anchor = { card: 256, share: 0.5 };

  expect(anchorAt(128.5 * 250, upright)).toEqual(anchor);
  expect(downTo(anchor, upright)).toBe(128.5 * 250);
  expect(downTo(anchor, onItsSide)).toBe(85.5 * 300);
  expect(downTo(anchor, { ...upright, height: 300 })).toBe(128.5 * 300);

  // And back, to a row of the same cards.
  const back = { card: 255, share: 0.5 };

  expect(anchorAt(85.5 * 300, onItsSide)).toEqual(back);
  expect(downTo(back, upright)).toBe(127.5 * 250);
});

test('has no place to keep above the grid, nor before a card has been measured', () => {
  expect(anchorAt(-1, { height: 250, columns: 2 })).toBeNull();
  expect(anchorAt(0, { height: 250, columns: 2 })).toEqual({ card: 0, share: 0 });
  expect(anchorAt(100, { height: 0, columns: 3 })).toBeNull();
});

test('a card keeps the focus only while Tab has a card to go to on both sides of it', () => {
  // Card 151 of 300 in three columns, as Page Down draws rows further and further on.
  expect([40, 49, 50, 51].map((first) => hasNeighbours(50, first, first + 12, 100))).toEqual([
    true,
    true,
    false,
    false,
  ]);

  // And of Page Up.
  expect([45, 39, 38].map((first) => hasNeighbours(50, first, first + 12, 100))).toEqual([true, false, false]);

  // The first and the last row are where the grid ends.
  expect([hasNeighbours(0, 0, 12, 100), hasNeighbours(99, 88, 100, 100)]).toEqual([true, true]);
  expect([hasNeighbours(0, 1, 12, 100), hasNeighbours(99, 88, 99, 100)]).toEqual([false, false]);
});

/**
 * Follows a grid of 3,000 cards in three columns, `top` from the top of the window, from the measurement a scroll
 * starts to the one that changes nothing, `heightAt` saying how tall each row is. Gives up after 100.
 */
function settled(top: number, heightAt: (row: number) => number, from: number) {
  let view = { ...linesInView(top, 900, from, 1000), height: from, columns: 3 };
  let least = 0;

  for (let turn = 0; turn < 100; turn++) {
    const rows = Array.from({ length: view.last - view.first }, (_, index) => heightAt(view.first + index));
    const next = nextLines(view, { height: Math.max(...rows), columns: 3 }, least, top, 900, 3000);

    if (next === view) {
      return view;
    }

    least = next.height;
    view = next;
  }

  return null;
}

test('settles where the cards differ in height, wherever the window is', () => {
  // Runs of short and tall rows longer than a grid draws at once. Far enough down, counting rows at either height draws
  // a run of the other, which a grid that took what it last measured would go on swapping between.
  const uneven = (row: number) => (Math.floor(row / 24) % 2 === 0 ? 202 : 222);
  const tops = Array.from({ length: 400 }, (_, index) => -500 * index);

  expect(tops.filter((top) => settled(top, uneven, 202) === null)).toEqual([]);
  expect(tops.filter((top) => settled(top, uneven, 222) === null)).toEqual([]);
});

test('counts rows shorter again once a scroll or a resize finds them so', () => {
  expect(settled(-25_000, () => 202, 222)).toEqual({ first: 119, last: 133, height: 202, columns: 3 });
});

test('keeps the height and the columns it had where the page cannot tell', () => {
  const was = { first: 0, last: 8, height: 250, columns: 2 };

  expect(nextLines(was, { height: 0, columns: 0 }, 0, 100, 900, 3000)).toBe(was);
});

test('waits for a card to measure', () => {
  const was = { first: 0, last: 8, height: 0, columns: 3 };

  expect(nextLines(was, { height: 0, columns: 2 }, 0, 100, 900, 3000)).toBe(was);
});

test('measures a row to the fraction of a pixel, by its tallest card', () => {
  const cards = [257.765625, 257.78125].map((height) => ({
    offsetHeight: Math.round(height),
    getBoundingClientRect: () => ({ height }),
  }));

  vi.stubGlobal('getComputedStyle', () => ({ rowGap: '14px', gridTemplateColumns: '290px 290px 290px' }));

  expect(shapeOf({ querySelectorAll: () => cards } as never)).toEqual({ height: 271.78125, columns: 3 });
});

test('Copy a search for these says what came of each press, in a region that was there before', async () => {
  const copied: string[] = [];

  vi.stubGlobal('window', { isSecureContext: true });
  vi.stubGlobal('document', { activeElement: null });
  vi.stubGlobal('navigator', { clipboard: { writeText: async (text: string) => void copied.push(text) } });

  /** Presses the button drawn for `matches` out of `rows`, waits for its line to be filled afresh and answers that. */
  const pressing = (rows: readonly Row[], matches: readonly Row[]) => {
    const one = () => h(StandInCopy, { rows, matches, judge: judging({ rows, data: DATA, now: NOW }) });
    const page = drawn(one());
    const region = [...page.getElementsByTagName('span')].find((line) => line.getAttribute('role') === 'status');
    const button = () => page.getElementsByTagName('button')[0];

    render(one(), page);
    expect(region?.textContent).toBe('');

    const said = async () => {
      const before = region?.firstChild;

      press(button() as Element);

      // The press works out a search first, which takes longer than the second allowed by default on a busy machine.
      await vi.waitFor(
        () => {
          render(one(), page);
          expect(region?.firstChild).not.toBe(before);
        },
        { timeout: 30_000 },
      );

      return region?.textContent;
    };

    return { said, button };
  };

  const pikachu = byForm('PikachuNormal');
  const found = pressing(ROWS, [pikachu]);
  const words = 'Copied. It finds these Pokémon while your storage matches this export.';

  expect([await found.said(), await found.said()]).toEqual([words, words]);
  expect(copied).toHaveLength(2);
  expect(found.button()).toBeDefined();

  // Another alike in all but its nickname, which the game can search for but the site does not try.
  const none = pressing([...ROWS, { ...pikachu, index: 20, nickname: 'Sparky' }], [pikachu]);

  expect(await none.said()).toBe('Could not find a search for exactly these Pokémon.');
  expect(copied).toHaveLength(2);
  expect(none.button()).toBeUndefined();
});

test('Copy a search for these copies one longer than the game allows, and says how long it is first', async () => {
  const copied: string[] = [];

  vi.stubGlobal('window', { isSecureContext: true });
  vi.stubGlobal('document', { activeElement: null });
  vi.stubGlobal('navigator', { clipboard: { writeText: async (text: string) => void copied.push(text) } });

  // Every other species from 1 to 299, alike in all else, so that each one between takes a clause to rule it out.
  const rows = Array.from({ length: 299 }, (_, index): Row => ({
    ...byForm('PikachuNormal'),
    index,
    number: index + 1,
    dex: index + 1,
  }));
  const matches = rows.filter(({ number }) => number % 2 === 1);
  const judge = judging({ rows, data: DATA, now: NOW });
  const one = () => h(StandInCopy, { rows, matches, judge });
  const page = drawn(one());
  const region = [...page.getElementsByTagName('span')].find((line) => line.getAttribute('role') === 'status');

  press(page.getElementsByTagName('button')[0] as Element);

  await vi.waitFor(
    () => {
      render(one(), page);
      expect(region?.textContent).not.toBe('');
    },
    { timeout: 30_000 },
  );

  const [query = ''] = copied;

  expect(query.length).toBeGreaterThan(1024);
  expect(region?.textContent).toBe(
    `This search is ${query.length.toLocaleString('en-AU')} characters long. The game's limit is 1,024, so it may not ` +
      'work there. Copied. It finds these Pokémon while your storage matches this export.',
  );
});

test.each([
  ['Group', () => h(Grouping, { view: { group: [], sort: [] }, onGroup() {} })],
  ['+', () => h(Sorting, { sort: [], orders: () => true, onSort() {} })],
])('the list %s opens has a layer behind it, which a press shuts it on', (name, controls) => {
  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('removeEventListener', () => {});

  const root = drawn(controls());
  const list = root.getElementsByTagName('fieldset')[0] as Element;
  const behind = () => list.previousSibling as Element;
  const opens = [...root.getElementsByTagName('button')].find(({ textContent }) => textContent === name) as Element;

  expect(list.hasAttribute('hidden')).toBe(true);
  expect(behind()).toBe(opens);

  press(opens);
  expect(list.hasAttribute('hidden')).toBe(false);
  expect(behind().getAttribute('class')).toBe('menu-behind');

  press(behind());
  expect(list.hasAttribute('hidden')).toBe(true);
  expect(behind()).toBe(opens);
});

test('a sort key is moved by the arrow keys on its grip and runs as it did, and none goes after Recent', () => {
  // No card is one here, so the grip's focus, which the page puts back after a move, is not here to test.
  vi.stubGlobal('HTMLElement', EventTarget);

  let sort = keys('number,-cp,shiny,recent');

  const Sorted = () => {
    const [now, setSort] = useState<readonly SortKey[]>(sort);

    sort = [...now];

    return h(Sorting, { sort: now, orders: () => true, onSort: setSort });
  };

  const page = drawn(h(Sorted, null));
  const grips = () => [...page.getElementsByTagName('button')].filter((one) => one.getAttribute('class') === 'grip');
  const said = () => [...page.getElementsByTagName('p')].at(-1)?.textContent;

  /** Presses `key` on the grip of the sort key called `label`, answering whether the browser is left to scroll. */
  function step(label: string, key: string) {
    let left = true;

    send(grips().find((one) => one.getAttribute('aria-label') === `Move ${label}`) as Element, {
      type: 'keydown',
      key,
      preventDefault() {
        left = false;
      },
    });

    return left;
  }

  // Recent stays last, so it has no grip.
  expect(grips().map((one) => one.getAttribute('aria-label'))).toEqual(['Move Pokédex', 'Move CP', 'Move Shiny']);

  expect(step('CP', 'ArrowLeft')).toBe(false);
  expect(sort).toEqual(keys('-cp,number,shiny,recent'));
  expect(said()).toBe('CP moved to 1 of 4.');

  step('CP', 'End');
  expect(sort).toEqual(keys('number,shiny,-cp,recent'));
  expect(said()).toBe('CP moved to 3 of 4.');

  // There is nowhere further to go, before Recent or before the first.
  step('CP', 'ArrowRight');
  step('Pokédex', 'ArrowUp');
  expect(sort).toEqual(keys('number,shiny,-cp,recent'));

  // Any other key is the browser's.
  expect(step('CP', 'Tab')).toBe(true);
});

test.each(['recent', '-recent', 'cp', 'cp,recent'])('a sort of %s has nothing to move, so it has no grip', (sort) => {
  const page = drawn(h(Sorting, { sort: keys(sort), orders: () => true, onSort() {} }));

  expect([...page.getElementsByTagName('button')].map((one) => one.getAttribute('class'))).not.toContain('grip');
});

test('a ✕ on a sort pressed again in the same place takes out the next, and turns none round after the last', () => {
  const pressed = windowHeld();

  function Sorted() {
    const [sort, setSort] = useState<readonly SortKey[]>([
      { by: 'cp', reversed: false },
      { by: 'name', reversed: false },
      { by: 'hp', reversed: false },
    ]);

    return h(Sorting, { sort, orders: () => true, onSort: setSort });
  }

  const page = drawn(h(Sorted, null));
  const crosses = crossesOf(() => page);
  const orders = () => crosses().map((cross) => cross.getAttribute('aria-label'));

  expect(orders()).toEqual(['Remove CP', 'Remove Name', 'Remove HP']);
  pressCross(crosses()[1] as Element, 100, 200);
  expect(orders()).toEqual(['Remove CP', 'Remove HP']);
  expect(pressed(104, 210)).toBe(false);
  expect(orders()).toEqual(['Remove CP']);

  // The page's own press of that ✕ was made nowhere, so one in the window's corner is not taken for a second of it.
  expect(pressed(10, 10)).toBe(true);

  // Nothing has moved up into its place.
  expect(pressed(100, 200)).toBe(false);
  expect(orders()).toEqual(['Remove CP']);
});

test('a search that neither the export nor the game can run says what to take out of it', () => {
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', { baseURI: 'https://example.invalid/' });
  vi.stubGlobal('history', { state: null });
  inventoryStore.rows = ROWS;
  onTestFinished(() => void (inventoryStore.rows = null));

  const said = (typed: string, local: boolean) =>
    drawn(
      h(Results, {
        query: '',
        tree: treeOf(typed),
        filters: new Map(),
        view: { group: [], sort: [] },
        onGroup() {},
        onSort() {},
        folded: false,
        onFold() {},
        local,
        canCopy: !local,
        onPast() {},
        rows: ROWS,
        data: DATA,
        judge: JUDGE,
      }),
    ).textContent;

  expect(said('evolve, caught(2026-12) & form(alola)', true)).toContain(
    'To run it in the game, take out caught(2026-12) and form(alola). Age can take the place of the catch date.',
  );
  expect(said('evolve, attack(14)', true)).toMatch(/take out attack\(14\)\.$/);
  expect(said('evolve', false)).toMatch(/Run this search in the game instead\.$/);
});

test('a step to the last Pokémon hands the focus to the arrow back, before the browser takes it off the other', () => {
  const detail = (place: number) =>
    h(Detail, { row: byForm('UnownR'), data: DATA, sprite: null, step() {}, place, of: 12 });
  const page = drawn(detail(11));
  const [back, on] = [...page.getElementsByTagName('button')];

  for (const arrow of [back, on]) {
    Object.assign(arrow as Element, {
      closest: () => ({ open: true }),
      matches: () => arrow?.hasAttribute('disabled'),
      focus: () => Object.assign(document, { activeElement: arrow }),
    });
  }

  // Each drawing has the page do what the one before it left to do.
  vi.stubGlobal('document', { body: page, activeElement: on });
  render(detail(12), page);
  expect(document.activeElement).toBe(on);
  render(detail(12), page);
  expect(document.activeElement).toBe(back);
});

/** What the detail dialog has a screen reader say once a step comes to this Pokémon, its card `place` of `of`. */
function saidAt(place: number, of: number) {
  const detail = drawn(h(Detail, { row: byForm('UnownR'), data: DATA, sprite: null, step() {}, place, of }));

  return [...detail.getElementsByTagName('*')]
    .filter((element) => element.hasAttribute('aria-live'))
    .map((element) => element.textContent);
}

test('a step to another Pokémon with the same name and CP says its place', () => {
  const [cp, name] = saidAt(3, 12);

  expect([cp, name]).toEqual([expect.stringMatching(/^CP \d+$/), 'Unown (R)']);
  expect(saidAt(3, 12)).toEqual([cp, name, '3 of 12']);
  expect(saidAt(4, 12)).toEqual([cp, name, '4 of 12']);
  expect(saidAt(1203, 2000)).toEqual([cp, name, '1,203 of 2,000']);

  // A new search left it out of the cards, so it is showing with no place among them.
  expect(saidAt(0, 12)).toEqual([cp, name, '']);
});

test('a step to a Pokémon with another picture takes the last picture off at once', () => {
  const detail = (sprite: string) =>
    h(Detail, { row: byForm('UnownR'), data: DATA, sprite: `${sprite}.png`, step() {}, place: 3, of: 12 });

  const page = drawn(detail('unown'));
  const picture = () => page.getElementsByTagName('img')[0];
  const unown = picture();

  // Drawing again looks for the focus and the dialog round the arrows, and there is neither here.
  vi.stubGlobal('document', {});
  Object.assign(page.getElementsByTagName('button')[0] as Element, { closest: () => null });

  // The next one can be another of the same, whose picture is there already.
  render(detail('unown'), page);
  expect(picture()).toBe(unown);

  render(detail('mew'), page);
  expect(picture()?.getAttribute('src')).toBe('mew.png');
  expect(picture()).not.toBe(unown);
});

test('a search changed with no export to show an opened Pokémon from takes over its history entry', () => {
  const opened = { mon: '1', opened: true };
  const history = { state: opened as unknown, replaceState: (state: unknown) => (history.state = state) };

  vi.stubGlobal('history', history);
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', { activeElement: null });
  vi.stubGlobal('addEventListener', () => {});

  const results = (query: string) =>
    h(Results, {
      query,
      tree: all(),
      filters: new Map(),
      view: { group: [], sort: [] },
      onGroup() {},
      onSort() {},
      folded: false,
      onFold() {},
      local: false,
      canCopy: true,
      onPast() {},
      rows: null,
      data: null,
      judge: null,
    });

  // As a reload draws it, and again with nothing changed.
  const page = drawn(results('q=A1_Tshiny'));

  render(results('q=A1_Tshiny'), page);
  expect(page.textContent).toContain('No export open yet.');
  expect(history.state).toEqual(opened);

  render(results('q=A1_Rcp.10.'), page);
  expect(history.state).toBeNull();
});

test('with no export open, or none that can be read, Search names the button that the phone panel has', () => {
  vi.stubGlobal('window', {});
  vi.stubGlobal('history', { state: null });
  onTestFinished(() => {
    Object.assign(inventoryStore, { unread: null, folder: null });
  });

  const said = (unread: 'corrupt' | null) => {
    inventoryStore.unread = unread;

    return drawn(
      h(Results, {
        query: '',
        tree: all(),
        filters: new Map(),
        view: { group: [], sort: [] },
        onGroup() {},
        onSort() {},
        folded: false,
        onFold() {},
        local: false,
        canCopy: true,
        onPast() {},
        rows: null,
        data: null,
        judge: null,
      }),
    ).textContent;
  };

  expect(said(null)).toMatch(/ [Oo]pen your PGSharp export with 📱 /);
  expect(said('corrupt')).toContain('Open a new one with 📱 ');

  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 10; K)', maxTouchPoints: 5 });
  vi.stubGlobal('showDirectoryPicker', () => {});
  expect(said(null)).toContain('Press Choose folder in 📱 ');
  expect(said('corrupt')).toContain('Press Choose folder in 📱 ');

  inventoryStore.folder = { name: 'PGSharp', asks: true };
  expect(said(null)).toContain('Press Refresh in 📱 ');
  expect(said('corrupt')).toContain('Press Refresh in 📱 ');
});

/**
 * Opens the detail of the first of three Pokémon, in a window 300 pixels high over one column of cards 250 pixels
 * apart. What it returns steps through them and closes the detail, answering with the name then open.
 */
function detailOpened() {
  const rows = ['Ace', 'Bea', 'Cid'].map((nickname, index): Row => ({
    ...byForm('PikachuNormal'),
    index,
    id: nickname,
    nickname,
  }));

  const view = { group: [], sort: keys('name') };
  const judge = judging({ rows, data: DATA, now: NOW });
  const entries: unknown[] = [null];
  const frames: (() => void)[] = [];

  /** How far down the window the first card is. */
  let top = 0;

  // What the page asks of an element that is laid out, and xmldom's has not got.
  const laidOut = {
    closest: () => null,
    getBoundingClientRect: () => ({ top, width: 290, height: 250 }),
    focus(this: Element) {
      Object.assign(document, { activeElement: this });
    },
    querySelectorAll(this: Element) {
      return [...this.getElementsByTagName('li')];
    },
    querySelector(this: Element, selector: string) {
      const place = /^li\[aria-posinset="(\d+)"\] button$/.exec(selector)?.[1];
      const card = [...this.getElementsByTagName('li')].find((one) => one.getAttribute('aria-posinset') === place);

      return (selector.startsWith('ul.mons') ? this.getElementsByTagName('ul')[0] : card?.firstChild) ?? null;
    },
  };

  Object.assign(XmlElement.prototype, laidOut);
  onTestFinished(() => Object.keys(laidOut).forEach((name) => Reflect.deleteProperty(XmlElement.prototype, name)));

  vi.stubGlobal('fetch', () => new Promise(() => {}));
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', { activeElement: null, querySelector: () => null });
  vi.stubGlobal('innerHeight', 300);
  vi.stubGlobal('getComputedStyle', () => ({ rowGap: '0', gridTemplateColumns: '290px' }));
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('requestAnimationFrame', (frame: () => void) => frames.push(frame));
  vi.stubGlobal('scrollBy', (by: { top: number }) => {
    top -= by.top;
  });
  vi.stubGlobal('history', {
    get state() {
      return entries.at(-1);
    },
    pushState: (state: unknown) => entries.push(state),
    replaceState: (state: unknown) => entries.splice(-1, 1, state),
    back: () => entries.pop(),
  });

  const results = () =>
    h(Results, {
      query: '',
      tree: all(),
      filters: new Map(),
      view,
      onGroup() {},
      onSort() {},
      folded: false,
      onFold() {},
      local: false,
      canCopy: true,
      onPast() {},
      rows,
      data: DATA,
      judge,
    });

  const page = drawn(results());
  const dialog = [...page.getElementsByTagName('dialog')].at(-1) as Element;
  const cards = () => [...page.getElementsByTagName('li')].map((card) => card.firstChild as Element);

  Object.assign(dialog, {
    showModal: () => Object.assign(dialog, { open: true }),
    close() {
      Object.assign(dialog, { open: false });
      send(dialog, { type: 'close' });
    },
  });

  /** Draws the page again, which has it do what the drawing before left to do, and then what that left to do. */
  const redraw = () => {
    render(results(), page);
    render(results(), page);

    return dialog.getElementsByTagName('h2')[0]?.textContent;
  };

  // As the shell does for a page it shows, since a step writes only over the entry of the address last read.
  readFragment();
  redraw();
  press(cards()[0] as Element);
  expect(redraw()).toBe('Ace');

  return {
    entries,

    /** Presses a button of the detail, by its words or its label. */
    choose(label: string) {
      const button = [...dialog.getElementsByTagName('button')].find((one) =>
        [one.textContent, one.getAttribute('aria-label')].includes(label),
      );

      press(button as Element);

      return redraw();
    },

    key(key: string) {
      send(dialog, { type: 'keydown', key, target: dialog });

      return redraw();
    },

    /** How far down the window the card at this place is, counting from 1. */
    topOf: (place: number) => top + 250 * (place - 1),

    /** The place of the card with the focus, once the page has had the few frames it may ask for. */
    focused() {
      for (let turn = 0; turn < 4; turn++) {
        frames.splice(0).forEach((frame) => frame());
      }

      return cards().indexOf(document.activeElement as Element) + 1;
    },
  };
}

test('the detail steps to the Pokémon beside by its buttons and the arrow keys, and not past either end', () => {
  const { choose, key } = detailOpened();

  expect(key('ArrowLeft')).toBe('Ace');
  expect(choose('Next Pokémon')).toBe('Bea');
  expect(key('ArrowRight')).toBe('Cid');
  expect(key('ArrowRight')).toBe('Cid');
  expect(choose('Previous Pokémon')).toBe('Bea');
  expect(key('ArrowLeft')).toBe('Ace');
});

test('a step in the detail takes over the history entry of the last Pokémon, which closing it goes back from', () => {
  const { entries, choose, key } = detailOpened();
  const holding = (mon: string) => [null, { mon, group: null, opened: true }];

  expect(entries).toEqual(holding('Ace'));
  choose('Next Pokémon');
  expect(entries).toEqual(holding('Bea'));
  key('ArrowRight');
  expect(entries).toEqual(holding('Cid'));
  choose('Close');
  expect(entries).toEqual([null]);
});

test('a step scrolls the card of its Pokémon into the window, and closing the detail puts the focus on that', () => {
  const { choose, topOf, focused } = detailOpened();

  choose('Next Pokémon');
  expect(topOf(2)).toBe(25);
  choose('Next Pokémon');
  expect(topOf(3)).toBe(25);
  choose('Previous Pokémon');
  expect(topOf(2)).toBe(25);

  expect(choose('Close')).toBeUndefined();
  expect(focused()).toBe(2);
});
