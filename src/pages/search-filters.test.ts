/**
 * Where a filter dragged by its grip lands in the Filters panel, from where the cards stood as the drag began: beside
 * the card the pointer is over or nearest, or in a column in the place of the nearest, and nowhere while that is its
 * own. A column slides apart to make room for it. And which filter the panel marks as the one in the box, what goes
 * with one removed, what the dialog that saves one says and asks of a name already taken, what a second press soon
 * after a filter's, its ✕'s, its eye's or the dialog's does, and what Enter held on an eye does.
 */

import { h } from 'preact';
import { expect, onTestFinished, test, vi } from 'vitest';

import { AGAIN } from '../press.js';
import { allFilters, loadPicked, storeOwnFilters, storePicked, type OwnFilter } from '../search/filters.js';
import { emptyState } from '../search/query.js';
import type { View } from '../search/view.js';
import { BUILT_IN_FILTERS } from '../search/terms.js';
import { emptyTree } from '../search/tree.js';
import { drawn, fill, press, send } from '../testing/drawn.js';
import { crossesOf, pressCross, windowHeld } from '../testing/presses.js';
import { treeOf } from '../testing/search.js';
import { installFakeStorage } from '../testing/storage.js';
import {
  FiltersPanel,
  inUse,
  SavingDialog,
  slideFor,
  spotAt,
  useFilters,
  type Filters,
  type Place,
} from './search-filters.js';

// The page listens to other tabs in an effect, and no browser stands behind it here to listen with.
vi.mock('../saved-elsewhere.js', () => ({ onSavedElsewhere: () => {} }));

/**
 * Two rows of cards with 8 pixels between them: Apex and Nundo above, and Tradeable below, wider than Apex and
 * narrower than the two together.
 */
const PLACES: Place[] = [
  { key: 'apex', left: 0, right: 100, top: 0, bottom: 40 },
  { key: 'nundo', left: 108, right: 200, top: 0, bottom: 40 },
  { key: 'tradeable', left: 0, right: 150, top: 48, bottom: 88 },
];

test('a press let go where it began lands nowhere, though another card is nearer the grip than its own middle', () => {
  expect(spotAt(PLACES, 'tradeable', 6, 52)).toBeNull();
  expect(spotAt(PLACES, 'apex', 6, 20)).toBeNull();
});

test('a card lands before or after the one the pointer is over, by the side of its middle the pointer is on', () => {
  expect(spotAt(PLACES, 'apex', 120, 20)).toEqual({ key: 'nundo', after: false });
  expect(spotAt(PLACES, 'apex', 190, 20)).toEqual({ key: 'nundo', after: true });
  expect(spotAt(PLACES, 'nundo', 140, 60)).toEqual({ key: 'tradeable', after: true });
});

test('a pointer between the cards or off them lands beside the nearest', () => {
  // Past the end of the second row, nearer Tradeable than Nundo above it.
  expect(spotAt(PLACES, 'apex', 170, 80)).toEqual({ key: 'tradeable', after: true });

  // Far above the panel, over Apex's left half.
  expect(spotAt(PLACES, 'nundo', 20, -500)).toEqual({ key: 'apex', after: false });
});

/** The same three a card to a row, as on a phone, where each is only as wide as its text. */
const COLUMN: Place[] = [
  { key: 'apex', left: 0, right: 100, top: 0, bottom: 40 },
  { key: 'nundo', left: 0, right: 92, top: 48, bottom: 88 },
  { key: 'tradeable', left: 0, right: 150, top: 96, bottom: 136 },
];

test('in a column a card takes the place of the one whose middle is nearer the pointer than its own', () => {
  // Apex's middle is 20 down and Nundo's 68, so Apex stays put until the pointer is past 44.
  expect(spotAt(COLUMN, 'apex', 6, 40)).toBeNull();
  expect(spotAt(COLUMN, 'apex', 6, 50)).toEqual({ key: 'nundo', after: true });
  expect(spotAt(COLUMN, 'apex', 6, 200)).toEqual({ key: 'tradeable', after: true });

  // Upwards it goes before the card it takes the place of, however far across the pointer is.
  expect(spotAt(COLUMN, 'tradeable', 6, 60)).toEqual({ key: 'nundo', after: false });
  expect(spotAt(COLUMN, 'tradeable', 300, -500)).toEqual({ key: 'apex', after: false });
});

test('in a column a pointer over its own card lands nowhere, though the middle of a shorter one is nearer', () => {
  // Legacy moves is 80 tall under Apex's 40, so the top of its grip, 2 into it, is 38 from its own middle and only 30
  // from Apex's. Out of it, in the gap above, Apex's is the nearer middle.
  const places: Place[] = [
    { key: 'apex', left: 0, right: 100, top: 0, bottom: 40 },
    { key: 'legacymoves', left: 0, right: 150, top: 48, bottom: 128 },
  ];

  expect(spotAt(places, 'legacymoves', 6, 50)).toBeNull();
  expect(spotAt(places, 'legacymoves', 6, 46)).toEqual({ key: 'apex', after: false });
});

test('the rest of a column slide by the lifted card and the gap after it, and the rest of rows stay put', () => {
  expect(slideFor(COLUMN, 'tradeable')).toBe(48);
  expect(slideFor(PLACES, 'tradeable')).toBe(0);
  expect(slideFor(COLUMN.slice(0, 1), 'apex')).toBe(0);
});

test('there is nowhere to land among no cards', () => {
  expect(spotAt([], 'apex', 0, 0)).toBeNull();
});

/** Two that search for the same and lay it out differently, one that only lays the finds out, and one in brackets. */
const OWN: OwnFilter[] = [
  { label: 'Shiny gifts', fragment: 'q=A1_Tshiny' },
  { label: 'Shiny by CP', fragment: 'q=A1_Tshiny&o=cp' },
  { label: 'By species', fragment: 'g=species' },
  { label: 'Lucky trades', fragment: 'q=A1_A1_Tlucky' },
];

/** The keys of the filters in use with `query` in the box, `own` being the reader's filters. */
const using = (query: string, pressed: string | null = null, own = OWN) =>
  inUse(query === '' ? emptyTree() : treeOf(query), allFilters(BUILT_IN_FILTERS, own), own, pressed);

test('the filter in use is the one whose search the box holds, until the search changes', () => {
  // A built-in goes in the box as its name, and one of the reader's as its search, tidied as the box tidies it.
  expect(using('filter(Nundo)', 'builtin:nundo')).toEqual(['builtin:nundo']);
  expect(using('filter(All Pokémon)', 'builtin:allpokemon')).toEqual(['builtin:allpokemon']);
  expect(using('lucky', 'own:luckytrades')).toEqual(['own:luckytrades']);
  expect(using('filter(By species)', 'own:byspecies')).toEqual(['own:byspecies']);

  expect(using('filter(Nundo) & shiny', 'builtin:nundo')).toEqual([]);
  expect(using('!lucky', 'own:luckytrades')).toEqual([]);
  expect(using('', 'own:byspecies')).toEqual([]);

  // However it got there, as by a link or typed over the one pressed.
  expect(using('lucky')).toEqual(['own:luckytrades']);
  expect(using('lucky', 'builtin:nundo')).toEqual(['own:luckytrades']);
});

test('of two filters with one search, the one pressed is the one in use, and both are where neither was', () => {
  expect(using('shiny', 'own:shinybycp')).toEqual(['own:shinybycp']);
  expect(using('shiny')).toEqual(['own:shinybycp', 'own:shinygifts']);
});

test('a built-in one of the reader’s filters shares a name with is in use where its own search is in the box', () => {
  const nundo: OwnFilter = { label: 'Nundo', fragment: 'q=A1_Tlucky' };

  expect(using('0attack & 0defense & 0hp', null, [nundo])).toEqual(['builtin:nundo']);
  expect(using('lucky', null, [nundo])).toEqual(['own:nundo']);
});

test('a filter removed goes from the pick to send, for no filter with a symbol beside its name to take, and Undo puts it back', () => {
  installFakeStorage();
  storeOwnFilters(['Nidoran', 'Nidoran♀'].map((label) => ({ label, fragment: 'q=A1_Tshiny' })));
  storePicked(['own:nidoran', 'builtin:nundo']);

  const page = drawn(
    h(() => {
      const { removeOwnFilter, undoRemoval } = useFilters();

      return [h('button', { onClick: () => removeOwnFilter('Nidoran') }), h('button', { onClick: undoRemoval })];
    }, {}),
  );
  const [remove, undo] = page.getElementsByTagName('button');

  press(remove as Element);
  expect(loadPicked()).toEqual(['builtin:nundo']);

  press(undo as Element);
  expect(loadPicked()).toEqual(['builtin:nundo', 'own:nidoran']);

  // One that was not picked comes back as it was too.
  storePicked(['builtin:nundo']);
  press(remove as Element);
  press(undo as Element);
  expect(loadPicked()).toEqual(['builtin:nundo']);
});

/** The saving dialog with the reader's filters `own`, for a name to be typed in and saved. */
function saving(own: OwnFilter[], picked: Partial<View> = {}) {
  let kept = own;

  const changeOwnFilters = (change: (list: readonly OwnFilter[]) => OwnFilter[]) => {
    kept = change(kept);

    return true;
  };

  const filters = { own, unsaved: false, changeOwnFilters } as Filters;
  const dialogRef = { current: null as HTMLDialogElement | null };
  const kinds = { fragment: 'q=A1_Tlucky', picked, withPicked: 'q=A1_Tlucky&o=cp' };
  const page = drawn(h(SavingDialog, { dialogRef, filters, ...kinds, onSaved() {} }));
  const [name] = page.getElementsByTagName('input');
  const save = page.getElementsByTagName('button')[1] as Element;

  Object.assign(dialogRef.current as object, { close() {} });

  return {
    page,
    kept: () => kept.map(({ label, fragment }) => `${label} ${fragment}`),
    type: (typed: string) => fill(name as Element, typed),
    press: () => send(page.getElementsByTagName('form')[0] as Element, { type: 'submit', preventDefault() {} }),
    save,

    /** What the dialog says of the name, and what its last button is called. */
    says: () => [
      ...[...page.getElementsByTagName('p')]
        .filter((line) => !line.hasAttribute('hidden') && line.textContent !== '')
        .map((line) => line.textContent),
      save.textContent,
    ],
  };
}

test('a filter whose name differs only in its punctuation is named and asked about before it is replaced', () => {
  const dialog = saving([{ label: 'Mr. Mime', fragment: 'q=A1_Tshiny' }]);
  const question = ['Your filter Mr. Mime counts as the same name. Replace it?', 'Replace'];

  dialog.type('Mr Mime');
  expect(dialog.says()).toEqual(['This replaces your filter Mr. Mime, which counts as the same name.', 'Save']);

  dialog.press();
  expect(dialog.says()).toEqual(question);
  expect(dialog.kept()).toEqual(['Mr. Mime q=A1_Tshiny']);

  // Another name typed is a new save, asked about again where it needs to be.
  dialog.type('Mime Jr.');
  expect(dialog.says()).toEqual(['Save']);

  dialog.type('mr mime');
  dialog.press();
  expect(dialog.says()).toEqual(question);

  dialog.press();
  expect(dialog.kept()).toEqual(['mr mime q=A1_Tlucky']);
});

test('the saving dialog offers to keep the grouping and the sort picked, each time it opens afresh', () => {
  const sort = [{ by: 'cp', reversed: false }] as const;
  const offered = (picked: Partial<View>) => saving([], picked).page.getElementsByTagName('label')[0]?.textContent;

  expect(offered({})).toBeUndefined();
  expect(offered({ sort })).toBe('Also save the sort you picked: sort by !cp');
  expect(offered({ group: ['species'] })).toBe('Also save the grouping you picked: group by species');
  expect(offered({ group: ['species'], sort })).toBe(
    'Also save the grouping and sort you picked: group by species and sort by !cp',
  );

  const dialog = saving([], { sort });
  const box = [...dialog.page.getElementsByTagName('input')].at(-1) as Element;

  send(box, { type: 'change', currentTarget: { checked: true } });
  dialog.type('Sorted');
  dialog.press();
  send(dialog.page.getElementsByTagName('dialog')[0] as Element, { type: 'close' });
  dialog.type('Plain');
  dialog.press();
  expect(dialog.kept()).toEqual(['Sorted q=A1_Tlucky&o=cp', 'Plain q=A1_Tlucky']);
});

test('a filter whose name differs by a symbol is saved beside the other without a question', () => {
  const dialog = saving([{ label: 'Nidoran♀', fragment: 'q=A1_Tshiny' }]);

  dialog.type('Nidoran♂');
  expect(dialog.says()).toEqual(['Save']);

  dialog.press();
  expect(dialog.kept()).toEqual(['Nidoran♀ q=A1_Tshiny', 'Nidoran♂ q=A1_Tlucky']);
});

test('a filter is saved over under the very name it has without a question', () => {
  const dialog = saving([{ label: 'Nidoran♀', fragment: 'q=A1_Tshiny' }]);

  dialog.type('Nidoran♀');
  expect(dialog.says()).toEqual(['This replaces your filter with that name.', 'Save']);

  dialog.press();
  expect(dialog.kept()).toEqual(['Nidoran♀ q=A1_Tlucky']);
});

test('a press soon after one that closes the saving dialog, in the same place, does nothing to what is there', () => {
  const pressed = windowHeld();
  const buttons = saving([]).save.parentNode as Element;

  send(buttons, { type: 'click', clientX: 100, clientY: 200 });
  vi.advanceTimersByTime(AGAIN - 50);
  expect(pressed(104, 210)).toBe(false);

  // As a third would, for as long after the second.
  vi.advanceTimersByTime(AGAIN - 50);
  expect(pressed(100, 200)).toBe(false);

  vi.advanceTimersByTime(AGAIN);
  expect(pressed(100, 200)).toBe(true);
});

test('a press soon after one on a filter is left alone in another place, or from the keyboard', () => {
  const pressed = windowHeld();
  const filters = { own: OWN, hidden: [], order: [], hiddenCount: 0, showHidden: false, removed: null, unsaved: false };
  const props = { filters: filters as unknown as Filters, tree: emptyState().tree, folded: false, onFold() {} };
  const onArrange = vi.fn();

  // Asked of each card as the panel is drawn.
  vi.stubGlobal('HTMLElement', EventTarget);

  const panel = drawn(h(FiltersPanel, { ...props, onArrange, onRenamed() {} }));
  const names = ['Nundo', 'Shiny by CP'];

  for (const name of names) {
    const filter = [...panel.getElementsByTagName('button')].find(({ firstChild }) => firstChild?.textContent === name);

    send(filter as Element, { type: 'click', clientX: 100, clientY: 200 });
    expect(pressed(100, 260)).toBe(true);
    expect(pressed(100, 200, 0)).toBe(true);
    expect(pressed(100, 200)).toBe(false);
    vi.advanceTimersByTime(AGAIN);
  }

  expect(onArrange).toHaveBeenCalledTimes(names.length);
});

test('a press soon after one on the ✕ of a filter, in the same place, leaves the filter that moved up there', () => {
  const pressed = windowHeld();
  const removeOwnFilter = vi.fn();

  // Asked of each card as the panel is drawn.
  vi.stubGlobal('HTMLElement', EventTarget);

  const filters = {
    own: OWN,
    hidden: [],
    order: [],
    hiddenCount: 0,
    showHidden: false,
    removed: null,
    removeOwnFilter,
  };
  const props = { filters: filters as unknown as Filters, tree: emptyState().tree, folded: false, onFold() {} };
  const panel = drawn(h(FiltersPanel, { ...props, onArrange() {}, onRenamed() {} }));
  const cross = crossesOf(() => panel)().find((one) => one.getAttribute('aria-label')?.startsWith('Remove'));

  pressCross(cross as Element, 100, 200);
  expect(pressed(104, 210)).toBe(false);
  expect(removeOwnFilter).toHaveBeenCalledOnce();

  vi.advanceTimersByTime(AGAIN);
  expect(pressed(104, 210)).toBe(true);
});

test('a press soon after one on an eye is passed over, except where it shows a filter just hidden again', () => {
  const pressed = windowHeld();

  // Asked of each card as the panel is drawn.
  vi.stubGlobal('HTMLElement', EventTarget);

  for (const showHidden of [false, true]) {
    const filters = {
      own: [...OWN, { label: 'Raids', fragment: 'q=A1_Tlucky', hidden: true }],
      hidden: ['apex'],
      order: [],
      hiddenCount: 2,
      showHidden,
      removed: null,
      toggleHidden: vi.fn(),
      changeOwnFilters: vi.fn(),
    };
    const props = { filters: filters as unknown as Filters, tree: emptyState().tree, folded: false, onFold() {} };
    const panel = drawn(h(FiltersPanel, { ...props, onArrange() {}, onRenamed() {} }));
    const eyes = crossesOf(() => panel)();
    const hides = ['Hide Nundo', 'Hide Shiny by CP'];
    const unhides = showHidden ? ['Unhide Apex', 'Unhide Raids'] : [];

    for (const name of [...hides, ...unhides]) {
      pressCross(eyes.find((one) => one.getAttribute('aria-label') === name) as Element, 100, 200);
      expect(pressed(104, 210), name).toBe(showHidden && hides.includes(name));
      vi.advanceTimersByTime(AGAIN);
      expect(pressed(104, 210), name).toBe(true);
    }

    const each = showHidden ? 2 : 1;

    expect(filters.toggleHidden).toHaveBeenCalledTimes(each);
    expect(filters.changeOwnFilters).toHaveBeenCalledTimes(each);
  }
});

test('Enter held on an eye presses it once', () => {
  vi.stubGlobal('HTMLElement', EventTarget);
  onTestFinished(() => void vi.unstubAllGlobals());

  const filters = { own: [], hidden: ['apex'], order: [], hiddenCount: 1, showHidden: true, removed: null };
  const props = { filters: filters as unknown as Filters, tree: emptyState().tree, folded: false, onFold() {} };
  const panel = drawn(h(FiltersPanel, { ...props, onArrange() {}, onRenamed() {} }));
  const eye = [...panel.getElementsByTagName('button')].find((one) => one.getAttribute('title') === 'Unhide');
  const preventDefault = vi.fn();

  send(eye as Element, { type: 'keydown', key: 'Enter', repeat: false, preventDefault });
  expect(preventDefault).not.toHaveBeenCalled();

  send(eye as Element, { type: 'keydown', key: 'Enter', repeat: true, preventDefault });
  expect(preventDefault).toHaveBeenCalledOnce();
});

test('the saving dialog tells a screen reader that a name is taken, in a line it follows from the start', () => {
  const filters = { own: OWN, unsaved: false } as Filters;
  const dialog = drawn(
    h(SavingDialog, { dialogRef: { current: null }, filters, fragment: '', picked: {}, withPicked: '', onSaved() {} }),
  );
  const [name] = dialog.getElementsByTagName('input');
  const line = [...dialog.getElementsByTagName('p')].find((one) => one.getAttribute('role') === 'status');

  const said = (typed: string) => {
    fill(name as Element, typed);

    return line?.textContent;
  };

  expect(line?.textContent).toBe('');
  expect(line?.hasAttribute('hidden')).toBe(false);
  expect(said('Shiny gifts')).toBe('This replaces your filter with that name.');
  expect(said('Shiny gifts 2')).toBe('');
});

test('a name that is one of the site’s own is told of as it is typed, and saved without a question', () => {
  const dialog = saving([]);

  const told = (label: string) => [
    `The site has a filter called ${label}. Searches that use that name will use yours instead.`,
    'Save',
  ];

  dialog.type('nundo');
  expect(dialog.says()).toEqual(told('Nundo'));
  dialog.type(' legacy  moves');
  expect(dialog.says()).toEqual(told('Legacy moves'));
  dialog.type('Nundos');
  expect(dialog.says()).toEqual(['Save']);

  dialog.type('nundo');
  dialog.press();
  expect(dialog.kept()).toEqual(['nundo q=A1_Tlucky']);

  // The reader's own is the one being replaced.
  const again = saving([{ label: 'Nundo', fragment: 'q=A1_Tshiny' }]);

  again.type('Nundo');
  expect(again.says()).toEqual(['This replaces your filter with that name.', 'Save']);
});
