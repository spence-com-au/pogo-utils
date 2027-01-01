/** Which events the Events page shows, worked out without drawing it. */

import { beforeEach, expect, test } from 'vitest';

import { KEYS } from '../event-prefs.js';
import type { ParsedEvent } from '../event-schedule.js';
import { NOTHING_REVEALED, type EventStore } from '../event-store.js';
import { feedEvent, shownIn, storeOf } from '../testing/events.js';
import { installFakeStorage, type FakeStorage } from '../testing/storage.js';
import { shownOf, type Shown } from './events-shown.js';

let storage: FakeStorage;

beforeEach(() => {
  storage = installFakeStorage();
});

const names = (events: readonly ParsedEvent[]) => events.map(({ name }) => name);
const visible = (store: EventStore, { isVisible }: Shown) => names(store.events.filter(isVisible));

test('the count of new events narrows every view while there are some, and that of the dismissed only the cards', async () => {
  storage.setItem(KEYS.seen, JSON.stringify({ through: null, ids: ['Seen', 'Gone'] }));
  storage.setItem(KEYS.dismissed, JSON.stringify(['Gone']));

  const store = await storeOf(feedEvent('Seen'), feedEvent('New'), feedEvent('Gone'));
  const onlyNew = () => visible(store, shownIn(store, 'calendar', {}, { onlyNew: true }));

  expect(onlyNew()).toEqual(['New']);

  store.acknowledge(store.events);
  expect(onlyNew()).toEqual(['Seen', 'New']);

  expect(visible(store, shownIn(store, 'cards', {}, { onlyDismissed: true }))).toEqual(['Gone']);
  expect(visible(store, shownIn(store, 'calendar', {}, { onlyDismissed: true }))).toEqual(['Seen', 'New']);

  // None for the count to lead to, its event being of a type that has been turned off since.
  store.prefs.hiddenTypes.add('event');
  expect(shownIn(store, 'cards', {}, { onlyDismissed: true })).toMatchObject({ dismissedCount: 0, narrowed: false });
});

test('a card just dismissed is there to undo that, but not where the page shows it all the same', async () => {
  const store = await storeOf(feedEvent('One'), feedEvent('Two'));
  const undoable = new Set(['One']);

  const offered = (filter = {}, filters = {}) =>
    names(store.events.filter(shownIn(store, 'cards', filter, { undoable, ...filters }).isUndoable));

  store.prefs.dismissed.add('One');
  store.prefs.dismissed.add('Two');
  expect(offered()).toEqual(['One']);

  expect(offered({ reveals: { ...NOTHING_REVEALED, showHidden: true } })).toEqual([]);
  expect(offered({}, { onlyDismissed: true })).toEqual([]);
  expect(offered({ search: 'two' })).toEqual([]);

  store.undismiss({ eventID: 'One', renamedFrom: [] });
  expect(offered()).toEqual([]);
});

test('the matches a type filter hides are those nothing else does, and only the event a link landed on', async () => {
  storage.setItem(KEYS.hiddenTypes, JSON.stringify(['raid-day']));
  storage.setItem(KEYS.dismissed, JSON.stringify(['Kanto Three']));

  const raid = { eventType: 'raid-day' };
  const store = await storeOf(
    feedEvent('Kanto One'),
    feedEvent('Kanto Two', raid),
    feedEvent('Kanto Three', raid),
    feedEvent('Johto', raid),
  );

  const kanto = shownIn(store, 'cards', { search: 'kanto' });

  expect(names(kanto.hiddenByType)).toEqual(['Kanto Two']);
  expect(names(shownIn(store, 'cards').hiddenByType)).toEqual([]);

  const linked = shownOf(store, {
    view: 'cards',
    filter: kanto.filter,
    filters: { unhidden: new Set(), onlyNew: false, onlyDismissed: false, undoable: new Set() },
    isLinked: ({ name }) => name === 'Kanto One',
  });

  expect(visible(store, linked)).toEqual(['Kanto One']);
  expect(names(linked.hiddenByType)).toEqual([]);
});
