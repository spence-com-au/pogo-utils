/**
 * The reader's say over PGSharp's feed filters: the built-in ones they have switched off, and filters of their own,
 * each a Pokédex search saved under a name.
 *
 * **One of the reader's own is the page's link fragment, not a list of species**, as a search filter is in
 * `src/search/filters.ts`. So `filters.ts` works out what it watches at each download, and a species drops out of it
 * once marked.
 */

import { HUNTS, type HuntId } from '../pokedex/entries.js';
import { narrowing, toFragment, type State } from '../pokedex/state.js';
import { KEY_PREFIX } from '../storage-namespace.js';
import { load, store, toggle } from '../stored-list.js';

/** One of the reader's own feed filters, with the search as `searchOf` writes it. */
export interface OwnFilter {
  name: string;
  search: string;

  /** Whether it is switched off, left out rather than false. */
  off?: boolean;
}

/** What the reader has chosen: the hunts whose built-in filter is off, and their own filters, oldest first. */
export interface Choices {
  off: ReadonlySet<HuntId>;
  own: readonly OwnFilter[];
}

/** The built-in filters switched off, kept rather than those on so one added later arrives on. */
const OFF_KEY = `${KEY_PREFIX}pgsharp:filters-off`;

const OWN_KEY = `${KEY_PREFIX}pgsharp:filters`;

/** Where the choices are stored, for an open page to hear when something else writes them. */
export const CHOICE_KEYS: readonly string[] = [OFF_KEY, OWN_KEY];

const isHunt = (value: unknown): value is HuntId => HUNTS.some(({ id }) => id === value);

const isOwnFilter = (value: unknown): value is OwnFilter => {
  const { name, search, off } = (value ?? {}) as Record<string, unknown>;

  return typeof name === 'string' && typeof search === 'string' && (off === undefined || typeof off === 'boolean');
};

export const loadChoices = (): Choices => ({
  off: new Set(load(OFF_KEY, isHunt)),
  own: load(OWN_KEY, isOwnFilter),
});

/** Switches a built-in filter off if it was on, or on if it was off, answering whether storage took it. */
export const toggleBuiltIn = (hunt: HuntId): boolean => toggle(OFF_KEY, isHunt, hunt) !== null;

/** Whether two names would read as one in PGSharp's list, where nothing but the name tells filters apart. */
export const sameName = (one: string, other: string): boolean =>
  one.trim().toLowerCase() === other.trim().toLowerCase();

/**
 * Keeps `filter`, answering whether storage took it: in place of the one called `was`, which is how one is renamed or
 * switched off, and otherwise on the end. Any other of its name goes, so no two are ever called the same.
 */
export function saveFilter(filter: OwnFilter, was = filter.name): boolean {
  const own = load(OWN_KEY, isOwnFilter);
  const at = own.findIndex(({ name }) => sameName(name, was));
  const next = at < 0 ? [...own, filter] : own.with(at, filter);

  return store(
    OWN_KEY,
    next.filter((one) => one === filter || !sameName(one.name, filter.name)),
  );
}

/** Deletes the filter of that name, answering whether storage took it. */
export const deleteFilter = (name: string): boolean =>
  store(
    OWN_KEY,
    load(OWN_KEY, isOwnFilter).filter((one) => !sameName(one.name, name)),
  );

/** Puts the reader's own filters back as they were before one was deleted, answering whether storage took it. */
export const restoreFilters = (own: readonly OwnFilter[]): boolean => store(OWN_KEY, own);

/** What a filter keeps of the page: the mode and the search, and not which species or sheet is open over them. */
export const searchOf = (state: State): string => toFragment({ ...state, open: null, pgsharp: false });

/** A search in a few words, which is the name one is offered under: `XXL · Kanto`. */
export const describe = (state: State): string =>
  [...HUNTS.filter(({ id }) => id === state.mode).map(({ label }) => label), ...narrowing(state)].join(' · ');
