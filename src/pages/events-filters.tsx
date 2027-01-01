/**
 * The Events page's filter panel, a chip for each event type and one for each of the reveals, and the line over a view
 * that says what the type chips hide from a search.
 */

import { useRef } from 'preact/hooks';

import type { Prefs, View } from '../event-prefs.js';
import { typeClass } from '../event-schedule.js';
import type { Reveals } from '../event-store.js';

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

/** The panel. Hidden until it is `open`: everything in here narrows or widens what the views draw. */
export function Filters({
  open,
  view,
  scope,
  types,
  hidden,
  reveals,
  onScope,
  onType,
  onReveal,
}: {
  open: boolean;
  view: View;
  scope: Prefs['filterScope'];
  reveals: Reveals;
  onScope: (scope: Prefs['filterScope']) => void;
  onType: (eventType: string) => void;
  onReveal: (name: keyof Reveals) => void;

  /** Each event type with its label, as `typesIn` has them. */
  types: readonly (readonly [string, string])[];

  /** The types whose chips are off. */
  hidden: ReadonlySet<string>;
}) {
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
          ).map(([name, label]) => (
            <button
              key={name}
              type="button"
              class={scope === name ? 'active' : undefined}
              aria-pressed={scope === name}
              onClick={() => onScope(name)}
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
        {types.map(([eventType, label]) => (
          <button
            key={eventType}
            type="button"
            class={`chip${hidden.has(eventType) ? ' off' : ''}${typeClass(eventType)}`}
            aria-pressed={!hidden.has(eventType)}
            onClick={() => onType(eventType)}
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
            onClick={() => onReveal(name)}
          >
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}

/**
 * How many more events a search matches than its view shows, for their type being hidden, with the button that has the
 * page `onShow` them.
 *
 * A live region, as the count is, so a reader told that a search found nothing hears what is hidden from it. Drawn
 * empty where there is nothing to say, since a screen reader follows only a region already on the page.
 */
export function Missed({ count, onShow }: { count: number; onShow: () => void }) {
  const lineRef = useRef<HTMLParagraphElement>(null);

  function show() {
    onShow();

    // The button goes once pressed, and the focus with it. The line it was in is just ahead of the events it brings,
    // where the search box would raise a phone's keyboard over them. Not `<main>`, which would take the focus at every
    // press on a gap in it, and the arrow keys from the timeline.
    lineRef.current?.focus({ preventScroll: true });
  }

  return (
    <p class="missed" ref={lineRef} tabIndex={-1} aria-live="polite">
      {count > 0 && (
        <>
          <span>
            {count === 1
              ? '1 more event matches, but the type filters hide it.'
              : `${count} more events match, but the type filters hide them.`}
          </span>
          <button type="button" class="navbtn" onClick={show}>
            {count === 1 ? 'Show it' : 'Show them'}
          </button>
        </>
      )}
    </p>
  );
}
