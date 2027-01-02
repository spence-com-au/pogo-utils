/**
 * The Map page's sidebar: the filter and the list of every route and waypoint, grouped by continent and country.
 *
 * It is rendered from state, where the layers on the map are Leaflet's (see `map-layers.ts`).
 */

import type { RefObject } from 'preact';
import { useEffect, useState } from 'preact/hooks';

import { copyText, isModified } from '../dom.js';
import { routeSummary } from '../event-feed.js';
import { pressOnce } from '../focus.js';
import { COPY_ICON, DONE_ICON, EYE_ICON, EYE_OFF_ICON, icon } from '../icons.js';
import { passOverSecond } from '../press.js';
import { toHash } from '../router.js';
import { fmtDist } from '../routes.js';
import { addressOf, record, write } from './map-address.js';
import { eventShown, isListed, termOf, type Groups, type Row } from './map-entries.js';
import type { Files } from './map-files.js';
import type { Hiding } from './map-hiding.js';
import type { List } from './map-list.js';
import type { Selection } from './map-selection.js';
import { UndoButton, type Toasts } from './map-toast.js';

/**
 * A copy button that says how it went: the Search page's copy icon, turned to a tick for a moment once a copy has
 * worked. A copy that failed leaves the icon be, the toast saying so in words a tick has no opposite for. Its own
 * component so the tick is state belonging to the one button.
 */
function CopyButton({
  text,
  title,
  onCopied,
  entry,
}: {
  text: string;
  title: string;
  onCopied: (ok: boolean) => void;

  /** The entry's name, which the label gives for a screen reader's list of buttons, where no row is round it. */
  entry: string;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }

    const restore = setTimeout(() => setCopied(false), 1400);

    return () => clearTimeout(restore);
  }, [copied]);

  return (
    <button
      type="button"
      class={copied ? 'copy worked' : 'copy'}
      title={title}
      aria-label={copied ? 'Copied' : `${entry}: ${title}`}
      onClick={(event) => {
        // The row behind it would select the entry otherwise, which a reader reaching for Copy did not ask for.
        event.stopPropagation();

        void copyText(text).then((ok) => {
          setCopied(ok);
          onCopied(ok);
        });
      }}
    >
      {icon(copied ? DONE_ICON : COPY_ICON)}
    </button>
  );
}

/** One entry's row, which a press anywhere but on a button or the link to its event selects. */
function EntryRow({
  row,
  filter,
  isChosen,
  rows,
  select,
  hiding: { showHidden, hide },
  toasts: { say, sayCopied },
}: {
  row: Row;
  filter: string;
  isChosen: boolean;
  rows: RefObject<Map<string, HTMLElement>>;
  select: Selection['select'];
  hiding: Pick<Hiding, 'showHidden' | 'hide'>;
  toasts: Pick<Toasts, 'say' | 'sayCopied'>;
}) {
  const routeClasses = ['route'];

  // A waypoint carries coordinates where a route carries GPX, which is also what the stylesheet tells the two apart by
  // — so the one field decides the class, the glyph and what Copy copies.
  const place = row.coordStr !== null;

  /** The entry and its kind, for a screen reader, which the marker says nothing to. One place can be both kinds. */
  const spoken = `${row.title}, ${place ? 'waypoint' : 'route'}`;

  if (place) {
    routeClasses.push('waypoint');
  }

  if (!isListed(row)) {
    routeClasses.push('hidden');
  }

  if (row.hidden) {
    routeClasses.push('faded');
  }

  if (isChosen) {
    routeClasses.push('active');
  }

  const action = row.dismissed
    ? 'Hidden with its dismissed event — restore the event to show this again'
    : row.hidden
      ? 'Show, and put back in the PGSharp backup'
      : 'Hide, and leave out of the PGSharp backup';

  return (
    <div
      data-entry={row.id}
      class={routeClasses.join(' ')}
      ref={(node) => {
        if (node === null) {
          rows.current.delete(row.id);
        } else {
          rows.current.set(row.id, node);
        }
      }}
      onClick={() => {
        select([row.id]);
        record(row.kind, row.fullName);
      }}
    >
      {/*
       * The row is not a link itself, as it holds the Copy and eye buttons and another, so the name is the one control
       * for it that a keyboard reaches. A press that has the browser open a new tab stops here. Any other bubbles to
       * the row, whose handler selects the entry without a visit to the address.
       */}
      <a
        class="name"
        href={addressOf(row, filter)}
        aria-label={spoken}
        aria-current={isChosen || undefined}
        onClick={(event) => {
          if (isModified(event)) {
            event.stopPropagation();
          } else {
            event.preventDefault();
          }
        }}
      >
        {row.title}
      </a>
      <span class="end">
        {!place && <span class="meta">{fmtDist(row.dist)}</span>}
        <CopyButton
          text={row.coordStr ?? row.gpx ?? ''}
          title={place ? 'Copy coordinates to clipboard' : 'Copy this route as a GPX file'}
          onCopied={(ok) => sayCopied(ok, place ? `${row.title} coordinates` : `“${row.title}” GPX`)}
          entry={row.title}
        />

        {/*
         * The Search page's eye: open while the entry is shown, struck through while it is hidden. Stopped short of the
         * row for the reason Copy is. While the event is dismissed it only says why the entry is hidden, since toggling
         * the Map-page hide would not show it: the event has to be restored on the Events page first.
         */}
        <button
          type="button"
          class="eye"
          title={action}
          aria-label={`${spoken}: ${action}`}
          onClick={(event) => {
            event.stopPropagation();

            if (row.dismissed) {
              say(action, true);

              return;
            }

            // The row goes, or the toggle over the list does with the last one hidden.
            if (row.hidden || !showHidden) {
              passOverSecond(event);
            }

            hide(row);
          }}
          onKeyDown={pressOnce}
        >
          {icon(row.hidden ? EYE_OFF_ICON : EYE_ICON)}
        </button>
      </span>

      {/*
       * A link through to the event on the Events page. The click is stopped short of the row, which would otherwise
       * select the entry as the page changes under it.
       *
       * The span has to be absent rather than empty: an empty one would still give the marker the colour of an event
       * (`.route:has(.eventline)::before`) and take a line of its own.
       */}
      {row.event && (
        <span class="eventline">
          <a
            class="event"
            href={toHash('events', `event=${encodeURIComponent(row.event)}`)}
            title="Show this event on the Events page"
            onClick={(event) => event.stopPropagation()}
          >
            {eventShown(row)}
          </a>
        </span>
      )}
    </div>
  );
}

/**
 * The row that the keyboard's focus goes to as `gone` is hidden, which is for `keepFocus` to say: the next one in an
 * open group, or else the last. None where that leaves no row in sight, and the focus goes to the filter.
 */
function focusedAfter(gone: Row, groups: Groups, open: ReadonlySet<string>) {
  const rows = groups.flatMap(([continent, countries]) =>
    countries.flatMap(([country, held]) => {
      const inSight = open.has(continent) && open.has(`${continent}/${country}`);

      return held.filter((row) => row === gone || (inSight && isListed(row)));
    }),
  );

  const place = rows.indexOf(gone);

  return rows[place + 1] ?? rows[place - 1];
}

/** `all` is a row for every entry, and `groups` holds the same rows. */
export function Sidebar({
  files: { loaded, fatal },
  filter,
  setFilter,
  all,
  groups,
  list: { opened, rows, toggle },
  selection: { chosen, select, letGo },
  hiding,
  toasts,
}: {
  files: Pick<Files, 'loaded' | 'fatal'>;
  filter: string;
  setFilter: (typed: string) => void;
  all: readonly Row[];
  groups: Groups;
  list: Pick<List, 'opened' | 'rows' | 'toggle'>;
  selection: Pick<Selection, 'chosen' | 'select' | 'letGo'>;
  hiding: Pick<Hiding, 'hiddenCount' | 'showHidden' | 'setShowHidden' | 'hide'>;
  toasts: Pick<Toasts, 'toast' | 'say' | 'sayCopied'>;
}) {
  const { hiddenCount, showHidden, setShowHidden, hide } = hiding;
  const term = termOf(filter);
  const open = opened.keys;
  const drawn = all.filter((row) => row.drawn);
  const routeCount = drawn.filter(({ kind }) => kind === 'routes').length;

  const count =
    loaded === null && !fatal
      ? 'Loading routes…'
      : all.length === 0
        ? 'No routes loaded'
        : drawn.length === 0
          ? 'All hidden'
          : term !== ''
            ? `${drawn.filter((row) => row.hit).length} of ${drawn.length} match`
            : routeSummary({ routes: routeCount, waypoints: drawn.length - routeCount });

  // An entry hidden while the hidden ones are shown is still in the list, with the focus on the eye that puts it back.
  const gone = all.find((row) => row.id === toasts.toast?.undo?.id && !isListed(row));
  const undoAfter = gone && focusedAfter(gone, groups, open);

  /**
   * The **Undo** of the message at the foot of the map again, for the keyboard and a screen reader, which reach that
   * one only past the rest of the list. This comes straight after the row that has the focus, or after the filter.
   */
  const undo = gone && <UndoButton key="undo" justHidden={gone} hide={hide} />;

  return (
    <aside id="sidebar">
      <header>
        <h1 class="sr">Map</h1>
        <div class="sub" aria-live="polite">
          {count}
        </div>
        <div class="sub">Walking routes and places to teleport to, for PGSharp. Press one to see it on the map.</div>
      </header>

      <div class="search">
        <input
          type="search"
          placeholder="Filter routes &amp; waypoints…"
          autocomplete="off"
          value={filter}
          onInput={(event) => {
            const typed = event.currentTarget.value;

            setFilter(typed);
            write((params) => (typed.trim() ? params.set('q', typed.trim()) : params.delete('q')));
          }}
        />

        {hiddenCount > 0 && (
          <label class="toggle">
            <input
              type="checkbox"
              checked={showHidden}
              onChange={({ currentTarget: { checked } }) => {
                if (!checked) {
                  letGo(all.flatMap((row) => (row.hidden ? [row.id] : [])));
                }

                setShowHidden(checked);
              }}
            />
            Show {hiddenCount} hidden
          </label>
        )}

        {!undoAfter && undo}
      </div>

      <div id="list">
        {groups.map(([continent, countries]) => {
          const shownHere = countries.reduce((sum, [, held]) => sum + held.filter(isListed).length, 0);
          const classes = ['continent-group'];

          if (!open.has(continent)) {
            classes.push('collapsed');
          }

          if (shownHere === 0) {
            classes.push('hidden');
          }

          return (
            <div key={continent} class={classes.join(' ')}>
              <button
                type="button"
                class="continent"
                aria-expanded={open.has(continent)}
                onClick={() => toggle(continent)}
              >
                <span class="chev" aria-hidden="true">
                  ▾
                </span>
                <span>{continent}</span>
                <span class="gcount">{shownHere}</span>
              </button>

              <div class="continent-items">
                {countries.map(([country, held]) => {
                  const key = `${continent}/${country}`;
                  const shown = held.filter(isListed).length;
                  const inner = ['country-group'];

                  if (!open.has(key)) {
                    inner.push('collapsed');
                  }

                  if (shown === 0) {
                    inner.push('hidden');
                  }

                  return (
                    <div key={country} class={inner.join(' ')}>
                      <button
                        type="button"
                        class="country"
                        data-country={country}
                        aria-expanded={open.has(key)}
                        onClick={() => toggle(key)}
                      >
                        <span class="chev" aria-hidden="true">
                          ▾
                        </span>
                        <span>{country}</span>
                        <span class="gcount">{shown}</span>
                      </button>

                      <div class="country-items">
                        {held.map((row) => [
                          <EntryRow
                            key={row.id}
                            row={row}
                            filter={filter}
                            isChosen={chosen.has(row.id)}
                            rows={rows}
                            select={select}
                            hiding={hiding}
                            toasts={toasts}
                          />,
                          row === undoAfter && undo,
                        ])}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        {/* With no entries at all it is the count or the banner that says why, not the filter. */}
        <p class="nomatch" hidden={all.length === 0 || all.some(isListed)}>
          {all.some((row) => row.hit)
            ? 'The routes and waypoints that would be here are hidden.'
            : 'No routes or waypoints match that filter.'}
        </p>
      </div>

      <footer>
        Map data ©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
          OpenStreetMap
        </a>{' '}
        contributors
      </footer>
    </aside>
  );
}
