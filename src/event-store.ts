/**
 * The events the reader has not acknowledged, held where every tab can reach them: the merged feed, the one live
 * `Prefs` object, and the filters the Events page's cards view is drawing under.
 *
 * Shared because two things now read the same answer. The New mark on a card and the notification in the top bar are
 * one fact — an event this browser has not recorded seeing — and the seen record under `events:seen` is the only record
 * of it. With one `Prefs` object between them, clearing either is clearing both, and the count in the top bar is
 * `newlyVisible` over the same events and filters as the cards view's own header, all but its search, rather than a
 * second reckoning of it.
 *
 * Worked out once when the document loads, from the same two files the Events page reads, and again only where another
 * tab's record needs it, as `savedElsewhere` says. Nothing here is on a timer: the Events page keeps its own ten-minute
 * refetch, and that refetch lands here too.
 */

import { LOCAL_EVENTS, VENDED_EVENTS } from './event-feed.js';
import {
  forgetUnsaved,
  hiddenFor,
  loadPrefs,
  persist,
  RECURRING,
  reloadInto,
  type KEYS,
  type Prefs,
  type View,
  type Seen,
} from './event-prefs.js';
import { mergeEvents, statusOf, type ParsedEvent, type StatusKind } from './event-schedule.js';
import { said } from './errors.js';
import { followZone } from './locale.js';
import { fetchOk, PATIENCE_MS } from './core/fetch-ok.mts';
import { contains } from './pokemon/names.js';
import { Store, useStore } from './store.js';

import type { FeedEvent, RouteIndex } from './types.js';

/** The three reveals at the foot of the Events page's filter panel, which are a session's rather than saved. */
export interface Reveals {
  showPast: boolean;
  showUndated: boolean;
  showHidden: boolean;
}

export const NOTHING_REVEALED: Readonly<Reveals> = { showPast: false, showUndated: false, showHidden: false };

/**
 * What the cards view is drawing under beyond the saved type filters: the reveals, the search term, the minute it last
 * read the clock, the types unhidden for the visit and the route index the search reads countries from. The Events page
 * publishes its own while it is open; every other tab has none of these, and reads as nothing revealed, nothing typed,
 * nothing unhidden and the time it asks.
 */
export interface CardsFilter {
  reveals: Reveals;
  search: string;
  now: Date;

  /**
   * The types unhidden for the visit, which the type filters let through while storage goes on hiding them: the one an
   * `?event=` link lands on, or the ones a search found events of and the reader asked to be shown. A session's rather
   * than saved, like the reveals, because the un-hide is for the one arrival or search: held in the stored set instead,
   * it would be saved by the next chip that writes that set back.
   */
  unhidden?: ReadonlySet<string>;

  /** The countries of each event's places on the Map, among its counts. Without it, a search finds none by country. */
  routeIndex?: RouteIndex;
}

/**
 * Whether a search finds an event: by its name, by its type as the badge on its card gives it or by a country the Map
 * has a place for it in. A route index the browser cached before it held countries has none to find it by.
 */
export function matches(
  { eventID, name, heading, eventType }: ParsedEvent,
  { search, routeIndex }: Pick<CardsFilter, 'search' | 'routeIndex'>,
) {
  const countries = routeIndex?.[eventID]?.countries ?? [];

  return [name, heading || eventType, ...countries].some((text) => contains(text, search));
}

/**
 * Whether the event has turned up since the reader last acknowledged what was on the page. The feed carries no
 * published date, so "new" can only mean "an ID this browser has not recorded seeing".
 *
 * A recurring type is never new. Each occurrence carries its own dated ID — `pokemonspotlighthour2026-09-24` — so a
 * weekly Spotlight Hour arrives unrecognised every week and would mark itself for ever, reporting nothing. Hence
 * `settleSeen` storing none of them either.
 *
 * Nothing is new before the first feed has settled the seen record, so a slow fetch cannot flash badges over every
 * card.
 */
export function isNew(prefs: Prefs, ev: ParsedEvent) {
  return prefs.seen !== null && !RECURRING.has(ev.eventType) && !covers(prefs.seen, ev);
}

/** What an event is known by: the ID it is listed under, and the ones it was before. */
type Known = Pick<ParsedEvent, 'eventID' | 'renamedFrom'>;

/** Every ID an event has been listed under, oldest first. */
const idsOf = (ev: Known) => [...ev.renamedFrom, ev.eventID];

/**
 * The ID a dismissal or a seen event is saved by: the first the event was listed under, which a rename leaves alone. So
 * two tabs save it alike, though only one has loaded the event's new name.
 */
const firstID = (ev: Known) => ev.renamedFrom[0] ?? ev.eventID;

/** The event that `id` names, as a link or a file written before a rename has an ID the event has since left behind. */
export const eventNamed = (events: readonly ParsedEvent[], id: string) => events.find((ev) => idsOf(ev).includes(id));

/**
 * Whether the reader has dismissed this event. By any of its IDs, as a dismissal can have been saved by a later one,
 * before the site knew of the rename or saved the first.
 */
export function isDismissed(prefs: Prefs, ev: Known) {
  return idsOf(ev).some((id) => prefs.dismissed.has(id));
}

/** Whether the seen record says the reader has seen this event, by its stamp or by any of its IDs. */
function covers({ through, ids }: Seen, ev: Known & Pick<ParsedEvent, 'added'>) {
  return (
    idsOf(ev).some((id) => ids.has(id)) || (through !== null && ev.added !== null && ev.added.getTime() <= through)
  );
}

/**
 * Whether an event survives the type-filter, dismissal and search-term filters — the ones meaning "I do not want to see
 * this", so every view honours them. "Dismissed" reveals a dismissal the way "Ended" reveals a past event, and
 * `unhidden` lets types through the type filters the same way: a temporary reveal rather than a change to what was
 * saved. The status reveals are `isRevealed`'s.
 */
export function admits(
  ev: ParsedEvent,
  prefs: Prefs,
  hidden: ReadonlySet<string>,
  { reveals, search, unhidden, routeIndex }: Omit<CardsFilter, 'now'>,
) {
  if (hidden.has(ev.eventType) && !unhidden?.has(ev.eventType)) {
    return false;
  }

  if (isDismissed(prefs, ev) && !reveals.showHidden) {
    return false;
  }

  return matches(ev, { search, routeIndex });
}

/**
 * Whether the reader has revealed the status bucket this event falls in. The two opt-in buckets are an event that is
 * over and one the feed gave no date for, neither being something to plan around.
 *
 * Shared with `newlyVisible` so the new count can only be a subset of the total beside it: a header reporting more new
 * events than events contradicts itself, as does any count at all above "No events to show".
 */
export function isRevealed(ev: ParsedEvent, { reveals, now }: Pick<CardsFilter, 'reveals' | 'now'>) {
  const kind = statusOf(ev, now).kind;

  return (kind !== 'ended' || reveals.showPast) && (kind !== 'tbd' || reveals.showUndated);
}

/**
 * The status buckets folded under their headings: the saved ones, or the ones in `since` while the page is `narrowed`,
 * by a search or by a count of events, since a saved fold would hide what it is narrowed to.
 */
export function foldsFor(prefs: Prefs, narrowed: boolean, since: ReadonlySet<StatusKind>): ReadonlySet<string> {
  return narrowed ? since : prefs.collapsed;
}

/**
 * The events the reader is being told are new: unacknowledged, and among those the ones the cards view would draw.
 * Always the cards view's type filters, whichever view is open, because that is the view whose own total sits beside
 * the count and the one whose marks **Mark all as seen** clears — the calendar paints one month and the tracks only the
 * types with a row, so neither could be matched exactly.
 */
export function newlyVisible(events: readonly ParsedEvent[], prefs: Prefs, filter: CardsFilter) {
  const hidden = hiddenFor(prefs, 'cards');

  return events.filter((ev) => isNew(prefs, ev) && admits(ev, prefs, hidden, filter) && isRevealed(ev, filter));
}

/**
 * The events a search matches that only their type or, in the cards, their status keeps out, so that the page can say
 * what its filters hide from it. None without a search, both being hidden on purpose. Which of them the open view would
 * draw is the page's to say: the calendar paints one month and the tracks only the types with a row.
 */
export function matchesKeptOut(events: readonly ParsedEvent[], prefs: Prefs, view: View, filter: CardsFilter) {
  if (filter.search.trim() === '') {
    return [];
  }

  const hidden = hiddenFor(prefs, view);
  const isShown = (ev: ParsedEvent) =>
    admits(ev, prefs, hidden, filter) && (view !== 'cards' || isRevealed(ev, filter));

  return events.filter((ev) => admits(ev, prefs, new Set(), filter) && !isShown(ev));
}

/**
 * Settle the seen record against the feed, once per fetch and as events are acknowledged.
 *
 * A first visit seeds it with everything on offer rather than marking all of it new, the mark being the difference from
 * what you last looked at. Seeding is recording every event as seen and then folding, so a feed whose events all
 * carry stamps leaves one instant and an empty list — the size of the fact, rather than of the feed.
 *
 * The fold moves `through` up to just short of the earliest stamped event still new, or to the latest stamp when none
 * is, and drops from `ids` what it now covers. So the list holds only what the instant cannot speak for: unstamped
 * events, and ones seen past an event that is still new.
 *
 * An ID missing from `settled` is kept, because another browser tab can still list the event: one opened after the feed
 * gained it, or before the feed dropped it. Forgotten, it would turn new again there. A renamed event's earlier IDs are
 * not missing: a rename keeps the stamp, so an instant that covers the event covers it under its old name too.
 *
 * The recurring types are left out of all of it, `isNew` never marking one: they are a fifth of the feed, so storing
 * them would turn a fifth of the record over every week to answer a question nothing asks, and leaving them unseen
 * would hold `through` back behind every Spotlight Hour.
 *
 * Skipped when the feed gave us nothing: seeding from an empty feed would mark the whole of the next good one new.
 */
export function settleSeen(prefs: Prefs, settled: readonly ParsedEvent[]) {
  if (settled.length === 0) {
    return;
  }

  const tracked = settled.filter((ev) => !RECURRING.has(ev.eventType));
  const seen = prefs.seen ?? { through: null, ids: new Set(tracked.map(firstID)) };

  const stamps = tracked.flatMap((ev) =>
    ev.added === null ? [] : [{ at: ev.added.getTime(), seen: covers(seen, ev) }],
  );
  const firstNew = Math.min(...stamps.filter((s) => !s.seen).map((s) => s.at));
  const reached = stamps.filter((s) => s.at < firstNew).map((s) => s.at);

  // Never moved back: an event the old instant covered is still seen, whether or not the feed still carries it.
  const through = reached.length === 0 ? seen.through : Math.max(seen.through ?? -Infinity, ...reached);
  const known = new Set(settled.flatMap(idsOf));
  const folded = { through, ids: new Set([...seen.ids].filter((id) => !known.has(id))) };

  for (const ev of tracked) {
    if (covers(seen, ev) && !covers(folded, ev)) {
      folded.ids.add(firstID(ev));
    }
  }

  prefs.seen = folded;
  persist(prefs, 'seen');
}

/**
 * One feed, checked to be a list. `Array.isArray` narrows no further than `any[]`, so the element type is a claim
 * rather than something the throw enforces. What makes it a safe one is `normalise` and what writes the two files:
 * `normalise` hands the dates to `parseDate`, which answers null for anything that is not one, and the link to
 * `webLink`, which answers undefined for anything that is not a web URL. The name, type and heading are strings by the
 * time they are written, by `vendable` in the feed and `eventProblems` in this repository's own list.
 */
export async function fetchEvents(url: string): Promise<readonly FeedEvent[]> {
  const res = await fetchOk(url, { cache: 'default', signal: AbortSignal.timeout(PATIENCE_MS) });
  const raw: unknown = await res.json();

  if (!Array.isArray(raw)) {
    throw new Error('not a list of events');
  }

  return raw;
}

/**
 * The feed, the preferences and the cards view's filters, and who to tell when any of them moves: every writer below
 * emits, and so does a page that has written to `prefs` directly.
 *
 * A class rather than module state so a test can start from nothing; the document has the one instance below.
 */
export class EventStore extends Store {
  /**
   * The feed entries, merged and sorted by start. Empty until a load finds either file; a later load that finds neither
   * leaves the last ones in place.
   */
  events: readonly ParsedEvent[] = [];

  /** True from the start, since the shell asks for the feed as the document loads, until that load is over. */
  loading = true;

  /**
   * Whether the reader waits for the load in flight, having no events yet or having pressed **Refresh**. One behind the
   * events already here answers nothing they did, so the page neither announces it nor rebuilds the cards for it.
   */
  awaited = true;

  /** Why the last load found nothing, or null when it found at least one of the two files. */
  failed: string | null = null;

  /** How many awaited loads have landed, which is what the cards' entry animation is keyed by. */
  generation = 0;

  /**
   * How many imports have written over storage this document. The import lives in the top bar's settings rather than
   * on the Events page, so this is how that page learns one has landed and drops the session reveals it holds itself.
   */
  restores = 0;

  readonly #fetchList: (url: string) => Promise<readonly FeedEvent[]>;
  #prefs: Prefs | null = null;
  #filter: CardsFilter | null = null;
  #inflight: Promise<void> | null = null;

  /** What `events` was read from: the feed, and then this repository's own. */
  #lists: Parameters<typeof mergeEvents> = [[], []];

  /**
   * Whether `events` came from both files. A load that lost one still draws the other, but settles nothing against it:
   * seeding from half the events would mark the whole of the missing file new on the next good load, and folding
   * against them would let `through` climb past a new event that file carries.
   */
  #whole = false;

  constructor(fetchList = fetchEvents) {
    super();
    this.#fetchList = fetchList;
  }

  /**
   * The one live `Prefs` object, read from storage the first time anything asks. One object rather than a copy per
   * reader, because the Events page and the top bar both write through it: two copies would each persist their own
   * idea of the seen record over the other's.
   */
  get prefs(): Prefs {
    return (this.#prefs ??= loadPrefs());
  }

  /**
   * Read the preferences back from storage into the same object, rather than swapping it, so a holder of the old
   * reference sees the new values. What an import calls after writing, and what the Events page calls as it opens, so
   * it opens on the view another browser tab may have saved since this document loaded, the one preference
   * `savedElsewhere` leaves alone. A preference storage refused to save is kept as it is in memory, storage holding
   * only an older copy of it.
   */
  reloadPrefs(): Prefs {
    return reloadInto(this.prefs);
  }

  /**
   * Take in what another browser tab has saved, so this one neither goes on showing what was there before nor writes it
   * back: a chip, a dismissal and the settle each refetch ends in all write a whole set from memory. The view stays the
   * one this tab is on, the saved one being only what the Events page opens on next.
   *
   * Nothing is settled here, since the other tab would hear that write and the two could go on answering each other.
   *
   * An event this tab loaded without a stamp can only be found here by its ID, which the other tab leaves out of the
   * record once a stamp covers it. So where this tab takes one for new, the events are loaded again for the stamp it
   * may have been given since. That load does settle, but tabs with the same files settle alike, and a browser tells
   * none of a write that changes nothing.
   */
  savedElsewhere() {
    const { view } = this.prefs;

    this.reloadPrefs().view = view;
    this.emit();

    if (this.events.some((ev) => ev.added === null && isNew(this.prefs, ev))) {
      void this.load();
    }
  }

  dismiss(ev: Known) {
    this.prefs.dismissed.add(firstID(ev));
    this.commit('dismissed');
  }

  /** Restore a dismissed event, whichever of its IDs the dismissal was saved by. */
  undismiss(ev: Known) {
    for (const id of idsOf(ev)) {
      this.prefs.dismissed.delete(id);
    }

    this.commit('dismissed');
  }

  /**
   * Every ID of every dismissed event, for a `<pgr:event>`, which names its event by the ID it was listed under as the
   * file was built. The saved IDs alone where the events are missing, so a renamed event's is not among them until they
   * have loaded.
   */
  get dismissedIDs(): ReadonlySet<string> {
    const dismissed = this.events.filter((ev) => isDismissed(this.prefs, ev));

    return new Set([...this.prefs.dismissed, ...dismissed.flatMap(idsOf)]);
  }

  /** Whether the last load found both files, so that an event missing from `events` is one neither file lists. */
  get complete() {
    return this.#whole && this.failed === null;
  }

  /** What the cards view is drawing under: the Events page's own while it is open, nothing revealed otherwise. */
  get filter(): CardsFilter {
    return this.#filter ?? { reveals: NOTHING_REVEALED, search: '', now: new Date() };
  }

  /** The Events page's filters while it is open, and null as it closes, which puts every other tab back on none. */
  publish(filter: CardsFilter | null) {
    this.#filter = filter;
    this.emit();
  }

  /**
   * The events every tab reports as new: the list the Events page marks, under every filter but its search. A search
   * narrows what the page shows rather than what is new, and following a notice lands on the page searching for that
   * event's name, so honouring it would drop every other notice for as long as the page stays open.
   */
  newlyVisible() {
    return newlyVisible(this.events, this.prefs, { ...this.filter, search: '' });
  }

  /**
   * Write one preference back and tell every reader. Named rather than keyed so a call site cannot pair a key with the
   * wrong value.
   */
  commit(name: keyof typeof KEYS) {
    persist(this.prefs, name);
    this.emit();
  }

  /**
   * Record these events as seen, in one write. Asked only for events `isNew` admitted — which it cannot do before
   * `settleSeen` has filled the set, a null one being the first of its three conditions. So the optional call is that
   * null being unreachable rather than tolerated.
   *
   * Asked for none, it writes nothing. **Clear all** clears every source of notices, so it asks for none whenever the
   * others' were all there was, and the set can be null then: before the first whole load, or for as long as loads keep
   * missing a file.
   */
  acknowledge(events: Iterable<Known>) {
    const ids = Array.from(events, firstID);

    if (ids.length === 0) {
      return;
    }

    for (const id of ids) {
      this.prefs.seen?.ids.add(id);
    }

    // Folded straight away where it can be, so **Mark all as seen** stores an instant rather than the list it cleared.
    // The settle is then the one write, and the list is non-empty there, an event having been new on it.
    if (this.#whole) {
      this.settle();
    } else {
      this.commit('seen');
    }
  }

  /**
   * Re-read the preferences an import has just written and settle them against the feed, as one change: `settleSeen`
   * reads an absent `seen` as a first visit, and a file that left it out must not mark every event new. Where the last
   * load missed a file the settle waits for the next whole one, as `settle` says; meanwhile an absent `seen` marks
   * nothing and a written one marks what it says, so nothing is wrong before then, only not yet folded.
   */
  restored() {
    forgetUnsaved(this.prefs);
    this.reloadPrefs();
    this.restores += 1;
    this.settle();
  }

  /**
   * Settle the seen record against the events already loaded: for an import that has just emptied it, and to fold an
   * acknowledgement. Not against a list missing one of its files, for the reason `#whole` gives.
   */
  settle() {
    if (this.#whole) {
      settleSeen(this.prefs, this.events);
    }

    this.emit();
  }

  /**
   * Read the events' dates again where the computer has changed its time zone since, a local time being another moment
   * there. Called as the tab comes back into view, by the Events page each minute and ahead of each load.
   */
  followZone() {
    if (followZone()) {
      this.events = mergeEvents(...this.#lists);
      this.emit();
    }
  }

  /**
   * Fetch both files and merge them, tolerating either failing: a dead feed still shows the repo events, and a missing
   * local file still shows the feed. A load already in flight is the one handed back, so the shell and the Events page
   * opening together fetch once.
   */
  load(): Promise<void> {
    this.followZone();
    this.loading = true;
    this.awaited ||= this.events.length === 0;
    this.emit();

    return (this.#inflight ??= this.#fetch());
  }

  /** Load again for a reader who asked, and so waits, even where a load they did not ask for is in flight. */
  refresh(): Promise<void> {
    this.awaited = true;

    return this.load();
  }

  /**
   * The feed once per document: a load in flight or already landed answers, and only one that missed a file is tried
   * again.
   */
  ensureLoaded(): Promise<void> {
    return this.#inflight ?? (this.complete ? Promise.resolve() : this.load());
  }

  /**
   * Try a load that missed a file again now that the connection may be back. A load still in flight may have started
   * without one, so how it ends is waited for, where `ensureLoaded` would hand back its failure as the answer.
   */
  async retry() {
    await this.#inflight;
    await this.ensureLoaded();
  }

  async #fetch() {
    const [feed, local] = await Promise.allSettled([this.#fetchList(VENDED_EVENTS), this.#fetchList(LOCAL_EVENTS)]);
    const { awaited } = this;

    this.#inflight = null;
    this.loading = false;
    this.awaited = false;

    /*
     * The events already loaded are kept rather than emptied. Every tab's notifications read them, so a refetch that
     * fails — offline, say — would otherwise drop each tab's count to nothing, which reads as "nothing new" rather
     * than as a failure. The Events page goes on drawing them too, under a line saying they could not be refreshed.
     */
    if (feed.status === 'rejected' && local.status === 'rejected') {
      this.failed = said(feed.reason);
      console.error(`${VENDED_EVENTS}: ${this.failed}`);
      this.emit();
      return;
    }

    // Local last, so a repo entry overrides a feed event of the same ID rather than duplicating it. `mergeEvents`
    // parses the dates and sorts by start as well.
    this.#lists = [feed.status === 'fulfilled' ? feed.value : [], local.status === 'fulfilled' ? local.value : []];

    const merged = mergeEvents(...this.#lists);

    this.#whole = feed.status === 'fulfilled' && local.status === 'fulfilled';

    if (this.#whole) {
      settleSeen(this.prefs, merged);
    }

    this.events = merged;
    this.failed = null;
    this.generation += Number(awaited);
    this.emit();
  }
}

/** The document's store, which the shell's top bar and the Events page share. */
export const eventStore = new EventStore();

/** The store, with the calling component redrawn whenever it changes. */
export function useEventStore() {
  return useStore(eventStore);
}
