/**
 * The event types that come round on a fixed weekly or seasonal cadence rather than being planned around, by
 * `eventType` slug, which is what both consumers key on: the stable ID, where the `heading` beside it is display text
 * upstream can reword without notice. Each carries the plural the trimmed `events.ics` names it by in the description
 * a subscriber sees, so adding a type here says so there too.
 *
 * Two of them: the Events page starts with these unticked, and the trimmed `events.ics` leaves them out so subscribing
 * does not put a Spotlight Hour into every week of your calendar. One list, so the two cannot drift.
 */
const RECURRING: ReadonlyMap<string, string> = new Map([
  ['pokemon-spotlight-hour', 'Spotlight Hours'],
  ['raid-hour', 'Raid Hours'],
  ['max-mondays', 'Max Mondays'],
  ['season', 'seasons'],
]);

/**
 * `readonly` because both consumers copy it rather than hold it, so a `push` into the export would be an extra type
 * for whichever had not read it yet. Bound to a name because an `export default` takes an expression, where `readonly`
 * would have to be asserted with an `as` rather than checked.
 */
const RECURRING_TYPES: readonly string[] = [...RECURRING.keys()];

export const RECURRING_NAMES: readonly string[] = [...RECURRING.values()];

export default RECURRING_TYPES;
