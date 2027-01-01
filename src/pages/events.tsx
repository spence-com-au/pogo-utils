/**
 * The events calendar page. Draws Leek Duck's event list from `data/events-feed.json` — the copy of ScrapedDuck's JSON
 * mirror that `scripts/vend-feed.mts` refreshes on a schedule — merged with `data/events.json`, a repo-defined list in
 * the same shape whose entries override a feed event of the same `eventID` or add one the feed does not carry.
 * `EventStore` in `src/event-store.ts` loads and merges the two, and either source failing still renders the other.
 * `data/entries-by-event.json` says which events have routes here, so a card can link through to them on the map.
 *
 * Three views over the same data: a card list grouped by status, a month listed as the days events start and end on,
 * and a Tracks timeline laying events out as horizontal bars in fixed category rows. The search box, type filters and
 * dismissals apply to all three. Each view is in a module of its own, beside this one, and so is each other concern:
 * the page holds the state they share and hands each what it reads.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import type { View } from '../event-prefs.js';
import { statusOf, type ParsedEvent } from '../event-schedule.js';
import { isDismissed, isNew, NOTHING_REVEALED, useEventStore, type Reveals } from '../event-store.js';
import { keepFocus, usePinned, useUndoExpiry } from '../focus.js';
import { useKept } from '../kept.js';
import { replaceQuery, writeTitle } from '../router.js';
import { useArrival } from './events-arrival.js';
import { calendarView, useCalendar } from './events-calendar.js';
import { cardsView, useFolds } from './events-cards.js';
import { Filters, Missed } from './events-filters.js';
import { Header } from './events-header.js';
import { useLoads } from './events-loads.js';
import { useShown } from './events-shown.js';
import { Subscribe } from './events-subscribe.js';
import { Toolbar } from './events-toolbar.js';
import { tracksView } from './events-tracks.js';
import { typesIn, useTypeFilters } from './events-type-filters.js';

/** How long after the last dismissal the cards offering to undo one stay. */
const UNDO_MS = 5000;

/** The search a fragment carries, which is typed into the box as the page opens. */
const searchIn = (fragment: string) => new URLSearchParams(fragment).get('q') ?? '';

export default function EventsPage({ query: fragment }: { query: string }) {
  /**
   * The feed and the reader's saved choices, shared with the notifications in the top bar so that a card's New mark and
   * its notification are one fact: clearing either redraws both. The page redraws whenever the store changes.
   */
  const store = useEventStore();

  /**
   * The reader's saved choices, held as the one mutable object the store hands out: `hiddenToEdit` answers a set the
   * caller adds to and deletes from. So this is a reference rather than state, and a change is drawn once the store's
   * `commit` has saved it, or its own method where it has one, as for a dismissal. Re-read from storage as the page
   * opens, for the view: the store takes in everything else another browser tab saves as it is saved.
   */
  const [prefs] = useState(() => store.reloadPrefs());

  /**
   * The feed entries the page is drawing, sorted by start. `generation` is which awaited load the cards on screen came
   * with, which is what their entry animation is keyed by. A CSS animation runs when its element mounts, so a new
   * number builds a new grid and plays it while the same number leaves the grid alone, and the focus on a card in it —
   * which is what keeps the minute's re-render from twitching every card as the relative labels move, and the
   * ten-minute refetch from throwing the reader off the card they are on.
   */
  const { events, generation } = store;

  /**
   * Whether an `?event=` link has shown the cards over the saved view. Only the cards can be made to draw any event, so
   * that is where a link lands. Held for the visit rather than saved, so the next one opens on the reader's choice.
   */
  const [arrived, setArrived] = useState(false);
  const view = arrived ? 'cards' : prefs.view;

  const arrival = useArrival(store, land);
  const { now, routeIndex, refreshing, load, refresh } = useLoads(store, arrival.loaded);
  const { unhidden, setUnhidden, hidden, setScope, toggleType } = useTypeFilters(store, prefs, view);
  const folds = useFolds(store, prefs);

  /** What was last typed in the search box, which the address carries too, or a link's event's name as it landed. */
  const [entered, setEntered] = useState(() => searchIn(fragment));

  // A session's choices rather than saved preferences; `prefs` is what survives a reload.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [reveals, setReveals] = useKept<Reveals>('reveals', NOTHING_REVEALED);

  /** What the search box holds, which for the event a link landed on is the name it goes by now. */
  const search = arrival.linkedEvent?.name ?? entered;

  useLayoutEffect(() => writeTitle('events', search));

  /** What the cards view is drawing under beyond the saved filters, which the top bar's count reads too. */
  const filter = { reveals, search, now, unhidden, routeIndex };
  const shown = useShown(events, prefs, view, filter, arrival.isLinked);

  /**
   * The IDs of the events just dismissed, whose cards stay, faded and with a button to undo that, for a few seconds or
   * until the reader changes what the page shows. All of them rather than the last alone, as a card that went at the
   * next dismissal would move the ones after it up under the finger. Not saved, so a reload takes them away.
   */
  const [undoable, setUndoable] = useState<ReadonlySet<string>>(new Set());

  // They go together, timed from the last dismissal, so that none goes while the reader is still dismissing others.
  useUndoExpiry(undoable, undoable.size === 0 ? null : UNDO_MS, () => setUndoable(new Set()));

  const calendar = useCalendar(now, toStart);

  /** How many times its usual size the Tracks view's text is drawn at, which the layout its count is read off needs. */
  const [textScale, setTextScale] = useState(1);

  const toolbarRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const subscribeRef = useRef<HTMLDialogElement>(null);

  /** Change the search, which opens every status bucket again, so that none hides what it finds. */
  function searchFor(text: string) {
    setEntered(text);
    folds.unfold();
  }

  /**
   * A link from the Map page arrives as `#/events?event=<eventID>` and lands by searching for that event's name.
   * Reusing the search box rather than scrolling to the card leaves the term visible, and emptying it is how a reader
   * already knows to get the other cards back. Until they edit it, only that event is shown. The event is always there
   * to find, the linter rejecting a `<pgr:event>` naming an ID neither `data/events.json` nor the feed carries, though
   * it may be gone by the time a link kept elsewhere, such as a bookmark, is followed.
   */
  function land(match: ParsedEvent) {
    /**
     * Unhide its type, or a reader with that filter off would follow the link and be shown nothing. Not persisted:
     * this is for the one arrival. A card dismissed individually stays dismissed, that being a decision about the
     * event rather than a blanket rule.
     */
    setUnhidden(new Set([match.eventType]));
    searchFor(match.name);
    setArrived(true);

    // Reveal its status bucket for the same reason: the Map page keeps linking an event for up to a day after it ends
    // here. The clock rather than `now`, which can lag it, so an event that has just ended is not missed.
    const kind = statusOf(match, new Date()).kind;

    // The dismissed events too where it is one, since the Map sends the reader here to restore it.
    setReveals((was) => ({
      showPast: was.showPast || kind === 'ended',
      showUndated: was.showUndated || kind === 'tbd',
      showHidden: was.showHidden || isDismissed(prefs, match),
    }));

    // Arriving acknowledges the event, so the new events filter would hide the very card the link was followed to, as
    // the dismissed events filter would one still showing.
    shown.setOnlyNew(false);
    shown.setOnlyDismissed(false);

    // Arriving on the event is reading it, as opening its card is. A notification's link relies on this to take itself
    // off the list, and a shared link would otherwise leave the card marking an event the reader is looking at as new.
    if (isNew(prefs, match)) {
      store.acknowledge([match]);
    }
  }

  // The fragment's `?event=` is read before the first fetch, so the arrival is applied as soon as there is a feed to
  // find the event in. A link followed from this page changes only the fragment, so this lands that too.
  useEffect(() => {
    const id = new URLSearchParams(fragment).get('event');

    if (id === null) {
      searchFor(searchIn(fragment));
    }

    // The events here may be from before the link's was added, so a fresh load is what says whether it is listed.
    void load(arrival.follow(id) ? store.load() : store.ensureLoaded());
  }, [fragment]);

  /**
   * Hand the cards view's filters to the store while the page is open, so the top bar counts under the same ones bar
   * the search, and take them back as it closes. The types unhidden for the visit go with them, so every other tab
   * counts under what is stored.
   */
  useEffect(() => {
    store.publish(filter);
  }, [reveals, search, now, unhidden]);

  useEffect(() => () => store.publish(null), []);

  /**
   * An import from the top bar's settings has written over storage, which the store has re-read already. What is left
   * is the page's own: a change this wholesale cannot leave a session reveal or an unhidden type widening the page.
   * Skipped on the first render, so opening the page after an import keeps the defaults it opened with rather than
   * resetting them for an import it never saw.
   */
  const restores = useRef(store.restores);

  useEffect(() => {
    if (store.restores !== restores.current) {
      restores.current = store.restores;
      setReveals(NOTHING_REVEALED);
      setUnhidden(new Set());
    }
  }, [store.restores]);

  /**
   * Scroll the start of the events to just under the pinned toolbar, where the reader is past it, or to the top of a
   * window too short to have it pinned. The toolbar is measured each time because it wraps on a phone and grows with
   * the filters open.
   */
  function toStart() {
    const start = mainRef.current?.getBoundingClientRect().top ?? 0;
    const covered = Math.max(0, toolbarRef.current?.getBoundingClientRect().bottom ?? 0);

    if (start < covered) {
      scrollBy({ top: start - covered });
    }
  }

  /** What the reader picks in the pinned toolbar, which each draw a new list, opened at its start. */
  const asked = JSON.stringify([view, search.trim(), reveals, [...hidden]]);
  const lastAsked = useRef(asked);

  useLayoutEffect(() => {
    if (asked !== lastAsked.current) {
      lastAsked.current = asked;
      setUndoable(new Set());
      toStart();
    }
  }, [asked]);

  usePinned(toolbarRef);

  /** Switch views, saved so the page opens on this one next time. */
  function setView(next: View) {
    setArrived(false);
    prefs.view = next;
    store.commit('view');
  }

  /** What the reader types in the search box, which leaves the link they came by behind. */
  function type(typed: string) {
    arrival.follow(null);
    searchFor(typed);

    // Written here rather than from an effect, which would put the name a link searches for over the link.
    replaceQuery('events', typed.trim() && `${new URLSearchParams({ q: typed.trim() })}`);
  }

  /** What a press on either count that narrows the page does besides, as the page then shows another list. */
  function startOver() {
    folds.unfold();
    setUndoable(new Set());
  }

  /**
   * Acknowledge exactly the events the header just reported, so the number always falls to zero.
   *
   * That population is what the cards view draws, which the other two cannot match — the calendar paints one month and
   * the tracks only the types `TRACKS` has a row for. Cards is the one worth making exact, being the only view whose
   * own total sits in the same header.
   *
   * Revealing a hidden type months later therefore surfaces a batch of marks, which is right: those events genuinely
   * are ones the reader has never been shown, and this clears them in one press.
   */
  function markAllSeen() {
    keepFocus('.controls .active');
    store.acknowledge(shown.newly);
  }

  const types = typesIn(events);

  const onSeen = (ev: ParsedEvent) => store.acknowledge([ev]);

  /** What every view is drawn from. */
  const given = { events, prefs, filter, onSeen, isVisible: shown.isVisible };

  /** The view that is open. */
  const drawn =
    view === 'calendar'
      ? calendarView({ ...given, calendar, narrowed: shown.narrowed })
      : view === 'tracks'
        ? tracksView({
            ...given,
            generation,
            hidden,
            carried: new Set(types.map(([eventType]) => eventType)),
            textScale,
            onTextScale: setTextScale,
          })
        : cardsView({
            ...given,
            generation,
            folds: folds.foldsWhile(shown.narrowed),
            onFold: (kind) => folds.toggle(kind, shown.narrowed),
            isUndoable: (ev) => undoable.has(ev.eventID) && shown.isHeldBack(ev),
            onDismiss(ev) {
              setUndoable(new Set([...undoable, ev.eventID]));
              store.dismiss(ev);
            },
            onUndismiss: (ev) => store.undismiss(ev),
            dismissedCount: shown.dismissedCount,
            onlyDismissed: shown.filteringDismissed,
            onOnlyDismissed() {
              shown.setOnlyDismissed(!shown.filteringDismissed);
              startOver();
            },
          });

  /**
   * The matches of the search that the view would draw were their type not hidden, so that **Show them** brings as many
   * as the line over the view says.
   */
  const missed = shown.hiddenByType.filter(drawn.draws);

  return (
    <>
      <Header
        store={store}
        unlisted={arrival.unlisted}
        newly={shown.newly.length}
        onlyNew={shown.filteringNew}
        onOnlyNew={() => {
          shown.setOnlyNew(!shown.filteringNew);
          startOver();
        }}
        onAllSeen={markAllSeen}
      >
        {drawn.count}
      </Header>

      {/* Pinned as one, so the chevron opens the filters wherever the reader has scrolled to. */}
      <Toolbar
        toolbarRef={toolbarRef}
        view={view}
        onView={setView}
        search={search}
        onSearch={type}
        refreshing={refreshing}
        onRefresh={() => void refresh()}
        filtersOpen={filtersOpen}
        onFilters={() => setFiltersOpen(!filtersOpen)}
      >
        <Filters
          open={filtersOpen}
          view={view}
          scope={prefs.filterScope}
          onScope={setScope}
          types={types}
          hidden={hidden}
          onType={toggleType}
          reveals={reveals}
          onReveal={(name) => setReveals((was) => ({ ...was, [name]: !was[name] }))}
        />
      </Toolbar>

      <main ref={mainRef}>
        <Missed
          count={missed.length}
          onShow={() => setUnhidden(new Set([...unhidden, ...missed.map((ev) => ev.eventType)]))}
        />

        {/* Nothing until a load has landed, as the calendar would say of today that nothing starts or ends. */}
        {generation > 0 && drawn.body}
      </main>

      <footer>
        <p>
          Events from{' '}
          <a href="https://leekduck.com/events/" target="_blank" rel="noopener">
            Leek Duck
          </a>{' '}
          via{' '}
          <a href="https://github.com/bigfoott/ScrapedDuck" target="_blank" rel="noopener">
            ScrapedDuck
          </a>
          , plus some of our own.{' '}
          <button type="button" aria-haspopup="dialog" onClick={() => subscribeRef.current?.showModal()}>
            Subscribe in your calendar
          </button>
          .
        </p>
      </footer>

      <Subscribe dialogRef={subscribeRef} />
    </>
  );
}
