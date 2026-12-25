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
