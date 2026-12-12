/**
 * `copyWhenReady` asks the clipboard while the press is fresh and hands it the text once it is worked out, and copies
 * the text once it is ready where the browser cannot take it that way.
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { copyWhenReady } from './dom.js';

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
