/** What the Events page's filters panel says and saves, and what a visit's own filters are left at. */

import { Fragment, h, render } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { KEYS } from '../event-prefs.js';
import type { ParsedEvent } from '../event-schedule.js';
import { NOTHING_REVEALED, type EventStore } from '../event-store.js';
import { drawn, press } from '../testing/drawn.js';
import { feedEvent, shownIn, storeOf } from '../testing/events.js';
import { installFakeStorage, type FakeStorage } from '../testing/storage.js';
import { FiltersPanel, useFilters, type Filters } from './events-filters.js';

let storage: FakeStorage;

beforeEach(() => {
  storage = installFakeStorage();
  vi.stubGlobal('window', {});
  onTestFinished(() => void vi.unstubAllGlobals());
});

/** The panel over `store`'s events on the cards view, once a link has landed on `linked` where that is given. */
function panelOf(store: EventStore, linked?: ParsedEvent) {
  let filters: Filters | undefined;

  const Panel = () => {
    filters = useFilters(store);

    const { hidden } = shownIn(store, 'cards', { unhidden: filters.unhidden });

    return h(
      Fragment,
      {},
      h('button', { onClick: () => linked && filters?.showLinked(linked) }),
      h(FiltersPanel, { store, filters, hidden, view: 'cards', open: true }),
    );
  };

  const root = drawn(h(Panel, {}));

  press(root.firstChild as Element);

  const chips = () =>
    [...root.getElementsByTagName('button')].filter((one) => one.getAttribute('class')?.startsWith('chip'));

  return {
    chips: () => chips().map((one) => [one.textContent, one.getAttribute('aria-pressed') === 'true']),
    press: (label: string) => press(chips().find((one) => one.textContent === label) as Element),

    /** The visit's filters once the page is drawn again, which its effects run ahead of. */
    filters: () => {
      render(h(Panel, {}), root);
      render(h(Panel, {}), root);

      return filters;
    },
  };
}

test('a chip has the name of its type, or the type itself while no event names it, in order of what it says', async () => {
  const store = await storeOf(
    feedEvent('One', { eventType: 'zygarde', heading: '' }),
    feedEvent('Two', { eventType: 'research', heading: '' }),
    feedEvent('Three', { eventType: 'research', heading: 'Research' }),
    feedEvent('Four', { eventType: 'season', heading: 'Season' }),
  );

  expect(panelOf(store).chips()).toEqual([
    ['Research', true],

    // Off on a first visit, as the recurring types are.
    ['Season', false],
    ['zygarde', true],
    ['Ended', false],
    ['Undated', false],
    ['Dismissed', false],
  ]);
});

test('a type on for this visit alone goes off again with nothing saved, and is saved as on by a press after', async () => {
  const store = await storeOf(feedEvent('Raid Hour', { eventType: 'raid-hour', heading: 'Raid Hour' }));
  const panel = panelOf(store, store.events[0]);
  const isOn = () => panel.chips()[0]?.[1];

  expect(isOn()).toBe(true);

  panel.press('Raid Hour');
  expect(isOn()).toBe(false);
  expect(storage.getItem(KEYS.hiddenTypes)).toBeNull();

  panel.press('Raid Hour');
  panel.filters();
  expect(isOn()).toBe(true);
  expect(JSON.parse(storage.getItem(KEYS.hiddenTypes) ?? '[]')).not.toContain('raid-hour');
});

test('a link lets its event through whatever hides it, until an import writes over what is saved', async () => {
  storage.setItem(KEYS.dismissed, JSON.stringify(['Over']));
  vi.useFakeTimers({ now: new Date(2099, 0, 20), toFake: ['Date'] });
  onTestFinished(() => void vi.useRealTimers());

  const store = await storeOf(feedEvent('Over', { eventType: 'season' }));
  const panel = panelOf(store, store.events[0]);

  expect(panel.filters()).toMatchObject({
    reveals: { showPast: true, showUndated: false, showHidden: true },
    unhidden: new Set(['season']),
  });

  store.restored();
  expect(panel.filters()).toMatchObject({ reveals: NOTHING_REVEALED, unhidden: new Set() });
});
