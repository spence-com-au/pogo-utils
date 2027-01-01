/**
 * The Events page's filters: the panel the toolbar's **Filters** button opens, and the visit's own choices, which with
 * the saved ones in `Prefs` say what the page shows (`events-shown.ts`).
 */

import { useEffect, useRef, useState } from 'preact/hooks';

import { byCodeUnit } from '../code-unit.js';
import { hiddenFor, hiddenToEdit, type Prefs, type View } from '../event-prefs.js';
import { statusOf, typeClass, type ParsedEvent, type StatusKind } from '../event-schedule.js';
import { isDismissed, NOTHING_REVEALED, type EventStore, type Reveals } from '../event-store.js';
import { useUndoExpiry } from '../focus.js';
import { useKept } from '../kept.js';

/** How long after the last dismissal the cards offering to undo one stay. */
const UNDO_MS = 5000;

/**
 * The three reveals at the foot of the filter panel, each with its label and whether it is only offered to the cards
 * view. Both bucket reveals only mean anything there: the calendar and tracks views show a fixed window regardless,
 * and neither can draw a dateless event at all, there being no day to put it on.
 */
const REVEALS = [
  { name: 'showPast', label: 'Ended', cardsOnly: true },
  { name: 'showUndated', label: 'Undated', cardsOnly: true },
  { name: 'showHidden', label: 'Dismissed', cardsOnly: false },
] as const satisfies readonly { name: keyof Reveals; label: string; cardsOnly: boolean }[];

/** A visit's choices rather than saved preferences; `store.prefs` is what survives a reload. */
export function useFilters(store: EventStore) {
  /** The status buckets folded since the page was last narrowed, which stand in for the saved ones while it is. */
  const [foldedSince, setFoldedSince] = useState<ReadonlySet<StatusKind>>(new Set());

  const [reveals, setReveals] = useKept<Reveals>('reveals', NOTHING_REVEALED);

  /**
   * The types unhidden for this visit, by an `?event=` link to land on its event or by **Show them** over a search, let
   * through on every view while storage goes on hiding them. Held here rather than taken out of the stored set, which
   * every chip writes back whole, so no click can save them.
   */
  const [unhidden, setUnhidden] = useState<ReadonlySet<string>>(new Set());

  /**
   * Whether the reader has narrowed the page to the events the header reports as new, by pressing that count. Read
   * live rather than as a snapshot of the IDs, so a card opened or marked as seen drops out as its mark does.
   */
  const [onlyNew, setOnlyNew] = useKept('onlyNew', false);

  /** Whether the reader has narrowed the cards to the dismissed events, by pressing the summary's count of them. */
  const [onlyDismissed, setOnlyDismissed] = useKept('onlyDismissed', false);

  /**
   * The IDs of the events just dismissed, whose cards stay, faded and with a button to undo that, for a few seconds or
   * until the reader changes what the page shows. All of them rather than the last alone, as a card that went at the
   * next dismissal would move the ones after it up under the finger. Not saved, so a reload takes them away.
   */
  const [undoable, setUndoable] = useState<ReadonlySet<string>>(new Set());

  // They go together, timed from the last dismissal, so that none goes while the reader is still dismissing others.
  useUndoExpiry(undoable, undoable.size === 0 ? null : UNDO_MS, () => setUndoable(new Set()));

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

  return {
    foldedSince,
    setFoldedSince,
    reveals,
    setReveals,
    unhidden,
    setUnhidden,
    onlyNew,
    setOnlyNew,
    onlyDismissed,
    setOnlyDismissed,
    undoable,
    setUndoable,

    /** Open every status bucket again, for the page being narrowed to something else. */
    unfold: () => setFoldedSince(new Set()),

    /** Let through the event a link lands on, which the filters may keep out. */
    showLinked: (ev: ParsedEvent) => {
      /**
       * Unhide its type, or a reader with that filter off would follow the link and be shown nothing. Not persisted:
       * this is for the one arrival. A card dismissed individually stays dismissed, that being a decision about the
       * event rather than a blanket rule.
       */
      setUnhidden(new Set([ev.eventType]));

      // Reveal its status bucket for the same reason: the Map page keeps linking an event for up to a day after it ends
      // here. The clock rather than the page's `now`, which can lag it, so an event that has just ended is not missed.
      const kind = statusOf(ev, new Date()).kind;

      // The dismissed events too where it is one, since the Map sends the reader here to restore it.
      setReveals((was) => ({
        showPast: was.showPast || kind === 'ended',
        showUndated: was.showUndated || kind === 'tbd',
        showHidden: was.showHidden || isDismissed(store.prefs, ev),
      }));

      // Arriving acknowledges the event, so the new events filter would hide the very card the link was followed to, as
      // the dismissed events filter would one still showing.
      setOnlyNew(false);
      setOnlyDismissed(false);
    },
  };
}

/** What `useFilters` hands the page, its panel and the cards view. */
export type Filters = ReturnType<typeof useFilters>;

/**
 * The type chips, from the categories the event feed currently carries. Each is keyed by the `eventType` slug,
 * which is what the type filters store and the colours are keyed by, and labelled with the human `heading` — so the
 * pairing is read off the events rather than kept as a second list that could drift. An event the event feed gives no
 * heading still gets a chip, labelled with its slug as the badge on its card is, until one of its type carries a
 * heading to put there instead.
 *
 * The entries are sorted by label rather than the keys, so the chips read alphabetically as a reader sees them, and
 * the comparator is spelled out because a bare `.sort()` over pairs would stringify each one whole.
 */
function typesOf(events: readonly ParsedEvent[]) {
  const labels = new Map<string, string>();

  for (const ev of events) {
    const label = labels.get(ev.eventType);

    if (label === undefined || (label === ev.eventType && ev.heading)) {
      labels.set(ev.eventType, ev.heading || ev.eventType);
    }
  }

  return [...labels].sort(([, a], [, b]) => byCodeUnit(a, b));
}

/** The chips, and what a press on one applies to. Everything in here narrows or widens what the views draw. */
export function FiltersPanel({
  store,
  filters: { reveals, setReveals, unhidden, setUnhidden },
  hidden,
  view,
  open,
}: {
  store: EventStore;
  filters: Filters;
  view: View;

  /** The types the chips draw as off. */
  hidden: ReadonlySet<string>;

  /** Whether the toolbar's **Filters** button has disclosed the panel. */
  open: boolean;
}) {
  const { prefs } = store;

  /**
   * Switch which hidden-type set the chips edit and the views read. Persisted because the sets it chooses between are:
   * a scope falling back to global on reload would leave per-view filtering saved and silently out of force, which is
   * worse than not having offered it.
   */
  function setScope(next: Prefs['filterScope']) {
    prefs.filterScope = next;
    store.commit('filterScope');
  }

  function toggleType(eventType: string) {
    const stored = hiddenFor(prefs, view);

    // An unhidden type's chip shows as on whatever storage says, so a click on it turns it off. Where storage hides the
    // type already, dropping the un-hide is all that takes.
    if (unhidden.has(eventType)) {
      setUnhidden(new Set([...unhidden].filter((type) => type !== eventType)));

      if (stored.has(eventType)) {
        return;
      }
    }

    const edited = hiddenToEdit(prefs, view);

    if (!edited.delete(eventType)) {
      edited.add(eventType);
    }

    // Named from the scope rather than the set, so the two cannot disagree about where a click just went — the one way
    // a chip could take effect and then not survive a reload.
    store.commit(prefs.filterScope === 'view' ? 'hiddenByView' : 'hiddenTypes');
  }

  function toggleReveal(name: keyof Reveals) {
    setReveals((was) => ({ ...was, [name]: !was[name] }));
  }

  return (
    <section class="filters" id="filters" aria-label="Filters" hidden={!open}>
      {/*
       * What a chip click applies to, immediately above the chips it governs. The label is a real element and the
       * group takes `aria-labelledby` rather than repeating it in an `aria-label`, so the two cannot drift.
       */}
      <div class="scope">
        <span id="scopeLabel">Type filters apply to</span>
        <div class="viewtoggle" role="group" aria-labelledby="scopeLabel">
          {(
            [
              ['global', 'All views'],
              ['view', 'This view'],
            ] as const
          ).map(([scope, label]) => (
            <button
              key={scope}
              type="button"
              class={prefs.filterScope === scope ? 'active' : undefined}
              aria-pressed={prefs.filterScope === scope}
              onClick={() => setScope(scope)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/*
       * A `group` rather than a labelled `section`, being nested inside one: two regions one wrapping the other is
       * a landmark a reader has to step past to reach the chips.
       *
       * The type chips are painted from the hidden set in force rather than their own appearance, which matters
       * because under a per-view scope that set changes with the view — a row showing the last view's would be a
       * stale legend.
       *
       * The reveals are the same chip, and buttons for the same reason: `aria-pressed` is what carries on or off to
       * a reader who cannot see the chip. Last in the row and so last in the tab order, the type chips being the
       * legend for all three views where these only widen a window.
       */}
      <div class="type-filters" role="group" aria-label="Filter events">
        {typesOf(store.events).map(([eventType, label]) => (
          <button
            key={eventType}
            type="button"
            class={`chip${hidden.has(eventType) ? ' off' : ''}${typeClass(eventType)}`}
            aria-pressed={!hidden.has(eventType)}
            onClick={() => toggleType(eventType)}
          >
            {label}
          </button>
        ))}
        {REVEALS.map(({ name, label, cardsOnly }) => (
          <button
            key={name}
            type="button"
            class={reveals[name] ? 'chip' : 'chip off'}
            aria-pressed={reveals[name]}
            hidden={cardsOnly && view !== 'cards'}
            onClick={() => toggleReveal(name)}
          >
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}
