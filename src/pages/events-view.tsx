/** What the Events page's views share: what each hands the page, and how an event in one opens its source page. */

import type { ComponentChildren, HTMLAttributes } from 'preact';

import type { Prefs } from '../event-prefs.js';
import type { ParsedEvent } from '../event-schedule.js';
import { isNew } from '../event-store.js';
import { isRepeated } from '../popover.js';

/**
 * A view as it is drawn. Each is made by a function rather than a component, because the page draws the count in its
 * header, apart from the body, and both come of the one pass over the events.
 */
export interface EventsView {
  /** Whether the view has a place for an event the filters admit. */
  draws: (ev: ParsedEvent) => boolean;

  /** What the page's count line says of the view. */
  count: ComponentChildren;

  body: ComponentChildren;
}

/**
 * How many events a view shows, the figure its count line leads with. One string, so that a screen reader reads out the
 * noun with a number that changes.
 */
export const EventCount = ({ of }: { of: number }) => <b>{`${of} event${of === 1 ? '' : 's'}`}</b>;

/**
 * The handlers that acknowledge an event, by way of `onSeen`, as a link opens it, from a card, a calendar row or a
 * tracks bar alike. `target="_blank"` leaves the reader on this page, so an event they have just gone and read would
 * otherwise still be announcing itself as new when they come back.
 *
 * `auxclick` as well as `click` because a middle click — how a reader opens something in a background tab without
 * losing their place — fires only the second of the two.
 */
export function opening(ev: ParsedEvent, prefs: Prefs, onSeen: (ev: ParsedEvent) => void) {
  const acknowledge = (event: MouseEvent) => {
    // The second press of a double one opens nothing: the first may have been on something else here, such as the
    // button at the calendar's foot, which moves the page and leaves a row under the pointer.
    if (isRepeated(event)) {
      event.preventDefault();

      return;
    }

    // Left and middle are the two that open the link. Chrome reports a right click as an `auxclick` too, and that
    // opens a menu rather than the event.
    if (event.button > 1 || !isNew(prefs, ev)) {
      return;
    }

    onSeen(ev);
  };

  return { onClick: acknowledge, onAuxClick: acknowledge };
}

/**
 * An event's row in the calendar or its bar on the tracks: a link to its source page, taking the `opening` handlers a
 * card's link takes, or a `<span>` for an event whose link `webLink` dropped — the reason the cards view leaves its
 * overlay out. An `<a>` with no `href` would still be drawn as something to click, yet take no focus and open nothing.
 */
export function EventBar({
  ev,
  prefs,
  onSeen,
  children,
  ...bar
}: {
  ev: ParsedEvent;
  prefs: Prefs;
  onSeen: (ev: ParsedEvent) => void;
  children: ComponentChildren;
} & Pick<HTMLAttributes<HTMLElement>, 'class' | 'style' | 'title'>) {
  return ev.link === undefined ? (
    <span {...bar}>{children}</span>
  ) : (
    <a {...bar} {...opening(ev, prefs, onSeen)} href={ev.link} target="_blank" rel="noopener">
      {children}
    </a>
  );
}
