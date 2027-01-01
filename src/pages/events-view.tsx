/** What the three views of the Events page share: what each answers the page with, its count and a link to an event. */

import type { ComponentChildren, HTMLAttributes } from 'preact';

import type { ParsedEvent } from '../event-schedule.js';
import { isNew, type EventStore } from '../event-store.js';
import { isRepeated } from '../popover.js';

/**
 * What a view answers the page with. Each view is a function rather than a component because its count goes in the
 * page's header and its body under the toolbar, and both come of laying out the same events.
 */
export interface EventsView {
  /** Whether the view has a place for an event the filters admit. */
  draws: (ev: ParsedEvent) => boolean;

  /** What the header's count line says. */
  count: ComponentChildren;

  /** The events themselves. */
  body: ComponentChildren;
}

/**
 * How many events a view shows, the figure its count line leads with. One string, so that a screen reader reads out the
 * noun with a number that changes.
 */
export const EventCount = ({ of }: { of: number }) => <b>{`${of} event${of === 1 ? '' : 's'}`}</b>;

/**
 * The handlers that acknowledge an event as a link opens it, from a card, a calendar row or a tracks bar alike.
 * `target="_blank"` leaves the reader on this page, so an event they have just gone and read would otherwise still be
 * announcing itself as new when they come back.
 *
 * `auxclick` as well as `click` because a middle click — how a reader opens something in a background tab without
 * losing their place — fires only the second of the two.
 */
export function opening(store: EventStore, ev: ParsedEvent) {
  const acknowledge = (event: MouseEvent) => {
    // The second press of a double one opens nothing: the first may have been on something else here, such as the
    // button at the calendar's foot, which moves the page and leaves a row under the pointer.
    if (isRepeated(event)) {
      event.preventDefault();

      return;
    }

    // Left and middle are the two that open the link. Chrome reports a right click as an `auxclick` too, and that opens
    // a menu rather than the event.
    if (event.button > 1 || !isNew(store.prefs, ev)) {
      return;
    }

    store.acknowledge([ev]);
  };

  return { onClick: acknowledge, onAuxClick: acknowledge };
}

/**
 * An event's row in the calendar or its bar on the tracks: a link to its source page, which acknowledges the event as a
 * card's link does, or a `<span>` for an event whose link `webLink` dropped — the reason the cards view leaves its
 * overlay out. An `<a>` with no `href` would still be drawn as something to click, yet take no focus and open nothing.
 */
export function EventBar({
  store,
  ev,
  bar,
  children,
}: {
  store: EventStore;
  ev: ParsedEvent;
  bar: Pick<HTMLAttributes<HTMLElement>, 'class' | 'style' | 'title'>;
  children: ComponentChildren;
}) {
  return ev.link === undefined ? (
    <span {...bar}>{children}</span>
  ) : (
    <a {...bar} {...opening(store, ev)} href={ev.link} target="_blank" rel="noopener">
      {children}
    </a>
  );
}
