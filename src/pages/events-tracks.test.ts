/** What a bar on the Events page's Tracks view is called, read off the page as it is drawn. */

import { h } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import EventsPage from './events.js';
import { KEYS } from '../event-prefs.js';
import { eventStore } from '../event-store.js';
import { drawn } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';

beforeEach(() => {
  installFakeStorage();

  vi.stubGlobal('history', { state: null });
  vi.stubGlobal('window', {});

  // The page measures names on a canvas. This one draws nothing, so each is given a width by its length.
  vi.stubGlobal('document', {
    baseURI: 'https://example.invalid/',
    createElement: () => ({ getContext: () => null }),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A feed entry running now, for `days` more. */
const feedEvent = (eventID: string, days: number) => ({
  eventID,
  name: `Event ${eventID}`,
  eventType: 'event',
  heading: 'Events',
  link: 'https://example.invalid/',
  image: '',
  start: new Date(Date.now() - 86_400_000).toISOString(),
  end: new Date(Date.now() + days * 86_400_000).toISOString(),
});

test('the bar of a new event says so in its name and its title', async () => {
  const feed = [feedEvent('seen', 20), feedEvent('new', 20), feedEvent('short', 0.1)];

  vi.stubGlobal('fetch', async (url: string) => Response.json(url.endsWith('events-feed.json') ? feed : []));
  localStorage.setItem(KEYS.view, JSON.stringify('tracks'));
  localStorage.setItem(KEYS.seen, JSON.stringify({ through: null, ids: ['seen'] }));
  await eventStore.load();

  const bars = [...drawn(h(EventsPage, { query: '' })).getElementsByTagName('a')].filter((link) =>
    link.getAttribute('class')?.startsWith('bar '),
  );

  expect(bars.map((bar) => bar.textContent)).toEqual(['Event seen', 'Event new New', 'Event short New']);
  expect(bars.map((bar) => bar.getAttribute('title')?.endsWith(' · new'))).toEqual([false, true, true]);
});
