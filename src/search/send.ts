/**
 * What Send to phone sends: every filter in the Filters panel that is not hidden, as the string Copy would copy, named
 * as the panel names it. A filter Copy cannot copy cannot be sent either, and nor can one `adb` cannot type, since the
 * phone is typed into with `input text`, which passes `Flabébé` and `Nidoran♀` to no keyboard.
 */

import { typeable } from '../core/adb.mts';
import type { Outgoing } from '../tools/search/saved.mts';
import { allFilters, lookup, type OwnFilter } from './filters.js';
import { read } from './parse.js';
import { builtInTree, compose, copyable, fromFragment } from './query.js';
import { BUILT_IN_FILTERS } from './terms.js';

/**
 * The searches to send, in the order the panel draws them, and how many filters could not be. The game lists its
 * favourites in the order they were saved, so they come out there as they are arranged here.
 */
export function outgoing(own: readonly OwnFilter[], hidden: readonly string[], order: readonly string[] = []) {
  const filters = lookup(own);
  const searches: Outgoing[] = [];
  let skipped = 0;

  const shown = allFilters(
    BUILT_IN_FILTERS.filter(({ id }) => !hidden.includes(id)),
    own.filter((one) => !one.hidden),
    order,
  );

  for (const filter of shown) {
    const tree = 'builtIn' in filter ? builtInTree(filter.builtIn) : fromFragment(filter.own.fragment).tree;
    const composed = compose({ tree, optimise: false }, filters);

    if (copyable(composed) && typeable(composed.query)) {
      searches.push({ query: composed.query, name: typeable(filter.label) ? filter.label : null });
    } else {
      skipped++;
    }
  }

  return { searches, skipped };
}

/**
 * A search as Copy would write it, which is how one already in the game is told: `a&b` there is `a & b` here. One the
 * page cannot read, typed into the game by hand, is compared as it stands.
 */
export function same(query: string): string {
  const { tree } = read(query);

  return tree === null ? query.trim() : compose({ tree, optimise: false }).query;
}
