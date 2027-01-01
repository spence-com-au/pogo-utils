/** The Events page's header: how many events the view shows, how the last load went and how many events are new. */

import type { ComponentChildren } from 'preact';

import type { EventStore } from '../event-store.js';

/** The header, with the open view's count as its `children`. */
export function Header({
  store,
  onOnlyNew,
  onAllSeen,
  children,
  unlisted,
  newly,
  onlyNew,
}: {
  store: EventStore;
  onOnlyNew: () => void;
  onAllSeen: () => void;
  children: ComponentChildren;

  /** Whether the page was opened by a link to an event neither file lists. */
  unlisted: boolean;

  /** How many events are new. */
  newly: number;

  /** Whether the page is narrowed to those. */
  onlyNew: boolean;
}) {
  /** Whether every load so far has failed, leaving no events to draw. One that fails later keeps the last ones. */
  const unloaded = store.failed !== null && store.generation === 0;

  /** What is wrong with the events on the page or with the link to one, ahead of their count. */
  const notice =
    store.failed !== null
      ? 'Could not refresh the events · '
      : !store.complete
        ? 'Some events could not be loaded · '
        : unlisted && 'That event is no longer listed · ';

  /**
   * The summary stays beside a failed refresh, since a press on its dismissed count is what turns that filter off
   * again. Loading comes first so that pressing Refresh after a failure shows, and reads out, that it was tried.
   */
  const count = store.awaited ? (
    'Loading events…'
  ) : unloaded ? (
    'Could not load the events. Check your connection and press Refresh.'
  ) : (
    <>
      {notice}
      {children}
    </>
  );

  return (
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
          aria-pressed={onlyNew}
          title={onlyNew ? 'Show every event' : 'Show only these events'}
          onClick={onOnlyNew}
        >
          {newly} new event{newly === 1 ? '' : 's'}
        </button>
        <button type="button" class="ghost" title="Stop marking these events as new" onClick={onAllSeen}>
          Mark all as seen
        </button>
      </p>
    </header>
  );
}
