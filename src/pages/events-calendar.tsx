/** The Events page's Calendar view: a month listed as the days events start and end on. */

import { useLayoutEffect, useRef } from 'preact/hooks';

import type { Prefs } from '../event-prefs.js';
import {
  agendaOf,
  earlierMonthOf,
  listedIn,
  nextMonthOf,
  startOfDay,
  statusOf,
  timeRange,
  typeClass,
  type AgendaEntry,
  type ParsedEvent,
} from '../event-schedule.js';
import { isDismissed, isNew, matches, type CardsFilter } from '../event-store.js';
import { keepFocus } from '../focus.js';
import { useKept } from '../kept.js';
import { replaceHeld } from '../router.js';
import { clockFor, dayFmt, dayYearFmt, longDayFmt, monthFmt, monthNameFmt, weekdayFmt } from './events-dates.js';
import { EventBar, EventCount, type EventsView } from './events-view.js';

/**
 * Where the reader has the calendar: the month it shows and what they have unfolded in it. For the page to hold, as the
 * view goes when another opens. `toStart` scrolls the page to the start of the view.
 */
export function useCalendar(now: Date, toStart: () => void) {
  /**
   * The month the calendar view is showing, or the current one until the reader steps off it. `showMonth` keeps it with
   * the history entry, as `keepScroll` keeps the scroll, which is a place in that month and no other. A reload goes by
   * that. Back goes by what `useKept` keeps, since a held key can leave the entry a few months behind. A count of
   * months from year 0 rather than a `Date`, which a reader who has flown west since would find in the month before.
   */
  const [calMonth, setCalMonth] = useKept(
    'calMonth',
    (history.state as { month?: number | null } | null)?.month ?? null,
  );

  const thisMonth = now.getFullYear() * 12 + now.getMonth();
  const month = calMonth ?? thisMonth;

  // What the calendar view has unfolded: the events covering the whole month, the days whose own list of what runs
  // through them is, each as the time it starts at, and the days before today.
  const [showAllMonth, setShowAllMonth] = useKept('showAllMonth', false);
  const [showAllDay, setShowAllDay] = useKept<readonly number[]>('showAllDay', []);
  const [showEarlier, setShowEarlier] = useKept('showEarlier', false);

  /** Whether the month about to be drawn was opened from the foot of the last one; spent as it is drawn. */
  const fromFoot = useRef(false);

  /**
   * A month opened from the foot of the last one starts at its own bar, where the page would otherwise stay as far down
   * as that foot was. The arrows and Today are in the bar, so a reader pressing one of those is there already.
   *
   * A layout effect, so the month is never painted at the old depth. Focus stays on the button at the foot, so that
   * pressing it again from the keyboard opens the month after.
   */
  useLayoutEffect(() => {
    if (fromFoot.current) {
      fromFoot.current = false;
      toStart();
    }
  }, [calMonth]);

  /**
   * Open a month on the calendar, or the current one for `null`, and have Back and a reload return to it. The current
   * one is held as `null` when stepped to as well, so that the page follows the date into the next.
   */
  function showMonth(next: number | null) {
    const held = next === thisMonth ? null : next;

    setCalMonth(held);
    replaceHeld({ month: held });
  }

  /** Open the month after, from the button at the foot of this one. */
  function showNext() {
    fromFoot.current = true;
    showMonth(month + 1);
  }

  return {
    month,
    showMonth,
    showNext,
    showAllMonth,
    setShowAllMonth,
    showAllDay,
    setShowAllDay,
    showEarlier,
    setShowEarlier,
  };
}

/**
 * One event on the calendar: its name, and when on that day it starts or ends.
 *
 * The New mark is a label rather than the card's button, because the row is a link and a button cannot sit inside one;
 * opening the row clears it, as the header's button does. That an event is dismissed is a label for the same reason,
 * and restoring it is left to the cards. Each label starts with a space, without which a screen reader runs it into the
 * word before it.
 *
 * On the page the swatch alone gives the event's type, so it is in words in the tip and for a screen reader.
 */
function AgendaRow({
  ev,
  when,
  now,
  prefs,
  onSeen,
}: {
  ev: ParsedEvent;
  when: string;
  now: Date;
  prefs: Prefs;
  onSeen: (ev: ParsedEvent) => void;
}) {
  const dismissed = isDismissed(prefs, ev);
  const type = ev.heading || ev.eventType;

  return (
    <EventBar
      ev={ev}
      prefs={prefs}
      onSeen={onSeen}
      class={`agenda-row ${statusOf(ev, now).kind}${dismissed ? ' dismissed' : ''}${typeClass(ev.eventType)}`}
      title={`${type} · ${timeRange(ev, now)}`}
    >
      <span class="agenda-name">
        {ev.name}
        {isNew(prefs, ev) && (
          <>
            {' '}
            <span class="agenda-new">New</span>
          </>
        )}
        {dismissed && (
          <>
            {' '}
            <span class="agenda-dismissed">Dismissed</span>
          </>
        )}
      </span>
      <span class="sr">{type}</span>
      <span class="agenda-when">{when}</span>
    </EventBar>
  );
}

/** The button that folds away the list with the ID `list`, which `running` is in. */
const Fold = ({
  label,
  list,
  running,
  open,
  onPress,
}: {
  label: string;
  list: string;
  running: readonly ParsedEvent[];
  open: boolean;
  onPress: () => void;
}) => (
  <button type="button" class="fold" aria-controls={list} aria-expanded={open} onClick={onPress}>
    {label}
    <span class="agenda-count">{running.length}</span>
    <span class="swatches" aria-hidden="true">
      {running.map((ev) => (
        <span key={ev.eventID} class={`swatch${typeClass(ev.eventType)}`} />
      ))}
    </span>
  </button>
);

/**
 * The calendar view: the month as the days events start and end on or run through, with the events covering the whole
 * month folded into one list above them, and in the month holding today, the days before it folded away too. What
 * runs through a day is folded away under it, but for today's.
 */
export function calendarView({
  events,
  prefs,
  filter,
  onSeen,
  calendar,
  narrowed,
  isVisible,
}: {
  events: readonly ParsedEvent[];
  prefs: Prefs;
  filter: CardsFilter;
  onSeen: (ev: ParsedEvent) => void;
  calendar: ReturnType<typeof useCalendar>;

  /** Whether a search or a count has narrowed the page, either of which can leave a month with nothing. */
  narrowed: boolean;

  /** Whether an event survives the filters in force. */
  isVisible: (ev: ParsedEvent) => boolean;
}): EventsView {
  const { now } = filter;
  const { month: shown, showMonth, showAllMonth, setShowAllMonth } = calendar;
  const { showAllDay, setShowAllDay, showEarlier, setShowEarlier } = calendar;
  const year = Math.floor(shown / 12);
  const index = shown % 12;
  const month = new Date(year, index, 1);
  const next = new Date(year, index + 1, 1);
  const today = startOfDay(now).getTime();
  const visible = events.filter(isVisible);
  const { allMonth, days } = agendaOf(visible, month, now);
  const listed = listedIn(events, month, now);
  const draws = (ev: ParsedEvent) => listed.has(ev);
  const inMonth = visible.filter(draws).length;

  // Narrowing can empty a month that has events, so an empty one leads to the next month where something matches, or
  // back to the nearest where nothing later does.
  const matchMonth =
    narrowed && inMonth === 0 ? (nextMonthOf(visible, month, now) ?? earlierMonthOf(visible, month, now)) : null;

  // Held against every event, so that one in a past month, or that the filters hide, is not said to be nowhere.
  const found = events.some((ev) => matches(ev, filter));
  const none = !found ? 'No event matches.' : inMonth === 0 ? 'No match this month.' : 'No match today.';

  /**
   * How many of the days come before today, which are the first that many since the days run in order. Counted in the
   * month holding today alone: a month already over is nothing but earlier days, and folding the lot would leave only
   * the button.
   */
  const earlier =
    year === now.getFullYear() && index === now.getMonth() ? days.filter(({ day }) => +day < today).length : 0;

  /** A date, with the year where it is not the year of the month on show. */
  const date = (at: Date) => (at.getFullYear() === year ? dayFmt : dayYearFmt).format(at);

  /** When on its day an entry starts or ends, or both for an event that is over within the day. */
  function when({ ev: { start, end }, edge }: AgendaEntry) {
    if (edge === 'end' || start === null) {
      return end === null ? '' : `Ends ${clockFor(end).format(end)}`;
    }

    if (end === null) {
      return `Starts ${clockFor(start).format(start)}`;
    }

    return edge === 'both'
      ? clockFor(start, end).formatRange(start, end)
      : `Starts ${clockFor(start).format(start)}, ends ${date(end)}`;
  }

  /** For an event listed for running all month, or right through a day. */
  const until = ({ end }: ParsedEvent) => (end === null ? '' : `Ends ${date(end)}`);

  const row = (ev: ParsedEvent, at: string) => (
    <AgendaRow key={ev.eventID} ev={ev} when={at} now={now} prefs={prefs} onSeen={onSeen} />
  );

  return {
    draws,
    count: (
      <>
        {monthFmt.format(month)} · <EventCount of={inMonth} />
      </>
    ),
    body: (
      <>
        <div class="calbar">
          <button type="button" class="navbtn" aria-label="Previous month" onClick={() => showMonth(shown - 1)}>
            ‹
          </button>
          <span class="callabel">{monthFmt.format(month)}</span>
          <button type="button" class="navbtn" aria-label="Next month" onClick={() => showMonth(shown + 1)}>
            ›
          </button>
          <button type="button" class="navbtn" onClick={() => showMonth(null)}>
            Today
          </button>
        </div>

        <div class="agenda">
          {allMonth.length > 0 && (
            <section class="agenda-all">
              <h2>
                <Fold
                  label="All month"
                  list="all-month"
                  running={allMonth}
                  open={showAllMonth}
                  onPress={() => setShowAllMonth(!showAllMonth)}
                />
              </h2>
              <div id="all-month" class="agenda-list" hidden={!showAllMonth}>
                {allMonth.map((ev) => row(ev, until(ev)))}
              </div>
            </section>
          )}

          {earlier > 0 && (
            <button
              type="button"
              class="agenda-earlier"
              aria-expanded={showEarlier}
              onClick={() => setShowEarlier(!showEarlier)}
            >
              {showEarlier ? 'Hide earlier days' : `Show ${earlier} earlier day${earlier === 1 ? '' : 's'}`}
            </button>
          )}

          {(showEarlier ? days : days.slice(earlier)).map(({ day, entries, running }) => {
            const isToday = +day === today;
            const allDay = `all-day-${+day}`;
            const open = isToday || showAllDay.includes(+day);

            const press = () => setShowAllDay(open ? showAllDay.filter((one) => one !== +day) : [...showAllDay, +day]);

            return (
              <section
                key={+day}
                class={`agenda-day${isToday ? ' today' : +day < today ? ' past' : ''}`}
                aria-current={isToday ? 'date' : undefined}
              >
                {/* The label reads the date whole, where the block splits it over lines and leaves out the month. */}
                <h2 class="agenda-date" aria-label={`${longDayFmt.format(day)}${isToday ? ', today' : ''}`}>
                  <span>{weekdayFmt.format(day)}</span>
                  <span class="dn">{day.getDate()}</span>
                  {isToday && <span class="pill">Today</span>}
                </h2>
                <div class="agenda-list">
                  {entries.map((entry) => row(entry.ev, when(entry)))}
                  {running.length > 0 && (
                    <>
                      <h3 class="agenda-sub">
                        {isToday ? (
                          'On now'
                        ) : (
                          <Fold label="All day" list={allDay} running={running} open={open} onPress={press} />
                        )}
                      </h3>
                      <div id={allDay} class="agenda-list" hidden={!open}>
                        {open && running.map((ev) => row(ev, until(ev)))}
                      </div>
                    </>
                  )}
                  {entries.length + running.length === 0 && (
                    <p class="agenda-none">{narrowed ? none : 'Nothing starts or ends today.'}</p>
                  )}
                </div>
              </section>
            );
          })}

          {days.length + allMonth.length === 0 && (
            <p class="agenda-none">{narrowed ? none : 'No events this month.'}</p>
          )}

          {matchMonth !== null && (
            <button
              type="button"
              class="navbtn agenda-match"
              onClick={() => {
                // The button goes with the month, so the focus goes to Today, which leads back.
                keepFocus('.calbar .navbtn');
                showMonth(matchMonth.getFullYear() * 12 + matchMonth.getMonth());
              }}
            >
              {matchMonth < month ? 'Earlier' : 'Next'} match:{' '}
              {(matchMonth.getFullYear() === year ? monthNameFmt : monthFmt).format(matchMonth)}
            </button>
          )}

          <button type="button" class="navbtn agenda-next" onClick={calendar.showNext}>
            {monthNameFmt.format(next)} ›
          </button>
        </div>
      </>
    ),
  };
}
