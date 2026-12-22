/**
 * What Send to phone sends and how: every filter in the Filters panel that is not hidden, as the string Copy would
 * copy, named as the panel names it, and saved only where the game does not already hold it. A filter Copy cannot copy
 * cannot be sent either, and nor can one `adb` cannot type, since the phone is typed into with `input text`, which
 * passes `Flabébé` and `Nidoran♀` to no keyboard. One that searches for nothing, as All Pokémon or a reference to it
 * does, is left out without being counted as skipped: the game's own empty search already finds every Pokémon.
 *
 * The game's side is a `Favourites`, which the phone's walk in `src/tools/search/saved.mts` answers and the demo phone
 * answers from memory, so nothing here loads the walk.
 */

import { typeable } from '../core/adb.mts';
import type { Favourites } from '../tools/search/saved.mts';
import { allFilters, lookup, type OwnFilter } from './filters.js';
import { read } from './parse.js';
import { builtInTree, compose, copyable, fromFragment } from './query.js';
import { BUILT_IN_FILTERS } from './terms.js';

/** One search to send: the string the game is to run, and the name its tile is to show. */
export interface Outgoing {
  query: string;
  name: string | null;
}

/** What a send did: how many it added, how many the game already held, and whether it was cancelled partway. */
export interface Sent {
  added: number;
  already: number;
  cancelled: boolean;
}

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
    const { clauses, error, localOnly, unknown } = composed;

    if (clauses === 0 && error === null && localOnly.length === 0 && unknown.length === 0) {
      continue;
    }

    if (copyable(composed) && typeable(composed.query)) {
      searches.push({ query: composed.query, name: typeable(filter.label) ? filter.label : null });
    } else {
      skipped++;
    }
  }

  return { searches, skipped };
}

/** Seconds a send spends whatever it sends, walking into storage and back out. Timed on a Pixel 8 Pro, as below. */
const WALK_SECONDS = 30;

/**
 * Seconds reading a favourite the game holds takes: eight took 40, the walk in and out included. The walk reads every
 * favourite the game holds, however few it sends.
 */
const READ_SECONDS = 4;

/**
 * The most favourites the walk can read, as many as fit on one screen: three rows of four on a Pixel 8 Pro, its rows
 * 384 pixels apart from 632 down and `Recommended` needing to show above the panel's foot.
 */
const SCREEN_FAVOURITES = 12;

/**
 * Seconds a save takes: typing the search, holding its Recent tile and naming it. Apex took 84, Nundo 79 and Legacy
 * moves, the longest preset, 131.
 */
const SAVE_SECONDS = 90;

/**
 * How long sending `count` searches takes at most, as the Filters panel warns of it before a send: at most, since one
 * the game already holds is not saved, and the read is counted for a full screen of favourites, how many the game holds
 * not being known until it is read. Timed on a Pixel 8 Pro.
 */
export function howLong(count: number): string {
  const seconds = WALK_SECONDS + SCREEN_FAVOURITES * READ_SECONDS + count * SAVE_SECONDS;

  return `about ${Math.ceil(seconds / 60)} minutes`;
}

/**
 * A search as Copy would write it, which is how one already in the game is told: `a&b` there is `a & b` here. One the
 * page cannot read, typed into the game by hand, is compared as it stands.
 */
export function same(query: string): string {
  const { tree } = read(query);

  return tree === null ? query.trim() : compose({ tree, optimise: false }).query;
}

/**
 * Saves each of `searches` the game does not already hold, in order, and nothing else: no favourite is removed or
 * renamed. Both sides are compared as `same` writes them. The game saves a duplicate without a word, which is why this
 * reads first, and why two of `searches` writing alike save once.
 *
 * `signal` is looked at between saves, never during one, so a cancel leaves no search half-saved, and between the
 * favourites the read reads, a cancel there sending nothing.
 */
export async function sendSearches(
  favourites: Favourites,
  searches: readonly Outgoing[],
  { progress, signal }: { progress?: (done: number, of: number) => void; signal?: AbortSignal } = {},
): Promise<Sent> {
  let inGame: string[];

  try {
    inGame = await favourites.read(signal);
  } catch (error) {
    if (signal?.aborted) {
      return { added: 0, already: 0, cancelled: true };
    }

    throw error;
  }

  const held = new Set(inGame.map(same));
  const toSave = searches.filter(({ query }) => {
    const key = same(query);
    const fresh = !held.has(key);

    held.add(key);

    return fresh;
  });

  const sent: Sent = { added: 0, already: searches.length - toSave.length, cancelled: false };

  for (const { query, name } of toSave) {
    if (signal?.aborted) {
      return { ...sent, cancelled: true };
    }

    progress?.(sent.added, toSave.length);
    await favourites.save(query, name);
    sent.added++;
  }

  return sent;
}
