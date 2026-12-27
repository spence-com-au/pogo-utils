/**
 * How the site writes a date, a time or a number among its own words. The words are English whatever language the
 * browser is in, where a format given no locale follows the browser and puts two languages in one sentence: "Ends in 5
 * Tagen".
 */

/**
 * The locale to write in for a reader whose own is `own`, or the browser's where that is left out: theirs where it is
 * English, as Australia and the United States each write a date their own way, and otherwise Australia's on their own
 * 12-hour or 24-hour clock.
 */
export function englishFor(own?: string) {
  const { locale, hourCycle } = new Intl.DateTimeFormat(own, { hour: 'numeric' }).resolvedOptions();

  return /^en\b/.test(locale) ? own : `en-AU-u-hc-${hourCycle}`;
}

/** The locale for this browser, left undefined where it is English so that a format takes the browser's own. */
export const LOCALE = englishFor();

const zoneNow = () => new Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The computer's time zone as `followZone` last found it. */
let zone = zoneNow();

/**
 * Has every `dateFormat` write in the time zone the computer is in now, answering whether that is another than before,
 * as it is after a flight. A date with no zone of its own is then for the caller to read again.
 */
export function followZone() {
  const before = zone;

  zone = zoneNow();

  return zone !== before;
}

/**
 * A format in `LOCALE` for a page that can stay open while the computer changes its time zone. An `Intl.DateTimeFormat`
 * keeps the zone it was made in, where a `Date` follows the computer, so an hour read off the one and written by the
 * other is wrong.
 */
export function dateFormat(options: Intl.DateTimeFormatOptions) {
  const make = () => ({ zone, format: new Intl.DateTimeFormat(LOCALE, options) });
  let made = make();

  const current = () => {
    if (made.zone !== zone) {
      made = make();
    }

    return made.format;
  };

  return {
    format: (at: Date) => current().format(at),
    formatRange: (from: Date, to: Date) => current().formatRange(from, to),
    resolvedOptions: () => current().resolvedOptions(),
  };
}
