/** One event on the Events page's Cards view. */

import { routeSummary } from '../event-feed.js';
import type { Prefs } from '../event-prefs.js';
import { DAY_MS, relative, statusOf, timeRange, typeClass, type ParsedEvent } from '../event-schedule.js';
import { isDismissed, isNew } from '../event-store.js';
import { keepFocus } from '../focus.js';
import { usePicture } from '../picture.js';
import { toHash } from '../router.js';
import type { EventEntries } from '../types.js';
import { opening } from './events-view.js';

/**
 * How near an event's start or end has to be for the card's label to read as urgent — the `soon` class. A day covers
 * the "today or tonight" window a reader would actually change their plans over.
 */
const SOON_MS = DAY_MS;

/**
 * The largest per-card delay step in the grid's entry animation, in card positions. Past this the cards share the last
 * step, so a bucket of sixty does not leave its tail arriving a second and a half late.
 */
const STAGGER_MAX = 14;

/**
 * A card's picture, which takes itself off the card when it fails to load rather than leaving the browser's
 * broken-image glyph. Its own component so the failure is state rather than a node removing itself from a tree the
 * reconciler believes it still owns. Cards are keyed by event ID, so the refetch hands this same instance a rehosted
 * image under an unchanged event.
 */
function Thumb({ src }: { src: string }) {
  const { missing, onError } = usePicture(src);

  return missing ? null : <img class="thumb" loading="lazy" src={src} alt="" onError={onError} />;
}

/** What finds an event's card in the grid. */
const slotOf = ({ eventID }: ParsedEvent) => `[data-event="${CSS.escape(eventID)}"]`;

/** One card. The overlay link covers it, so every other control has to be a sibling of that link. */
export function Card({
  ev,
  now,
  prefs,
  onSeen,
  onDismiss,
  onUndismiss,
  index,
  undoing,
  entries,
}: {
  ev: ParsedEvent;
  now: Date;
  prefs: Prefs;
  onSeen: (ev: ParsedEvent) => void;
  onDismiss: (ev: ParsedEvent) => void;
  onUndismiss: (ev: ParsedEvent) => void;

  /** How many cards are ahead of it in its bucket, which its entry animation waits for. */
  index: number;

  /** Whether the card is there only to offer to undo the event's dismissal. */
  undoing: boolean;

  /** The routes and waypoints the Map has for the event, where it has any. */
  entries: EventEntries | undefined;
}) {
  const status = statusOf(ev, now);
  const dismissed = isDismissed(prefs, ev);
  const fresh = isNew(prefs, ev);
  const summary = entries ? routeSummary(entries) : null;

  return (
    <article
      data-event={ev.eventID}
      class={`card ${status.kind}${dismissed ? ' dismissed' : ''}${undoing ? ' undoable' : ''}${typeClass(ev.eventType)}`}
      style={{ '--i': String(Math.min(index, STAGGER_MAX)) }}
    >
      {/*
       * A transparent overlay link makes the whole card open the event's source page while keeping the dismiss button
       * a sibling rather than a child: an anchor may not contain interactive content. Left out for an event whose
       * link `webLink` dropped, rather than drawn as an overlay that opens nothing, and for one just dismissed, where
       * the second tap of a double tap on the × would open it.
       */}
      {ev.link !== undefined && !undoing && (
        <a
          class="card-link"
          href={ev.link}
          target="_blank"
          rel="noopener"
          aria-label={`Open “${ev.name}”`}
          {...opening(ev, prefs, onSeen)}
        />
      )}

      {/*
       * A card just dismissed has **Undo** over the middle of it, away from where the × was, or the second tap of a
       * double tap would undo the first. Keyed, so that it is not the × made over, which would keep the focus and so
       * dismiss and restore the event for as long as Enter is held.
       *
       * Any other dismissed card only appears while "Dismissed" is on; there the same corner button restores it
       * rather than dismissing it again.
       */}
      {undoing ? (
        <button
          key="undo"
          type="button"
          class="navbtn undo"
          aria-label={`Undo dismissing “${ev.name}”`}
          onClick={() => {
            keepFocus(slotOf(ev), '.dismiss');
            onUndismiss(ev);
          }}
        >
          Undo
        </button>
      ) : (
        <button
          type="button"
          class="dismiss"
          title={dismissed ? 'Restore this event' : 'Dismiss this event'}
          aria-label={`${dismissed ? 'Restore' : 'Dismiss'} “${ev.name}”`}
          onClick={() => {
            if (dismissed) {
              keepFocus('.controls .active, .dismiss');
              onUndismiss(ev);
            } else {
              keepFocus(slotOf(ev), '.undo');
              onDismiss(ev);
            }
          }}
        >
          {dismissed ? '↩' : '×'}
        </button>
      )}

      {/*
       * The mark for an event that has appeared since the reader last acknowledged the page, and the button that
       * clears it. A sibling of the overlay link for the same reason the dismiss button is one: that link covers the
       * card and would swallow the click. It takes the opposite corner, so the card's two controls read as a pair —
       * and the left edge is already the status stripe.
       */}
      {fresh && (
        <button
          type="button"
          class="new-mark"
          inert={undoing}
          title="Mark as seen"

          // Leads with the word on the button, which is what a voice command names it by.
          aria-label={`New: mark “${ev.name}” as seen`}

          onClick={() => {
            keepFocus('.card', '.card-link, .dismiss, .undo');
            onSeen(ev);
          }}
        >
          New
        </button>
      )}

      {ev.image && <Thumb src={ev.image} />}

      <div class="body" inert={undoing}>
        <span class="badge">{ev.heading || ev.eventType}</span>
        <h3>{ev.name}</h3>
        <p class="when">{timeRange(ev, now)}</p>

        {/*
         * An event already over is never urgent however recently it ended, so only a pending edge takes the `soon`
         * accent.
         */}
        {status.at && (
          <p class={status.kind !== 'ended' && status.at.getTime() - now.getTime() < SOON_MS ? 'rel soon' : 'rel'}>
            {status.kind === 'upcoming' ? 'Starts' : status.kind === 'ended' ? 'Ended' : 'Ends'}{' '}
            {relative(status.at, now)}
          </p>
        )}

        {/*
         * What this repository added for the event, linking through to it on the map. Last, so that the absolute
         * dates and the relative ones stay together above it. The query is what lands the link on the entry rather
         * than on the whole list of routes. The stylesheet puts the Map tab's own glyph in front, so the destination
         * is named the same way twice; the accessible name says it in words instead.
         */}
        {summary !== null && (
          <a
            class="routes"
            href={toHash('map', `event=${encodeURIComponent(ev.eventID)}`)}
            title="Show on the map"
            aria-label={`Show ${summary} for “${ev.name}” on the map`}
          >
            {summary}
          </a>
        )}
      </div>
    </article>
  );
}
