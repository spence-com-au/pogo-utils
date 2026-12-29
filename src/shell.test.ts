/** What the document is titled as the reader goes from a page to one that is loading, or that cannot be loaded. */

import { h, render } from 'preact';
import { useLayoutEffect } from 'preact/hooks';
import { expect, onTestFinished, test, vi } from 'vitest';

import { writeTitle } from './router.js';
import { Shell } from './shell.js';
import { drawn } from './testing/drawn.js';

vi.mock('./nav.js', () => ({ Nav: () => null }));
vi.mock('./phone.js', () => ({ ReadBar: () => null }));

/** One page that opens, one that is still loading and one that will not load. */
vi.mock('./page-chunks.js', () => ({
  PAGE_CHUNKS: {
    pokedex: async () => ({ default: Species }),
    events: () => new Promise(() => {}),
    map: () => Promise.reject(new Error('offline')),
  },
}));

function Species() {
  useLayoutEffect(() => writeTitle('pokedex', 'Pikachu'));

  return h('main', {});
}

test('no title is left behind from the page before, whether the next loads, fails or was here already', async () => {
  const browser = new EventTarget();

  vi.spyOn(console, 'error').mockReturnValue();
  vi.stubGlobal('addEventListener', browser.addEventListener.bind(browser));
  vi.stubGlobal('removeEventListener', browser.removeEventListener.bind(browser));
  vi.stubGlobal('window', {});
  vi.stubGlobal('navigator', { onLine: false });
  vi.stubGlobal('history', { state: null });
  vi.stubGlobal('document', { title: '', body: { dataset: {} }, querySelector: () => null });
  onTestFinished(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const page = drawn(h(Shell, {}));

  /** Goes to an address, answering the title as the page there is first drawn. */
  const go = (hash: string) => {
    location.hash = hash;
    browser.dispatchEvent(new Event('hashchange'));
    render(h(Shell, {}), page);

    return document.title;
  };

  /** Draws the shell again, which runs its effects, until the page says `said`. */
  const settled = (said: () => void) =>
    vi.waitFor(() => {
      render(h(Shell, {}), page);
      said();
    });

  expect(go('#/pokedex')).toBe('Pokédex');
  await settled(() => expect(document.title).toBe('Pikachu · Pokédex'));

  expect(go('#/events')).toBe('Events');
  expect(go('#/pokedex')).toBe('Pikachu · Pokédex');

  expect(go('#/map')).toBe('Map');
  await settled(() => expect(page.textContent).toMatch(/Could not load the Map page/));
  expect(document.title).toBe('Map');
});
