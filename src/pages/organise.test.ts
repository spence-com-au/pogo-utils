/**
 * The Organise page over the fixture export: what it asks the reader to do, in what order, what it copies for a group
 * and says of it, and what it does with a tick and a changed setting. What the plan holds is
 * `default-strategy.test.ts`'s to test, and which searches find a group `searches.test.ts`'s.
 */

import { Element as XmlElement } from '@xmldom/xmldom';
import { h, options, render } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { inventoryStore } from '../inventory-store.js';
import { LOCALE } from '../locale.js';
import { loadSettings, storeSettings, storeSpecies } from '../organise/saved.js';
import { DEFAULTS } from '../organise/settings.js';
import { workingsOf } from '../organise/workings.js';
import { read as parse } from '../search/parse.js';
import { judging } from '../search/judge.js';
import { shownName } from '../search/results.js';
import type { Judge } from '../search/stand-in.js';
import { drawn, fill, press, send } from '../testing/drawn.js';
import { byForm, JUDGE, NOW, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { crossesOf, pressCross, windowHeld } from '../testing/presses.js';
import { installFakeStorage } from '../testing/storage.js';
import type { Row } from '../inventory/snapshot.mts';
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

/** What the page does as its settings are saved in another tab. */
const elsewhere = vi.hoisted(() => ({ saved: () => {} }));

// The page listens to other tabs in an effect, and no browser stands behind it here to listen with.
vi.mock('../saved-elsewhere.js', () => ({
  onSavedElsewhere(_keys: readonly string[], saved: () => void) {
    elsewhere.saved = saved;

    return () => {};
  },
}));

beforeEach(() => {
  installFakeStorage();
  vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.stubGlobal('document', { title: '', activeElement: null, querySelectorAll: () => [] });
  vi.stubGlobal('navigator', { userAgent: 'Linux', maxTouchPoints: 0 });

  // A search the browser refuses to copy is selected, which is `copy.test.ts`'s to test.
  vi.stubGlobal('HTMLTextAreaElement', vi.fn());
  vi.stubGlobal('getSelection', () => null);

  vi.clearAllMocks();
});

/** Presses a button that goes on working after the press, the page drawn and its effects run as it gets on. */
function pressOn(button: Element) {
  press(button);
  options.debounceRendering = (redraw) => redraw();
  options.requestAnimationFrame = (run) => run();
}

/** Presses a button that copies, and waits until it has done saying how that went. */
async function copied(button: Element) {
  pressOn(button);
  await vi.advanceTimersByTimeAsync(2000);
}

/**
 * `read` as another read of the export has it, which has nothing worked out of it from the test before, and with what
 * the page works out ahead of its plan done.
 */
function workedOut(read: readonly Row[]): readonly Row[] {
  const rows = [...read];

  Array.from(workingsOf(rows, DATA, JUDGE).steps({ settings: loadSettings(), tags: [], now: Date.now() }));

  return rows;
}

/** The page opened over `read`, or with no export where that is null. */
function opened(read: readonly Row[] | null = ROWS) {
  const rows = read && workedOut(read);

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

  /** The step of the group with that title, in the section with that heading. */
  const step = (heading: string, title: string) => {
    const section = all('section').find((one) => all('h2', one)[0]?.textContent.startsWith(heading));

    return section && classed('step', section).find((one) => classed('what', one)[0]?.textContent === title);
  };

  const status = (within: Element) =>
    all('p', within).find((one) => one.getAttribute('role') === 'status')?.textContent;
  const copies = (within: Element) => classed('copy', within).map((one) => one.textContent);

  /** The step of the group to put that tag on, once its searches have been asked for and have landed. */
  const searched = async (title: string) => {
    const group = step('Add tags', title) as Element;

    pressOn(classed('copy', group)[0] as Element);
    await vi.waitFor(() => expect(copies(group)).not.toContain(`Copy search: Add ${title}`));

    return group;
  };

  const tick = (one: Element, checked: boolean) =>
    send(all('input', one)[0] as Element, { type: 'change', currentTarget: { checked } });

  const box = (label: string) => all('input').find((one) => one.getAttribute('aria-label') === label) as Element;

  /** The boxes of how many to keep for trade: high, medium and low. */
  const numbers = () =>
    all('fieldset').flatMap((one) => all('input', one)) as [high: Element, medium: Element, low: Element];

  /** The page left open for `ms`, with the judge made afresh for its age and the plan worked out by it. */
  const later = (ms: number) => {
    const now = NOW + ms;

    vi.setSystemTime(now);
    has.judge = judging({ rows: rows ?? [], data: DATA, now });
    render(h(Organise, {}), page);
  };

  const headings = () => all('h2').map((one) => one.textContent);

  /** What is typed for a species to show, or one of its suggestions picked. */
  const pick = (value: string) => {
    const currentTarget = { value };

    send(all('input').find((one) => one.getAttribute('list') === 'ownSpecies') as Element, {
      type: 'change',
      currentTarget,
    });

    return currentTarget.value;
  };

  return { page, all, classed, step, status, copies, searched, tick, box, numbers, later, headings, pick };
}

/**
 * Puts `value` in a box as Firefox does for a suggestion picked from its list, with no `change` until the box is left,
 * and as it does for a corrected spelling. Gives back the box as the event has it.
 */
function replaced(box: Element, value: string, offered: readonly string[]) {
  const currentTarget = { value, list: { options: offered.map((option) => ({ value: option })) } };

  send(box, { type: 'input', inputType: 'insertReplacementText', currentTarget });

  return currentTarget;
}

test('with no export open the page says what one is for and asks for nothing', () => {
  const { page, headings } = opened(null);

  expect(page.textContent).toContain('No export open yet.');
  expect(page.textContent).toContain('to see what to tag, favourite and trade.');
  expect(headings()).toEqual([]);
});

test('the count says how many days ago it is from, where that is more than one', () => {
  onTestFinished(() => {
    inventoryStore.exportedOn = null;
  });

  // `NOW` is on 1 December.
  inventoryStore.exportedOn = new Date(2026, 10, 30);
  expect(opened().classed('summary')[0]?.textContent).toBe(`${ROWS.length} Pokémon`);

  inventoryStore.exportedOn = new Date(2026, 10, 29);
  expect(opened().classed('summary')[0]?.textContent).toBe(`${ROWS.length} Pokémon (as of 2 days ago)`);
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
  expect(page.textContent).toContain('they can include the only one you have of a form, Lucky Pokémon');
});

test('a tick folds its group away, lasts to the next visit and goes with the export', () => {
  const { step, tick, classed } = opened();
  const hundo = step('Add tags', 'Hundo') as Element;
  const isDone = (one: Element | undefined) => one?.getAttribute('class') === 'step done';

  expect(isDone(hundo)).toBe(false);
  tick(hundo, true);
  expect(isDone(hundo)).toBe(true);
  expect(classed('todo', hundo)[0]?.hasAttribute('hidden')).toBe(true);

  // The same export read again, whose Pokémon are other objects.
  expect(isDone(opened(ROWS.map((row) => ({ ...row }))).step('Add tags', 'Hundo'))).toBe(true);

  // One written since a Pokémon was starred, which leaves the group as it was.
  const starred = ROWS.map((row, at) => (at === 0 ? { ...row, favourite: !row.favourite } : row));

  expect(isDone(opened(starred).step('Add tags', 'Hundo'))).toBe(false);

  const back = opened();

  back.tick(back.step('Add tags', 'Hundo') as Element, false);
  expect(isDone(opened().step('Add tags', 'Hundo'))).toBe(false);
});

test('a tick stays as a Mega Evolution ends, which gives its Pokémon another CP', () => {
  const { step, tick, later } = opened();
  const isDone = () => step('Add tags', 'Hundo')?.getAttribute('class') === 'step done';

  tick(step('Add tags', 'Hundo') as Element, true);
  has.rows = workedOut(ROWS.map((row) => (row.dex === 3 ? { ...row, cp: 3139 } : row)));
  later(0);
  expect(isDone()).toBe(true);
});

test('a tick on the demo phone’s plan is kept apart from those on the reader’s own', () => {
  const madeUp = vi.spyOn(inventoryStore, 'madeUp', 'get').mockReturnValue(false);

  onTestFinished(() => madeUp.mockRestore());

  const { step, tick, later } = opened();
  const demo = ROWS.map((row, at) => (at === 0 ? { ...row, favourite: !row.favourite } : row));
  const isDone = (within = step) => within('Add tags', 'Hundo')?.getAttribute('class') === 'step done';

  /** The page left open as the demo phone is taken up or let go. */
  const turn = (toDemo: boolean) => {
    madeUp.mockReturnValue(toDemo);
    has.rows = workedOut(toDemo ? demo : ROWS);
    inventoryStore.rows = has.rows;
    later(0);
  };

  tick(step('Add tags', 'Hundo') as Element, true);
  turn(true);
  expect(isDone()).toBe(false);

  tick(step('Add tags', 'Hundo') as Element, true);
  expect(isDone()).toBe(true);
  expect(isDone(opened(demo).step)).toBe(true);

  tick(step('Add tags', 'Hundo') as Element, false);
  turn(false);
  expect(isDone()).toBe(true);
  expect(isDone(opened().step)).toBe(true);
});

test('the settings are folded at first, and list each tag under what it does', () => {
  const { all } = opened();
  const [fold] = all('button').filter((one) => one.getAttribute('aria-controls') === 'settingsBody') as [Element];
  const columns = (table: Element) => all('th', all('thead', table)[0]).map((one) => one.textContent);

  expect(fold.getAttribute('aria-expanded')).toBe('false');
  press(fold);
  expect(fold.getAttribute('aria-expanded')).toBe('true');

  expect(
    all('table').map((table) => [all('caption', table)[0]?.textContent, columns(table), all('tr', table).length - 1]),
  ).toEqual([
    ['Tags that keep a Pokémon', ['Pokémon', 'Tag', 'Favourite'], 7],
    ['Tags that only say what it is', ['Pokémon', 'Tag'], 4],
    ['Tag for trades', ['Pokémon', 'Tag'], 1],
  ]);
});

test('a cleared tag turns its rule off, and what is ticked under the others stays so', () => {
  const { step, tick, box } = opened();

  tick(step('Add tags', 'Shadow') as Element, true);
  send(box('Tag for Perfect IVs'), { type: 'change', currentTarget: { value: ' ' } });

  expect(loadSettings().tags.perfect).toBe('');
  expect(step('Add tags', 'Hundo')).toBeUndefined();
  expect(step('Add tags', 'Shadow')?.getAttribute('class')).toBe('step done');

  send(box('Tag for Perfect IVs'), { type: 'change', currentTarget: { value: ' Perfect ' } });
  expect(loadSettings().tags.perfect).toBe('Perfect');
  expect(step('Add tags', 'Perfect')).toBeDefined();
});

/** Opens the page with its effects run, which it works out the plan in, over an export it has not seen before. */
function unworked() {
  // A device so slow that each Pokémon takes longer than the page is to be held.
  let now = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 100));

  onTestFinished(() => {
    clock.mockRestore();
    Object.assign(inventoryStore, { rows: null });
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** An export read while the page is open, or before it is. */
  const read = (rows: readonly Row[], page?: Element) => {
    has.rows = [...rows];
    has.judge = JUDGE;
    Object.assign(inventoryStore, { rows: has.rows, tagNames: [] });

    if (page !== undefined) {
      run(page);
    }
  };

  /** Draws the page again and has it go on by itself from there. */
  const run = (page: Element) => {
    options.debounceRendering = (redraw) => redraw();
    options.requestAnimationFrame = (effects) => effects();
    render(h(Organise, {}), page);
  };

  const visit = () => {
    const page = drawn(h(Organise, {}));

    run(page);

    return page;
  };

  read(ROWS);

  return { read, visit };
}

const reading = 'Reading your Pokémon…';

test('the page is free while the plan is first worked out, and has it at once on the next visit', async () => {
  const { visit } = unworked();
  const left = visit();

  // Left before it was done, so nothing is drawn of it.
  expect(left.textContent).toContain(reading);
  render(null, left);

  const page = visit();

  expect(page.textContent).toContain(reading);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(page.textContent).not.toContain(reading);
  expect(page.textContent).toContain('Add tags');

  const steps = (within: Element) =>
    [...within.getElementsByTagName('li')]
      .map((one) => one.getAttribute('class'))
      .filter((one) => /^step/.test(`${one}`));
  const [first] = [...page.getElementsByTagName('li')].filter((one) => one.getAttribute('class') === 'step');

  expect(steps(page)).not.toContain('step done');
  send(first?.getElementsByTagName('input')[0] as Element, { type: 'change', currentTarget: { checked: true } });
  render(null, page);

  // The plan is the one kept, and what was ticked off since is ticked.
  const asked = meta.isMeta.mock.calls.length;
  const back = visit();

  expect(steps(back)[0]).toBe('step done');
  expect(steps(back).slice(1)).not.toContain('step done');
  expect(meta.isMeta).toHaveBeenCalledTimes(asked);
  render(null, back);
});

test('an export read while the page is open takes the last plan off it, and leaves the settings', async () => {
  const { read, visit } = unworked();
  const page = visit();
  const [main] = [...page.getElementsByTagName('main')] as [HTMLElement];
  const typed = () => [...page.getElementsByTagName('input')].find((one) => one.getAttribute('value') === 'Da');

  await vi.advanceTimersByTimeAsync(60_000);
  expect(page.textContent).toContain('Add tags');
  fill([...page.getElementsByTagName('input')][0] as Element, 'Da');
  expect(typed()).toBeDefined();

  Object.assign(main, { offsetHeight: 2000, style: {} });
  read(ROWS.slice(1), page);
  expect(page.textContent).toContain(reading);
  expect(page.textContent).not.toContain('Add tags');
  expect(typed()).toBeDefined();
  expect(main.style.minHeight).toBe('2000px');

  await vi.advanceTimersByTimeAsync(60_000);
  expect(page.textContent).toContain(`${ROWS.length - 1} Pokémon`);
  expect(main.style.minHeight).toBe('');
  render(null, page);
});

test('a change of settings asks nothing again of a Pokémon already asked about', () => {
  const { box } = opened();
  const asked = meta.isMeta.mock.calls.length;

  expect(asked).toBeGreaterThan(0);
  send(box('Tag for Shadow'), { type: 'change', currentTarget: { value: 'Dark' } });
  expect(meta.isMeta).toHaveBeenCalledTimes(asked);
});

test('a number to keep is a whole one, or goes back to what it was', () => {
  const { numbers } = opened();
  const [high] = numbers();

  for (const value of ['', ' ', '-1', '1.5', 'a']) {
    fill(high, value);
    expect(high.getAttribute('value')).toBe(value);
    send(high, { type: 'change', currentTarget: { value } });
    expect(high.getAttribute('value')).toBe('5');
  }

  send(high, { type: 'change', currentTarget: { value: '0' } });
  expect(loadSettings().quantities.high).toBe(0);
});

test('a number to keep is in a text box the mouse wheel leaves alone, and the arrow keys change it by one', () => {
  const { numbers, box } = opened();
  const [high] = numbers();
  const preventDefault = vi.fn<() => void>();

  const arrow = (within: Element, key: string) =>
    send(within, { type: 'keydown', key, preventDefault, currentTarget: { value: within.getAttribute('value') } });

  expect(numbers().map((one) => one.getAttribute('type'))).toEqual(['text', 'text', 'text']);

  fill(high, '1');
  arrow(high, 'ArrowUp');
  expect(high.getAttribute('value')).toBe('2');
  expect(loadSettings().quantities.high).toBe(2);

  for (const left of [1, 0, 0]) {
    arrow(high, 'ArrowDown');
    expect(loadSettings().quantities.high).toBe(left);
  }

  // Left to the browser: a key that is no arrow, and an arrow in a tag's box, which goes through the tags offered.
  preventDefault.mockClear();
  arrow(high, '7');
  arrow(box('Tag for Perfect IVs'), 'ArrowDown');
  expect(preventDefault).not.toHaveBeenCalled();
});

test('what is being typed in a box of the settings stays as the Pokémon load, and is saved as the box is left', () => {
  const { box, numbers, later } = opened();
  const perfect = box('Tag for Perfect IVs');
  const [high] = numbers();

  fill(perfect, 'My');
  later(0);
  expect(perfect.getAttribute('value')).toBe('My');
  fill(perfect, 'My perfect ones ');
  send(perfect, { type: 'change', currentTarget: { value: 'My perfect ones ' } });
  expect(perfect.getAttribute('value')).toBe('My perfect ones');
  expect(loadSettings().tags.perfect).toBe('My perfect ones');

  fill(high, '1');
  later(0);
  expect(high.getAttribute('value')).toBe('1');

  // Typed back to what it was, which the browser takes for no change.
  fill(high, '5');
  send(high, { type: 'blur' });
  storeSettings({ ...DEFAULTS, quantities: { ...DEFAULTS.quantities, high: 7 } });
  elsewhere.saved();
  later(0);
  expect(high.getAttribute('value')).toBe('7');
});

test('a tag picked from the list is saved at once in Firefox, which a corrected spelling is not', () => {
  const { box } = opened();
  const perfect = box('Tag for Perfect IVs');

  replaced(perfect, 'Perfect', ['Mine']);
  expect(perfect.getAttribute('value')).toBe('Perfect');
  expect(loadSettings().tags.perfect).toBe(DEFAULTS.tags.perfect);

  replaced(perfect, 'Mine', ['Mine']);
  expect(perfect.getAttribute('value')).toBe('Mine');
  expect(loadSettings().tags.perfect).toBe('Mine');
});

test('Copy search copies a search that finds the group and says where to paste it', async () => {
  const { step, classed, status, copies } = opened();
  const shadow = step('Add tags', 'Shadow') as Element;
  const [copy] = classed('copy', shadow) as [Element];

  press(copy);

  // Pressed again while it works, it starts nothing more.
  pressOn(copy);

  await vi.waitFor(() => expect(status(shadow)).toBe('Paste it into the search box in the game.'));
  expect(dom.copyWhenReady).toHaveBeenCalledTimes(1);
  expect(copies(shadow)).toEqual(['Copied']);
  expect(classed('worked', shadow)).toEqual(classed('copy', shadow));

  // The fixture has fewer than the page lists before Show all, so the step names each one found.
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

const [MAROWAK, VENUSAUR, CHARMANDER, FLABEBE, SYLVEON] = [
  'Marowak',
  'Venusaur',
  'Charmander',
  'Flabébé',
  'Sylveon',
].map((species) => ROWS.find((row) => row.species === species)) as [Row, Row, Row, Row, Row];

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
  const { step, classed, status, copies, later } = opened(rows);
  const group = () => step('Add tags', title) as Element;

  /** The places of what the search last copied finds by the judge the page has. */
  const finds = async () => {
    const { tree } = parse((await dom.copyWhenReady.mock.lastCall?.[0]) ?? '');

    return rows.filter((row) => tree !== null && has.judge?.(tree, row) === 'yes').map(({ index }) => index);
  };

  const search = async () => {
    expect(copies(group())).toEqual([`Copy search: Add ${title}`]);
    pressOn(classed('copy', group())[0] as Element);
    await vi.waitFor(() => expect(status(group())).toMatch(/^Paste it into the search box in the game\./));
  };

  await search();
  expect(await finds()).toEqual(before);

  later(HOUR);
  expect(status(group())).toMatch(/^Paste it/);
  expect(await finds()).toEqual(before);

  later(DAY);
  expect(await finds()).not.toEqual(after);
  expect(status(group())).toBe('');

  await search();
  expect(await finds()).toEqual(after);
});

test('a group of more than a few folds to their pictures, and lists them all once the reader asks', () => {
  const { classed, all } = opened();
  const long = classed('step').find((one) => classed('more', one).length > 0) as Element;
  const [more] = classed('more', long) as [Element];
  const count = Number(/\d+/.exec(classed('count', long)[0]?.textContent ?? '')?.[0]);
  const listed = () => classed('mon-name', long);

  expect(count).toBeGreaterThan(3);
  expect(more.textContent).toMatch(new RegExp(`^Show all ${count}:`));
  expect(all('span', classed('pictures', more)[0]).length + all('img', more).length).toBe(Math.min(count, 9));
  expect(listed()).toEqual([]);

  press(more);
  expect(listed()).toHaveLength(count);
  expect(more.textContent).toMatch(/^Show fewer:/);

  press(more);
  expect(listed()).toEqual([]);
});

/** A browser's layout of a list `top` pixels down the window, its Pokémon 60 pixels apart in three columns. */
function laidOut(top: number) {
  const browser = new EventTarget();
  const list = { top, width: 752 };
  let resized = () => {};

  const layout = {
    getBoundingClientRect: () => ({ ...list, height: 50 }),
    querySelector: () => null,
    querySelectorAll(this: Element) {
      return [...this.getElementsByTagName('li')];
    },
  };

  Object.assign(XmlElement.prototype, layout);
  onTestFinished(() => Object.keys(layout).forEach((name) => Reflect.deleteProperty(XmlElement.prototype, name)));

  Object.assign(document, { body: {}, querySelector: () => null });
  vi.stubGlobal('innerHeight', 900);
  vi.stubGlobal('getComputedStyle', () => ({ rowGap: '10px', gridTemplateColumns: '240px 240px 240px' }));
  vi.stubGlobal('addEventListener', browser.addEventListener.bind(browser));
  vi.stubGlobal('removeEventListener', browser.removeEventListener.bind(browser));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => run());
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback;
      }

      observe() {}
      disconnect() {}
    },
  );

  /** What the page does once something above the list has folded or opened, which leaves it `to` pixels down. */
  const move = (to: number, width = list.width) => {
    Object.assign(list, { top: to, width });
    options.debounceRendering = (redraw) => redraw();
    resized();
  };

  return { browser, move };
}

/** The first list on the page opened, which is of all of `count` Pokémon with a perfect IV. */
function listOf(count: number) {
  const { classed, all } = opened(Array.from({ length: count }, (_, index) => shiny(MAROWAK, index, 40 * DAY)));
  const long = classed('step').find((one) => classed('more', one).length > 0) as Element;

  press(classed('more', long)[0] as Element);

  /** The place each Pokémon drawn says it has in the list, or 0 where it says none. */
  return () => all('li', classed('mons', long)[0]).map((mon) => Number(mon.getAttribute('aria-posinset')));
}

test('a list of hundreds draws only those near the window, and all of them on paper', () => {
  const { browser } = laidOut(0);
  const mons = listOf(1000);
  const near = mons();

  expect(near.length).toBeGreaterThan(45);
  expect(near.length).toBeLessThan(200);
  expect(near).toEqual(near.map((_, at) => at + 1));

  browser.dispatchEvent(new Event('beforeprint'));
  expect(mons()).toHaveLength(1000);
});

test('a Pokémon in a list of hundreds has its lines in its title, as they can be cut short there', () => {
  laidOut(0);

  const { classed } = opened(Array.from({ length: 201 }, (_, index) => shiny(MAROWAK, index, 40 * DAY)));
  const first = () => classed('about')[0] as Element;

  expect(first().getAttribute('title')).toBeNull();

  press(classed('more')[0] as Element);

  const lines = [...first().childNodes].map((line) => line.textContent);

  expect(lines).toHaveLength(3);
  expect(first().getAttribute('title')).toBe(lines.join('\n'));
});

test('a list of no more than two hundred is drawn whole', () => {
  laidOut(100_000);
  expect(listOf(200)()).toHaveLength(200);
  expect(listOf(201)().length).toBeLessThan(200);
});

test('a long list draws those near the window once something folds above it, and keeps them while it is folded', () => {
  const { move } = laidOut(100_000);
  const mons = listOf(1000);

  expect(mons()).toEqual([1, 2, 3]);

  move(-6000);

  const near = mons();

  expect(near).toContain(301);
  expect(near).not.toContain(1);

  move(0, 0);
  expect(mons()).toEqual(near);
});

test('each button that copies a search or lists a group is named for the group, with no two alike', () => {
  const { classed, copies, page } = opened(ROWS.map((row) => (row.shadow ? row : { ...row, tags: ['Shadow'] })));
  const lists = classed('more').map((one) => one.textContent);

  expect(copies(page)).toEqual(expect.arrayContaining(['Copy search: Remove Shadow', 'Copy search: Add Shadow']));
  expect(lists).not.toEqual([]);
  expect([...new Set([...copies(page), ...lists])]).toHaveLength(copies(page).length + lists.length);
});

test('how many changes are done is counted, for the species picked alone where there are any', () => {
  const { all, classed, step, tick, pick } = opened(TWO_SPECIES);
  const tally = () => classed('tally')[0]?.textContent;
  const bar = () => all('progress', classed('overview')[0]).map((one) => one.getAttribute('value'));

  // To create the tags, to put on each of three and to make favourites.
  expect(tally()).toBe('0 of 5 done');
  tick(step('Add tags', 'Shadow') as Element, true);
  expect(tally()).toBe('1 of 5 done');
  expect(bar()).toEqual(['1']);

  // No Charmander is a Shadow, so that one is not among what is left.
  pick('Charmander');
  expect(tally()).toBe('0 of 4 done');
  expect(classed('overview')[0]?.textContent).not.toContain('All done.');
  classed('step')
    .filter((one) => classed('what', one)[0]?.textContent !== 'Checked and transferred')
    .forEach((one) => tick(one, true));
  expect(tally()).toBe('4 of 4 done');
  expect(classed('overview')[0]?.textContent).toContain('All done.');
});

test('a group of several searches has a button for each, marked once copied, and lists what none finds', async () => {
  // Two alike of each of the last two, which no search tells apart, and the first of each is the best of its form.
  const { classed, status, copies, searched } = opened([
    shiny(CHARMANDER, 901, 100 * DAY),
    shiny(FLABEBE, 902, 100 * DAY),
    shiny(SYLVEON, 903, 100 * DAY),
    shiny(VENUSAUR, 904, 100 * DAY),
    shiny(VENUSAUR, 905, 100 * DAY),
    shiny(MAROWAK, 906, 100 * DAY),
    shiny(MAROWAK, 907, 100 * DAY),
  ]);

  const living = await searched('Living Shiny');

  expect(status(living)).toBe('This takes 2 searches. Copy one, use it in the game, then the next.');
  expect(copies(living)).toEqual(['Copy Charmander (1): Add Living Shiny', 'Copy Kalos (2): Add Living Shiny']);
  expect(living.textContent).toContain('No search finds these alone, so look by hand.');
  expect(classed('mon-name', classed('searches', living)[0]).map((one) => one.textContent)).toEqual([
    'Venusaur',
    'Alolan Marowak',
  ]);

  const [charmander, kalos] = classed('copy', living) as [Element, Element];

  dom.copyText.mockResolvedValueOnce(false);
  await copied(charmander);
  expect(copies(living), 'refused by the browser').toEqual([
    'Copy Charmander (1): Add Living Shiny',
    'Copy Kalos (2): Add Living Shiny',
  ]);
  await copied(kalos);
  expect(copies(living)).toEqual(['Copy Charmander (1): Add Living Shiny', 'Copy Kalos (2): Add Living Shiny, copied']);
  expect(classed('used', living)).toEqual([kalos]);
  expect(classed('worked', living)).toEqual([]);
});

test('a group that one search finds has the one button, with no tick, and nothing to find by hand', async () => {
  const { classed, copies, searched } = opened();
  const shadow = await searched('Shadow');

  await copied(classed('copy', shadow)[0] as Element);
  expect(copies(shadow)).toEqual(['Copy search: Add Shadow']);
  expect(shadow.textContent).not.toContain('by hand');
});

test('a search that goes by when each was caught says to use it now, and another says nothing of it', async () => {
  // The older is the best, and the two are alike but for their age.
  const { status, searched } = opened([
    ...ROWS.filter((row) => row !== MAROWAK),
    shiny(MAROWAK, 901, 40 * DAY),
    shiny(MAROWAK, 902, 39 * DAY),
  ]);

  expect(status(await searched('Living Shiny'))).toBe(
    'Paste it into the search box in the game. It goes by how long ago each was caught, so use it now and copy it ' +
      'again later.',
  );
  expect(status(await searched('Hundo'))).toBe('Paste it into the search box in the game.');
});

test('a search the browser refuses to copy is in a box to copy by hand, until it is copied', async () => {
  const { all, classed, searched } = opened();

  dom.copyWhenReady.mockImplementationOnce(async (text) => (await text) === null);

  const shadow = await searched('Shadow');
  const query = await dom.copyWhenReady.mock.lastCall?.[0];

  expect(query).toBeTypeOf('string');
  expect(all('textarea', shadow).map((one) => one.getAttribute('value'))).toEqual([query]);
  expect(shadow.textContent).toContain('Press Ctrl+C.');

  await copied(classed('copy', shadow)[0] as Element);
  expect(dom.copyText).toHaveBeenLastCalledWith(query);
  expect(all('textarea', shadow)).toEqual([]);
});

test('each Pokémon too new to tag is listed with the day it can be, the soonest first', () => {
  const day = (date: number) => new Date(2026, 11, date).toLocaleDateString(LOCALE, { month: 'short', day: 'numeric' });

  // The first is the best, so the others are to trade.
  const old = [shiny(VENUSAUR, 901, 900 * DAY), shiny(VENUSAUR, 902, 800 * DAY)];
  const late = [shiny(VENUSAUR, 903, 10 * DAY, { cp: 903 }), shiny(VENUSAUR, 904, 20 * DAY, { cp: 904 })];
  const { all } = opened([...old, ...late]);
  const waiting = all('section').filter((one) => all('h2', one)[0]?.textContent === 'Too new to tag');

  expect(waiting.flatMap((one) => all('li', one)).map((one) => one.textContent)).toEqual([
    expect.stringMatching(`CP 904 .*From ${day(11)} `),
    expect.stringMatching(`CP 903 .*From ${day(21)} `),
  ]);
  expect(opened(old).headings()).not.toContain('Too new to tag');
});

test('the Pokémon too new to tag are listed to the first few, with the rest a press away', () => {
  const old = [shiny(VENUSAUR, 901, 900 * DAY), shiny(VENUSAUR, 902, 800 * DAY)];
  const late = [903, 904, 905, 906].map((cp, at) => shiny(VENUSAUR, cp, (20 - at) * DAY, { cp }));

  // Enough to trade that none of them is one too many.
  storeSettings({ ...DEFAULTS, quantities: { high: 9, medium: 9, low: 9 } });

  const { all, classed } = opened([...old, ...late]);
  const waiting = all('section').find((one) => all('h2', one)[0]?.textContent === 'Too new to tag') as Element;
  const [more] = classed('more', waiting) as [Element];

  expect(more.textContent).toBe('Show all 4: Too new to tag');
  expect(classed('mon-name', waiting)).toHaveLength(3);
  press(more);
  expect(classed('mon-name', waiting)).toHaveLength(4);
});

test('the Pokémon the site does not know are counted as not checked, where there are any', () => {
  const unknown = byForm('MysterymonNormal');

  expect(opened([MAROWAK, unknown]).page.textContent).toContain('Not checked: 1 Pokémon the site doesn’t know yet.');
  expect(opened([MAROWAK]).page.textContent).not.toContain('Not checked');
});

test('the rare Pokémon left out of what could be transferred are counted, where there are any', () => {
  const shadow = { shadow: true };
  const old = [shiny(VENUSAUR, 901, 900 * DAY, shadow), shiny(VENUSAUR, 902, 800 * DAY, shadow)];
  const { page, pick, headings } = opened([...old, MAROWAK]);

  expect(page.textContent).toContain('Not listed for transfer: 1 rare Pokémon that can’t go in a Remote Trade.');
  expect(headings().at(-1)).not.toMatch(/^Could be transferred/);

  pick('Marowak');
  expect(page.textContent).not.toContain('Not listed for transfer');

  storeSpecies([]);
  storeSettings({ ...DEFAULTS, tags: { ...DEFAULTS.tags, trade: '' } });
  expect(opened(old).page.textContent).toContain('Not listed for transfer: 1 Pokémon kept as rare or worth trading.');
});

/** Two shiny Charmander, of which the first is the best, and a shiny Shadow Venusaur. */
const TWO_SPECIES = [
  shiny(CHARMANDER, 901, 100 * DAY, { max: null, shadow: false }),
  shiny(CHARMANDER, 902, 90 * DAY, { max: null, shadow: false, iv: { attack: 1, defense: 2, stamina: 3 } }),
  shiny(VENUSAUR, 903, 100 * DAY, { max: null, shadow: true }),
];

test('the page lists the changes for the species picked alone, and for all again once they are taken out', () => {
  const { all, step, classed, headings, pick } = opened(TWO_SPECIES);
  const summary = () => classed('summary')[0]?.textContent;
  const named = (title: string) =>
    classed('mon-name', step('Add tags', title) as Element).map((one) => one.textContent);
  const chosen = () => classed('drop').map((one) => one.getAttribute('aria-label'));
  const created = () => all('li', classed('tags')[0]).map((one) => one.textContent);

  expect(named('Living Shiny')).toEqual(['Venusaur', 'Charmander']);
  expect(created()).toEqual(['Living Shiny', 'Shadow']);
  expect(chosen()).toEqual([]);

  const before = headings();

  // Typed without the capital, which the box takes and is then empty for another.
  expect(pick('charmander')).toBe('');
  expect(chosen()).toEqual(['Remove Charmander']);
  expect(named('Living Shiny')).toEqual(['Charmander']);
  expect(step('Add tags', 'Shadow')).toBeUndefined();
  expect(created()).toEqual(['Living Shiny']);
  expect(step('Create tags', '1 new tag')).toBeDefined();
  expect(summary()).toMatch(/^2 of 3 Pokémon/);

  pick('Venusaur');
  expect(named('Living Shiny')).toEqual(['Venusaur', 'Charmander']);

  press(classed('drop')[0] as Element, 0);
  expect(chosen()).toEqual(['Remove Venusaur']);
  expect(named('Living Shiny')).toEqual(['Venusaur']);

  // Kept for the next visit.
  const next = opened(TWO_SPECIES);

  expect(next.classed('summary')[0]?.textContent).toMatch(/^1 of 3 Pokémon/);
  press(next.classed('drop')[0] as Element, 0);
  expect(next.classed('summary')[0]?.textContent).toMatch(/^3 Pokémon/);
  expect(next.headings()).toEqual(before);
});

test('a species picked from the list is taken at once in Firefox, which one typed or corrected is not', () => {
  const { all, classed, status } = opened(TWO_SPECIES);
  const box = all('input').find((one) => one.getAttribute('list') === 'ownSpecies') as Element;
  const offered = ['Charmander', 'Venusaur'];
  const chosen = () => classed('drop').map((one) => one.getAttribute('aria-label'));

  const eventOver = () => {
    options.debounceRendering = (redraw) => redraw();
    vi.advanceTimersByTime(0);
  };

  // The reader may be on the way to a longer name, as Mew is to Mewtwo.
  send(box, { type: 'input', inputType: 'insertText', currentTarget: { value: 'Venusaur' } });
  replaced(box, 'Char', offered);
  eventOver();
  expect(chosen()).toEqual([]);
  expect(status(classed('species')[0] as Element)).toBe('');

  const picked = replaced(box, 'Charmander', offered);

  // Emptied any sooner, the box would take no name typed in it later.
  expect(picked.value).toBe('Charmander');
  eventOver();
  expect(picked.value).toBe('');
  expect(chosen()).toEqual(['Remove Charmander']);
});

test('a ✕ on a species pressed again in the same place takes out the next one, and does nothing after the last', () => {
  const pressed = windowHeld();
  const { page, pick } = opened([...TWO_SPECIES, shiny(MAROWAK, 904, 100 * DAY)]);
  const crosses = crossesOf(() => page);
  const chosen = () => crosses().map((cross) => cross.getAttribute('aria-label'));

  ['Charmander', 'Venusaur', 'Marowak'].forEach(pick);
  expect(chosen()).toEqual(['Remove Charmander', 'Remove Venusaur', 'Remove Marowak']);
  pressCross(crosses()[1] as Element, 100, 200);
  expect(chosen()).toEqual(['Remove Charmander', 'Remove Marowak']);
  expect(pressed(104, 210)).toBe(false);
  expect(chosen()).toEqual(['Remove Charmander']);

  // Nothing has moved up into its place.
  expect(pressed(100, 200)).toBe(false);
  expect(chosen()).toEqual(['Remove Charmander']);
});

test('a name typed without the sign that tells two species apart picks both, and with it the one it is of', () => {
  const [female, male] = [
    { species: 'Nidoran♀', number: 29 },
    { species: 'Nidoran♂', number: 32 },
  ];
  const both = opened([shiny(MAROWAK, 901, DAY, female), shiny(MAROWAK, 902, DAY, male)]);
  const chosen = () => both.classed('drop').map((button) => button.getAttribute('aria-label'));

  expect(both.pick('nidoran♂')).toBe('');
  expect(chosen()).toEqual(['Remove Nidoran♂']);
  expect(both.pick('nidoran')).toBe('');
  expect(chosen()).toEqual(['Remove Nidoran♂', 'Remove Nidoran♀']);

  storeSpecies([]);

  // The other one is not what was asked for.
  const one = opened([shiny(MAROWAK, 901, DAY, female)]);

  expect(one.pick('nidoran♂')).toBe('nidoran♂');
  expect(one.status(one.classed('species')[0] as Element)).toBe('You have no species called nidoran♂.');
});

test('a name that is no species the reader has is left in the box, with a word about it', () => {
  const { classed, status, pick } = opened(TWO_SPECIES);
  const panel = classed('species')[0] as Element;

  expect(pick('char')).toBe('char');
  expect(status(panel)).toBe('You have no species called char.');
  expect(classed('drop')).toEqual([]);

  pick('Charmander');
  expect(status(panel)).toBe('');
});

test('a search for the species picked finds them alone, whatever is done for the others', async () => {
  const perfect = { max: null, shadow: false, iv: { attack: 15, defense: 15, stamina: 15 } };

  // `#hundo` would find the two to tag and no other, until the Marowak the page is not showing has that tag as well.
  const rows = [
    shiny(CHARMANDER, 901, 100 * DAY, { ...perfect, tags: ['Hundo'] }),
    shiny(CHARMANDER, 902, 100 * DAY, { max: null, shadow: false }),
    shiny(MAROWAK, 903, 100 * DAY, perfect),
    shiny(SYLVEON, 904, 100 * DAY, { ...perfect, tags: ['Hundo'] }),
  ];

  const { pick, searched } = opened(rows);

  pick('Charmander');
  pick('Sylveon');
  await searched('Living Shiny');

  const { tree } = parse((await dom.copyWhenReady.mock.lastCall?.[0]) ?? '');

  const finds = (some: readonly Row[]) => {
    const judge = judging({ rows: some, data: DATA, now: NOW });

    return some.filter((row) => tree !== null && judge(tree, row) === 'yes').map(({ index }) => index);
  };

  expect(finds(rows)).toEqual([901, 904]);
  expect(finds(rows.map((row) => (row.index === 903 ? { ...row, tags: ['Hundo'] } : row)))).toEqual([901, 904]);
});

test('what is ticked off for some species stays so for others, and a box is part ticked where some of it is', () => {
  const { step, classed, pick, tick } = opened(TWO_SPECIES);
  const living = () => step('Add tags', 'Living Shiny') as Element;
  const isDone = () => living().getAttribute('class') === 'step done';
  const isPart = () => living().getElementsByTagName('input')[0]?.getAttribute('indeterminate') === 'true';
  const remove = () => press(classed('drop')[0] as Element, 0);

  pick('Charmander');
  tick(living(), true);
  expect([isDone(), isPart()]).toEqual([true, false]);

  remove();
  expect([isDone(), isPart()]).toEqual([false, true]);

  pick('Venusaur');
  expect([isDone(), isPart()]).toEqual([false, false]);
  tick(living(), true);

  remove();
  expect([isDone(), isPart()]).toEqual([true, false]);

  pick('Charmander');
  expect(isDone()).toBe(true);
});
