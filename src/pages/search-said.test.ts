/**
 * What the Search page has a screen reader read out: the search in its box, off the page as a link opens it, that the
 * search was copied, the notes under it, which also say why Copy is off, and what a term picked in it still needs.
 */

import { Element as XmlElement } from '@xmldom/xmldom';
import { h, render } from 'preact';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { inventoryStore } from '../inventory-store.js';
import { storeOwnFilters } from '../search/filters.js';
import { emptyState, nameFragment, toFragment } from '../search/link.js';
import { drawn, press, send } from '../testing/drawn.js';
import { ROWS } from '../testing/export.js';
import { treeOf } from '../testing/search.js';
import { installFakeStorage } from '../testing/storage.js';
import SearchPage from './search.js';

// The panels below the box want more of a browser than the tree the page is drawn into.
vi.mock('./search-filters.js', async (original) => ({ ...(await original<object>()), FiltersPanel: () => null }));
vi.mock('./search-results.js', () => ({ Results: () => null }));

// Drawing the page again runs its effects, which listen to a document and a window there are none of here.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useEffect() {} }));

beforeEach(() => {
  installFakeStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** What is read out as the page opens on `query`. */
const said = (query: string) =>
  [...drawn(h(SearchPage, { query })).getElementsByTagName('code')]
    .filter((one) => one.hasAttribute('aria-live'))
    .map((one) => one.textContent);

test('a filter is read out by its name, not by the search it holds', () => {
  expect(said('q=A2_Tshiny_Xfilter.Legacy%2520moves')).toEqual(['shiny & filter(Legacy moves)']);
  expect(said(nameFragment('+pikachu'))).toEqual(['+pikachu']);
});

test('a search too long to write is left to the line that refuses it', () => {
  const pairs = Array.from({ length: 11 }, (_, at) => `A2_Na${at}_Nb${at}`).join('_');

  expect(said(`q=O11_${pairs}`)).toEqual(['']);
});

test('Copy says that it copied the search, in a region that was there before', async () => {
  const copied: string[] = [];

  vi.stubGlobal('window', { isSecureContext: true });
  vi.stubGlobal('navigator', { clipboard: { writeText: async (text: string) => void copied.push(text) } });

  const search = () => h(SearchPage, { query: 'q=A1_Tshiny' });
  const page = drawn(search());
  const region = [...page.getElementsByTagName('span')].find((one) => one.getAttribute('role') === 'status');
  const copy = [...page.getElementsByTagName('button')].find((one) => one.getAttribute('aria-label') === 'Copy');

  expect(region?.textContent).toBe('');
  press(copy as Element);

  await vi.waitFor(() => {
    render(search(), page);
    expect(region?.textContent).toBe('Copied');
  });

  expect(copied).toEqual(['shiny']);
  expect(copy?.getAttribute('class')).toBe('copy worked');
});

/** The page opened on `query`, with the notes under the box as they are when asked. */
function opened(query: string) {
  const page = drawn(h(SearchPage, { query }));
  const region = [...page.getElementsByTagName('div')].find((one) => one.getAttribute('role') === 'status');

  return {
    page,
    region,

    /** The notes in the region that are not hidden. */
    notes: () =>
      [...(region?.childNodes ?? [])]
        .filter((one) => (one as Element).hasAttribute('hidden') === false)
        .map((one) => one.textContent),

    /** The page drawn again on `next`, and once more with what that changed. */
    onto(next: string) {
      render(h(SearchPage, { query: next }), page);
      render(h(SearchPage, { query: next }), page);
    },
  };
}

/** The link to what is typed. */
const linkTo = (query: string) => toFragment({ ...emptyState(), tree: treeOf(query) });

const LOCAL = linkTo('level(50) & shiny');

test('a note comes up in a region that was there before it, alone of what is in there', () => {
  const { page, region, notes, onto } = opened('q=A1_Tshiny');

  expect(region?.getAttribute('aria-atomic')).toBe('false');
  expect(notes()).toEqual([]);

  onto(LOCAL);

  expect(notes()).toEqual([expect.stringMatching(/^This search uses level\(50\), which only works locally/)]);
  expect([...page.getElementsByTagName('div')]).toContain(region);
});

test('a filter that is another search in the link is said to be in that region, and read out whole', () => {
  storeOwnFilters([{ label: 'Transfer', fragment: 'q=A1_Tshiny' }]);

  const { region, notes, onto } = opened('q=A1_Tshiny');

  onto('q=A1_Xfilter.Transfer&f=transfer.A1_Tlucky');

  const [first] = notes();
  const note = [...(region?.getElementsByTagName('p') ?? [])].find((one) => one.textContent === first);

  expect(first).toMatch(/^Transfer is a different search in this link/);
  expect(note?.getAttribute('aria-atomic')).toBe('true');
});

test('the notes on a link are there as the page is first drawn, so none comes up once it is open', () => {
  for (const query of [LOCAL, 'q=A2_Tshiny_Tnosuchterm', linkTo('!counter'), linkTo('filter(nosuch)')]) {
    const { notes, onto } = opened(query);
    const first = notes();

    expect(first, query).toHaveLength(1);
    onto(query);
    expect(notes(), query).toEqual(first);
  }
});

test('a name no Pokémon has and a missing `&` are each said in that region, a few by name, and Copy stays on', () => {
  const { page, notes, onto } = opened('q=A1_Tshiny');
  const copy = [...page.getElementsByTagName('button')].find((one) => one.getAttribute('aria-label') === 'Copy');

  const saidOn = (query: string) => {
    onto(linkTo(query));
    expect(copy?.getAttribute('aria-disabled'), query).toBe('false');

    return notes();
  };

  expect(saidOn('pikchu')).toEqual(['No Pokémon is called pikchu, so this looks for a nickname or tag.']);
  expect(saidOn('pikchu, shinny')).toEqual([
    'No Pokémon is called pikchu or shinny, so these look for a nickname or tag.',
  ]);
  expect(saidOn('qa, qb, qc, qd, qe, qf')).toEqual([
    'No Pokémon is called qa, qb, qc or 3 more, so these look for a nickname or tag.',
  ]);
  expect(saidOn('+pikchu')).toEqual(['No Pokémon is called pikchu.']);
  expect(saidOn('shiny legendary')).toEqual(['Put & between terms: shiny & legendary.']);
  expect(saidOn('alolan vulpix')).toEqual(['Put & between terms: alola & vulpix.']);
  expect(saidOn('pikachu')).toEqual([]);
});

test('a name is not called unknown where the open export has it, nor before a kept one is read back', () => {
  const restoring = vi.spyOn(inventoryStore, 'restoring', 'get').mockReturnValue(true);

  onTestFinished(() => {
    restoring.mockRestore();
    inventoryStore.rows = null;
  });

  expect(opened(linkTo('beefy')).notes()).toEqual([]);

  restoring.mockReturnValue(false);
  expect(opened(linkTo('beefy')).notes()).toHaveLength(1);

  inventoryStore.rows = ROWS.slice(0, 1).map((one) => ({ ...one, nickname: 'Beefy', tags: ['Raid Team'] }));
  expect(opened(linkTo('beef, raid team')).notes()).toEqual([]);
  expect(opened(linkTo('raid te')).notes()).toHaveLength(1);
});

test('Copy can be reached while it is off, does nothing and is described by the notes that say why', () => {
  const writeText = vi.fn(async () => undefined);
  const pairs = Array.from({ length: 11 }, (_, at) => `A2_Na${at}_Nb${at}`).join('_');

  vi.stubGlobal('window', { isSecureContext: true });
  vi.stubGlobal('navigator', { clipboard: { writeText } });

  /** Whether Copy is off on `query`, and the start of each note it is described by. */
  function copyOn(query: string) {
    const { page } = opened(query);
    const copy = [...page.getElementsByTagName('button')].find((one) => one.getAttribute('aria-label') === 'Copy');
    const notes = [...page.getElementsByTagName('p')];

    expect(copy?.hasAttribute('disabled')).toBe(false);
    press(copy as Element);

    return {
      off: copy?.getAttribute('aria-disabled') === 'true',
      why: copy
        ?.getAttribute('aria-describedby')
        ?.split(' ')
        .map((id) => notes.find((one) => one.getAttribute('id') === id)?.textContent?.slice(0, 16)),
    };
  }

  expect(copyOn(LOCAL)).toEqual({ off: true, why: ['This search uses'] });
  expect(copyOn(linkTo('filter(nosuch) & level(50)'))).toEqual({
    off: true,
    why: ['This search uses', 'This browser has'],
  });
  expect(copyOn(`q=O11_${pairs}`)).toMatchObject({ off: true, why: [expect.any(String)] });
  expect(copyOn('')).toEqual({ off: true, why: undefined });
  expect(writeText).not.toHaveBeenCalled();

  expect(copyOn(linkTo('!counter'))).toEqual({ off: false, why: undefined });
  expect(writeText).toHaveBeenCalledOnce();
});

test('what a term still needs describes its row, and is read out once as the row is taken', () => {
  // What the box asks of its input as the reader types, and xmldom's has not got.
  Object.assign(XmlElement.prototype, { value: '', focus() {}, setSelectionRange() {} });
  vi.stubGlobal('document', { execCommand() {} });

  const page = drawn(h(SearchPage, { query: '' }));
  const elements = (tag: string) => [...page.getElementsByTagName(tag)];

  press(elements('button').find((one) => one.textContent === 'Type to add…') as Element);

  const [input] = elements('input');
  const region = elements('ul')[0]?.parentElement?.lastChild as Element;
  const key = (name: string) => send(input as Element, { type: 'keydown', key: name, preventDefault() {} });

  const type = (text: string) => {
    Object.assign(input as Element, { value: text, selectionStart: text.length, selectionEnd: text.length });
    send(input as Element, { type: 'input' });
  };

  /** What each row offered is described by. */
  const described = () =>
    elements('li')
      .filter((one) => one.getAttribute('role') === 'option')
      .map((row) => {
        const about = elements('span').find((one) => one.getAttribute('id') === row.getAttribute('aria-describedby'));

        return { row: row.getAttribute('aria-label'), about: about?.textContent };
      });

  expect(region.getAttribute('role')).toBe('status');

  for (const [typed, row, needs] of [
    ['cp', 'CP Ranges', 'Add a number or a span.'],
    ['distance', 'Kilometres from Current Location Ranges', 'Add a number or a span.'],
    ['level', 'Level Ranges', expect.stringMatching(/^Type a level from 1 to 51 between the brackets/)],
    ['@1', 'Fast Move Move slots', expect.stringMatching(/^Follow it with a move or a type: @3crunch/)],
  ]) {
    type(typed);

    // Before the keyboard is on the row, and the same once it is, with nothing read out beside it.
    expect(described()[0], typed).toEqual({ row, about: needs });
    key('ArrowDown');
    expect(described()[0], typed).toEqual({ row, about: needs });
    expect(region.textContent, typed).toBe('');

    key('Enter');
    expect(described(), typed).toEqual([]);
    expect(region.textContent, typed).toEqual(needs);
  }

  // Up as the value is typed, and left as it is, so that no key has it read out again.
  type('level(4)');
  Object.assign(input as Element, { value: 'level(4', selectionStart: 7, selectionEnd: 7 });
  send(input as Element, { type: 'input' });

  const line = region.firstChild;

  expect(line?.textContent).toMatch(/^Type a level/);
  type('level(40');
  expect(region.firstChild).toBe(line);
  expect(line?.textContent).toMatch(/^Type a level/);

  // The list shut takes the line with it, and leaves the region there for the next.
  key('ArrowLeft');
  expect(region.textContent).toBe('');

  for (let at: Element | null = region; at !== null; at = at.parentElement) {
    expect(at.getAttribute('hidden')).toBeNull();
  }
});
