/**
 * Where the open page's own tab leads as it is pressed, since a browser adds a history entry for any address but the
 * one it is at.
 */

import { h } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { storeTool } from './integration-tools.js';
import { Nav } from './nav.js';
import { readFragment, toHash, type Page } from './router.js';
import { drawn, press } from './testing/drawn.js';
import { installFakeStorage } from './testing/storage.js';

vi.mock('./notices.js', () => ({ Notices: () => null }));
vi.mock('./phone.js', () => ({ Phone: () => null }));
vi.mock('./settings.js', () => ({ Settings: () => null }));

beforeEach(() => {
  installFakeStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Where the tab of `page` leads once it is pressed, with the page open and last at `query`. */
function ledTo(page: Page, query: string) {
  vi.stubGlobal('location', { hash: toHash(page, query) });
  readFragment();

  const tabs = [...drawn(h(Nav, { current: page, retry: undefined })).getElementsByTagName('a')];
  const own = tabs.find((tab) => tab.getAttribute('aria-current') === 'page');

  if (own === undefined) {
    throw new Error(`No tab is marked as open on ${page}.`);
  }

  press(own);

  return own.getAttribute('href');
}

test('the tab of the page open leads to its bare fragment', () => {
  expect(ledTo('search', 'q=A1_Tshiny')).toBe('#/search');
  expect(ledTo('integrations', '')).toBe('#/integrations');
});

test('the tab of Integrations leads to where it is at the tool last picked, and back to that from another', () => {
  storeTool('pgsharp');

  expect(ledTo('integrations', 'tab=pgsharp')).toBe('#/integrations?tab=pgsharp');
  expect(ledTo('integrations', 'tab=livepokemap')).toBe('#/integrations');
});

test('the tab of Integrations leads back to the list of tools from one a link opened, where none was ever picked', () => {
  expect(ledTo('integrations', 'tab=livepokemap')).toBe('#/integrations');
});
