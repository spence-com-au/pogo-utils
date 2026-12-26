/** What each page marks as its main content, for the key a screen reader has to jump there. */

import { h } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { PAGE_CHUNKS } from '../page-chunks.js';
import { PAGES } from '../page-table.js';
import { drawn } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';

// Leaflet looks for a browser as it is loaded. The Map sets its popups up then, and draws with it once it is open.
vi.mock('leaflet', () => ({ Popup: { mergeOptions() {} } }));

beforeEach(() => {
  installFakeStorage();
  vi.stubGlobal('document', { baseURI: 'https://example.invalid/' });
  vi.stubGlobal('history', { state: null });
  vi.stubGlobal('HTMLElement', EventTarget);
  vi.stubGlobal('window', {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test.each(PAGES.map(({ name }) => name))('the %s page has one main region', async (name) => {
  const { default: Page } = await PAGE_CHUNKS[name]();

  expect(drawn(h(Page, { query: '' })).getElementsByTagName('main')).toHaveLength(1);
});
