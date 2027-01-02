/**
 * The events calendar page. Draws Leek Duck's event list from `data/events-feed.json` — the copy of ScrapedDuck's JSON
 * mirror that `scripts/vend-feed.mts` refreshes on a schedule — merged with `data/events.json`, a repo-defined list in
 * the same shape whose entries override a feed event of the same `eventID` or add one the feed does not carry.
 * `EventStore` in `src/event-store.ts` loads and merges the two, and either source failing still renders the other.
 * `data/entries-by-event.json` says which events have routes here, so a card can link through to them on the map.
 *
 * Three views over the same data: a card list grouped by status, a month listed as the days events start and end on,
 * and a Tracks timeline laying events out as horizontal bars in fixed category rows. The search box, type filters and
 * dismissals apply to all three.
 *
 * Each view is in a file of its own, and so is each thing they share: when the events load, the search box with the
 * link that fills it, the filters, and which events those let through. The page here joins them up, and draws the
 * header and the toolbar.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import type { View } from '../event-prefs.js';
import { useEventStore } from '../event-store.js';
import { keepFocus, usePinned } from '../focus.js';
import { writeTitle } from '../router.js';
import { calendarView, useCalendar } from './events-calendar.js';
import { cardsView } from './events-cards.js';
import { FiltersPanel, useFilters } from './events-filters.js';
import { useLinked } from './events-linked.js';
import { useLoading } from './events-loading.js';
import { hidersOf, shownOf } from './events-shown.js';
import { Subscribe } from './events-subscribe.js';
import { tracksView, useTimeline } from './events-tracks.js';

export default function EventsPage({ query: fragment }: { query: string }) {
  /**
   * The feed and the reader's saved choices, shared with the notifications in the top bar so that a card's New mark and
   * its notification are one fact: clearing either redraws both. The page redraws whenever the store changes.
   */
  const store = useEventStore();

  /** How the load that fetched the events went, and how many that the reader waited for have landed. */
  const { failed, awaited, generation } = store;

  /**
   * The reader's saved choices, held as the one mutable object the store hands out: `hiddenToEdit` answers a set the
   * caller adds to and deletes from. So this is a reference rather than state, and a change is drawn once the store's
   * `commit` has saved it, or a method of its own where it has one, as for a dismissal. Re-read from storage as the
   * page opens, for the view: the store takes in everything else another browser tab saves as it is saved.
   */
  const [prefs] = useState(() => store.reloadPrefs());

  const filters = useFilters(store);
  const { reveals, unhidden } = filters;
  const { now, routeIndex, refreshing, load, refresh } = useLoading(store, () => link.landed());
  const link = useLinked(fragment, store, load, filters);
  const { search } = link;
  const view = link.arrived ? 'cards' : prefs.view;
  const [filtersOpen, setFiltersOpen] = useState(false);

  useLayoutEffect(() => writeTitle('events', search));

  const toolbarRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const subscribeRef = useRef<HTMLDialogElement>(null);
  const missedRef = useRef<HTMLParagraphElement>(null);

  const filter = { reveals, search, now, unhidden, routeIndex };

  /**
   * Hand the cards view's filters to the store while the page is open, so the top bar counts under the same ones bar
   * the search, and take them back as it closes. The types unhidden for the visit go with them, so every other tab
   * counts under what is stored.
   */
  useEffect(() => {
    store.publish(filter);
  }, [reveals, search, now, unhidden]);

  useEffect(() => () => store.publish(null), []);

  const shown = shownOf(store, { view, filter, filters, isLinked: link.isLinked });
  const newly = shown.newly.length;

  // Turned off for good once its count reaches zero, so an event a later refetch brings does not narrow the page again
  // unasked. `filteringNew` covers the render before this lands.
  useEffect(() => {
    if (newly === 0) {
      filters.setOnlyNew(false);
    }
  }, [newly]);

  useEffect(() => {
    if (shown.dismissedCount === 0) {
      filters.setOnlyDismissed(false);
    }
  }, [shown.dismissedCount]);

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

  const calendar = useCalendar(now, toStart);

  /** What the reader picks in the pinned toolbar, which each draw a new list, opened at its start. */
  const asked = JSON.stringify([view, search.trim(), reveals, [...shown.hidden]]);
  const lastAsked = useRef(asked);

  useLayoutEffect(() => {
    if (asked !== lastAsked.current) {
      lastAsked.current = asked;
      filters.setUndoable(new Set());
      toStart();
    }
  }, [asked]);

  usePinned(toolbarRef);

  const timeline = useTimeline({ open: view === 'tracks', generation, search, unhidden });

  /** Switch views, saved so the page opens on this one next time. */
  function setView(next: View) {
    link.leave();
    prefs.view = next;
    store.commit('view');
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

  /** The view that is open. */
  const drawn =
    view === 'calendar'
      ? calendarView(store, shown, calendar)
      : view === 'tracks'
        ? tracksView(store, shown, timeline)
        : cardsView(store, shown, filters);

  /**
   * The matches of the search that the view would draw were their type and their status not hidden, so that **Show
   * them** brings as many as the line over the view says.
   */
  const missed = shown.keptOut.filter(drawn.draws);
  const hiders = hidersOf(missed, shown, view);

  function showMissed() {
    filters.setUnhidden(new Set([...unhidden, ...hiders.types]));
    filters.setReveals({
      ...reveals,
      showPast: reveals.showPast || hiders.ended,
      showUndated: reveals.showUndated || hiders.undated,
    });

    // The button goes once pressed, and the focus with it. The line it was in is just ahead of the events it brings,
    // where the search box would raise a phone's keyboard over them. Not `<main>`, which would take the focus at every
    // press on a gap in it, and the arrow keys from the timeline.
    missedRef.current?.focus({ preventScroll: true });
  }

  /** Whether every load so far has failed, leaving no events to draw. One that fails later keeps the last ones. */
  const unloaded = failed !== null && generation === 0;

  /** What is wrong with the events on the page or with the link to one, ahead of their count. */
  const notice =
    failed !== null
      ? 'Could not refresh the events · '
      : !store.complete
        ? 'Some events could not be loaded · '
        : link.unlisted && 'That event is no longer listed · ';

  /**
   * The summary stays beside a failed refresh, since a press on its dismissed count is what turns that filter off
   * again. Loading comes first so that pressing Refresh after a failure shows, and reads out, that it was tried.
   */
  const count = awaited ? (
    'Loading events…'
  ) : unloaded ? (
    'Could not load the events. Check your connection and press Refresh.'
  ) : (
    <>
      {notice}
      {drawn.count}
    </>
  );

  return (
    <>
      <header class="page">
        <h1 class="sr">Events</h1>
        {/*
         * A live region, rather than `<main>`: the count answers a search, a filter or a load in one line, where the
         * body under it changes on every keystroke and with the relative times on the minute tick.
         */}
        <p class={`sub count${unloaded ? ' err' : ''}`} aria-live="polite">
          {count}
        </p>

        {/*
         * How many events have appeared since this browser last acknowledged them, and the one control that clears them
         * all. Its own line rather than part of the count because all three views write that one themselves, and this
         * says the same thing in each of them. Hidden until there is a number to report.
         *
         * The number is a toggle narrowing every view to those events, `aria-pressed` saying which way it is set.
         */}
        <p class="sub newly" hidden={newly === 0}>
          <button
            type="button"
            class="new-count"
            aria-pressed={shown.filteringNew}
            title={shown.filteringNew ? 'Show every event' : 'Show only these events'}
            onClick={() => {
              filters.setOnlyNew(!shown.filteringNew);
              filters.unfold();
              filters.setUndoable(new Set());
            }}
          >
            {newly} new event{newly === 1 ? '' : 's'}
          </button>
          <button type="button" class="ghost" title="Stop marking these events as new" onClick={markAllSeen}>
            Mark all as seen
          </button>
        </p>
      </header>

      {/* Pinned as one, so the chevron opens the filters wherever the reader has scrolled to. */}
      <div class="toolbar" ref={toolbarRef}>
        <section class="controls">
          <div class="viewtoggle" role="group" aria-label="View">
            {(
              [
                ['cards', 'Cards'],
                ['calendar', 'Calendar'],
                ['tracks', 'Tracks'],
              ] as const
            ).map(([name, label]) => (
              <button
                key={name}
                type="button"
                class={view === name ? 'active' : undefined}
                aria-pressed={view === name}
                onClick={() => setView(name)}
              >
                {label}
              </button>
            ))}
          </div>

          <input
            type="search"
            placeholder="Search events…"
            autocomplete="off"
            value={search}
            onInput={(event) => link.type(event.currentTarget.value)}
          />
          {/* Not disabled as it works, which would drop the focus. A second press gets the load already going. */}
          <button type="button" class="refresh" onClick={() => void refresh()}>
            {refreshing}
          </button>
          {/*
           * `aria-expanded` carries the state and the title says which way a click goes, so the label stays neutral in
           * both. The chevron points the way a click moves the panel — down to open it, up to close it — and is swapped
           * in the markup rather than turned by a CSS transform so it still points the right way without the
           * stylesheet. Its size is set in attributes for the same reason.
           */}
          <div class="disclose-row">
            <button
              type="button"
              class="disclose"
              aria-controls="filters"
              aria-expanded={filtersOpen}
              title={`${filtersOpen ? 'Hide' : 'Show'} filters`}
              onClick={() => setFiltersOpen(!filtersOpen)}
            >
              Filters
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d={filtersOpen ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
              </svg>
            </button>
          </div>
        </section>

        <FiltersPanel store={store} filters={filters} hidden={shown.hidden} view={view} open={filtersOpen} />
      </div>

      <main ref={mainRef}>
        {/*
         * A live region, as the count is, so a reader told that a search found nothing hears what is hidden from it.
         * Drawn empty where there is nothing to say, since a screen reader follows only a region already on the page.
         */}
        <p class="missed" ref={missedRef} tabIndex={-1} aria-live="polite">
          {missed.length > 0 && (
            <>
              <span>{hiders.line}</span>
              <button type="button" class="navbtn" onClick={showMissed}>
                {missed.length === 1 ? 'Show it' : 'Show them'}
              </button>
            </>
          )}
        </p>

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

        {/* What the site is, why it uses Google Drive and a link to its policy, each of which Google asks for here. */}
        <p>
          Pokémon GO Utilities is an unofficial set of tools for Pokémon GO: events, routes, search strings and a
          Pokédex. It can back up what you save here to your Google Drive.{' '}
          <a href="privacy.html" target="_blank" rel="noopener">
            Privacy policy
          </a>
        </p>
      </footer>

      <Subscribe dialogRef={subscribeRef} />
    </>
  );
}
