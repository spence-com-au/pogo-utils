/** The Cards view of the Events page on its own, handed what the page would hand it. */

import { h } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { loadPrefs } from '../event-prefs.js';
import { mergeEvents, type ParsedEvent } from '../event-schedule.js';
import { NOTHING_REVEALED } from '../event-store.js';
import { drawn, press } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';
import { cardsView } from './events-cards.js';

beforeEach(() => {
  installFakeStorage();
  vi.stubGlobal('document', {});
  vi.stubGlobal('CSS', { escape: (id: string) => id });
  onTestFinished(() => void vi.unstubAllGlobals());
});

const feedEvent = (name: string, from: number, to: number) => ({
  eventID: name.toLowerCase(),
  name,
  eventType: 'event',
  heading: 'Event',
  link: 'https://example.invalid/',
  image: '',
  start: `2099-01-${from}T10:00:00.000`,
  end: `2099-01-${to}T10:00:00.000`,
});

/** The view at noon on 15 January 2099, with an event that is over, two that are running and one yet to start. */
function view(handed: Partial<Parameters<typeof cardsView>[0]> = {}) {
  const { count, body, draws } = cardsView({
    events: mergeEvents(
      [feedEvent('Over', 10, 14), feedEvent('Long', 11, 30), feedEvent('Short', 12, 16), feedEvent('Next', 20, 21)],
      [],
    ),
    prefs: { ...loadPrefs(), seen: { through: null, ids: new Set(['long']) } },
    filter: {
      reveals: NOTHING_REVEALED,
      search: '',
      now: new Date(2099, 0, 15, 12),
      routeIndex: { next: { routes: 2, waypoints: 0, countries: ['Japan'] } },
    },
    onFold() {},
    onSeen() {},
    onDismiss() {},
    onUndismiss() {},
    onOnlyDismissed() {},
    generation: 1,
    folds: new Set(),
    isVisible: () => true,
    isUndoable: () => false,
    dismissedCount: 0,
    onlyDismissed: false,
    ...handed,
  });

  const page = drawn(h('main', null, h('p', null, count), body));
  const textOf = (tag: string) => [...page.getElementsByTagName(tag)].map((one) => one.textContent);

  return {
    textOf,
    draws,
    page,
    button: (label: string) =>
      [...page.getElementsByTagName('button')].find((one) =>
        [one.getAttribute('aria-label'), one.textContent].includes(label),
      ) as Element,
  };
}

test('the cards go under their status, the soonest to end first, leaving out an event that is over', () => {
  const { textOf, draws, page } = view();

  expect(textOf('p')[0]).toBe('3 events · 2 happening now');
  expect(textOf('h2')).toEqual(['Happening now 2', 'Upcoming 1']);
  expect(textOf('h3')).toEqual(['Short', 'Long', 'Next']);
  expect([...page.getElementsByTagName('a')].map((link) => link.getAttribute('href'))).toContain('#/map?event=next');
  expect(mergeEvents([feedEvent('Over', 10, 14), feedEvent('Next', 20, 21)], []).map(draws)).toEqual([false, true]);
});

test('a card hands back its event as it is dismissed, marked as seen or opened', () => {
  const [onDismiss, onSeen] = [vi.fn(), vi.fn()];
  const { button, page } = view({ onDismiss, onSeen });

  press(button('Dismiss “Long”'));
  expect(onDismiss).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'Long' }));

  press(button('New: mark “Short” as seen'));
  expect(onSeen).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Short' }));

  const open = (name: string) =>
    press(
      [...page.getElementsByTagName('a')].find((a) => a.getAttribute('aria-label') === `Open “${name}”`) as Element,
    );

  // Seen already, so there is nothing to acknowledge.
  open('Long');
  expect(onSeen).toHaveBeenCalledOnce();

  open('Next');
  expect(onSeen).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Next' }));
});

test('a card just dismissed offers only to undo that, and is not counted', () => {
  const onUndismiss = vi.fn();
  const isShort = ({ name }: ParsedEvent) => name === 'Short';
  const { button, textOf } = view({ onUndismiss, isVisible: (ev) => !isShort(ev), isUndoable: isShort });

  expect(textOf('p')[0]).toBe('2 events · 1 happening now');
  expect(textOf('h3')).toEqual(['Short', 'Long', 'Next']);
  expect(button('Dismiss “Short”')).toBeUndefined();

  press(button('Undo dismissing “Short”'));
  expect(onUndismiss).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'Short' }));
});

test('a press on a status folds it, and on the count of dismissed events narrows the cards to them', () => {
  const [onFold, onOnlyDismissed] = [vi.fn(), vi.fn()];
  const { button, page } = view({ folds: new Set(['upcoming']), dismissedCount: 4, onFold, onOnlyDismissed });

  const grids = [...page.getElementsByTagName('div')].filter((one) => one.getAttribute('id')?.startsWith('group-'));

  expect(grids.map((grid) => [grid.getAttribute('id'), grid.hasAttribute('hidden')])).toEqual([
    ['group-active', false],
    ['group-upcoming', true],
  ]);

  press(button('Upcoming 1'));
  expect(onFold).toHaveBeenCalledExactlyOnceWith('upcoming');

  press(button('4 dismissed'));
  expect(onOnlyDismissed).toHaveBeenCalledOnce();
});
