/** The Tracks view of the Events page on its own, handed what the page would hand it. */

import { h } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { loadPrefs } from '../event-prefs.js';
import { mergeEvents } from '../event-schedule.js';
import { NOTHING_REVEALED } from '../event-store.js';
import { drawn, press } from '../testing/drawn.js';
import { installFakeStorage } from '../testing/storage.js';
import { tracksView } from './events-tracks.js';

/** What the view has asked to be told the size of, and how it is told. */
let sized: { target: Element; report: (entries: readonly object[]) => void }[];

beforeEach(() => {
  installFakeStorage();
  sized = [];

  // Each name is given a width by its length, there being no canvas here to measure it on.
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly report: (entries: readonly object[]) => void;

      constructor(report: (entries: readonly object[]) => void) {
        this.report = report;
      }

      observe(target: Element) {
        sized.push({ target, report: this.report });
      }
    },
  );
  onTestFinished(() => void vi.unstubAllGlobals());
});

const feedEvent = (name: string, eventType: string, from: number, to: number) => ({
  eventID: name.toLowerCase().replaceAll(' ', '-'),
  name,
  eventType,
  heading: eventType,
  link: 'https://example.invalid/',
  image: '',
  start: `2099-01-${from}T00:00:00.000`,
  end: `2099-01-${to}T00:00:00.000`,
});

/** The view at noon on 10 January 2099, which starts it on the 8th, a day being 40px wide. */
function view(handed: Partial<Parameters<typeof tracksView>[0]> = {}) {
  const { count, body, draws } = tracksView({
    events: mergeEvents(
      [
        feedEvent('Raids', 'raid-day', 11, 21),
        feedEvent('More raids', 'raid-day', 12, 22),
        feedEvent('Festival', 'event', 10, 20),
        feedEvent('Pass', 'go-pass', 10, 20),
      ],
      [],
    ),
    prefs: { ...loadPrefs(), hiddenTypes: new Set(), seen: { through: null, ids: new Set(['raids']) } },
    filter: { reveals: NOTHING_REVEALED, search: '', now: new Date(2099, 0, 10, 12) },
    onSeen() {},
    onTextScale() {},
    generation: 1,
    hidden: new Set(),
    carried: new Set(['raid-day', 'event', 'go-pass']),
    isVisible: () => true,
    textScale: 1,
    ...handed,
  });

  const page = drawn(h('main', null, h('p', null, count), body));

  const withClass = (tag: string, name: string) =>
    [...page.getElementsByTagName(tag)].filter((one) => one.getAttribute('class')?.split(' ').includes(name));

  return {
    draws,
    withClass,
    count: page.getElementsByTagName('p')[0]?.textContent,
    bars: () => withClass('a', 'bar').map((bar) => bar.textContent),
  };
}

test('each type has a row of its bars, and the count says what has none', () => {
  const { bars, count, draws, withClass } = view();

  expect(withClass('div', 'track-label').map((label) => label.textContent)).toEqual(['Events', 'Raid Day']);
  expect(bars()).toEqual(['Festival New', 'Raids', 'More raids New']);
  expect(count).toBe('3 events · 1 more in Cards');

  expect(
    mergeEvents([feedEvent('Raids', 'raid-day', 11, 21), feedEvent('Pass', 'go-pass', 12, 13)], []).map(draws),
  ).toEqual([true, false]);
});

test('a type that is hidden has no row', () => {
  const { bars, withClass } = view({ hidden: new Set(['raid-day']), isVisible: (ev) => ev.eventType !== 'raid-day' });

  expect(withClass('div', 'track-label').map((label) => label.textContent)).toEqual(['Events']);
  expect(bars()).toEqual(['Festival New']);
});

test('opening a bar hands back its event as seen', () => {
  const onSeen = vi.fn();
  const [festival, raids] = view({ onSeen }).withClass('a', 'bar') as [Element, Element];

  // Seen already, so there is nothing to acknowledge.
  press(raids);
  expect(onSeen).not.toHaveBeenCalled();

  press(festival);
  expect(onSeen).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'Festival' }));
});

test('the view says how large its text is drawn, and a name then longer than its bar goes beside it', () => {
  const onTextScale = vi.fn();

  const besideAt = (textScale: number) =>
    view({ onTextScale, textScale })
      .withClass('span', 'beside')
      .map((name) => name.textContent);

  expect(besideAt(1)).toEqual([]);

  const [{ target, report }] = sized as [(typeof sized)[0]];

  // A letter is 11px wide here at the size the stylesheet gives.
  report([{ target, contentRect: { width: target.textContent.length * 44 } }]);
  expect(onTextScale).toHaveBeenCalledExactlyOnceWith(4);

  // Each bar is 400px long, and only this name's ten letters of 44px are longer.
  expect(besideAt(4)).toEqual(['More raids']);
});
