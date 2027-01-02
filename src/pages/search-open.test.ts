/**
 * The ▾ on a `filter(…)` pill, which opens it up into the pills it stands for, and the ▴ that collapses them again.
 * A press goes to the button and then to the box, as a browser sends it, with the page drawn again in between.
 */

import { Element as XmlElement } from '@xmldom/xmldom';
import { h, options, render } from 'preact';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { AGAIN } from '../press.js';
import { storeOwnFilters } from '../search/filters.js';
import { emptyState, toFragment } from '../search/link.js';
import type { View } from '../search/view.js';
import { drawn, press, send } from '../testing/drawn.js';
import { windowHeld } from '../testing/presses.js';
import { keys, treeOf } from '../testing/search.js';
import { installFakeStorage } from '../testing/storage.js';
import type { TypeaheadInputs } from './search-typeahead.js';
import SearchPage from './search.js';

/** Stands for the box opening for typing, which wants more of a browser than the tree the page is drawn into. */
const startTyping = vi.hoisted(() => vi.fn());

/** What the page last handed the box, for a test to have a search typed in it. */
const handed = vi.hoisted(() => ({}) as { inputs: TypeaheadInputs });

vi.mock('./search-typeahead.js', async (original) => {
  const { useTypeahead } = await original<typeof import('./search-typeahead.js')>();

  return {
    useTypeahead(inputs: TypeaheadInputs) {
      handed.inputs = inputs;

      return { ...useTypeahead(inputs), startTyping };
    },
  };
});

// The panels below the box want more of a browser too.
vi.mock('./search-filters.js', async (original) => ({ ...(await original<object>()), FiltersPanel: () => null }));
vi.mock('./search-results.js', () => ({ Results: () => null }));

// Drawing the page again runs its effects, which listen to a document and a window there are none of here.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useEffect() {} }));

beforeEach(() => {
  installFakeStorage();
  startTyping.mockClear();

  // What the page asks of an element that a press went through, and xmldom's has not got.
  Object.assign(XmlElement.prototype, {
    matches(this: Element, classes: string) {
      const own = this.getAttribute('class')?.split(' ') ?? [];

      return classes.split(', ').some((one) => own.includes(one.slice(1)));
    },
  });
  vi.stubGlobal('Element', XmlElement);
  vi.stubGlobal('document', { activeElement: null, querySelectorAll: () => [] });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The link to the search `typed`, sorted by `said` where its text or a filter it names sorts it. */
const linkTo = (typed: string, said: Partial<View> = {}) => toFragment({ ...emptyState(), tree: treeOf(typed), said });

/** The page opened on `query`, and a press on what in its box has the class `pressed`. */
function box(query: string) {
  const pressedAgain = windowHeld();
  const page = drawn(h(SearchPage, { query }));

  const all = (kind: string) =>
    [...page.getElementsByTagName('*')].filter((one) => one.getAttribute('class')?.split(' ').includes(kind));

  return {
    pressedAgain,
    pills: () => all('pill').length,
    faces: () => all('face').map((face) => face.textContent),
    collapses: () => all('collapse').map((button) => button.getAttribute('aria-label')),
    all,

    press(pressed: string) {
      const [target] = all(pressed);
      const path: Element[] = [];

      for (let at = target ?? null; at !== null; at = at.parentElement) {
        path.push(at);
      }

      press(target as Element, 1, { clientX: 100, clientY: 200 });
      send(all('pills')[0] as Element, { type: 'click', target, composedPath: () => path });
    },

    /** Has the box opened, `typed` read from it in place of what it held if anything is typed, and left. */
    type(typed?: string) {
      options.debounceRendering = (redraw) => redraw();
      handed.inputs.setEditing(true);

      if (typed !== undefined) {
        handed.inputs.setTree(treeOf(typed), {}, []);
      }

      handed.inputs.setEditing(false);
      options.debounceRendering = () => {};
    },

    /** Draws the page on another link, as one pasted into the address bar does, or again on its own. */
    follow: (link: string) => render(h(SearchPage, { query: link }), page),
  };
}

test('▾ shows the pills of a filter that starts with a single one, which takes the place of the pill pressed', () => {
  const nundo = box(linkTo('filter(Nundo)'));

  expect(nundo.pills()).toBe(1);
  nundo.press('open');
  expect(nundo.pills()).toBeGreaterThan(1);
  expect(startTyping).not.toHaveBeenCalled();
});

test('the pill of a filter is drawn the same way before it is opened up as after, ruled out or not', () => {
  for (const [typed, look] of [
    ['filter(Nundo) & shiny', 'in'],
    ['!filter(Nundo) & shiny', 'out'],
  ] as const) {
    const nundo = box(linkTo(typed));

    expect(nundo.all('reference').map((pill) => pill.getAttribute('class'))).toEqual([`pill ${look} reference`]);
    nundo.press('open');
    vi.advanceTimersByTime(AGAIN);
    expect(nundo.all('reference')).toHaveLength(0);
    expect(nundo.all('collapse').map((pill) => pill.getAttribute('class'))).toEqual([`collapse ${look}`]);
  }
});

test('a word between two pills opens the box for typing', () => {
  const nundo = box(linkTo('filter(Nundo)'));

  nundo.press('open');
  nundo.press('joint');
  expect(startTyping).toHaveBeenCalledOnce();
});

test('Collapse puts the pills of a filter opened up back into its pill, and goes with them', () => {
  const nundo = box(linkTo('filter(Nundo) & shiny'));
  const before = nundo.faces();

  expect(nundo.collapses()).toEqual([]);
  nundo.press('open');
  expect(nundo.collapses()).toEqual(['Collapse filter(Nundo)']);
  nundo.press('collapse');
  expect(nundo.faces()).toEqual(before);
  expect(nundo.collapses()).toEqual([]);
  expect(startTyping).not.toHaveBeenCalled();
});

test('Collapse goes once a pill is changed and comes back once it is changed back', () => {
  const nundo = box(linkTo('filter(Nundo)'));

  nundo.press('open');
  nundo.press('face');
  expect(nundo.collapses()).toEqual([]);
  nundo.press('face');
  expect(nundo.collapses()).toEqual(['Collapse filter(Nundo)']);
});

test('Collapse comes back once a pill is changed back, though the box was opened and left in between', () => {
  const nundo = box(linkTo('filter(Nundo)'));

  nundo.press('open');
  nundo.press('face');
  nundo.type();
  expect(nundo.collapses()).toEqual([]);
  nundo.press('face');
  expect(nundo.collapses()).toEqual(['Collapse filter(Nundo)']);
});

describe('a filter of one pill opened up', () => {
  const SHINY = linkTo('shiny');
  const tinted = ['Collapse filter(My shinies)'];

  /** The page with `filter(My shinies)` opened up in it, which leaves its one pill. */
  function shinies() {
    storeOwnFilters([{ label: 'My shinies', fragment: SHINY }]);

    const page = box(linkTo('filter(My shinies)'));

    page.press('open');
    expect(page.collapses()).toEqual(tinted);

    return page;
  }

  test('is forgotten by Clear, so the next search with its pill is drawn without the tint', () => {
    const page = shinies();

    page.press('ghost');
    page.type('shiny & pikachu');
    expect(page.faces()).toEqual(['✓Shiny', '✓pikachu']);
    expect(page.collapses()).toEqual([]);
  });

  test('is forgotten once its pill is removed and another search is typed', () => {
    const page = shinies();

    page.press('drop');
    page.type('shiny & pikachu');
    expect(page.collapses()).toEqual([]);
  });

  test('is forgotten once another search is typed over it, and not while its pill is still there', () => {
    const page = shinies();

    page.type('shiny & pikachu');
    expect(page.collapses()).toEqual(tinted);
    page.type('pikachu');
    page.type('pikachu & shiny');
    expect(page.collapses()).toEqual([]);
  });

  test('is forgotten once its pill is typed away, though another filter opened up still has its own', () => {
    const lucky = ['Collapse filter(Lucky hundos)'];

    storeOwnFilters([
      { label: 'My shinies', fragment: SHINY },
      { label: 'Lucky hundos', fragment: linkTo('lucky & 4*') },
    ]);

    const page = box(linkTo('filter(My shinies) & filter(Lucky hundos)'));

    page.press('open');
    page.press('open');
    expect(page.collapses()).toEqual([...tinted, ...lucky]);
    page.type('lucky & 4*');
    page.type('lucky & 4* & shiny');
    expect(page.collapses()).toEqual(lucky);
  });

  test('is still opened up while its pill is drawn as part of a longer filter, for once it stands alone again', () => {
    storeOwnFilters([
      { label: 'My shinies', fragment: SHINY },
      { label: 'Shiny luckies', fragment: linkTo('shiny & lucky') },
    ]);

    const page = box(linkTo('filter(My shinies) | filter(Shiny luckies)'));

    page.press('open');
    page.press('open');
    page.type('shiny & lucky');
    expect(page.collapses()).toEqual(['Collapse filter(Shiny luckies)']);
    page.type('shiny');
    expect(page.collapses()).toEqual(tinted);
  });

  test('is forgotten by a link to another search', () => {
    const page = shinies();

    page.follow(linkTo('eevee & !shiny'));
    page.follow(linkTo('eevee & !shiny'));
    expect(page.faces()).toEqual(['✓eevee', '!Shiny']);
    expect(page.collapses()).toEqual([]);
  });

  test('is still opened up after a look at another page, unless the page is come back to by another link', () => {
    /** The page built again on `link`, and drawn with what that put in it. */
    const built = (link: string) => {
      const page = box(link);

      page.follow(link);

      return page.collapses();
    };

    shinies();
    expect(built(SHINY)).toEqual(tinted);
    expect(built(linkTo('shiny & eevee'))).toEqual([]);
    expect(built(SHINY)).toEqual([]);
  });
});

test('▾ on a filter that searches for nothing says so on the tint, and Collapse puts its pill back', () => {
  storeOwnFilters([{ label: 'By CP', fragment: toFragment({ ...emptyState(), said: { sort: keys('cp') } }) }]);

  const every = 'Empty search: finds every Pokémon';
  const none = 'Empty search, ruled out: finds no Pokémon';

  for (const [typed, pill, says] of [
    ['filter(All Pokémon)', '✓filter(All Pokémon)', every],
    ['shiny & filter(All Pokémon)', '✓filter(All Pokémon)', every],
    ['!filter(All Pokémon)', '!filter(All Pokémon)', none],
    ['filter(By CP)', '✓filter(By CP)', every],
  ] as const) {
    const page = box(linkTo(typed));
    const before = page.faces();

    page.press('open');
    expect(page.all('held').map((held) => held.textContent)).toEqual([`${pill}▴${says}`]);
    expect(page.faces()).toEqual(before.filter((face) => face !== pill));
    vi.advanceTimersByTime(AGAIN);
    page.press('collapse');
    expect(page.faces()).toEqual(before);
    expect(page.all('held')).toHaveLength(0);
    expect(startTyping).not.toHaveBeenCalled();
  }
});

test('the tint holds the pills of the filter opened up and no others', () => {
  const nundo = box(linkTo('lucky & filter(Nundo) & shiny'));

  expect(nundo.all('held')).toHaveLength(0);
  nundo.press('open');

  const [held, ...others] = nundo.all('held');

  expect(others).toHaveLength(0);
  expect(held?.textContent).toMatch(/^✓filter\(Nundo\)▴✓Attack .*✓Defence .*✓HP /);
  expect(held?.textContent).not.toMatch(/Lucky|Shiny/);
});

test('the tint stays while a span on it is typed in, with Collapse greyed, so the box keeps the caret', () => {
  storeOwnFilters([{ label: 'Strong', fragment: linkTo('cp1500- & shiny') }]);

  const strong = box(linkTo('filter(Strong)'));

  strong.press('open');

  const span = strong.all('bounds')[0] as Element;
  const typing = span.getElementsByTagName('input')[0] as Element;
  const greyed = () => strong.all('collapse').map((button) => button.getAttribute('aria-disabled'));

  const type = (value: string) => {
    send(typing, { type: 'input', currentTarget: { value } });
  };

  vi.stubGlobal('document', { ...document, hasFocus: () => true });
  send(span, { type: 'focusin', currentTarget: span, target: { closest: () => null } });
  type('2000');

  // Compared here, as a failure would print the whole page.
  expect(strong.all('bounds')[0] === span).toBe(true);
  expect(greyed()).toEqual(['true']);
  strong.press('collapse');
  expect(strong.faces()).toHaveLength(2);
  type('1500');
  expect(greyed()).toEqual(['false']);
  type('2000');
  send(span, { type: 'focusout', currentTarget: { contains: () => false }, relatedTarget: null });
  expect(strong.all('held')).toHaveLength(0);
});

test('Tab out of a span box that takes the tint away leaves the focus on the button it reached', () => {
  storeOwnFilters([{ label: 'Strong', fragment: linkTo('cp1500- & shiny') }]);

  const strong = box(linkTo('filter(Strong)'));

  strong.press('open');

  const body = { matches: () => false };
  let focused: unknown = body;

  const crosses = () =>
    strong.all('drop').map((cross) => Object.assign(cross, { focus: () => (focused = cross) }) as unknown as Element);

  vi.stubGlobal('document', {
    body,
    hasFocus: () => true,
    querySelectorAll: (selector: string) => (selector.startsWith('.pill ') ? crosses() : []),

    // A browser moves the focus to the body as the button it is on goes.
    get activeElement() {
      return crosses().find((cross) => cross === focused) ?? body;
    },
  });

  const [span] = strong.all('bounds');
  const typing = (span as Element).getElementsByTagName('input')[0] as Element;
  const [reached] = crosses();

  send(span as Element, { type: 'focusin', currentTarget: span, target: { closest: () => null } });
  send(typing, { type: 'input', currentTarget: { value: '2000' } });
  focused = reached;
  send(span as Element, { type: 'focusout', currentTarget: { contains: () => false }, relatedTarget: reached });

  expect(strong.all('held')).toHaveLength(0);

  const [now] = crosses();

  expect(now === reached).toBe(false);
  expect(focused === now).toBe(true);
});

test('Collapse takes off the sort that opening the filter up put in the box', () => {
  const byCp = { sort: keys('cp') };

  storeOwnFilters([{ label: 'Best', fragment: linkTo('4*', byCp) }]);

  const best = box(linkTo('filter(Best)', byCp));
  const before = best.faces();

  best.press('open');
  expect(best.faces()).toContain('sort by !cp');
  best.press('collapse');
  expect(best.faces()).toEqual(before);
  expect(before).not.toContain('sort by !cp');
});

test('a ruled-out filter opened up keeps the results as they were, whatever a filter it rules out says', () => {
  storeOwnFilters([
    { label: 'Keepers', fragment: linkTo('shiny', { group: ['species'], sort: keys('cp') }) },
    { label: 'Transfer', fragment: linkTo('eevee & !filter(Keepers)') },
  ]);

  const transfer = box(linkTo('!filter(Transfer)'));

  transfer.press('open');
  expect(transfer.faces()).toEqual(['!eevee', '✓filter(Keepers)', 'group by nothing', 'sort by recent']);
  vi.advanceTimersByTime(AGAIN);
  transfer.press('collapse');
  expect(transfer.faces()).toEqual(['!filter(Transfer)']);
});

test('Collapse leaves a grouping typed in the box, though opening the filter up would have put the same there', () => {
  storeOwnFilters([
    { label: 'Keepers', fragment: linkTo('shiny', { group: ['species'], sort: keys('cp') }) },
    { label: 'Transfer', fragment: linkTo('eevee & !filter(Keepers)') },
  ]);

  const transfer = box(linkTo('!filter(Transfer)', { group: [] }));

  transfer.press('open');
  expect(transfer.faces()).toEqual(['!eevee', '✓filter(Keepers)', 'group by nothing', 'sort by recent']);
  vi.advanceTimersByTime(AGAIN);
  transfer.press('collapse');
  expect(transfer.faces()).toEqual(['!filter(Transfer)', 'group by nothing']);
});

test('the second press of a double click on a pill goes to that pill, though the tint going has moved it', () => {
  const nundo = box(linkTo('filter(Nundo)'));

  nundo.press('open');
  vi.advanceTimersByTime(AGAIN);

  const before = nundo.faces();
  const faces = () => nundo.all('face').map((one) => Object.assign(one, { click: () => press(one, 0) }));

  vi.stubGlobal('document', {
    ...document,
    querySelectorAll: (selector: string) => (selector === '.pills .face' ? faces() : []),
  });

  const [face] = faces();

  send(face as Element, { type: 'click', currentTarget: face, clientX: 100, clientY: 200, detail: 1 });
  expect(nundo.all('held')).toHaveLength(0);
  expect(nundo.pressedAgain(100, 200, 2)).toBe(false);
  expect(nundo.faces()).toEqual(before);
  expect(nundo.all('held')).toHaveLength(1);
});

test('the second press of a double click on ▾ or Collapse does nothing to what has moved under it', () => {
  const nundo = box(linkTo('filter(Nundo)'));

  nundo.press('open');
  expect(nundo.pressedAgain(100, 200, 2)).toBe(false);
  vi.advanceTimersByTime(AGAIN);
  nundo.press('collapse');
  expect(nundo.pressedAgain(100, 200, 2)).toBe(false);
});
