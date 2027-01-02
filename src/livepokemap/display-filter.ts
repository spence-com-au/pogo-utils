/**
 * The Live PokeMap display filter for the shinies the reader has yet to mark on the Pokédex page.
 *
 * Live PokeMap has two separate import formats and only this one can carry a species list. Its settings file — the
 * `{_version: 1, settings: {…}}` one its own Config export writes — honours a seven-key allowlist of UI preferences and
 * silently drops everything else, so a species list cannot be expressed in it at all. Display filters round-trip
 * instead as the JSON below, sentinel and all. Its Import button takes no file and offers no field: it calls
 * `navigator.clipboard.readText()` and hands what it finds to `importFilters`, which is why the page copies this rather
 * than downloading it.
 *
 * Only the shiny hunt is written. XXL, XXS and 100% are thresholds rather than lists — `filterXXL`, `filterXXS` and
 * `minIV` say them without naming a species, and Live PokeMap surfaces all three unconditionally anyway, its
 * `alwaysShowSize` and `alwaysShowPerfect` defaulting on. `alwaysShowZero` and `alwaysShowRare` default on too, which
 * keeps 0% and what it counts as rare on show. Which species are still missing a shiny is the one thing it cannot work
 * out for itself.
 */

import { watchedFor, type Marks } from '../pokedex/marks.js';
import { SENTINEL, type FilterConfig } from './filter-format.js';

export interface DisplayFilter {
  _lpm_display_filter: typeof SENTINEL;
  exported_at: string;

  /**
   * Only the two fields this repository has an opinion about. The importer spreads `config` over Live PokeMap's own
   * defaults rather than over the reader's current values, so every field left out here returns to its default — which
   * is why writing the other seventeen would mean asserting values this collection knows nothing about, and why the
   * page says plainly that importing replaces the lot.
   *
   * `shinyOnly` is deliberately absent, which is safe only because its default is `false` — `shinyOnly:!1` in the
   * defaults object of `chunks/0211aa2db0c7372e.js`. It shows only spawns already known to be shiny, which a scanner
   * cannot know of a wild encounter before something checks it, so a `true` here would hide the species being hunted.
   */
  config: Pick<FilterConfig, 'speciesFilterMode' | 'speciesFilterList'> & { speciesFilterMode: 'allowlist' };
}

/**
 * The clock is a parameter so the artifact is reproducible under test. Live PokeMap writes `exported_at` and never
 * reads it back, so nothing turns on its value — only on two exports of the same hunt being comparable.
 */
export function shinyHuntFilter(marks: Marks, now = new Date()): DisplayFilter {
  return {
    _lpm_display_filter: SENTINEL,
    config: {
      speciesFilterMode: 'allowlist',
      speciesFilterList: watchedFor('shiny', marks),
    },
    exported_at: now.toISOString(),
  };
}

/** Indented two, as Live PokeMap's own export is: this goes to a clipboard and may well be looked at on the way. */
export const displayFilterText = (filter: DisplayFilter) => JSON.stringify(filter, null, 2);
