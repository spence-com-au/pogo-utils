/**
 * What a press of the open page's own tab does: what it adds to the browser's history, where Back is to leave the page,
 * and that it tries a page that failed to load again. And which tab the row scrolls to.
 */

import { h } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { showIn } from './dom.js';
import { storeTool } from './integration-tools.js';
import { Nav } from './nav.js';
import { readFragment, toHash, type Page } from './router.js';
import { drawn, send } from './testing/drawn.js';
import { installFakeStorage } from './testing/storage.js';

vi.mock('./dom.js', async (original) => ({ ...(await original<object>()), showIn: vi.fn() }));
vi.mock('./notices.js', () => ({ Notices: () => null }));
vi.mock('./phone.js', () => ({ Phone: () => null }));
vi.mock('./settings.js', () => ({ Settings: () => null }));

beforeEach(() => {
  installFakeStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The tab of `page` in the bar as it is drawn with that page open, and with `retry` where it failed to load. */
function tabOf(page: Page, retry?: () => void) {
  const tabs = [...drawn(h(Nav, { current: page, retry })).getElementsByTagName('a')];
  const own = tabs.find((tab) => tab.getAttribute('aria-current') === 'page');

  if (own === undefined) {
    throw new Error(`No tab is marked as open on ${page}.`);
  }

  return own;
}

/**
 * The address a press of `tab` puts over the history entry of `page` at `query`, or null where the press is left to the
 * browser, which adds an entry for the link. `held` is a key held meanwhile.
 */
function pressedAt(tab: Element, page: Page, query: string, held = {}) {
  const replace = vi.fn<(address: string) => void>();
  const preventDefault = vi.fn();

  vi.stubGlobal('location', { hash: toHash(page, query), replace });
  readFragment();
  send(tab, { type: 'click', detail: 1, preventDefault, ...held });

  expect(preventDefault).toHaveBeenCalledTimes(replace.mock.calls.length);

  return replace.mock.calls[0]?.[0] ?? null;
}

test('the tab of the page open is a link to its bare fragment', () => {
  const tab = tabOf('search');

  expect(tab.getAttribute('href')).toBe('#/search');
  expect(pressedAt(tab, 'search', 'q=A1_Tshiny')).toBeNull();
});

test('the tab of Integrations adds no entry at the tool last picked, and one at a tool a link opened', () => {
  storeTool('pgsharp');

  const tab = tabOf('integrations');

  expect(pressedAt(tab, 'integrations', 'tab=pgsharp')).toBe('#/integrations');
  expect(pressedAt(tab, 'integrations', 'tab=livepokemap')).toBeNull();
  expect(pressedAt(tab, 'integrations', 'tab=pgsharp')).toBe('#/integrations');
  expect(tab.getAttribute('href')).toBe('#/integrations');
});

test('the tab of Integrations adds an entry at a tool a link opened where none was ever picked', () => {
  expect(pressedAt(tabOf('integrations'), 'integrations', 'tab=livepokemap')).toBeNull();
});

test.each(['altKey', 'ctrlKey', 'metaKey', 'shiftKey'])('a press with `%s` held is left to the browser', (held) => {
  expect(pressedAt(tabOf('integrations'), 'integrations', '', { [held]: true })).toBeNull();
});

test('the row scrolls to the tab the keyboard reaches, and is left alone by the press of one', () => {
  const nav = tabOf('organise').parentNode as Element;

  send(nav, { type: 'focusin' });
  expect(showIn).toHaveBeenCalledExactlyOnceWith(nav, '.tab:focus-visible');
});

/** At an address the page is at already, which alone would have the shell load nothing. */
test.each([
  ['map', null],
  ['integrations', '#/integrations'],
] as const)('a press of the tab of %s tries that page again where it failed to load', (page, address) => {
  const retry = vi.fn();
  const tab = tabOf(page, retry);

  expect(retry).not.toHaveBeenCalled();
  expect(pressedAt(tab, page, '')).toBe(address);
  expect(retry).toHaveBeenCalledOnce();
});
