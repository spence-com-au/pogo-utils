/**
 * What Send to phone offers and sends: every filter in the Filters panel that is not hidden, for the reader to pick
 * from, and each one picked as the string Copy would copy, named as the panel names it, and saved only where the game
 * does not already hold it. Some cannot be picked, and say why (`Unsendable`): one that searches for nothing, as All
 * Pokémon or a reference to it does, since the game's own empty search already finds every Pokémon; one Copy could
 * copy but for a filter it names that this browser does not hold; any other Copy cannot copy; and one longer than the
 * game's settings allow, which Copy still copies.
 *
 * The game's side is a `Favourites`, which the phone's walk in `src/tools/search/saved.mts` answers and the demo phone
 * answers from memory, so nothing here loads the walk. Before a send reads it, the `GameFavourite`s the page knows of
 * say what each filter would be in the game, how long the send would take and whether it would fit.
 */

import type { GameFavourite } from '../inventory/snapshot.mts';
import { fitName } from '../tools/search/fit-name.mts';
import type { Favourites } from '../tools/search/saved.mts';
import { MOST_FAVOURITES } from '../tools/search/most-favourites.mts';
import { atomsIn } from './atoms.js';
import { allFilters, filterKey, type OwnFilter } from './filters.js';
import { fromFragment } from './link.js';
import { read } from './parse.js';
import { compose, copyable, tooLong } from './query.js';
import { builtInTree, lookup } from './references.js';
import { BUILT_IN_FILTERS } from './terms.js';

/** One search to send: the string the game is to run, and the name its tile is to show. */
export interface Outgoing {
  query: string;
  name: string;
}

/**
 * Why a filter cannot be sent: it searches for nothing, lacks only a filter it names, the game cannot run it, or it is
 * longer than the game's settings allow.
 */
export type Unsendable = 'everything' | 'missing' | 'local' | 'long';

/**
 * One filter Send to phone offers: its `filterKey`, which the pick is stored by, its name as the panel shows it, and
 * its search, or why the game cannot take it.
 */
export type Offer = { key: string; label: string } & ({ search: Outgoing } | { search: null; why: Unsendable });

/**
 * Where one search of a send stands: not reached yet, held by the game already, being saved, saved, or its save threw,
 * which may have left it in the game or not.
 */
export type SendState = 'waiting' | 'already' | 'saving' | 'added' | 'failed';

/** What a send did: how many it added, how many the game already held, and whether it was cancelled partway. */
export interface Sent {
  added: number;
  already: number;
  cancelled: boolean;
}

/**
 * The filters to pick from, in the order the panel draws them. The game lists its favourites in the order they were
 * saved, so the ones picked come out there as they are arranged here.
 */
export function offers(own: readonly OwnFilter[], hidden: readonly string[], order: readonly string[] = []): Offer[] {
  const filters = lookup(own);

  const shown = allFilters(
    BUILT_IN_FILTERS.filter(({ id }) => !hidden.includes(id)),
    own.filter((one) => !one.hidden),
    order,
  );

  return shown.map((filter): Offer => {
    const tree = 'builtIn' in filter ? builtInTree(filter.builtIn) : fromFragment(filter.own.fragment).tree;
    const composed = compose({ tree, optimise: false }, filters);
    const { clauses, error, localOnly, unknown } = composed;
    const offer = { key: filterKey(filter), label: filter.label };

    if (clauses === 0 && error === null && localOnly.length === 0 && unknown.length === 0) {
      return { ...offer, search: null, why: 'everything' };
    }

    if (!copyable(composed)) {
      return { ...offer, search: null, why: copyable({ ...composed, unknown: [] }) ? 'missing' : 'local' };
    }

    // The walk would type it for minutes with nobody watching and, where the game's box held less than was typed, stop
    // there, blaming the phone's keyboard and leaving the filters after it unsent.
    if (tooLong(composed.query)) {
      return { ...offer, search: null, why: 'long' };
    }

    return { ...offer, search: { query: composed.query, name: filter.label } };
  });
}

/**
 * What `keys` picks of the filters offered: their searches, in the order they are offered, their names as the panel
 * shows them, and their keys, which are the pick to keep. A key naming no filter offered, as one since hidden or
 * removed, drops out, and so does one the game cannot take.
 */
export function picked(offered: readonly Offer[], keys: readonly string[]) {
  const chosen = offered.flatMap((offer) => (offer.search !== null && keys.includes(offer.key) ? [offer] : []));

  return {
    keys: chosen.map(({ key }) => key),
    labels: chosen.map(({ label }) => label),
    searches: chosen.map(({ search }) => search),
  };
}

/**
 * What the game has of each of `offered` where it holds the favourites `held`, by the filter's key: `search` for the
 * filter's own search, under whatever name, or else `name` for another search under the name the filter would get, one
 * a send leaves there beside the new one. A filter the game has neither of is left out, as is one whose name is on
 * another offered filter's search, which is no older version of its own.
 */
export function heldAs(offered: readonly Offer[], held: readonly GameFavourite[]): Map<string, 'search' | 'name'> {
  const there = held.map(({ name, query }) => ({ name, query: same(query) }));

  const wanted = offered.flatMap(({ key, search }) =>
    search === null ? [] : [{ key, name: fitName(search.name), query: same(search.query) }],
  );

  const searches = new Set(there.map(({ query }) => query));
  const sendable = new Set(wanted.map(({ query }) => query));
  const names = new Set(there.flatMap(({ name, query }) => (name === '' || sendable.has(query) ? [] : [name])));

  return new Map(
    wanted.flatMap(({ key, name, query }) => {
      const as = searches.has(query) ? 'search' : names.has(name) ? 'name' : null;

      return as ? [[key, as]] : [];
    }),
  );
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
 * moves, the longest built-in filter, 131.
 */
const SAVE_SECONDS = 90;

/**
 * How long sending `count` searches takes at most, as the Filters panel warns of it before a send: at most, since one
 * the game already holds is not saved, and the read is counted for a full screen of favourites where how many the game
 * holds, `held`, is not known until it is read. Timed on a Pixel 8 Pro.
 */
export function howLong(count: number, held = SCREEN_FAVOURITES): string {
  const seconds = WALK_SECONDS + held * READ_SECONDS + count * SAVE_SECONDS;

  return `about ${Math.ceil(seconds / 60)} minutes`;
}

/** How many more favourites the game takes once it holds `held`. */
export const roomBeside = (held: number) => Math.max(0, MOST_FAVOURITES - held);

/**
 * How many of `count` searches, no two that `same` writes alike, are more than the game has `room` for, so the dialog
 * can say so before a send walks to the game's storage only to be refused. The room is all it can ever keep unless
 * given, and then what the game holds already makes no difference, since it takes up places too. At 0 a send can still
 * not fit, which only the read of the game's favourites can tell.
 */
export const tooMany = (count: number, room = MOST_FAVOURITES) => Math.max(0, count - room);

/**
 * A search as Copy would write it, which is how one already in the game is told: `a&b` there is `a & b` here. One typed
 * into the game by hand that the page cannot read is compared as it stands. So is one with any of this page's own
 * functions, such as `filter(Nundo)` or `tag(Keep)`: the game has none of them, so there it is another search.
 */
export function same(query: string): string {
  const { tree } = read(query);

  return tree === null || atomsIn(tree).length > 0 ? query.trim() : compose({ tree, optimise: false }, new Map()).query;
}

/**
 * Saves each of `searches` the game does not already hold, in order, and nothing else: no favourite is removed or
 * renamed. Both sides are compared as `same` writes them. The game saves a duplicate without a word, which is why this
 * reads first, and why two of `searches` writing alike save once. Where the game has no room for every one it does not
 * hold, it saves none and says how many fit, rather than stop at the cap a few minutes of saves in.
 *
 * `progress` is told where each of `searches` stands, in their order, once the read says which the game holds and as
 * each save starts and ends, a save that throws ending as failed before the error goes on. `signal` is looked at
 * between saves, never during one, so a cancel leaves no search half-saved, and between the favourites the read reads,
 * a cancel there sending nothing.
 */
export async function sendSearches(
  favourites: Favourites,
  searches: readonly Outgoing[],
  { progress, signal }: { progress?: (states: readonly SendState[]) => void; signal?: AbortSignal } = {},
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
  const states = searches.map(({ query }): SendState => {
    const key = same(query);
    const fresh = !held.has(key);

    held.add(key);

    return fresh ? 'waiting' : 'already';
  });

  progress?.([...states]);

  const toSave = states.filter((state) => state === 'waiting').length;
  const room = roomBeside(inGame.length);

  if (toSave > room) {
    const over = toSave - room;

    // Removing helps only as far as there are favourites to remove, and picking fewer not at all once none fit.
    const advice =
      over > inGame.length
        ? 'Pick fewer and send again.'
        : room === 0
          ? `Remove ${over} in the game and send again.`
          : `Remove ${over} in the game, or pick fewer, and send again.`;

    throw new Error(
      `the game keeps ${MOST_FAVOURITES} favourite searches and holds ${inGame.length}, so it has room for ${room} ` +
        `of these ${toSave} and nothing was sent. ${advice}`,
    );
  }

  const sent: Sent = { added: 0, already: states.length - toSave, cancelled: false };

  const tell = (at: number, state: SendState) => {
    states[at] = state;
    progress?.([...states]);
  };

  for (const [at, { query, name }] of searches.entries()) {
    if (states[at] !== 'waiting') {
      continue;
    }

    if (signal?.aborted) {
      return { ...sent, cancelled: true };
    }

    tell(at, 'saving');

    try {
      await favourites.save(query, name);
    } catch (error) {
      tell(at, 'failed');
      throw error;
    }

    sent.added++;
    tell(at, 'added');
  }

  return sent;
}
