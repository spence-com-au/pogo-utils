/**
 * What the Events page keeps pinned over its views: the views' buttons, the search box, **Refresh** and the button that
 * opens the filters.
 */

import type { ComponentChildren, RefObject } from 'preact';

import type { View } from '../event-prefs.js';

/** The toolbar, with the filter panel its chevron opens as its `children`. */
export function Toolbar({
  toolbarRef,
  view,
  search,
  filtersOpen,
  onView,
  onSearch,
  onRefresh,
  onFilters,
  children,
  refreshing,
}: {
  toolbarRef: RefObject<HTMLDivElement | null>;
  view: View;
  search: string;
  filtersOpen: boolean;
  onView: (view: View) => void;
  onSearch: (typed: string) => void;
  onRefresh: () => void;
  onFilters: () => void;
  children: ComponentChildren;

  /** What the Refresh button says. */
  refreshing: string;
}) {
  return (
    <div class="toolbar" ref={toolbarRef}>
      <section class="controls">
        <div class="viewtoggle" role="group" aria-label="View">
          {(
            [
              ['cards', 'Cards'],
              ['calendar', 'Calendar'],
              ['tracks', 'Tracks'],
            ] as const
          ).map(([name, label]) => (
            <button
              key={name}
              type="button"
              class={view === name ? 'active' : undefined}
              aria-pressed={view === name}
              onClick={() => onView(name)}
            >
              {label}
            </button>
          ))}
        </div>

        <input
          type="search"
          placeholder="Search events…"
          autocomplete="off"
          value={search}
          onInput={(event) => onSearch(event.currentTarget.value)}
        />
        {/* Not disabled as it works, which would drop the focus. A second press gets the load already going. */}
        <button type="button" class="refresh" onClick={onRefresh}>
          {refreshing}
        </button>
        {/*
         * `aria-expanded` carries the state and the title says which way a click goes, so the label stays neutral in
         * both. The chevron points the way a click moves the panel — down to open it, up to close it — and is swapped
         * in the markup rather than turned by a CSS transform so it still points the right way without the
         * stylesheet. Its size is set in attributes for the same reason.
         */}
        <div class="disclose-row">
          <button
            type="button"
            class="disclose"
            aria-controls="filters"
            aria-expanded={filtersOpen}
            title={`${filtersOpen ? 'Hide' : 'Show'} filters`}
            onClick={onFilters}
          >
            Filters
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d={filtersOpen ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
            </svg>
          </button>
        </div>
      </section>

      {children}
    </div>
  );
}
