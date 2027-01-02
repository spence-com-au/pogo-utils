/**
 * The event feed, shared by the parts that read it: `scripts/vend-feed.mts` copies upstream into `VENDED_EVENTS`,
 * `src/event-store.ts` and `scripts/build-ics.mts` each merge that copy with this repository's own list,
 * `scripts/prune-events.mts` drops the entries `prunable` says are over, `scripts/validate-gpx.mts` reads both lists
 * for the IDs a route may name, and the `find-missing-events` skill audits upstream and this repository's list against
 * pokemongo.com's announcements.
 */

import { byCodeUnit } from './code-unit.ts';
import type { FeedEvent, RouteCounts } from './types.js';

/**
 * ScrapedDuck's JSON mirror of Leek Duck. `scripts/vend-feed.mts` fetches it, and so does the `find-missing-events`
 * skill, which audits the live mirror rather than the vended copy; no browser reaches it.
 */
export const UPSTREAM_URL = 'https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data/events.json';

/**
 * The committed copy of the upstream list. Committed rather than fetched per visit so the page and the calendar cannot
 * disagree, and because `git log -p` over it is the history ScrapedDuck does not keep — its `data` branch is a single
 * force-pushed commit.
 */
export const VENDED_EVENTS = 'data/events-feed.json';

/** This repository's own events, in the feed's shape, overriding a feed entry of the same `eventID`. */
export const LOCAL_EVENTS = 'data/events.json';

/**
 * Whether a feed datetime carries a zone. A naive datetime ("2026-09-21T06:00:00.000") is 6am on every wall clock
 * worldwide; one that carries a zone ("…T20:00:00.000Z") is a single instant.
 *
 * Tested against the string rather than through a `Date`, which anchors a naive datetime to the machine's timezone — a
 * calendar built on a CI runner would move every local event by the offset between there and here.
 */
export const HAS_ZONE = /[zZ]|[+-]\d{2}:?\d{2}$/;

/** An absolute `http:` or `https:` URL, matched case-insensitively as a browser parses a scheme. */
const WEB_URL = /^https?:\/\//i;

/**
 * The feed's `link` if it is a web URL, otherwise undefined. It becomes an `href` on this site — the card's overlay and
 * both views' bars — and a `URL:` in the published calendar, which a subscriber's client draws as a link where nothing
 * here can withdraw it. The feed is refetched from a third party without review, so a `javascript:` or `data:` URL, by
 * misconfiguration or compromise, is dropped rather than published: the event goes out without a link. The reasoning
 * `releaseFromApk` gives for its APK URL, and checked the same way, on the string as given, since that is what a
 * browser or a calendar will follow. Matched on the string rather than through a `URL` for the same reason too: this
 * project declares neither the browser's globals nor Node's.
 */
export function webLink(link: unknown): string | undefined {
  return typeof link === 'string' && WEB_URL.test(link) ? link : undefined;
}

/**
 * Whether an event is over everywhere by `now`. A naive end has passed everywhere only once it has passed at UTC−12,
 * the last zone to reach it, which is what reading it *as* `-12:00` says. An event with no announced end has not ended.
 */
export function ended({ end }: Pick<FeedEvent, 'end'>, now: Date) {
  if (!end) {
    return false;
  }

  const over = Date.parse(HAS_ZONE.test(end) ? end : `${end}-12:00`);

  /*
   * Refused rather than read as "not over", which is what `NaN` compares as and would keep the entry for good. A
   * date-only `end` reaches this: `2026-12-31-12:00` is not a datetime `Date.parse` will take.
   */
  if (Number.isNaN(over)) {
    throw new Error(`end "${end}" is not a datetime — expected one like "2026-12-31T23:59:59.000" or "…Z"`);
  }

  return over < now.getTime();
}

/**
 * Which of `local`'s `eventID`s are over everywhere by `now` *and* that removing would actually remove.
 *
 * The second half is what a reading of `ended` alone gets wrong: `local` *overrides* a feed entry of the same ID rather
 * than being the only source of one, so dropping an entry `vended` also carries uncovers upstream's copy — usually an
 * undated card with no route count, ScrapedDuck having joined the dates in from a feed that drops them first.
 *
 * An adopted entry with no `end` counts as over too. It is one the feed never dated, and the feed dropping it is the
 * only end it will ever get, so reading it through `ended` alone would keep it, and every reference to it, for good.
 */
export function prunable(
  local: readonly Pick<StampedEvent, 'adopted' | 'end' | 'eventID'>[],
  vended: readonly Pick<FeedEvent, 'eventID'>[],
  now: Date,
) {
  const carried = new Set(vended.map((event) => event.eventID));
  const over = (event: (typeof local)[number]) => (event.adopted && !event.end) || ended(event, now);

  return new Set(local.filter((event) => over(event) && !carried.has(event.eventID)).map((event) => event.eventID));
}

/** A previous vend's `start` and `end` for one event, as `datesOf` gathers them for `vendable` to carry forward. */
export interface FeedDates {
  start: string | null;
  end: string | null;
}

/** The `start` and `end` each event in `events` carries, by `eventID`. */
export function datesOf(events: readonly Pick<FeedEvent, 'eventID' | 'start' | 'end'>[]) {
  return new Map(events.map(({ eventID, start, end }) => [eventID, { start, end }] as const));
}

/** A feed field as text, empty where the feed sent anything else. */
const text = (value: unknown) => (typeof value === 'string' ? value : '');

/**
 * The feed as this repository keeps it: every event cut down to the fields it reads, ordered by `eventID`, with any
 * `start` or `end` the upstream has nulled since filled in from `previous` — keyed by `eventID`, as `datesOf` builds
 * it from the committed copy.
 *
 * All three keep the committed copy quiet. ScrapedDuck re-scrapes every ten minutes, so a reworded `extraData` blurb
 * or a rehosted image would be a diff saying nothing; and it blanks an event's dates to `null` somewhere between a few
 * hours and a day after the event ends, so letting that overwrite the previous copy's dates would file the event under
 * "Date unknown" on the Events page and withdraw it from `events.ics`, between it ending and the daily prune dropping
 * it. The carry-forward handles each date independently, since upstream can reach either on its own; an event that
 * was always undated — one announced before it is scheduled — comes out dateless, since the previous copy's nulls
 * are all it has to fall back on.
 *
 * Throwing beats writing what it was given, on every count. An empty list is what a broken scrape looks like, and
 * writing one would empty the page and the calendar until the next good run; an event with no `eventID` has nothing
 * for either merge to key on, both `mergeEvents` and `build-ics.mts` keying a `Map` on it; and one whose `name` is not
 * a string throws in `ics.mts`'s `escape`, failing every build, and in the page's search, both calling string methods
 * on it. The previous copy is committed, so a refusal here leaves the pages serving what they already held.
 *
 * An empty name or a missing type is not worth that, since a refusal holds back every other event with it. So an empty
 * `name` becomes the `eventID`, an `eventType` that is empty or not a string the feed's own generic one, `event`, and a
 * `heading` that is not a string an empty one, which the page draws as the type.
 */
export function vendable(raw: unknown, previous: ReadonlyMap<string, FeedDates> = new Map()): FeedEvent[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('not a non-empty list of events');
  }

  const events = raw.map((ev: FeedEvent): FeedEvent => {
    if (typeof ev?.eventID !== 'string' || !ev.eventID) {
      throw new Error(`an event without an eventID: ${JSON.stringify(ev)}`);
    }

    if (typeof ev.name !== 'string') {
      throw new Error(`an event without a name: ${JSON.stringify(ev)}`);
    }

    const held = previous.get(ev.eventID);

    /*
     * Written out key by key rather than picked through a list of names, so the return annotation is what requires all
     * eight: a field added to `FeedEvent` fails to compile here until it is carried.
     */
    return {
      eventID: ev.eventID,
      name: ev.name || ev.eventID,
      eventType: text(ev.eventType) || 'event',
      heading: text(ev.heading),
      link: ev.link,
      image: ev.image,
      start: ev.start ?? held?.start ?? null,
      end: ev.end ?? held?.end ?? null,
    };
  });

  return events.sort((a, b) => byCodeUnit(a.eventID, b.eventID));
}

/**
 * A feed entry as this repository keeps it: the eight upstream fields, and the instant it was first vended.
 *
 * `added` is what lets a browser record "seen everything up to here" as one instant rather than as one ID per event —
 * the feed carries no published date of its own. Optional because `data/events.json` is written by hand and an entry
 * arrives there without one, until the Vend workflow's next run stamps it; a reader treats an unstamped event the way
 * it treated every event before there were stamps, by its ID.
 *
 * `adopted` marks an entry `scripts/vend-feed.mts` copied into `data/events.json` when the feed dropped it, as opposed
 * to one written by hand. A hand-written entry overrides the feed for good, but an adopted one only stands in while
 * the feed lacks it, so the vend removes it once the feed lists its `eventID` again, and upstream's corrections show.
 *
 * `renamedFrom` is every `eventID` the event was listed under before, oldest first, as `renames` pairs them. A browser
 * saves a dismissal or a seen event by the first of them, and reads them all to know one saved by another and to follow
 * a link that names one.
 */
export type StampedEvent = FeedEvent & { added?: string; adopted?: true; renamedFrom?: string[] };

/** The `added` each stamped entry carries, by `eventID`. */
export function stampsOf(events: readonly Pick<StampedEvent, 'eventID' | 'added'>[]) {
  return new Map(events.flatMap((ev) => (ev.added ? [[ev.eventID, ev.added] as const] : [])));
}

/**
 * The `previous` entry each event in `vended` renames, by the new `eventID`.
 *
 * Leek Duck lists a placeholder such as `max-battle-day-january-2027` and renames it once the featured Pokémon is
 * announced, as `gigantamax-toxtricity-max-battle-day-2027` in `8b33d158`. Keyed by ID, the reveal would read as an
 * event the reader has never seen, so the vend gives the renamed entry the placeholder's stamp and `renamedFrom`, and
 * points the GPX references to the placeholder at it. A rename is an ID the feed has dropped and one it has just listed
 * with the same `eventType`, `start` and `end`, paired only when they are the one of each to share them: two
 * placeholders on one day could not be told apart.
 */
export function renames<T extends Pick<StampedEvent, 'eventID' | 'eventType' | 'start' | 'end'>>(
  previous: readonly T[],
  vended: readonly Pick<FeedEvent, 'eventID' | 'eventType' | 'start' | 'end'>[],
) {
  const was = new Set(previous.map((ev) => ev.eventID));
  const now = new Set(vended.map((ev) => ev.eventID));
  const dropped = bySlot(previous.filter((ev) => !now.has(ev.eventID)));
  const listed = bySlot(vended.filter((ev) => !was.has(ev.eventID)));

  return new Map(
    [...listed].flatMap(([slot, ev]) => {
      const old = dropped.get(slot);

      return old ? [[ev.eventID, old] as const] : [];
    }),
  );
}

/**
 * Each event with its `renamedFrom`: the one its entry in `previous` carried, or for an event `renamed` names, the old
 * entry's with the old ID after it, so a placeholder renamed twice keeps both. Left off an event never renamed, so the
 * committed file carries the field only where it says something.
 */
export function withRenames<T extends Pick<StampedEvent, 'eventID'>>(
  events: readonly T[],
  previous: readonly Pick<StampedEvent, 'eventID' | 'renamedFrom'>[],
  renamed: ReadonlyMap<string, Pick<StampedEvent, 'eventID' | 'renamedFrom'>>,
) {
  const held = new Map(previous.map((ev) => [ev.eventID, ev.renamedFrom]));

  return events.map((ev): T & Pick<StampedEvent, 'renamedFrom'> => {
    const old = renamed.get(ev.eventID);
    const from = old ? [...(old.renamedFrom ?? []), old.eventID] : held.get(ev.eventID);

    return from ? { ...ev, renamedFrom: from } : ev;
  });
}

/**
 * Our override of `old` as one of `renamed`, the feed entry that replaced it. A field we changed stays as it is, while
 * one that only repeats the old entry's takes the new one's. A rename is usually a reveal, and our copy of the old name
 * would hide the one announced, or another event altogether where `renames` paired two that were not the same. The type
 * and dates need no such care, both entries having the same. `renamedFrom` is written out for when the feed drops the
 * event and ours is the only entry left.
 *
 * With `old` undefined, as for an override that merged once the old entry had gone, nothing says what ours repeats, so
 * every field stays.
 */
export function moveOverride(ours: StampedEvent, old: FeedEvent | undefined, renamed: StampedEvent): StampedEvent {
  const follow = (field: 'heading' | 'image' | 'link' | 'name') =>
    ours[field] === old?.[field] ? renamed[field] : ours[field];

  return {
    ...ours,
    eventID: renamed.eventID,
    name: follow('name'),
    heading: follow('heading'),
    link: follow('link'),
    image: follow('image'),
    renamedFrom: renamed.renamedFrom,
  };
}

/** Each dated event in `events` by its type and dates, leaving out a slot two of them share. */
function bySlot<T extends Pick<FeedEvent, 'eventType' | 'start' | 'end'>>(events: readonly T[]) {
  const slots = new Map<string, T | null>();

  for (const ev of events.filter(({ start }) => start)) {
    const slot = JSON.stringify([ev.eventType, ev.start, ev.end]);

    slots.set(slot, slots.has(slot) ? null : ev);
  }

  return new Map([...slots].flatMap(([slot, ev]) => (ev ? [[slot, ev] as const] : [])));
}

/**
 * Each event with its `added`: the one it already carries, else the one `known` holds for its ID, else `now`.
 *
 * Carrying forward is what keeps a committed file quiet — only an ID this repository has never vended reads the clock,
 * so an unchanged feed is still an unchanged file. And `now` is the run's rather than the author's, which is why a
 * hand-written entry is left for the vend to stamp: a stamp written when a change was drafted can predate one already
 * deployed by the time that change lands, and a browser that has seen up to the later instant would never mark it.
 */
export function stamp<T extends Pick<StampedEvent, 'eventID' | 'added'>>(
  events: readonly T[],
  known: ReadonlyMap<string, string>,
  now: Date,
) {
  const at = now.toISOString();

  return events.map((ev): T & { added: string } => ({ ...ev, added: ev.added ?? known.get(ev.eventID) ?? at }));
}

/** "2 routes · 1 waypoint" — each kind the event has, pluralised, a kind it has none of left out rather than zeroed. */
export function routeSummary({ routes, waypoints }: RouteCounts) {
  const parts = [];

  if (routes) {
    parts.push(`${routes} route${routes === 1 ? '' : 's'}`);
  }

  if (waypoints) {
    parts.push(`${waypoints} waypoint${waypoints === 1 ? '' : 's'}`);
  }

  return parts.join(' · ');
}
