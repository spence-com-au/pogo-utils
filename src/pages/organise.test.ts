/**
 * The Organise page over the fixture export: what it asks the reader to do, in what order, what it copies for a group,
 * and what it does with a tick and a changed setting. What the plan holds is `default-strategy.test.ts`'s to test.
 */

import { h, options, render } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { inventoryStore } from '../inventory-store.js';
import { loadSettings } from '../organise/saved.js';
import { read as parse } from '../search/parse.js';
import { judging } from '../search/judge.js';
import { shownName } from '../search/results.js';
import type { Judge } from '../search/stand-in.js';
import { drawn, press, send } from '../testing/drawn.js';
import { JUDGE, NOW, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { installFakeStorage } from '../testing/storage.js';
import type { Row } from '../tools/inventory/snapshot.mts';
import Organise from './organise.js';

/** What the page has of the export, which is not here to load, and the judge over it. */
const has = vi.hoisted(() => ({ rows: null as readonly Row[] | null, judge: null as Judge | null }));

/** Whether a Pokémon is meta-relevant, as the page asks it. */
const meta = vi.hoisted(() => ({ isMeta: vi.fn<(row: Row) => boolean>(() => false) }));

const dom = vi.hoisted(() => ({
  copyWhenReady: vi.fn(async (text: Promise<string | null>) => (await text) !== null),
  copyText: vi.fn(async () => true),
}));

vi.mock('./search-hooks.js', async () => {
  const { DATA: data } = await import('../testing/game-master.mts');

  return { useExport: () => ({ rows: has.rows, data, judge: has.judge }) };
});

vi.mock('../dom.js', async (original) => ({ ...(await original<object>()), ...dom }));
vi.mock('../organise/meta.js', () => ({ metaOf: () => meta.isMeta }));
vi.mock('../pokedex/tables.js', () => ({ useTable: () => ({}) }));

// Drawing the page again runs its effects, which listen to a document and a window there are none of here.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useEffect() {} }));

beforeEach(() => {
  installFakeStorage();
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  vi.stubGlobal('document', { title: '', activeElement: null });
  vi.stubGlobal('navigator', { userAgent: 'Linux', maxTouchPoints: 0 });
  vi.clearAllMocks();
});

/** The page opened over `rows`, or with no export where they are null. */
function opened(rows: readonly Row[] | null = ROWS) {
  has.rows = rows;
  has.judge = JUDGE;
  Object.assign(inventoryStore, { rows, tagNames: ['Mine'] });

  const page = drawn(h(Organise, {}));

  onTestFinished(() => {
    render(null, page);
    Object.assign(inventoryStore, { rows: null, tagNames: [] });
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const all = (name: string, within: Element = page) => [...within.getElementsByTagName(name)];
  const classed = (name: string, within: Element = page) =>
    all('*', within).filter((one) => one.getAttribute('class')?.split(' ').includes(name));

  /** The card of the group with that title, in the section with that heading. */
  const card = (heading: string, title: string) => {
    const section = all('section').find((one) => all('h2', one)[0]?.textContent.startsWith(heading));

    return section && classed('panel', section).find((one) => classed('what', one)[0]?.textContent === title);
  };

  const tick = (panel: Element, checked: boolean) =>
    send(all('input', panel)[0] as Element, { type: 'change', currentTarget: { checked } });

  const box = (label: string) => all('input').find((one) => one.getAttribute('aria-label') === label) as Element;

  /** The page left open for `ms`, with the judge made afresh for its age and the plan worked out by it. */
  const later = (ms: number) => {
    const now = NOW + ms;

    vi.setSystemTime(now);
    has.judge = judging({ rows: rows ?? [], data: DATA, now });
    render(h(Organise, {}), page);
  };

  return { page, all, classed, card, tick, box, later, headings: () => all('h2').map((one) => one.textContent) };
}

test('with no export open the page says what one is for and asks for nothing', () => {
  const { page, headings } = opened(null);

  expect(page.textContent).toContain('No export open yet.');
  expect(page.textContent).toContain('to see what to tag, favourite and trade.');
  expect(headings()).toEqual([]);
});

test('the plan is listed in the order it is worked through, with what could be transferred last and folded', () => {
  const { page, all, headings, classed } = opened();
  const said = headings();
  const order = ['Settings', 'Create tags', 'Remove tags', 'Add tags', 'Favourites', 'Reserved', 'For you to decide'];

  expect(said.at(-1)).toMatch(/^Could be transferred \(\d+\)$/);

  const places = said.slice(0, -1).map((heading) => [...order, 'Too new to tag'].indexOf(heading));

  expect(places).not.toContain(-1);
  expect(places).toEqual(places.toSorted((one, two) => one - two));
  expect(said).toEqual(expect.arrayContaining(['Settings', 'Create tags', 'Add tags', 'Favourites']));
  expect(classed('summary')[0]?.textContent).toContain(`${ROWS.length} Pokémon`);

  const folds = all('button').filter((one) => one.getAttribute('aria-controls') === 'transferBody');

  expect(folds.map((fold) => fold.getAttribute('aria-expanded'))).toEqual(['false']);
  expect(page.textContent).toContain('it can hold the only one you have of a form, Lucky Pokémon');
});

test('a tick folds its group away, lasts to the next visit and goes with the export', () => {
  const { card, tick, classed } = opened();
  const hundo = card('Add tags', 'Hundo') as Element;
  const isDone = (panel: Element | undefined) => panel?.getAttribute('class') === 'panel done';

  expect(isDone(hundo)).toBe(false);
  tick(hundo, true);
  expect(isDone(hundo)).toBe(true);
  expect(classed('todo', hundo)[0]?.hasAttribute('hidden')).toBe(true);

  // The same export read again, whose Pokémon are other objects.
  expect(isDone(opened(ROWS.map((row) => ({ ...row }))).card('Add tags', 'Hundo'))).toBe(true);

  // One written since a Pokémon was starred, which leaves the group as it was.
  const starred = ROWS.map((row, at) => (at === 0 ? { ...row, favourite: !row.favourite } : row));

  expect(isDone(opened(starred).card('Add tags', 'Hundo'))).toBe(false);

  const back = opened();

  back.tick(back.card('Add tags', 'Hundo') as Element, false);
  expect(isDone(opened().card('Add tags', 'Hundo'))).toBe(false);
});

test('a cleared tag turns its rule off, and what is ticked under the others stays so', () => {
  const { card, tick, box } = opened();

  tick(card('Add tags', 'Shadow') as Element, true);
  send(box('Tag for Perfect IVs'), { type: 'change', currentTarget: { value: ' ' } });

  expect(loadSettings().tags.perfect).toBe('');
  expect(card('Add tags', 'Hundo')).toBeUndefined();
  expect(card('Add tags', 'Shadow')?.getAttribute('class')).toBe('panel done');

  send(box('Tag for Perfect IVs'), { type: 'change', currentTarget: { value: ' Perfect ' } });
  expect(loadSettings().tags.perfect).toBe('Perfect');
  expect(card('Add tags', 'Perfect')).toBeDefined();
});

test('a change of settings asks nothing again of a Pokémon already asked about', () => {
  const { box } = opened();
  const asked = meta.isMeta.mock.calls.length;

  expect(asked).toBeGreaterThan(0);
  send(box('Tag for Shadow'), { type: 'change', currentTarget: { value: 'Dark' } });
  expect(meta.isMeta).toHaveBeenCalledTimes(asked);
});

test('a number to keep is a whole one, or goes back to what it was', () => {
  const { all } = opened();
  const [high] = all('input').filter((one) => one.getAttribute('type') === 'number') as [Element];

  for (const [value, valueAsNumber] of [
    ['', NaN],
    ['-1', -1],
    ['1.5', 1.5],
  ] as const) {
    const currentTarget = { value, valueAsNumber };

    send(high, { type: 'change', currentTarget });
    expect(currentTarget.value).toBe('5');
  }

  send(high, { type: 'change', currentTarget: { value: '0', valueAsNumber: 0 } });
  expect(loadSettings().quantities.high).toBe(0);
});

test('Copy search copies a search that finds the group and says where to paste it', async () => {
  const { card, classed, all } = opened();
  const shadow = card('Add tags', 'Shadow') as Element;
  const [copy] = classed('copy', shadow) as [Element];

  press(copy);

  // Pressed again while it works, it starts nothing more.
  press(copy);

  // The search lands after the press, so what it says is drawn as it does.
  options.debounceRendering = (redraw) => redraw();

  const status = () => all('p', shadow).find((one) => one.getAttribute('role') === 'status')?.textContent;

  await vi.waitFor(() => expect(status()).toBe('Paste it into the search box in the game.'));
  expect(dom.copyWhenReady).toHaveBeenCalledTimes(1);
  expect(classed('copy', shadow).map((one) => one.textContent)).toEqual(['Copied']);

  // The fixture has fewer than the page lists before Show all, so the card names each one found.
  const { tree } = parse((await dom.copyWhenReady.mock.calls[0]?.[0]) ?? '');
  const found = ROWS.filter((row) => tree !== null && JUDGE(tree, row) === 'yes');

  expect(found.length).toBeGreaterThan(0);
  expect(found.map((row) => shownName(row)).toSorted()).toEqual(
    classed('mon-name', shadow)
      .map((one) => one.textContent)
      .toSorted(),
  );
});

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const [MAROWAK, VENUSAUR] = ['Marowak', 'Venusaur'].map((species) => ROWS.find((row) => row.species === species)) as [
  Row,
  Row,
];

/** `row` as another shiny one, at `index` in the export and caught `ms` ago. */
const shiny = (row: Row, index: number, ms: number, rest: Partial<Row> = {}): Row => ({
  ...row,
  ...rest,
  index,
  id: `${index}`,
  shiny: true,
  caught: NOW - ms,
});

test.each([
  {
    why: 'goes by the days since the catch and a day has gone by',
    title: 'Living Shiny',
    before: [901],
    after: [901],

    // Alike but for the day each was caught, so the older is the best and only its age tells it.
    mons: [shiny(MAROWAK, 901, 40 * DAY + 2 * HOUR), shiny(MAROWAK, 902, 39 * DAY + 2 * HOUR)],
  },
  {
    why: 'misses one that has become old enough to tag',
    title: 'Remote Trade',
    before: [902],
    after: [902, 903],

    // The first is the best and the others are to trade, of which the older is told by its gender.
    mons: [
      shiny(VENUSAUR, 901, 900 * DAY, { iv: { attack: 14, defense: 14, stamina: 15 }, gender: 'male' }),
      shiny(VENUSAUR, 902, 800 * DAY),
      shiny(VENUSAUR, 903, 29.5 * DAY, { gender: 'male' }),
    ],
  },
])('a search is kept while it finds its group, and goes once it $why', async ({ mons, title, before, after }) => {
  const rows = [...ROWS.filter((row) => row !== MAROWAK), ...mons];
  const { card, classed, all, later } = opened(rows);
  const group = () => card('Add tags', title) as Element;
  const status = () => all('p', group()).find((one) => one.getAttribute('role') === 'status')?.textContent;

  /** The places of what the search last copied finds by the judge the page has. */
  const finds = async () => {
    const { tree } = parse((await dom.copyWhenReady.mock.lastCall?.[0]) ?? '');

    return rows.filter((row) => tree !== null && has.judge?.(tree, row) === 'yes').map(({ index }) => index);
  };

  const search = async () => {
    expect(classed('copy', group()).map((one) => one.textContent)).toEqual(['Copy search']);
    press(classed('copy', group())[0] as Element);
    options.debounceRendering = (redraw) => redraw();
    await vi.waitFor(() => expect(status()).toMatch(/^Paste it into the search box in the game\./));
  };

  await search();
  expect(await finds()).toEqual(before);

  later(HOUR);
  expect(status()).toMatch(/^Paste it/);
  expect(await finds()).toEqual(before);

  later(DAY);
  expect(await finds()).not.toEqual(after);
  expect(status()).toBe('');

  await search();
  expect(await finds()).toEqual(after);
});

test('a few of a group’s Pokémon are listed until the reader asks for them all', () => {
  const { classed, all } = opened();
  const long = classed('panel').find((one) => classed('more', one).length > 0) as Element;
  const [more] = classed('more', long) as [Element];
  const count = Number(/\d+$/.exec(more.textContent)?.[0]);

  expect(all('li', classed('mons', long)[0])).toHaveLength(3);
  press(more);
  expect(all('li', classed('mons', long)[0])).toHaveLength(count);
  expect(count).toBeGreaterThan(3);
  press(more);
  expect(all('li', classed('mons', long)[0])).toHaveLength(3);
});
