/** The Map page's sidebar: the filter and, by continent and country, a row for each route and waypoint. */

import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';

import { continentOf } from '../countries.js';
import { copyText, isModified } from '../dom.js';
import { routeSummary } from '../event-feed.js';
import { pressOnce } from '../focus.js';
import { COPY_ICON, DONE_ICON, EYE_ICON, EYE_OFF_ICON, icon } from '../icons.js';
import { passOverSecond } from '../press.js';
import { toHash } from '../router.js';
import { byKey, fmtDist } from '../routes.js';
import { addressOf, record, write } from './map-address.js';
import { eventShown, groupKeys, termOf, type Row } from './map-entries.js';
import type { List } from './map-list.js';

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
      class={copied ? 'copy done' : 'copy'}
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

/** What a row, and its Copy and its eye, have the page do. */
interface RowHandlers {
  select: (ids: readonly string[]) => void;
  hide: (row: Row) => void;
  say: (text: string, longer?: boolean) => void;
  sayCopied: (ok: boolean, what: string) => void;
}

const isListed = (row: Row) => row.drawn && row.hit;

function EntryRow({
  row,
  isChosen,
  filter,
  showHidden,
  elements,
  select,
  hide,
  say,
  sayCopied,
}: RowHandlers & {
  row: Row;
  isChosen: boolean;
  filter: string;
  showHidden: boolean;
  elements: RefObject<Map<string, HTMLElement>>;
}) {
  const classes = ['route'];

  // A waypoint carries coordinates where a route carries GPX, which is also what the stylesheet tells the two apart by
  // — so the one field decides the class, the glyph and what Copy copies.
  const place = row.coordStr !== null;

  if (place) {
    classes.push('waypoint');
  }

  if (!isListed(row)) {
    classes.push('hidden');
  }

  if (row.hidden) {
    classes.push('faded');
  }

  if (isChosen) {
    classes.push('active');
  }

  const action = row.dismissed
    ? 'Hidden with its dismissed event — restore the event to show this again'
    : row.hidden
      ? 'Show, and put back in the PGSharp backup'
      : 'Hide, and leave out of the PGSharp backup';

  return (
    <div
      data-entry={row.id}
      class={classes.join(' ')}
      ref={(node) => {
        if (node === null) {
          elements.current.delete(row.id);
        } else {
          elements.current.set(row.id, node);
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
          aria-label={`${row.title}: ${action}`}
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

/** The rows in the groups the list draws them in: those of each country, in its continent. */
function continentsOf(rows: readonly Row[]): [string, [string, Row[]][]][] {
  const byCountry = new Map<string, Row[]>();

  for (const row of rows) {
    const held = byCountry.get(row.country);

    if (held === undefined) {
      byCountry.set(row.country, [row]);
    } else {
      held.push(row);
    }
  }

  const byContinent = new Map<string, [string, Row[]][]>();

  for (const [country, held] of byCountry) {
    const continent = continentOf(country);
    const group = byContinent.get(continent);

    // Within each country, routes and waypoints are interleaved and sorted alphabetically by name.
    held.sort((a, b) => a.name.localeCompare(b.name) || a.dist - b.dist);

    if (group === undefined) {
      byContinent.set(continent, [[country, held]]);
    } else {
      group.push([country, held]);
    }
  }

  return [...byContinent].sort(byKey);
}

export function Sidebar({
  loaded,
  fatal,
  rows,
  hiddenCount,
  selected,
  list,
  filter,
  setFilter,
  showHidden,
  setShowHidden,
  letGo,
  ...handlers
}: RowHandlers & {
  selected: readonly string[];
  list: List;
  filter: string;
  setFilter: (filter: string) => void;
  hiddenCount: number;
  showHidden: boolean;
  setShowHidden: (show: boolean) => void;

  /** Whether the entries are here to list, and whether there are none to come. */
  loaded: boolean;
  fatal: boolean;

  /** A row for every entry, those not listed among them. */
  rows: readonly Row[];

  /** Deselects the entries that are about to leave the map. */
  letGo: (ids: readonly string[]) => void;
}) {
  const { opened, setOpened, left, keepPlace, returning, elements } = list;
  const term = termOf(filter);
  const chosen = new Set(selected);

  /** Put the list back where the reader left it. The whole sidebar scrolls on a phone, and the list alone elsewhere. */
  useLayoutEffect(() => {
    if (loaded) {
      keepPlace(left ?? 0);

      for (const box of document.querySelectorAll('#sidebar, #list')) {
        box.scrollTop = left ?? 0;
      }
    }
  }, [loaded]);

  /**
   * The first of a selection, scrolled to once the groups above it are open, which is the render this runs after. A
   * frame later still, since a press that empties the filter then has every other group closed, moving the row. Not for
   * one the address had as the reader came back, who may have scrolled on from it.
   */
  useEffect(() => {
    const first = selected[0];

    if (first !== undefined && !returning.current) {
      requestAnimationFrame(() => elements.current.get(first)?.scrollIntoView({ block: 'nearest' }));
    }

    if (loaded) {
      returning.current = false;
    }
  }, [selected, loaded]);

  /** The rows the filter leaves, by their ids, or nothing while it is empty and leaves them all. */
  const found = term === '' ? '' : rows.flatMap(({ id, hit }) => (hit ? [id] : [])).join(' ');

  /**
   * Every group reopened for the rows the filter leaves, the hidden ones among them for when they are shown, and
   * everything but what is selected closed again when the box is emptied, so a reader's own collapsing lasts until the
   * next keystroke. Keyed on the term and on the rows it finds, for one typed before the entries arrive or before the
   * events that name some of them do, so it is those changing that resets them rather than any of the other reasons
   * this component renders. Nor does coming back to the page, whose groups were opened for the term it still has.
   */
  useEffect(() => {
    if (!loaded || (term === opened.term && found === opened.found)) {
      return;
    }

    const within = rows.filter(({ id, hit }) => (term === '' ? chosen.has(id) : hit));

    setOpened({ term, found, keys: new Set(within.flatMap(({ country }) => groupKeys(country))) });
  }, [term, found, loaded]);

  const open = opened.keys;

  const toggle = (key: string) =>
    setOpened((was) => {
      const next = new Set(was.keys);

      if (!next.delete(key)) {
        next.add(key);
      }

      return { ...was, keys: next };
    });

  const onScroll = ({ currentTarget }: { currentTarget: HTMLElement }) => keepPlace(currentTarget.scrollTop);

  const drawn = rows.filter((row) => row.drawn);
  const routeCount = drawn.filter(({ kind }) => kind === 'routes').length;

  const count =
    !loaded && !fatal
      ? 'Loading routes…'
      : rows.length === 0
        ? 'No routes loaded'
        : drawn.length === 0
          ? 'All hidden'
          : term !== ''
            ? `${drawn.filter((row) => row.hit).length} of ${drawn.length} match`
            : routeSummary({ routes: routeCount, waypoints: drawn.length - routeCount });

  return (
    <aside id="sidebar" onScroll={onScroll}>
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
                  letGo(rows.filter((row) => row.hidden).map(({ id }) => id));
                }

                setShowHidden(checked);
              }}
            />
            Show {hiddenCount} hidden
          </label>
        )}
      </div>

      <div id="list" onScroll={onScroll}>
        {continentsOf(rows).map(([continent, countries]) => {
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
                <span class="chev">▾</span>
                <span>{continent}</span>
                <span class="gcount">{shownHere}</span>
              </button>

              <div class="continent-items">
                {countries.sort(byKey).map(([country, held]) => {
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
                        <span class="chev">▾</span>
                        <span>{country}</span>
                        <span class="gcount">{shown}</span>
                      </button>

                      <div class="country-items">
                        {held.map((row) => (
                          <EntryRow
                            key={row.id}
                            row={row}
                            isChosen={chosen.has(row.id)}
                            filter={filter}
                            showHidden={showHidden}
                            elements={elements}
                            {...handlers}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        {/* With no entries at all it is the count or the banner that says why, not the filter. */}
        <p class="nomatch" hidden={rows.length === 0 || rows.some(isListed)}>
          {rows.some((row) => row.hit)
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
