/** How the Events page's Calendar and Tracks views write a month, a day and a time of day. */

import { dateFormat } from '../locale.js';

export const monthFmt = dateFormat({ month: 'long', year: 'numeric' });
export const monthNameFmt = dateFormat({ month: 'long' });
export const dayFmt = dateFormat({ month: 'short', day: 'numeric' });
export const dayYearFmt = dateFormat({ month: 'short', day: 'numeric', year: 'numeric' });
export const weekdayFmt = dateFormat({ weekday: 'short' });
export const longDayFmt = dateFormat({ weekday: 'long', month: 'long', day: 'numeric' });
const hourFmt = dateFormat({ hour: 'numeric' });
const minuteFmt = dateFormat({ hour: 'numeric', minute: '2-digit' });

/**
 * The format for a time of day, leaving the minutes off on the hour — "6 am" rather than "6:00 am" — since nearly every
 * event starts and ends on one. Given both ends of a range, so that the two read in the same style. Only on a 12-hour
 * clock, whose am and pm say it is a time: on a 24-hour one the hour alone is a bare "20".
 */
export const clockFor = (...times: Date[]) =>
  hourFmt.resolvedOptions().hour12 === true && times.every((time) => time.getMinutes() === 0) ? hourFmt : minuteFmt;
