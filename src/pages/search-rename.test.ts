/**
 * One of the reader's filters renamed from its card in the Filters panel, on the page as it is drawn: what is stored,
 * what the box then names, what a screen reader is told and what the dialog says of a name that is taken or will not
 * do.
 */

import { Element as XmlElement } from '@xmldom/xmldom';
import { h } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import {
  loadOrder,
  loadOwnFilters,
  loadPicked,
  storeOrder,
  storeOwnFilters,
  storePicked,
  type OwnFilter,
} from '../search/filters.js';
import { emptyState, toFragment } from '../search/query.js';
import { drawn, fill, press, send } from '../testing/drawn.js';
import { treeOf } from '../testing/search.js';
import { installFakeStorage, type FakeStorage } from '../testing/storage.js';
import SearchPage from './search.js';

vi.mock('./search-results.js', () => ({ Results: () => null }));

// Those of the page want a browser. The dialog's opens it, and the panel's shuts one whose filter has gone.
vi.mock('../saved-elsewhere.js', () => ({ onSavedElsewhere: () => () => {} }));

let storage: FakeStorage;

const own = (label: string, search: string, rest: Partial<OwnFilter> = {}): OwnFilter => ({
  label,
  fragment: toFragment({ ...emptyState(), tree: treeOf(search) }),
  ...rest,
});

const foder = own('Trade foder', 'shiny', { description: 'What I look through before I trade' });

beforeEach(() => {
  storage = installFakeStorage();
  vi.stubGlobal('HTMLElement', EventTarget);
  vi.stubGlobal('CSS', { escape: (text: string) => text });
  vi.stubGlobal('document', {
    activeElement: null,
    addEventListener() {},
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
  });
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('removeEventListener', () => {});
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
    },
  );
  Object.assign(XmlElement.prototype, { showModal() {}, close() {}, querySelector: () => null });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The page with `search` in its box and the pencil of the filter under `label` pressed, for a name to be typed. */
function renaming(label: string, search = 'lucky') {
  const page = drawn(h(SearchPage, { query: toFragment({ ...emptyState(), tree: treeOf(search) }) }));
  const named = (name: string) =>
    [...page.getElementsByTagName('button')].find((one) => one.getAttribute('aria-label') === name);
  const dialog = () =>
    [...page.getElementsByTagName('dialog')].find((one) => one.textContent.startsWith('Rename filter'));

  press(named(`Rename ${label}`) as Element);

  return {
    page,
    named,
    dialog,
    held: () => dialog()?.getElementsByTagName('input')[0]?.getAttribute('value'),
    type: (name: string) => fill(dialog()?.getElementsByTagName('input')[0] as Element, name),
    save: () => send(dialog()?.getElementsByTagName('form')[0] as Element, { type: 'submit', preventDefault() {} }),
    pills: () =>
      [...page.getElementsByTagName('button')]
        .filter((one) => one.getAttribute('class') === 'face')
        .map((one) => one.getAttribute('aria-label')?.replace(/ — .*$/, '')),

    /** What the dialog says of the name, what its last button is called and whether that can be pressed. */
    says: () => {
      const last = dialog()?.getElementsByTagName('button')[1];

      return [
        ...[...(dialog()?.getElementsByTagName('p') ?? [])]
          .filter((line) => !line.hasAttribute('hidden') && line.textContent !== '')
          .map((line) => line.textContent),
        last?.hasAttribute('disabled') ? `${last.textContent} (off)` : last?.textContent,
      ];
    },
  };
}

test('a filter renamed keeps its description and its place, and the box goes on naming it', () => {
  storeOwnFilters([foder, own('Big ones', '!filter(trade foder) & xxl')]);
  storeOrder(['own:tradefoder', 'builtin:apex', 'own:bigones']);
  storePicked(['builtin:nundo', 'own:tradefoder']);

  const { page, named, dialog, held, type, save, pills } = renaming('Trade foder', 'filter(TRADE foder) & lucky');

  expect(held()).toBe('Trade foder');
  type(' Trade fodder ');
  save();

  expect(loadOwnFilters()).toEqual([
    { ...foder, label: 'Trade fodder' },
    own('Big ones', '!filter(Trade fodder) & xxl'),
  ]);
  expect(loadOrder()).toEqual(['own:tradefodder', 'builtin:apex', 'own:bigones']);
  expect(loadPicked()).toEqual(['builtin:nundo', 'own:tradefodder']);

  expect(pills()).toEqual(['filter(Trade fodder)', 'Lucky']);
  expect(named('Rename Trade foder')).toBeUndefined();
  expect(named('Rename Trade fodder')).toBeDefined();

  expect(dialog()).toBeUndefined();
  expect([...page.getElementsByTagName('p')].map((line) => line.textContent)).toContain(
    'Renamed Trade foder to Trade fodder.',
  );
});

test('a name another filter has is asked about before that one goes', () => {
  storeOwnFilters([own('Big ones', 'xxl'), foder]);
  storeOrder(['own:bigones', 'builtin:apex', 'own:tradefoder']);

  const { type, save, says } = renaming('Trade foder');

  type('Big ones');
  expect(says()).toEqual(['This replaces your filter with that name.', 'Save']);
  save();
  expect(says()).toEqual(['You already have a filter called Big ones. Replace it?', 'Replace']);
  expect(loadOwnFilters()).toHaveLength(2);

  type('big-ones');
  save();
  expect(says()).toEqual(['Your filter Big ones counts as the same name. Replace it?', 'Replace']);
  save();
  expect(loadOwnFilters()).toEqual([{ ...foder, label: 'big-ones' }]);
  expect(loadOrder()).toEqual(['builtin:apex', 'own:bigones']);
});

test('its own name in another case or with a sign asks nothing, and a built-in keeps its own beside it', () => {
  storeOwnFilters([foder]);
  storeOrder(['own:tradefoder', 'builtin:apex']);

  for (const [from, to, key, ...told] of [
    ['Trade foder', 'trade FODER', 'own:tradefoder'],
    ['trade FODER', 'Trade foder ✨', 'own:tradefoder✨'],
    [
      'Trade foder ✨',
      'Nundo',
      'own:nundo',
      'The site has a filter called Nundo. Searches that use that name will use yours instead.',
    ],
  ] as const) {
    const { type, save, says, named } = renaming(from);

    type(to);
    expect(says(), to).toEqual([...told, 'Save']);
    save();
    expect(loadOwnFilters(), to).toEqual([{ ...foder, label: to }]);
    expect(loadOrder(), to).toEqual([key, 'builtin:apex']);
    expect(named('Hide Nundo'), to).toBeDefined();
  }
});

test('a name that will not do is refused with nothing changed, and the same one again is left alone', () => {
  const uses = own('Trade foder', 'filter(Gone) & shiny');

  storeOwnFilters([uses]);

  const { type, save, says, page } = renaming('Trade foder');

  type(' ');
  expect(says()).toEqual(['Save (off)']);

  type('Trade, foder');
  expect(says()).toEqual(["A search can't name this filter. Leave out , & | ! ; : and brackets.", 'Save (off)']);

  type('Gone');
  save();
  expect(says()).toEqual([
    "This filter's search uses a filter with that name, so it would use itself. Pick another name.",
    'Save',
  ]);

  type('Trade fodder');
  storage.refusesWrites = true;
  save();
  expect(says()).toEqual(['This browser could not save the new name.', 'Save']);
  storage.refusesWrites = false;

  type('Trade foder');
  save();
  expect(loadOwnFilters()).toEqual([uses]);
  expect(page.textContent).not.toContain('Renamed');
});
