/**
 * The feed filters PGSharp saves for the nearby feed — which spawns it is looking for. The built-in ones watch what the
 * reader has yet to mark on the Pokédex page that the wild turns up, `watchedFor` in `src/pokedex/marks.ts`, and the
 * reader's own what a Pokédex search of theirs finds, `own-filters.ts`. What `feedItems` answers lands straight in
 * `personal.sections.pokemon`'s items.
 */

import { ENTRIES, type HuntId } from '../pokedex/entries.js';
import { watchedFor, type Marks } from '../pokedex/marks.js';
import { fromFragment, matches } from '../pokedex/state.js';
import type { Types } from '../pokedex/types.js';
import { type Choices, type OwnFilter } from './own-filters.js';

const baseFilter = {
  attrMode: 0,
  checkAll: false,
  distance: 80,
  form: 0,
  gender: 0,
  level: 1,
  lvmax: 36,
  maxatk: 15,
  maxdef: 15,
  maxIV: 100,
  maxsta: 15,
  minatk: 0,
  mindef: 0,
  minIV: 0,
  minsta: 0,
  notif: false,
  onlyShiny: false,
  priority: 1,
  size: 0,
};

/**
 * What each hunt has PGSharp look for in the species a filter lists, and the name of the built-in filter for it, in the
 * order the filters are written.
 */
const BUILT_IN: readonly { hunt: HuntId; name: string; looksFor: Partial<typeof baseFilter> }[] = [
  { hunt: 'shiny', name: 'Shiny Hunting', looksFor: { onlyShiny: true } },
  { hunt: 'perfect', name: '100%', looksFor: { distance: 10, maxIV: 100, minIV: 100, notif: true, priority: 0 } },
  { hunt: 'xxl', name: 'XXL', looksFor: { size: 5 } },
  { hunt: 'xxs', name: 'XXS', looksFor: { size: 1 } },
];

/** The names the reader's own filters cannot take. */
export const BUILT_IN_NAMES: readonly string[] = BUILT_IN.map(({ name }) => name);

/** One feed filter: what it is called, what it looks for, the dex numbers it watches and whether it is switched on. */
export interface FeedFilter {
  name: string;
  watches: readonly number[];
  on: boolean;

  /** The hunt whose settings it takes, or null for one that watches its species at any size and IVs. */
  hunt: HuntId | null;

  /** The reader's filter it was read from, or null for a built-in one. */
  own: OwnFilter | null;
}

/**
 * What a Pokédex search watches: in a hunt's mode what it finds that is missing from that hunt, and in the Pokémon mode
 * everything it finds. Either way only what the wild turns up, since the nearby feed shows nothing else.
 */
export function watchedBy(search: string, marks: Marks, types: Types): Pick<FeedFilter, 'hunt' | 'watches'> {
  const state = fromFragment(search);
  const found = ENTRIES.filter((entry) => matches(entry, state, marks, types));

  return state.mode === 'pokemon'
    ? { hunt: null, watches: found.filter(({ spawns }) => spawns).map(({ dex }) => dex) }
    : { hunt: state.mode, watches: watchedFor(state.mode, marks, found) };
}

/** Every feed filter there is, the built-in ones first, whether or not it goes in the backup. */
export const feedFilters = (marks: Marks, { off, own }: Choices, types: Types): FeedFilter[] => [
  ...BUILT_IN.map(({ hunt, name }) => ({
    name,
    hunt,
    watches: watchedFor(hunt, marks),
    on: !off.has(hunt),
    own: null,
  })),
  ...own.map((one) => ({ name: one.name, ...watchedBy(one.search, marks, types), on: one.off !== true, own: one })),
];

/**
 * Whether a filter goes in the backup. One with no species left to watch is left out as one switched off is: it would
 * load cleanly and never alert, which reads on the device as a feed filter still waiting.
 */
export const isWritten = ({ on, watches }: FeedFilter): boolean => on && watches.length > 0;

/** The feed filters that go in the backup, as PGSharp keeps them. */
export const feedItems = (filters: readonly FeedFilter[]) =>
  filters.filter(isWritten).map(({ name, hunt, watches }) => ({
    ...baseFilter,
    ...BUILT_IN.find((builtIn) => builtIn.hunt === hunt)?.looksFor,
    name,
    pokemons: watches,
  }));
