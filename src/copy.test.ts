/**
 * What a *Copy* button says of a copy that worked and of one the browser refused, and what it leaves the reader to copy
 * by hand, on a page drawn with the button alone.
 */

import { h, options } from 'preact';
import { beforeEach, expect, test, vi } from 'vitest';

import { useCopy } from './copy.js';
import { drawn } from './testing/drawn.js';

const dom = vi.hoisted(() => ({ copyText: vi.fn<(text: string) => Promise<boolean>>() }));

vi.mock('./dom.js', () => dom);

/** What was selected for the reader to copy, in order. */
let selected: string[];

beforeEach(() => {
  selected = [];
  vi.stubGlobal('HTMLTextAreaElement', vi.fn());
  vi.stubGlobal('getSelection', () => ({ selectAllChildren: (node: Element) => selected.push(node.textContent) }));
  vi.stubGlobal('navigator', { userAgent: 'Linux', maxTouchPoints: 0 });
});

/** A page with a *Copy* button for `text`, redrawn as soon as it changes, and what the button says now. */
function copying(text: string, already?: boolean) {
  let now = {} as ReturnType<typeof useCopy>;

  function Page() {
    now = useCopy(text, already);

    return h('code', { ref: now.ref }, text);
  }

  drawn(h(Page, {}));
  options.debounceRendering = (redraw) => redraw();

  return {
    copy: () => now.copy(),
    says: () => ({ label: now.label, refused: now.refused }),
  };
}

test('a copy that worked says so, and leaves nothing to copy by hand', async () => {
  dom.copyText.mockResolvedValue(true);

  const page = copying('shiny & 4*');

  await page.copy();

  expect(dom.copyText).toHaveBeenLastCalledWith('shiny & 4*');
  expect(page.says()).toEqual({ label: 'Copied', refused: false });
  expect(selected).toEqual([]);
});

test('a copy refused selects the text and says how to copy it, each time, until one works', async () => {
  dom.copyText.mockResolvedValue(false);

  const page = copying('shiny & 4*');

  await page.copy();
  await page.copy();

  expect(page.says()).toEqual({ label: 'Press Ctrl+C', refused: true });
  expect(selected).toEqual(['shiny & 4*', 'shiny & 4*']);

  dom.copyText.mockResolvedValue(true);
  await page.copy();

  expect(page.says()).toEqual({ label: 'Copied', refused: false });
  expect(selected).toHaveLength(2);
});

test('a button drawn for a text already copied says so, and one for a text refused has it selected', () => {
  expect(copying('shiny & 4*', true).says()).toEqual({ label: 'Copied', refused: false });
  expect(selected).toEqual([]);

  expect(copying('shiny & 4*', false).says()).toEqual({ label: 'Press Ctrl+C', refused: true });
  expect(selected).toEqual(['shiny & 4*']);
});
