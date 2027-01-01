/**
 * `copyWhenReady` asks the clipboard while the press is fresh and hands it the text once it is worked out, and copies
 * the text once it is ready where the browser cannot take it that way. `copyText` falls back to a hidden textarea and
 * `execCommand` where the async Clipboard API is missing or refuses. `stepByArrow` takes a bare arrow alone, and leaves
 * the ones pressed in a box that scrolls to it. `showIn` scrolls a strip no further than it takes, with the strip's
 * `scroll-padding` beside the item.
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { copyText, copyWhenReady, showIn, stepByArrow } from './dom.js';

/** What reached the clipboard, through either way of writing to it. */
let copied: string[];

/** Each write, in the order the item was handed over and its text read. */
let calls: string[];

class FakeItem {
  readonly items: Record<string, Promise<Blob>>;

  constructor(items: Record<string, Promise<Blob>>) {
    this.items = items;
  }
}

beforeEach(() => {
  copied = [];
  calls = [];
  vi.stubGlobal('window', { isSecureContext: true });
  vi.stubGlobal('ClipboardItem', FakeItem);
  vi.stubGlobal('navigator', {
    clipboard: {
      async write([item]: FakeItem[]) {
        calls.push('write');

        const text = await (await item?.items['text/plain'])?.text();

        if (text !== undefined) {
          copied.push(text);
        }
      },
      async writeText(text: string) {
        calls.push('writeText');
        copied.push(text);
      },
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('the clipboard is asked before the text is ready, and given it once it is', async () => {
  let resolve: (text: string) => void = () => undefined;
  const done = copyWhenReady(new Promise((settle) => (resolve = settle)));

  expect(calls).toEqual(['write']);
  resolve('25&costume');
  expect(await done).toBe(true);
  expect(copied).toEqual(['25&costume']);
});

test('text that comes to nothing copies nothing', async () => {
  expect(await copyWhenReady(Promise.resolve(null))).toBe(false);
  expect(await copyWhenReady(Promise.reject(new Error('stopped')))).toBe(false);
  expect(copied).toEqual([]);
});

test('a browser that cannot take text still to come is given it once it is ready', async () => {
  vi.stubGlobal('ClipboardItem', undefined);

  expect(await copyWhenReady(Promise.resolve('25&costume'))).toBe(true);
  expect(calls).toEqual(['writeText']);
  expect(copied).toEqual(['25&costume']);
});

test('a clipboard write the browser refuses is copied again once the text is ready', async () => {
  vi.stubGlobal('navigator', {
    clipboard: {
      async write() {
        calls.push('write');
        throw new DOMException('gesture expired', 'NotAllowedError');
      },
      async writeText(text: string) {
        calls.push('writeText');
        copied.push(text);
      },
    },
  });

  expect(await copyWhenReady(Promise.resolve('25&costume'))).toBe(true);
  expect(calls).toEqual(['write', 'writeText']);
  expect(copied).toEqual(['25&costume']);
});

/**
 * A `document` whose `execCommand('copy')` answers `result`, and what it saw. `found` holds what the document has under
 * a selector, such as an open dialog.
 */
function stubLegacyCopy(result: boolean | Error, found: Record<string, unknown> = {}) {
  const seen = { value: undefined as string | undefined, attached: false, removed: false };

  vi.stubGlobal('document', {
    body: {
      appendChild() {
        seen.attached = true;
      },
      removeChild() {
        seen.removed = true;
      },
    },
    querySelector: (selector: string) => found[selector] ?? null,
    createElement: () => ({ focus() {}, select() {}, style: {}, value: '' }),
    execCommand(command: string) {
      expect(command).toBe('copy');

      if (result instanceof Error) {
        throw result;
      }

      return result;
    },
  });

  return seen;
}

test.each([
  ['an insecure origin', { isSecureContext: false }, undefined],
  ['a rejected `writeText`', { isSecureContext: true }, new Error('denied')],
])('%s copies through a hidden textarea', async (_name, window, rejection) => {
  vi.stubGlobal('window', window);
  vi.stubGlobal('navigator', {
    clipboard: {
      async writeText() {
        if (rejection) {
          throw rejection;
        }
      },
    },
  });

  const seen = stubLegacyCopy(true);

  expect(await copyText('25&costume')).toBe(true);
  expect(seen.attached && seen.removed).toBe(true);
});

test('a legacy copy with a dialog open copies from inside it, and gives the focus back', async () => {
  vi.stubGlobal('window', { isSecureContext: false });
  vi.stubGlobal('navigator', {});

  const order: string[] = [];

  const seen = stubLegacyCopy(true, {
    'dialog[open]': { appendChild: () => order.push('attached'), removeChild: () => order.push('removed') },
    ':focus-visible': { focus: () => order.push('focused') },
  });

  expect(await copyText('25&costume')).toBe(true);
  expect(order).toEqual(['attached', 'removed', 'focused']);
  expect(seen.attached).toBe(false);
});

test('a legacy copy that is refused or throws copies nothing', async () => {
  vi.stubGlobal('window', { isSecureContext: false });
  vi.stubGlobal('navigator', {});

  stubLegacyCopy(false);
  expect(await copyText('25&costume')).toBe(false);

  stubLegacyCopy(new Error('unsupported'));
  expect(await copyText('25&costume')).toBe(false);
});

/** The steps taken by a key pressed with `held` down, on something inside `box`. */
function steps(key: string, held: Partial<KeyboardEvent> = {}, box?: string) {
  const taken: number[] = [];
  const target = { closest: (selector: string) => (selector === box ? {} : null) };

  stepByArrow({ key, target, ...held } as unknown as KeyboardEvent, (by) => taken.push(by));

  return taken;
}

test('an arrow steps back or on, and no other key steps', () => {
  expect(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'Tab'].map((key) => steps(key))).toEqual([[-1], [1], [], []]);
});

test.each(['altKey', 'ctrlKey', 'metaKey', 'shiftKey'])('an arrow with `%s` held is left to the browser', (held) => {
  expect(steps('ArrowLeft', { [held]: true })).toEqual([]);
});

test('an arrow pressed in a box that scrolls is left to scroll it', () => {
  expect(steps('ArrowRight', {}, '.scroll')).toEqual([]);
});

test('an arrow that something in the dialog has answered takes no step', () => {
  expect(steps('ArrowRight', { defaultPrevented: true })).toEqual([]);
});

/**
 * How far a strip 300 pixels wide is scrolled once it shows the tab at `left`, 100 pixels wide, having been scrolled
 * `from` there and keeping `padding` beside what it scrolls to.
 */
function scrolled(left: number, { from = 0, padding = 'auto' } = {}) {
  // Both are placed by the page around them, so the strip's own place counts for nothing.
  const strip = {
    clientWidth: 300,
    offsetLeft: 8,
    scrollLeft: from,
    querySelector: () => ({ offsetLeft: 8 + left, offsetWidth: 100 }),
  };

  vi.stubGlobal('getComputedStyle', () => ({ scrollPaddingLeft: padding, scrollPaddingRight: padding }));
  showIn(strip as unknown as HTMLElement, '.tab');

  return strip.scrollLeft;
}

test('a tab in view already leaves its strip where it is', () => {
  expect(scrolled(150)).toBe(0);
  expect(scrolled(150, { from: 60 })).toBe(60);
});

test('a tab past either edge is scrolled to, and no further', () => {
  expect(scrolled(400)).toBe(200);
  expect(scrolled(100, { from: 250 })).toBe(100);
});

test('a strip with a `scroll-padding` shows that much of what is beside the tab as well', () => {
  expect(scrolled(400, { padding: '40px' })).toBe(240);
  expect(scrolled(100, { from: 250, padding: '40px' })).toBe(60);

  // In view as it is, but at the very end of what is.
  expect(scrolled(200, { padding: '40px' })).toBe(40);
});
