/**
 * One of the reader's filters renamed or described afresh from its card in the Filters panel, on the page as it is
 * drawn: what is stored, what the box then names, what a screen reader is told and what the dialog says of a name that
 * is taken or will not do.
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
import { emptyState, toFragment } from '../search/link.js';
import { drawn, fill, press, send } from '../testing/drawn.js';
import { treeOf } from '../testing/search.js';
import { installFakeStorage, type FakeStorage } from '../testing/storage.js';
import SearchPage from './search.js';

vi.mock('./search-results.js', () => ({ Results: () => null }));

// Those of the page want a browser. The dialog's opens it, and the panel's shuts one whose filter has gone.
vi.mock('../saved-elsewhere.js', () => ({ onSavedElsewhere: () => () => {} }));

let storage: FakeStorage;

/** Stands in for a dialog's own, which here sends no `close` event. */
const close = vi.fn();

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
  Object.assign(XmlElement.prototype, { showModal() {}, close, querySelector: () => null });
});

afterEach(() => {
  vi.unstubAllGlobals();
  close.mockClear();
});

/** The page with `search` in its box and the pencil of the filter under `label` pressed, for it to be edited. */
function editing(label: string, search = 'lucky') {
  const page = drawn(h(SearchPage, { query: toFragment({ ...emptyState(), tree: treeOf(search) }) }));
  const named = (name: string) =>
    [...page.getElementsByTagName('button')].find((one) => one.getAttribute('aria-label') === name);
  const dialog = () =>
    [...page.getElementsByTagName('dialog')].find((one) => one.textContent.startsWith('Edit filter'));

  /** The boxes of the dialog: the name first and then the description. */
  const boxes = () => [...(dialog()?.getElementsByTagName('input') ?? [])];

  press(named(`Edit ${label}`) as Element);

  return {
    named,
    dialog,
    held: () => boxes().map((box) => box.getAttribute('value')),
    type: (typed: string) => fill(boxes()[0] as Element, typed),
    describe: (typed: string) => fill(boxes()[1] as Element, typed),

    /** What a screen reader is told of the filter once it is edited. */
    told: () =>
      [...page.getElementsByTagName('p')]
        .map((line) => line.textContent)
        .filter((line) => /^(?:Renamed|Changed) /.test(line)),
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

  const { named, dialog, held, type, save, pills, told } = editing('Trade foder', 'filter(TRADE foder) & lucky');

  expect(held()).toEqual(['Trade foder', foder.description]);
  type(' Trade fodder ');
  save();

  expect(loadOwnFilters()).toEqual([
    { ...foder, label: 'Trade fodder' },
    own('Big ones', '!filter(Trade fodder) & xxl'),
  ]);
  expect(loadOrder()).toEqual(['own:tradefodder', 'builtin:apex', 'own:bigones']);
  expect(loadPicked()).toEqual(['builtin:nundo', 'own:tradefodder']);

  expect(pills()).toEqual(['filter(Trade fodder)', 'Lucky']);
  expect(named('Edit Trade foder')).toBeUndefined();
  expect(named('Edit Trade fodder')).toBeDefined();

  expect(dialog()).toBeUndefined();
  expect(told()).toEqual(['Renamed Trade foder to Trade fodder.']);
});

test('a description is changed, added or cleared from the same dialog, with all else left alone', () => {
  // Names it in another case, which only a new name has written afresh.
  const names = own('Big ones', 'filter(TRADE foder) & xxl');

  storeOwnFilters([foder, names]);
  storeOrder(['own:tradefoder', 'builtin:apex', 'own:bigones']);
  storePicked(['own:tradefoder']);

  const { describe, save, told, pills } = editing('Trade foder', 'filter(TRADE foder) & lucky');

  describe('  Shinies to trade ');
  expect(loadOwnFilters()).toEqual([foder, names]);
  save();

  expect(loadOwnFilters()).toEqual([{ ...foder, description: 'Shinies to trade' }, names]);
  expect(loadOrder()).toEqual(['own:tradefoder', 'builtin:apex', 'own:bigones']);
  expect(loadPicked()).toEqual(['own:tradefoder']);
  expect(pills()).toEqual(['filter(TRADE foder)', 'Lucky']);
  expect(told()).toEqual(['Changed the description of Trade foder.']);
  expect(close).toHaveBeenCalledOnce();

  const cleared = editing('Trade foder');

  cleared.describe(' ');
  cleared.save();
  expect(loadOwnFilters()).toStrictEqual([own('Trade foder', 'shiny'), names]);

  const added = editing('Big ones');

  expect(added.held()).toEqual(['Big ones', '']);
  added.describe('To keep');
  added.save();
  expect(loadOwnFilters()).toStrictEqual([own('Trade foder', 'shiny'), { ...names, description: 'To keep' }]);
});

test('a name and a description changed together are both kept', () => {
  storeOwnFilters([foder, own('Big ones', 'xxl', { description: 'To keep' })]);

  const { type, describe, save, says, told } = editing('Trade foder');

  type('Big ones');
  describe('To trade');
  save();
  expect(says()).toEqual(['You already have a filter called Big ones. Replace it?', 'Replace']);
  save();

  expect(loadOwnFilters()).toEqual([{ ...foder, label: 'Big ones', description: 'To trade' }]);
  expect(told()).toEqual(['Renamed Trade foder to Big ones.']);
});

test('a filter that already uses itself can still be described', () => {
  const looping = own('Loop', 'filter(Loop) & shiny');

  storeOwnFilters([looping]);

  const { describe, save } = editing('Loop');

  describe('To mend');
  save();
  expect(loadOwnFilters()).toEqual([{ ...looping, description: 'To mend' }]);
});

test('a name another filter has is asked about before that one goes', () => {
  storeOwnFilters([own('Big ones', 'xxl'), foder]);
  storeOrder(['own:bigones', 'builtin:apex', 'own:tradefoder']);

  const { type, save, says } = editing('Trade foder');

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
    const { type, save, says, named } = editing(from);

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

  const { type, describe, save, says, told } = editing('Trade foder');

  type(' ');
  expect(says()).toEqual(['Save (off)']);

  type('Trade, foder');
  expect(says()).toEqual(['A search can’t name this filter. Leave out , & | ! ; : and brackets.', 'Save (off)']);

  type('Gone');
  save();
  expect(says()).toEqual([
    'This filter’s search uses a filter with that name, so it would use itself. Pick another name.',
    'Save',
  ]);

  type('Trade fodder');
  storage.refusesWrites = true;
  save();
  expect(says()).toEqual(['This browser could not save your changes.', 'Save']);

  type('Trade foder');
  describe('To trade');
  save();
  expect(says()).toEqual(['This browser could not save your changes.', 'Save']);
  storage.refusesWrites = false;
  expect(close).not.toHaveBeenCalled();

  describe('');
  save();
  expect(close).toHaveBeenCalledOnce();
  expect(loadOwnFilters()).toEqual([uses]);
  expect(told()).toEqual([]);
});
