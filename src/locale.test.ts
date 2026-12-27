/**
 * What a reader whose browser is not in English is shown. The modules loaded here write dates among words of their own,
 * and each is loaded as such a browser would load it, where a format given no locale takes the browser's.
 */

import { afterEach, expect, test, vi } from 'vitest';

import { englishFor } from './locale.js';

import type { ParsedEvent } from './event-schedule.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

/** Have every format given no locale take `own` from here on, as in a browser in that language. */
function browseIn(own: string) {
  const { DateTimeFormat, RelativeTimeFormat } = Intl;

  vi.resetModules();
  vi.stubGlobal(
    'Intl',
    Object.create(Intl, {
      DateTimeFormat: {
        value: class extends DateTimeFormat {
          constructor(locale: Intl.LocalesArgument = own, options?: Intl.DateTimeFormatOptions) {
            super(locale, options);
          }
        },
      },
      RelativeTimeFormat: {
        value: class extends RelativeTimeFormat {
          constructor(locale: Intl.LocalesArgument = own, options?: Intl.RelativeTimeFormatOptions) {
            super(locale, options);
          }
        },
      },
    }),
  );
}

const now = new Date(2026, 11, 15, 12);

const event: ParsedEvent = {
  eventID: 'made-up',
  name: 'Made-up event',
  heading: 'Event',
  eventType: 'event',
  image: '',
  start: new Date(2026, 11, 10, 6),
  end: new Date(2026, 11, 20, 18),
  link: undefined,
  startHasZone: false,
  added: null,
  renamedFrom: [],
};

/** The space ahead of am and pm is a narrow one in some versions of Intl's data and a plain one in others. */
const plain = (text: string) => text.replaceAll(/\s/g, ' ');

test.for([
  { own: 'de-DE', range: '10 Dec, 06:00 – 20 Dec, 18:00' },
  { own: 'ar-EG', range: '10 Dec, 6:00 am – 20 Dec, 6:00 pm' },
  { own: 'en-US', range: 'Dec 10, 6:00 AM – Dec 20, 6:00 PM' },
])('the dates and the time left are in English in a browser in $own', async ({ own, range }) => {
  browseIn(own);

  const { relative, timeRange } = await import('./event-schedule.js');
  const { eventNotice } = await import('./notices.js');

  expect(plain(timeRange(event, now))).toBe(range);
  expect(relative(new Date(2026, 11, 20, 18), now)).toBe('in 5 days');
  expect(eventNotice(event, new Date(2026, 11, 9)).detail).toEqual([`Event · from ${range.split(',')[0]}`]);
});

test.for([
  { own: 'de-DE', day: '10 Dec 2026' },
  { own: 'zh-CN', day: '10 Dec 2026' },
  { own: 'en-US', day: 'Dec 10, 2026' },
])('the day a Pokémon was caught or traded reads $day in a browser in $own', async ({ own, day }) => {
  browseIn(own);

  const { dayOf } = await import('./search/detail.js');

  expect(dayOf(new Date(2026, 11, 10, 12).getTime())).toBe(day);
});

/** German would have 123.456 and Egypt its own numerals, where India's English groups the digits its own way. */
test.for([
  { own: 'de-DE', count: '123,456' },
  { own: 'ar-EG', count: '123,456' },
  { own: 'en-IN', count: '1,23,456' },
])('a count reads $count in a browser in $own', ({ own, count }) => {
  expect((123456).toLocaleString(englishFor(own))).toBe(count);
});
