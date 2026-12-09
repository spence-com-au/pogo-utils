/**
 * What an event's notice says under its title. The start is matched by pattern rather than spelled out, `dayFmt`
 * following the reader's locale; the relative time is the `Date` the panel words when it draws, so these hold which
 * instant it is rather than the words Intl gives it.
 */

import { beforeEach, expect, test } from 'vitest';

import { coinBagReleaseStore } from './coin-bag/release-store.js';
import { eventNotice, SOURCES } from './notices.js';
import { pgsharpReleaseStore } from './pgsharp/release-store.js';
import { installFakeStorage } from './testing/storage.js';

import type { ReleaseStore } from './release-store.js';
import type { VendedRelease } from './release.js';

import type { ParsedEvent } from './event-schedule.js';

const event = (over: Partial<ParsedEvent>): ParsedEvent => ({
  eventID: 'community-day',
  name: 'Community Day',
  heading: 'Community Day',
  eventType: 'community-day',
  image: 'https://example.invalid/i.png',
  start: new Date('2026-11-15T14:00:00Z'),
  end: null,
  link: undefined,
  startHasZone: false,
  added: null,
  ...over,
});

test('an event says when the site first vended it, after when it starts', () => {
  const added = new Date('2026-11-09T04:18:09.675Z');

  expect(eventNotice(event({ added })).detail).toEqual([
    expect.stringMatching(/^Community Day · from \S/),
    ' · seen ',
    added,
  ]);
});

test('an event not yet stamped says nothing of when it was seen', () => {
  expect(eventNotice(event({})).detail).toEqual([expect.stringMatching(/^Community Day · from \S/)]);
});

test('an event with no start says so, and still says when it was seen', () => {
  const added = new Date('2026-11-09T04:18:09.675Z');

  expect(eventNotice(event({ start: null, added })).detail).toEqual([
    'Community Day · date unknown',
    ' · seen ',
    added,
  ]);
});

const release = (version: string, url: string): VendedRelease => ({
  version,
  url,
  firstSeen: '2026-10-12T16:00:59.536Z',
});

/** A store holding `current` while the reader has acknowledged `1.0`, so its release is news. */
function news(store: ReleaseStore, current: VendedRelease) {
  store.release = current;
  localStorage.setItem(store.acknowledgedKey, JSON.stringify('1.0'));
}

const acknowledged = (store: ReleaseStore): unknown =>
  JSON.parse(localStorage.getItem(store.acknowledgedKey) ?? 'null');

function source(index: number) {
  const found = SOURCES[index];

  if (!found) {
    throw new Error(`no source ${index}`);
  }

  return found;
}

const apk = release('1.272.2', 'https://dl.pgsharp.com/pgs1.272.2.apk');
const tag = release('r9', 'https://github.com/spence-com-au/pogo-utils/releases/tag/r9');

beforeEach(() => {
  installFakeStorage();
  pgsharpReleaseStore.release = null;
  coinBagReleaseStore.release = null;
});

test('a PGSharp release is an external notice that downloads the APK', () => {
  news(pgsharpReleaseStore, apk);

  expect(source(0).notices()).toEqual([
    {
      key: 'pgsharp:1.272.2',
      title: 'PGSharp 1.272.2',
      detail: ['Seen ', new Date(apk.firstSeen), ' · Download the APK'],
      href: apk.url,
      external: true,
      clear: expect.any(Function),
    },
  ]);
});

test('a Coin Bag release is an external notice that opens its page', () => {
  news(coinBagReleaseStore, tag);

  expect(source(1).notices()).toEqual([
    {
      key: 'coin-bag:r9',
      title: 'Coin Bag r9',
      detail: ['Seen ', new Date(tag.firstSeen), ' · See the release'],
      href: tag.url,
      external: true,
      clear: expect.any(Function),
    },
  ]);
});

test('each release source answers only its own store', () => {
  news(pgsharpReleaseStore, apk);

  expect(source(0).notices()).toHaveLength(1);
  expect(source(1).notices()).toEqual([]);
});

test.each([
  ['clearing a notice', (index: number) => source(index).notices()[0]?.clear()],
  ['clearing all', (index: number) => source(index).clearAll()],
])('%s acknowledges the release of its own store alone', (_, clear) => {
  for (const [index, store, current, other] of [
    [0, pgsharpReleaseStore, apk, coinBagReleaseStore],
    [1, coinBagReleaseStore, tag, pgsharpReleaseStore],
  ] as const) {
    news(pgsharpReleaseStore, apk);
    news(coinBagReleaseStore, tag);

    clear(index);

    expect(acknowledged(store)).toBe(current.version);
    expect(acknowledged(other)).toBe('1.0');
  }
});
