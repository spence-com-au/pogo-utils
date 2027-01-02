/**
 * The notifications control at the end of the top bar, on every tab: how many notices are waiting, and the list of
 * them when opened.
 *
 * A notice is anything the reader has not acknowledged yet. The list is not a history — clearing one is acknowledging
 * it, and an acknowledged notice is gone rather than greyed. Three kinds so far: new events, and a new release of
 * PGSharp or of the Coin Bag. Another joins by adding a source to `SOURCES` that names its store, answers its own
 * unacknowledged notices and knows how to clear one or all of them.
 */

import { useEffect, useRef, useState } from 'preact/hooks';

import { coinBagReleaseStore } from './coin-bag/release-store.js';
import { relative, statusOf, type ParsedEvent } from './event-schedule.js';
import { eventStore, type EventStore } from './event-store.js';
import { keepFocus } from './focus.js';
import { dateFormat } from './locale.js';
import { pgsharpReleaseStore } from './pgsharp/release-store.js';
import { behindPanel, useDismiss } from './popover.js';
import { type ReleaseStore } from './release-store.js';
import { toHash } from './router.js';
import { useStore, type Store } from './store.js';

/** One entry in the list, whatever kind of thing it reports. */
export interface Notice {
  title: string;

  /**
   * The line under the title. A `Date` in it is drawn relative to when the list draws — "2 days ago" — with the day
   * itself on hover, so the times stay text the source cannot word ahead of the moment they are read.
   */
  detail: readonly (string | Date)[];

  /** Unique across every kind, so a source prefixes its own IDs. */
  key: string;

  /** Where choosing it takes the reader. */
  href: string;

  /**
   * Off this site, so opened in a new tab — and acknowledged by being chosen, since nothing here learns otherwise that
   * the reader followed it. An event needs neither: its link opens the Events page on it, which acknowledges it there.
   */
  external?: boolean;

  /** Acknowledge it, which is what takes it off the list — and off anywhere else the same fact is shown. */
  clear: () => void;
}

const dayFmt = dateFormat({ month: 'short', day: 'numeric' });
const dayYearFmt = dateFormat({ month: 'short', day: 'numeric', year: 'numeric' });

/** A day, with its year where that is not the current one, as `timeRange` writes the dates on a card. */
export const dayOf = (at: Date, now: Date) => (at.getFullYear() === now.getFullYear() ? dayFmt : dayYearFmt).format(at);

/**
 * One notice per event the Events page would mark New. Choosing one opens that page on the event, through the same
 * `?event=` link the Map page's route cards use; clearing one marks the event seen, which takes the mark off its card.
 */
function eventNotices(): Notice[] {
  const now = new Date();

  return eventStore.newlyVisible().map((ev) => eventNotice(ev, now));
}

/** Where an event sits relative to now, by the reader's own clock, as its card has it. */
function standing(ev: ParsedEvent, now: Date) {
  const status = statusOf(ev, now);

  switch (status.kind) {
    case 'upcoming':
      return `from ${dayOf(status.at, now)}`;
    case 'active':
      return 'on now';
    case 'ended':
      return `ended ${dayOf(status.at, now)}`;
    case 'tbd':
      return 'date unknown';
  }
}

/**
 * The notice for one event. A start still to come is a date, being what a reader plans around; the relative time is
 * when the site first vended the event, as a release's is when it was first seen, and an event not yet stamped has
 * none.
 */
export function eventNotice(ev: ParsedEvent, now: Date): Notice {
  return {
    key: `event:${ev.eventID}`,
    title: ev.name,
    detail: [`${ev.heading || ev.eventType} · ${standing(ev, now)}`, ...(ev.added ? [' · seen ', ev.added] : [])],
    href: toHash('events', `event=${encodeURIComponent(ev.eventID)}`),
    clear: () => eventStore.acknowledge([ev]),
  };
}

/**
 * One kind of notice: what of it is waiting, and how to clear all of that at once. The second is its own rather than a
 * loop over each notice's `clear`, which for events would write the seen set and redraw every reader once per event.
 */
interface Source {
  /** What the list redraws on, and what it loads once per document. */
  store: Store & { ensureLoaded: () => Promise<void> };
  notices: () => Notice[];
  clearAll: () => void;
}

/**
 * The source for an app's release, while it is a version this browser has not acknowledged — never on a first visit,
 * which takes the current one as its baseline. Choosing it opens the release's link, which `action` says what the
 * reader finds there.
 */
function releaseSource(store: ReleaseStore, id: string, name: string, action: string): Source {
  return {
    notices: () => {
      const release = store.unacknowledged();

      return release === null
        ? []
        : [
            {
              key: `${id}:${release.version}`,
              title: `${name} ${release.version}`,
              detail: ['Seen ', new Date(release.firstSeen), ` · ${action}`],
              href: release.url,
              external: true,
              clear: () => store.acknowledge(),
            },
          ];
    },
    clearAll: () => store.acknowledge(),
    store,
  };
}

/**
 * Every kind of notice, in the order the list shows them. PGSharp's link downloads the APK, the same one the
 * Integrations page's button names. The Coin Bag's opens the release's page instead, which is where a reader picks the
 * APK or the IPA. Exported for the test that holds each to its own store.
 */
export const SOURCES: readonly Source[] = [
  releaseSource(pgsharpReleaseStore, 'pgsharp', 'PGSharp', 'Download the APK'),
  releaseSource(coinBagReleaseStore, 'coin-bag', 'Coin Bag', 'See the release'),
  { store: eventStore, notices: eventNotices, clearAll: () => eventStore.acknowledge(eventStore.newlyVisible()) },
];

/**
 * What the button and the list say with no notice waiting. Nothing is new only once both events files have been read,
 * so before that it is being checked or could not be. It goes by the events alone, as the release stores keep no record
 * of a load that failed. Told as being checked on the first load only, so it does not flash up at every refetch.
 */
export function noneWaiting({
  loading,
  generation,
  complete,
}: Pick<EventStore, 'loading' | 'generation' | 'complete'>) {
  if (loading && generation === 0) {
    return 'Checking…';
  }

  return complete ? 'Nothing new.' : 'Could not check for new events.';
}

export function Notices() {
  // `SOURCES` never changes, so these are the same hooks in the same order on every draw.
  for (const { store } of SOURCES) {
    useStore(store);
  }

  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  // Each file once per document, whichever tab it opens on. The Events and Integrations pages ask for the same loads
  // and are handed them.
  useEffect(() => {
    for (const { store } of SOURCES) {
      void store.ensureLoaded();
    }
  }, []);

  useDismiss(open, () => setOpen(false), root);

  const notices = SOURCES.flatMap((source) => source.notices());
  const count = notices.length;
  const now = new Date();
  const none = noneWaiting(eventStore);
  const label = `Notifications: ${count === 0 ? none : `${count} new`}`;

  return (
    <div class="menu notices" ref={root}>
      <button
        type="button"
        class="menu-toggle"
        aria-expanded={open}
        aria-controls="notices-list"
        aria-label={label}
        title={label}
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden="true">🔔</span>
        {count > 0 && (
          <span class="notices-count" aria-hidden="true">
            {count}
          </span>
        )}
      </button>

      {open && <div {...behindPanel(() => setOpen(false))} />}
      <div class="menu-panel" id="notices-list" hidden={!open}>
        <div class="menu-head">
          <span>Notifications</span>
          {count > 0 && (
            <button
              type="button"
              class="notices-clear-all"
              onClick={() => {
                keepFocus('.notices .menu-toggle');

                for (const source of SOURCES) {
                  source.clearAll();
                }
              }}
            >
              Clear all
            </button>
          )}
        </div>

        {count === 0 ? (
          <p class="notices-empty">{none}</p>
        ) : (
          <ul>
            {notices.map((notice) => (
              <li key={notice.key}>
                <a
                  href={notice.href}
                  target={notice.external ? '_blank' : undefined}
                  rel={notice.external ? 'noopener' : undefined}
                  onClick={() => {
                    keepFocus('.notices .menu-toggle');
                    setOpen(false);

                    if (notice.external) {
                      notice.clear();
                    }
                  }}

                  // The middle button opens it in a tab behind this one, so the list stays open for the next. The right
                  // one's menu is an `auxclick` too.
                  onAuxClick={({ button }) => {
                    if (button === 1 && notice.external) {
                      keepFocus('.notices .menu-toggle, .notices-clear');
                      notice.clear();
                    }
                  }}
                >
                  <span class="notices-title">{notice.title}</span>
                  <span class="notices-detail">
                    {notice.detail.map((part) =>
                      typeof part === 'string' ? (
                        part
                      ) : (
                        <time dateTime={part.toISOString()} title={dayOf(part, now)}>
                          {relative(part, now)}
                        </time>
                      ),
                    )}
                  </span>
                </a>
                <button
                  type="button"
                  class="notices-clear"
                  title="Clear this notification"
                  aria-label={`Clear “${notice.title}”`}
                  onClick={() => {
                    keepFocus('.notices .menu-toggle, .notices-clear');
                    notice.clear();
                  }}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
