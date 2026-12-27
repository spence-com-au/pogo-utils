/**
 * `keepScroll` against a history and a page that are fakes, the suite having no DOM. The history copies the last
 * entry's state to one a link makes, as the browser does, and the page holds `scrollY` to its own height, as a page not
 * drawn yet does.
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { keepScroll } from './scroll.js';

class FakeNavigation extends EventTarget {
  readonly #states: unknown[] = [undefined];
  #at = 0;

  get currentEntry() {
    return { index: this.#at, getState: () => this.#states[this.#at] };
  }

  updateCurrentEntry({ state }: { state: unknown }) {
    this.#states[this.#at] = state;
  }

  push() {
    this.#move('push', () => {
      this.#states.splice(this.#at + 1, Infinity, this.#states[this.#at]);
      this.#at += 1;
    });
  }

  replace() {
    this.#move('replace', () => (this.#states[this.#at] = undefined));
  }

  traverse(by: number) {
    this.#move('traverse', () => (this.#at += by));
  }

  #move(navigationType: string, move: () => void) {
    const from = this.currentEntry;

    this.dispatchEvent(new Event('navigate'));
    move();
    this.dispatchEvent(Object.assign(new Event('currententrychange'), { navigationType, from }));
  }
}

let navigation: FakeNavigation;

/** The furthest the page scrolls to, and what watches its height while something does, with the height it saw last. */
let furthest: number;
let grown: (() => void) | null;
let seen: number | null;

const scroll = (top: number) => vi.stubGlobal('scrollY', Math.min(top, furthest));

/** Draw the page at a height that scrolls as far as `to`, which nothing sees until the next frame. */
function lay(to: number) {
  furthest = to;
  scroll(scrollY);
}

/** Paint a frame, where the browser says that the height is not the one last seen. */
function frame() {
  if (furthest !== seen) {
    seen = furthest;
    grown?.();
  }
}

function draw(to: number) {
  lay(to);
  frame();
}

/** The state of the entry the reader is at, which the browser clears the Navigation API's own for as it is replaced. */
const hold = (state: unknown) =>
  vi.stubGlobal('history', {
    state,
    replaceState(this: { state: unknown }, next: unknown) {
      this.state = next;
      navigation.replace();
    },
  });

/** Open the document, as a first visit and a reload do. */
function open() {
  const page = new EventTarget();

  grown = null;
  vi.stubGlobal('window', { navigation });
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'hidden' }));
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('dispatchEvent', page.dispatchEvent.bind(page));
  draw(0);
  keepScroll({} as HTMLElement);
}

beforeEach(() => {
  vi.useFakeTimers();
  navigation = new FakeNavigation();
  vi.stubGlobal('navigation', navigation);
  hold(null);
  vi.stubGlobal('scrollY', 0);
  vi.stubGlobal('scrollTo', ({ top }: { top: number }) => scroll(top));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      readonly #callback: () => void;

      constructor(callback: () => void) {
        this.#callback = callback;
      }

      observe() {
        grown = this.#callback;
        seen = null;
      }

      disconnect() {
        grown = null;
      }
    },
  );

  open();
  draw(5000);
  scroll(3000);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Follow a link to a page that scrolls as far as the first, which is drawn after a moment with no page at all. */
function follow() {
  navigation.push();
  draw(0);
  draw(5000);
}

test('a page gone back to is scrolled to where the reader left it as it grows, and a new one starts at the top', () => {
  follow();
  expect(scrollY).toBe(0);

  scroll(1000);
  navigation.traverse(-1);
  draw(0);

  // The page writes its query as it opens, which clears the entry's state.
  navigation.replace();
  draw(2000);
  expect(scrollY).toBe(2000);
  draw(5000);
  expect(scrollY).toBe(3000);

  navigation.traverse(1);
  draw(0);
  draw(5000);
  expect(scrollY).toBe(1000);
});

test('a page gone back to is scrolled to its place where it is as tall as the one before it', () => {
  follow();
  navigation.traverse(-1);

  // The page being left is painted once more before the shell hears of the address and draws the other in its place.
  frame();
  dispatchEvent(new Event('hashchange'));
  lay(0);
  draw(5000);
  expect(scrollY).toBe(3000);

  // Not for a reader who has scrolled since.
  navigation.traverse(1);
  frame();
  dispatchEvent(new Event('wheel'));
  scroll(500);
  dispatchEvent(new Event('hashchange'));
  frame();
  expect(scrollY).toBe(500);
});

test('a reload returns to the same place', () => {
  document.dispatchEvent(new Event('visibilitychange'));
  open();
  draw(5000);

  expect(scrollY).toBe(3000);
});

test('a reload returns to the same place where the browser forgets what is written as the page goes', () => {
  // As Firefox, which is left with what was written before that, here also as the reader last looked at another tab.
  document.dispatchEvent(new Event('visibilitychange'));
  scroll(4000);
  dispatchEvent(new Event('beforeunload'));
  vi.stubGlobal('history', { state: history.state, replaceState() {} });
  vi.spyOn(navigation, 'updateCurrentEntry').mockImplementationOnce(() => {});
  document.dispatchEvent(new Event('visibilitychange'));
  open();
  draw(5000);
  expect(scrollY).toBe(4000);
});

test('a reader who scrolls before the page has loaded is not moved again', () => {
  follow();
  navigation.traverse(-1);
  draw(0);
  draw(2000);
  dispatchEvent(new Event('wheel'));
  scroll(500);
  draw(5000);
  expect(scrollY).toBe(500);

  dispatchEvent(new Event('pointerdown'));
  navigation.traverse(1);
  draw(0);
  draw(5000);
  navigation.traverse(-1);
  draw(0);
  draw(5000);
  expect(scrollY).toBe(500);
});

test('a link pasted before a page gone back to has loaded opens its page at the top', () => {
  follow();
  navigation.traverse(-1);
  draw(0);
  follow();

  expect(scrollY).toBe(0);
});

test('a page that takes too long to load is left where it is', () => {
  follow();
  navigation.traverse(-1);
  draw(0);
  vi.advanceTimersByTime(60_000);
  draw(5000);

  expect(scrollY).toBe(0);
});

test.each([
  ['the toolbar', []],
  ['a key', ['keydown']],
  ['a press', ['pointerdown', 'click']],
])('a page left again by %s before it has loaded keeps its place', (_, events) => {
  follow();
  navigation.traverse(-1);
  draw(0);
  draw(2000);
  events.forEach((type) => dispatchEvent(new Event(type)));
  navigation.traverse(1);
  draw(0);
  draw(5000);
  navigation.traverse(-1);
  draw(0);
  draw(5000);

  expect(scrollY).toBe(3000);
});

test('nothing is kept where the browser does not say which entry it is at', () => {
  // As WebKitGTK after Back and Forward past a `pushState`, where `updateCurrentEntry` throws.
  const update = vi.spyOn(navigation, 'updateCurrentEntry');

  vi.spyOn(navigation, 'currentEntry', 'get').mockReturnValue(null as never);
  navigation.dispatchEvent(new Event('navigate'));
  document.dispatchEvent(new Event('visibilitychange'));
  expect(update).not.toHaveBeenCalled();
});

test('a page brought back from memory at the top returns to its place', () => {
  document.dispatchEvent(new Event('visibilitychange'));

  // Safari says that the page is visible before it sends `pageshow`.
  scroll(0);
  Object.assign(document, { visibilityState: 'visible' });
  document.dispatchEvent(new Event('visibilitychange'));
  dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  frame();
  expect(scrollY).toBe(3000);
});

test('a tab thrown away returns to its place where the browser saves only `history.state` of its entry', () => {
  hold({ month: 24312 });
  document.dispatchEvent(new Event('visibilitychange'));
  expect(history.state).toEqual({ month: 24312, scroll: 3000 });

  navigation = new FakeNavigation();
  vi.stubGlobal('navigation', navigation);
  open();
  draw(5000);
  expect(scrollY).toBe(3000);
});

test('going back from what a page opened over itself moves nothing, and going back further does', () => {
  follow();
  scroll(1000);

  // A species opened from the Pokédex and stepped on from, which the grid beneath it follows.
  navigation.push();
  hold({ opened: true });
  scroll(4000);
  navigation.traverse(-1);
  draw(5000);
  expect(scrollY).toBe(4000);

  navigation.traverse(1);
  hold({ opened: true });
  navigation.traverse(-2);
  draw(0);
  draw(5000);
  expect(scrollY).toBe(3000);
});

test('a page uncovered before it has loaded goes to its own place, and one that has loaded is left where it is', () => {
  // Reloaded with the species open, further down than where it was opened, and shut at once.
  navigation.push();
  hold({ opened: true });
  scroll(4000);
  document.dispatchEvent(new Event('visibilitychange'));
  open();
  navigation.traverse(-1);
  draw(5000);
  expect(scrollY).toBe(3000);

  // Shut after it was back, and the page then scrolls itself.
  navigation.traverse(1);
  draw(5000);
  hold({ opened: true });
  navigation.traverse(-1);
  scroll(1000);
  draw(6000);
  expect(scrollY).toBe(1000);
});
