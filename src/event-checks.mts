/**
 * The rules `scripts/validate-gpx.mts` holds `data/events.json` to. Here rather than in the script for the reason
 * `src/gpx-checks.mts` is: the script's own top level reads the repository and exits the process as soon as it is
 * loaded.
 */

import { ended, HAS_ZONE } from './event-feed.ts';
import { icsDate } from './ics.mts';
import type { FeedEvent } from './types.js';

/**
 * Every way `events` falls short of what its readers need. The file is written by hand and nothing else reads its shape
 * before it merges, so a slip surfaces somewhere else, later:
 *
 * - A date-only `end` such as `"2026-12-31"` makes `ended` throw, and `prunable` maps it over every entry — so the
 *   unattended daily prune fails for all of them until someone fixes the one.
 * - The same entry is dropped from the calendar, `icsDate` having read it as null, while the page still shows it:
 *   `parseDate` takes a bare date as UTC midnight.
 * - A repeated `eventID` is overridden by the later entry in both merges, the earlier one vanishing without a word.
 *
 * Dates are held to the calendar's reading and the page's both, since neither is the stricter: `icsDate` refuses a
 * datetime with no seconds, which the page takes, and copies a zoneless one's digits out without checking their range,
 * so `"2026-07-18T25:00:00"` goes into the calendar while the page reads no date at all — and worse, a datetime whose
 * digits are out of range by one the clock rolls over (`"2026-04-31T…"`, `"T24:00:00"`) is read as a real instant by
 * the page while the calendar writes its original digits straight into `DTEND`. An `end` is held to `ended`'s reading
 * as well, which refuses what `Date.parse` cannot take once it is read as UTC−12. A reversed pair — `start` after
 * `end` — is refused too, since the calendar drops the VEVENT and the page draws a negative span. And `name` is held
 * to a non-empty string, which `escape(ev.name)` in `build-ics` and `ev.name.toLowerCase()` in the page's search both
 * take for granted.
 */
export function eventProblems(events: readonly FeedEvent[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();

  for (const event of events) {
    const { eventID } = event;

    if (typeof eventID !== 'string' || !eventID) {
      problems.push(`an event without an eventID: ${JSON.stringify(event)}`);
      continue;
    }

    if (seen.has(eventID)) {
      problems.push(`${eventID}: an earlier entry has this eventID, which this one would silently override`);
    }

    seen.add(eventID);

    if (typeof event.name !== 'string' || !event.name) {
      problems.push(`${eventID}: no name — the calendar's SUMMARY and the page's search both read one`);
    }

    for (const field of ['start', 'end'] as const) {
      const value = event[field];

      if (value !== null && !readable(value)) {
        problems.push(
          `${eventID}: ${field} "${value}" is not a datetime — expected one like "2026-12-31T23:59:59.000" or "…Z"`,
        );
      }
    }

    // Whether `ended` can read an `end` does not turn on the clock, so any instant will do. Skipped for one already
    // refused above, which would only say the same thing twice.
    if (event.end !== null && readable(event.end)) {
      try {
        ended(event, new Date(0));
      } catch (error) {
        problems.push(`${eventID}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    // DTEND before DTSTART makes the calendar refuse the VEVENT and the page draws it as a negative span, so a
    // reversed pair is refused here rather than after the merge. Compared as instants when both ends carry a zone and
    // when both float, since that is what `Date.parse` is on the same footing for; a pair that mixes the two is left
    // alone, no shared offset placing them.
    if (
      event.start !== null &&
      event.end !== null &&
      readable(event.start) &&
      readable(event.end) &&
      HAS_ZONE.test(event.start) === HAS_ZONE.test(event.end) &&
      Date.parse(event.start) > Date.parse(event.end)
    ) {
      problems.push(`${eventID}: start "${event.start}" is after end "${event.end}"`);
    }
  }

  return problems;
}

/** A feed datetime's calendar fields, as `src/ics.mts`'s `PARTS` reads them: year, month, day, hour, minute, second. */
const PARTS = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/;

/**
 * Whether both the calendar and the page can read `value`. The page's reader is `parseDate` in
 * `src/event-schedule.ts`, a `new Date` that is the same parse as `Date.parse`; it is not imported because that module
 * names its own imports by `.js`, which Node does not resolve to the `.ts` beside it.
 *
 * `icsDate` copies a zoneless datetime's digits out without checking their range, while `Date.parse` silently rolls
 * them over — `2026-04-31T...` for 1 May, `2026-02-30T...` for 2 March, `T24:00:00` for the next midnight — so a
 * naive datetime is round-tripped through `new Date` and refused when any of its fields moves.
 */
function readable(value: string): boolean {
  if (icsDate(value) === null || Number.isNaN(Date.parse(value))) {
    return false;
  }

  if (HAS_ZONE.test(value)) {
    return true;
  }

  const parts = PARTS.exec(value);

  if (!parts) {
    return false;
  }

  // `parts[1..6]` are typed `string | undefined` under `noUncheckedIndexedAccess`; a successful match has them all, and
  // `Number(undefined)` is `NaN` for a strict-equality compare that rejects the value anyway.
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  const hour = Number(parts[4]);
  const minute = Number(parts[5]);
  const second = Number(parts[6]);
  // Round-trip through UTC so the check does not depend on the machine's local time zone: a valid zoneless time inside
  // a daylight-saving spring-forward gap would otherwise be moved forward an hour by `new Date(…)` and reported as not
  // a datetime, where CI in UTC would pass it.
  const at = new Date(Date.UTC(year, month - 1, day, hour, minute, second));

  return (
    at.getUTCFullYear() === year &&
    at.getUTCMonth() === month - 1 &&
    at.getUTCDate() === day &&
    at.getUTCHours() === hour &&
    at.getUTCMinutes() === minute &&
    at.getUTCSeconds() === second
  );
}
