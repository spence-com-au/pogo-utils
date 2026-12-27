/**
 * The files a page has nothing to show without, on a connection that has died with nothing noticing: each is given up
 * after a while, so the page can say so, rather than waited on for as long as the browser holds out.
 */

import { afterEach, expect, test, vi } from 'vitest';

import { gameData } from './core/browser/fetch.js';
import { PATIENCE_MS } from './core/fetch-ok.mts';
import { fetchEvents } from './event-store.js';
import { loadManifest } from './gpx.js';
import { loadTable } from './pokedex/tables.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test.each([
  ['a list of events', () => fetchEvents('data/events-feed.json')],
  ['the game master', () => gameData()],
  ['the list of route files', () => loadManifest()],
  ['a table a page waits for', () => loadTable('data/pokemon-types.json', PATIENCE_MS)],
])('%s that never arrives is given up', async (_what, load) => {
  const timeout = AbortSignal.timeout.bind(AbortSignal);

  // A second passes as a millisecond.
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => timeout(ms / 1000));
  vi.stubGlobal(
    'fetch',
    (_url: string, { signal }: RequestInit = {}) =>
      new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason))),
  );

  const waited = new Promise((resolve) => setTimeout(resolve, 500, 'still waiting'));

  await expect(Promise.race([load(), waited])).rejects.toThrow(/timeout/);
  expect(AbortSignal.timeout).toHaveBeenCalledWith(PATIENCE_MS);
});
