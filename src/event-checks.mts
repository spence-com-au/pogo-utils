/**
 * The rules `scripts/validate-gpx.mts` holds `data/events.json` to. Here rather than in the script for the reason
 * `src/gpx-checks.mts` is: the script's own top level reads the repository and exits the process as soon as it is
 * loaded.
 */

import { HAS_ZONE, type StampedEvent } from './event-feed.ts';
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
 * datetime with no seconds, which the page takes, and one whose fields roll over (`"2026-04-31T…"`, `"T24:00:00"`),
 * zoned or not, which the page reads as a real instant on the next day or month. A reversed pair — `start` after `end`
 * — is refused too, since the calendar drops the VEVENT and the page draws a negative span, and so is a pair that mixes
 * a zoned and a floating datetime, whose end the calendar writes some hours out. And `name` is held to a non-empty
 * string, which the calendar's `SUMMARY` in `ics.mts` and the page's search, `matches` in `event-store.ts`, both take
 * for granted. That search takes `eventType` and `heading` for strings too, and one entry without them would stop it
 * for every event.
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

    for (const field of ['eventType', 'heading'] as const) {
      if (typeof event[field] !== 'string') {
        problems.push(`${eventID}: no ${field} — the page's search reads one`);
      }
    }

    for (const field of ['start', 'end'] as const) {
      const value = event[field];

      if (value !== null && !readable(value)) {
        problems.push(
          `${eventID}: ${field} "${value}" is not a datetime — expected one like "2026-12-31T23:59:59.000" or "…Z"`,
        );
      }
    }

    // DTEND before DTSTART makes the calendar refuse the VEVENT and the page draws it as a negative span, so a
    // reversed pair is refused here rather than after the merge. Compared as instants only when both ends carry a zone
    // or both float, since that is what `Date.parse` is on the same footing for. A pair that mixes the two is refused
    // on its own account: RFC 5545 has `DTEND` float exactly when `DTSTART` does, so the calendar writes such an end
    // some hours out.
    if (event.start !== null && event.end !== null && readable(event.start) && readable(event.end)) {
      if (HAS_ZONE.test(event.start) !== HAS_ZONE.test(event.end)) {
        problems.push(`${eventID}: start "${event.start}" and end "${event.end}" mix a zoned and a floating time`);
      } else if (Date.parse(event.start) > Date.parse(event.end)) {
        problems.push(`${eventID}: start "${event.start}" is after end "${event.end}"`);
      }
    }
  }

  return problems;
}

/**
 * `event` as the vend adopts it into `data/events.json`, with the first of these dates that `eventProblems` has nothing
 * against:
 *
 * - Its own.
 * - Its start in the end's form, digit for digit, where one has a zone and the other floats. That can be some hours
 *   out, as the end `vevent` writes for such a pair can be, but with no start the page has an event yet to begin as
 *   happening now, and the calendar one of weeks as a moment at its end.
 * - The end without the start, then the start without the end. An adopted event with no end is one `prunable` reads as
 *   over, so the next prune takes it and the references to it.
 * - Neither, which leaves nothing to refuse: `vendable` gives every event the rest of what `eventProblems` asks for.
 */
export function adoptable(event: StampedEvent): StampedEvent {
  const { start, end } = event;
  const passing = [
    { start, end },
    { start: `${start}`.replace(HAS_ZONE, ''), end },
    { start: `${start}Z`, end },
    { start: null, end },
    { start, end: null },
  ].find((dates) => eventProblems([{ ...event, ...dates }]).length === 0);

  return { ...event, ...(passing ?? { start: null, end: null }) };
}

/**
 * Whether both the calendar and the page can read `value`. The page's reader is `parseDate` in
 * `src/event-schedule.ts`, a `new Date` that is the same parse as `Date.parse`; it is not imported because that module
 * names its own imports by `.js`, which Node does not resolve to the `.ts` beside it. `icsDate` carries the
 * rollover check, zoned or not, so this function has nothing to add past the two reads.
 */
function readable(value: string): boolean {
  return icsDate(value) !== null && !Number.isNaN(Date.parse(value));
}
