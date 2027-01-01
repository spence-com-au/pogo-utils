/** What the Events page's Cards view draws, without the page. */

import { Fragment, h } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { KEYS } from '../event-prefs.js';
import { NOTHING_REVEALED, type CardsFilter, type EventStore } from '../event-store.js';
import { drawn, press } from '../testing/drawn.js';
import { feedEvent, shownIn, storeOf } from '../testing/events.js';
import { installFakeStorage, type FakeStorage } from '../testing/storage.js';
import { cardsView } from './events-cards.js';
import { useFilters } from './events-filters.js';

let storage: FakeStorage;

beforeEach(() => {
  storage = installFakeStorage();
  vi.stubGlobal('window', {});
  onTestFinished(() => void vi.unstubAllGlobals());
});

/** The view drawn with its count over it: the count, and each heading with the names on the cards under it. */
function cardsOf(store: EventStore, filter?: Partial<CardsFilter>) {
  const root = drawn(
    h(() => {
      const filters = useFilters(store);
      const { count, body } = cardsView(store, shownIn(store, 'cards', filter, filters), filters);

      return h(Fragment, {}, h('p', {}, count), body);
    }, {}),
  );

  const grids = () => [...root.getElementsByTagName('div')].filter((one) => one.getAttribute('class') === 'grid enter');

  return {
    count: root.getElementsByTagName('p')[0]?.textContent,
    headings: [...root.getElementsByTagName('h2')],
    names: () => grids().map((grid) => [...grid.getElementsByTagName('h3')].map(({ textContent }) => textContent)),
    folded: () => grids().map((grid) => grid.hasAttribute('hidden')),
  };
}

test('each event is under its status, the nearest to now first, and those over or undated only once revealed', async () => {
  const running = { start: '2099-01-01T10:00:00.000' };
  const store = await storeOf(
    feedEvent('Ends Later', { ...running, end: '2099-01-20T10:00:00.000' }),
    feedEvent('Ends Sooner', { ...running, end: '2099-01-06T10:00:00.000' }),
    feedEvent('Over First', { ...running, end: '2099-01-02T10:00:00.000' }),
    feedEvent('Over Last', { ...running, end: '2099-01-04T10:00:00.000' }),
    feedEvent('To Come'),
    feedEvent('Undated', { start: null, end: null }),
  );

  const first = cardsOf(store);

  expect(first.count).toBe('3 events · 2 happening now');
  expect(first.names()).toEqual([['Ends Sooner', 'Ends Later'], ['To Come']]);

  const revealed = cardsOf(store, { reveals: { ...NOTHING_REVEALED, showPast: true, showUndated: true } });

  expect(revealed.headings.map(({ textContent }) => textContent)).toEqual([
    'Happening now 2',
    'Upcoming 1',
    'Date unknown 1',
    'Recently ended 2',
  ]);
  expect(revealed.names()).toEqual([
    ['Ends Sooner', 'Ends Later'],
    ['To Come'],
    ['Undated'],
    ['Over Last', 'Over First'],
  ]);
});

test('a heading folds its cards away for the next visit too, but not while a search narrows the page', async () => {
  const store = await storeOf(feedEvent('Kanto'));
  const fold = (heading?: Element) => press(heading?.firstChild as Element);

  const searched = cardsOf(store, { search: 'kanto' });

  fold(searched.headings[0]);
  expect(searched.folded()).toEqual([true]);
  expect(storage.getItem(KEYS.collapsed)).toBeNull();

  fold(cardsOf(store).headings[0]);
  expect(storage.getItem(KEYS.collapsed)).toBe('["upcoming"]');
  expect(cardsOf(store).folded()).toEqual([true]);
});
