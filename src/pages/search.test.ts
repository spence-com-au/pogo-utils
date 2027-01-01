/**
 * What the Search page says under its box of a search opened from a link, read off the page as it is drawn, what a
 * second press on a pill's ✕ does, what the box holds once a search is saved as a filter it names or has a filter's
 * search from its link put in, what of the view a filter is saved with, what Clear takes and whose folds of its panels
 * it goes by.
 */

import { h, render } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { readFragment, toHash } from '../router.js';
import { COLLAPSED_KEY, loadCollapsed, loadOwnFilters, storeCollapsed, storeOwnFilters } from '../search/filters.js';
import { emptyState, toFragment } from '../search/link.js';
import { drawn, fill, press, send } from '../testing/drawn.js';
import { crossesOf, pressCross, windowHeld } from '../testing/presses.js';
import { treeOf } from '../testing/search.js';
import { installFakeStorage } from '../testing/storage.js';
import { layoutOf } from '../testing/with-built-ins.js';
import SearchPage from './search.js';

// The panels below the box want more of a browser than the tree the page is drawn into, so each is only its fold here.
vi.mock('./search-filters.js', async (original) => ({
  ...(await original<object>()),
  FiltersPanel: panel('Filters'),
}));

vi.mock('./search-results.js', () => ({ Results: panel('Results') }));

// A declaration, since the mocks go ahead of the rest of the file.
function panel(name: string) {
  return ({ folded, onFold }: { folded: boolean; onFold: () => void }) =>
    h('button', { class: 'panel', onClick: onFold }, `${name} ${folded ? 'folded' : 'open'}`);
}

beforeEach(() => {
  installFakeStorage();
});

/** What the notes under the box say of `search`, each name they set as code in brackets. */
function notes(search: string) {
  const page = drawn(h(SearchPage, { query: toFragment({ ...emptyState(), tree: treeOf(search) }) }));

  const [box] = page.getElementsByTagName('section');

  return [...(box?.getElementsByTagName('p') ?? [])]
    .filter((line) => ['help', 'broken'].includes(line.getAttribute('class') ?? '') && !line.hasAttribute('hidden'))
    .map((line) =>
      [...line.childNodes]
        .map((part) => (part.nodeName === 'code' ? `[${part.textContent}]` : part.textContent))
        .join(''),
    );
}

test('a note under the box names the first few and counts the rest, but for one alone', () => {
  const named = (count: number) => {
    const search = Array.from({ length: count }, (_, at) => `nickname(${at + 1})`).join(',');

    return /^This search uses (.*), which only work locally/.exec(notes(search)[0] ?? '')?.[1];
  };

  expect(named(4)).toBe('[nickname(1)], [nickname(2)], [nickname(3)] and [nickname(4)]');
  expect(named(5)).toBe('[nickname(1)], [nickname(2)], [nickname(3)] and 2 more');
  expect(named(20)).toBe('[nickname(1)], [nickname(2)], [nickname(3)] and 17 more');
});

test('a backtick in a name leaves the notes under the box whole', () => {
  expect(notes('nickname(a`b) & costume(c),filter(d`e)')).toEqual([
    "This search uses [nickname(a`b)] and [costume(c)], which only work locally, on your PGSharp export, so it can't be " +
      'copied into Pokémon GO. You can still save it.',
    "This browser has no filter named [d`e], so it can't be copied. Save one under that name, or take it out.",
  ]);
});

test('the note on two filters this browser does not have says to save them under those names', () => {
  expect(notes('filter(Raiders) & filter(Trade fodder)')).toEqual([
    "This browser has no filters named [Raiders] and [Trade fodder], so it can't be copied. Save them under those " +
      'names, or take them out.',
  ]);
});

test('Copy says how long a search over the 1,024 characters the game allows is, and of Compact where that helps', () => {
  /** Whether Copy is off in a search for any of `names`, and the note it is described by. */
  const copying = (names: readonly string[]) => {
    const page = drawn(h(SearchPage, { query: toFragment({ ...emptyState(), tree: treeOf(names.join(',')) }) }));
    const button = [...page.getElementsByTagName('button')].find((one) => one.getAttribute('aria-label') === 'Copy');
    const id = button?.getAttribute('aria-describedby') ?? 'none';
    const note = [...page.getElementsByTagName('p')].find((one) => one.getAttribute('id') === id);

    return [button?.getAttribute('aria-disabled'), note?.hasAttribute('hidden'), note?.textContent];
  };

  // 1,019 characters with the commas between them, of tags, which Compact leaves as they are.
  const tags = Array.from({ length: 102 }, (_, at) => `#keep${1000 + at}`);
  const words = "characters long. The game's limit is 1,024, so it may not work there.";

  expect(copying([...tags, '#abc'])).toEqual(['false', undefined, undefined]);
  expect(copying([...tags, '#abcd'])).toEqual(['false', false, `This search is 1,025 ${words}`]);

  // Compact writes the species as its number.
  expect(copying([...tags, 'charmander'])).toEqual([
    'false',
    false,
    `This search is 1,030 ${words} Turn on Compact to bring it under the limit.`,
  ]);
});

test('a ✕ on a pill pressed again in the same place takes out the next pill, and types nothing after the last', () => {
  const pressed = windowHeld();
  const page = drawn(h(SearchPage, { query: toFragment({ ...emptyState(), tree: treeOf('shiny & 4* & lucky') }) }));
  const crosses = crossesOf(() => page);
  const pills = () => crosses().map((cross) => cross.getAttribute('aria-label'));

  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
    },
  );
  pressCross(crosses()[1] as Element, 100, 200);
  expect(pills()).toEqual(['Remove Shiny', 'Remove Lucky']);
  expect(pressed(104, 210)).toBe(false);
  expect(pills()).toEqual(['Remove Shiny']);

  // Nothing has moved up into its place.
  expect(pressed(100, 200)).toBe(false);
  expect(pills()).toEqual(['Remove Shiny']);
});

test('a search saved over a filter it names goes on as what was saved, since the name now finds that', () => {
  windowHeld();

  const page = drawn(h(SearchPage, { query: toFragment({ ...emptyState(), tree: treeOf('!filter(Nundo)') }) }));
  const crosses = crossesOf(() => page);
  const saving = [...page.getElementsByTagName('dialog')].at(-1) as Element;

  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
    },
  );
  Object.assign(saving, { close() {} });
  fill(saving.getElementsByTagName('input')[0] as Element, 'Nundo');
  send(saving.getElementsByTagName('form')[0] as Element, { type: 'submit', preventDefault() {} });

  const tree = layoutOf(treeOf('!0attack, !0defense, !0hp'));

  expect(loadOwnFilters()).toEqual([{ label: 'Nundo', fragment: toFragment({ ...emptyState(), tree }) }]);
  expect(crosses().map((cross) => cross.getAttribute('aria-label'))).toEqual([
    'Remove Attack IV Bars',
    'Remove Defence IV Bars',
    'Remove HP IV Bars',
  ]);
});

test('Group and the sort are in the card with the search, ahead of Clear, with no export open', () => {
  const page = drawn(h(SearchPage, { query: 'q=A1_Tshiny&vg=species&vo=-cp' }));
  const card = [...page.getElementsByTagName('section')].find((one) => one.getAttribute('class')?.includes('output'));
  const buttons = () => [...(card?.getElementsByTagName('button') ?? [])].map(({ textContent }) => textContent);

  expect(buttons()).toEqual(expect.arrayContaining(['Group: Species', 'CP ↑', 'Clear']));
  expect(buttons().indexOf('CP ↑')).toBeLessThan(buttons().indexOf('Clear'));
});

test('Clear takes the grouping and the sort with the search, for Back to return to, and leaves Compact on', () => {
  const query = 'q=A1_Tshiny&s=1&o=cp&vg=species&vo=number';
  const pushed: string[] = [];

  windowHeld();

  const page = drawn(h(SearchPage, { query }));
  const buttons = () => [...page.getElementsByTagName('button')];
  const turns = () => buttons().filter((one) => one.getAttribute('class') === 'turn');

  vi.stubGlobal('location', { hash: toHash('search', query) });
  vi.stubGlobal('document', { title: '', getElementById: () => null, addEventListener() {} });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
    },
  );
  vi.stubGlobal('history', {
    state: null,
    replaceState() {},
    pushState: (_state: unknown, _title: string, hash: string) => pushed.push(hash),
  });
  readFragment();
  expect(buttons().some(({ textContent }) => textContent === 'Group: Species')).toBe(true);

  press(buttons().find(({ textContent }) => textContent === 'Clear') as Element);
  expect(pushed).toEqual(['#/search?s=1']);
  expect(buttons().some(({ textContent }) => textContent === 'Group')).toBe(true);
  expect(turns().map(({ textContent }) => textContent)).toEqual(['Recent: newest']);
});

test('a search is saved with the view its tail says, and with what the buttons picked where that is asked for', () => {
  windowHeld();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
    },
  );

  // Sorted by its own tail, and grouped with the Group button.
  const page = drawn(h(SearchPage, { query: 'q=A1_Tshiny&o=cp&vg=species' }));
  const inBox = () => [...page.getElementsByTagName('div')].find((one) => one.getAttribute('class') === 'pills');

  // The box's own, since each key of the sort under it has one as well.
  const crosses = crossesOf(() => inBox() as Element);
  const saving = [...page.getElementsByTagName('dialog')].at(-1) as Element;

  Object.assign(saving, { close() {} });

  const pills = () => crosses().map((cross) => cross.getAttribute('aria-label'));

  /** What is kept of the search saved as Mine, and what the dialog offers to keep with it, taken up where `ticked`. */
  const saved = (ticked = false) => {
    const [name, , box] = saving.getElementsByTagName('input');
    const offered = saving.getElementsByTagName('code')[0]?.textContent;

    fill(name as Element, 'Mine');

    if (ticked) {
      send(box as Element, { type: 'change', currentTarget: { checked: true } });
    }

    send(saving.getElementsByTagName('form')[0] as Element, { type: 'submit', preventDefault() {} });
    send(saving, { type: 'close' });

    return [loadOwnFilters()[0]?.fragment, offered];
  };

  expect(saved()).toEqual(['q=A1_Tshiny&o=cp', 'group by species']);

  expect(pills()).toEqual(['Remove Shiny', 'Remove sort by !cp']);
  pressCross(crosses()[1] as Element, 100, 200);
  expect(pills()).toEqual(['Remove Shiny']);
  expect(saved()).toEqual(['q=A1_Tshiny', 'group by species']);
  expect(pills()).toEqual(['Remove Shiny']);

  // Kept, it is part of the search from then on, which leaves nothing more to offer.
  expect(saved(true)).toEqual(['q=A1_Tshiny&g=species', 'group by species']);
  expect(pills()).toEqual(['Remove Shiny', 'Remove group by species']);
  expect(saved()).toEqual(['q=A1_Tshiny&g=species', undefined]);
});

test('a filter that is another search in the link is said to be, with a button to put that one in the box', () => {
  storeOwnFilters([
    { label: 'Transfer', fragment: 'q=A1_Tshiny' },
    { label: 'Raids', fragment: 'q=A1_Tstar4' },
  ]);
  windowHeld();

  const link = 'q=A3_Xfilter.Transfer_X!filter.Raids_Ttraded&f=transfer.A1_Tlucky';
  const one = drawn(h(SearchPage, { query: `${link}&f=raids.A1_Tstar4` }));

  const said = (root: Element) =>
    [...root.getElementsByTagName('p')]
      .filter((line) => line.getAttribute('class') === 'caveat' && !line.hasAttribute('hidden'))
      .map(({ textContent }) => textContent);

  expect(said(one)).toEqual(["Transfer is a different search in this link. Yours is used. Use the link's"]);

  const page = drawn(h(SearchPage, { query: `${link}&f=raids.A1_Tstar0` }));
  const crosses = crossesOf(() => page);
  const button = [...page.getElementsByTagName('button')].find((each) => each.textContent === "Use the link's");

  expect(said(page)).toEqual([
    "Transfer and Raids are different searches in this link. Yours are used. Use the link's",
  ]);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
    },
  );
  press(button as Element);
  expect(said(page)).toEqual([]);
  expect(crosses().map((cross) => cross.getAttribute('aria-label'))).toEqual([
    'Remove Lucky',
    'Remove Appraisal: 0 ★',
    'Remove Traded',
  ]);
});

test('a panel folded in another tab is folded here too, and stays so as one is folded here', () => {
  const browser = new EventTarget();
  const search = () => h(SearchPage, { query: '' });

  onTestFinished(() => void vi.unstubAllGlobals());
  vi.stubGlobal('addEventListener', browser.addEventListener.bind(browser));
  vi.stubGlobal('document', { addEventListener() {}, getElementById: () => null });

  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
    },
  );

  const page = drawn(search());

  const panels = () =>
    [...page.getElementsByTagName('button')].filter((button) => button.getAttribute('class') === 'panel');

  const said = () => panels().map(({ textContent }) => textContent);

  /** What the page says once it has heard that `key` was written elsewhere, or that storage was cleared. */
  const saidAfter = (key: string | null) => {
    browser.dispatchEvent(Object.assign(new Event('storage'), { key }));
    render(search(), page);

    return said();
  };

  // Drawn again, which runs the effects of the first drawing, for the page to listen.
  render(search(), page);
  expect(said()).toEqual(['Filters open', 'Results open']);

  storeCollapsed(['results']);
  expect(saidAfter(COLLAPSED_KEY)).toEqual(['Filters open', 'Results folded']);

  press(panels()[0] as Element);
  expect(loadCollapsed()).toEqual(['results', 'filters']);

  installFakeStorage();
  expect(saidAfter(null)).toEqual(['Filters folded', 'Results folded']);
});
