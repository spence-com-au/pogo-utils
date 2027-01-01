/**
 * Turning the layout into a search string. Kept apart from the page so what the string means is readable without the
 * DOM around it — this is the part that has to be right, and it is the part a reader will check against what the game
 * does.
 *
 * What a `filter(…)` in it refers to is handed in, here and in all that this calls. Nothing is read from storage, and
 * there is no default, since one would hide a caller that forgot: with no filters, even a built-in one is unknown.
 */

import { LOCALE } from '../locale.js';
import { clausesOf } from './clauses.js';
import type { State } from './link.js';
import { read } from './parse.js';
import type { Lookup } from './tree.js';

/** What the string is written from: the arrangement and the Compact toggle, the view having no say in it. */
export type Search = Pick<State, 'tree' | 'optimise'>;

/**
 * The search string, and whatever is worth saying about it.
 *
 * A string mixing `,` and `&` only means what the layout says it means if a comma binds tighter than an ampersand,
 * which the reference `clauses.js` cites states outright for this search box. So the page does not warn when a string
 * mixes the two: there is nothing to warn about.
 *
 * The clauses are spaced apart, `shiny & fire,water`, which puts the gaps where that binding already groups the terms.
 * The game takes the spaces as nothing, `249-250 & shadow,purified & research` having been typed into it as it stands.
 * *Compact* writes them tight, being the toggle that spends no character it can do without.
 *
 * `tight` is the same clauses written tight whatever the toggle, the length *Compact* has to beat for its rewrite to be
 * worth showing (`optimise.js`).
 */
export function compose(state: Search, filters: Lookup) {
  const { clauses, error, mishandled, localOnly, unknown } = clausesOf(state.tree, filters);
  const tight = clauses.join('&');

  return {
    query: state.optimise ? tight : clauses.join(' & '),
    tight,
    clauses: clauses.length,
    error,
    localOnly,
    unknown,
    mishandled,
  };
}

/**
 * Whether Copy is on for a composed search: there is a string, it composes, nothing in it is a function the game has
 * no search for, and every filter it names is one this browser holds. The one rule for it, so the Copy button and the
 * help dialog's `copiesAs` cannot come to differ.
 */
export const copyable = ({
  query,
  error,
  localOnly,
  unknown,
}: Pick<ReturnType<typeof compose>, 'query' | 'error' | 'localOnly' | 'unknown'>) =>
  query !== '' && error === null && localOnly.length === 0 && unknown.length === 0;

/**
 * The most characters the game's settings allow a search: `"maxQueryLength": 1024` under `GUI_SEARCH_SETTINGS` in the
 * raw game master, beside the `"maxNumberFavoriteSearches": 12` that `MOST_FAVOURITES` is. What the game does with a
 * longer search has not been tried on a phone, so the page says only that it may not work.
 */
const MOST_CHARACTERS = 1024;

/**
 * Whether a search string is longer than the game's settings allow. Counted as `length` counts it, one for a letter
 * with an accent and two or more for an emoji in a tag or a nickname. How the game counts those is not known.
 */
export const tooLong = (query: string) => query.length > MOST_CHARACTERS;

/** What the page says of a search string too long for the game, or nothing of one that fits. */
export const lengthNote = (query: string) =>
  tooLong(query)
    ? `This search is ${query.length.toLocaleString(LOCALE)} characters long. The game's limit is ` +
      `${MOST_CHARACTERS.toLocaleString(LOCALE)}, so it may not work there.`
    : '';

/**
 * What Copy writes for a search typed into the box as it stands, or null where Copy is off. The help dialog shows this
 * beside each function's example, so what it says Copy writes is what Copy writes.
 */
export function copiesAs(typed: string, filters: Lookup): string | null {
  const { tree } = read(typed);

  if (tree === null) {
    return null;
  }

  const composed = compose({ tree, optimise: false }, filters);

  return copyable(composed) ? composed.query : null;
}
