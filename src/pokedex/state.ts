/**
 * What the Pokédex page's controls are set to, and which entries that admits. The state lives in the fragment, so a
 * filtered view is a link — which makes the round trip the contract: a state written out and read back is the same
 * state, and a hand-edited fragment can only produce one the controls could have. Nothing here touches the DOM.
 */

import { CATEGORIES, ENTRIES, GENERATION_NUMBERS, HUNTS, isHunt, type Entry, type HuntId } from './entries.js';
import type { Markable, TileIcon } from './entry-tiles.js';
import { missingOf, tileKey, type Marks, type TileId } from './marks.js';
import type { Types } from './types.js';
import { GENERATIONS, regionsOf } from '../pokemon/generations.js';
import { contains, fold, otherSign } from '../pokemon/names.js';

export type Availability = '' | 'in' | 'out';

/** What each setting of the availability control but the one that asks nothing is called. */
export const AVAILABILITY_LABELS = { in: 'In Pokémon GO', out: 'Not released yet' } as const;

/**
 * The tabs along the foot of the game's Pokédex, which redraw the same grid as what has been registered in each: every
 * species, or what an entry has a tile for, its Megas under one tab. A view rather than a filter — the grid keeps every
 * slot, and the mode decides which are drawn filled and which are left empty, a silhouette over the number.
 */
export type Mode = 'pokemon' | TileIcon;

export type Toggle = {
  id: string;
  label: string;
  test: (entry: Entry, marks: Marks) => boolean;

  /** A picture drawn before the label, which is no part of the button's name. */
  icon?: string;
};

/**
 * What the controls are set to, and which species is open or whether the PGSharp filters sheet is. Held as one object
 * so a link, Reset and a control change are the same kind of thing: the page's `setState` given a new one, whole or
 * with a part changed.
 */
export interface State {
  mode: Mode;
  q: string;
  generation: number | null;
  availability: Availability;
  flags: Set<string>;
  open: number | null;
  pgsharp: boolean;
}

/**
 * The toggles, each with the question it asks of an entry. Every one that is on has to hold, so two of them narrow to
 * what both are true of — Legendary with Shiny is the legendaries that have one.
 */
export const FLAGS: readonly Toggle[] = [
  { id: 'shiny', icon: '✨', label: 'Has a shiny', test: (entry) => entry.shiny },
  { id: 'wild', icon: '🌿', label: 'Spawns in the wild', test: (entry) => entry.spawns },
  { id: 'forms', label: 'Has forms', test: (entry) => entry.variants.length > 0 },

  // The annotation above reaches the three literals written here and stops at the `map`, so the callback says what it
  // answers itself — as `HUNT_FLAGS` below has to for the same reason.
  ...CATEGORIES.map(({ id, label }): Toggle => ({ id, label, test: (entry) => entry.categories.includes(id) })),
];

/** What the reader has yet to mark. A species is missing its shiny while any form of it is, as the filters read it. */
export const HUNT_FLAGS = HUNTS.map(({ id, word }): Toggle => ({
  id: `hunt-${id}`,
  label: `Missing ${word}`,
  test: (entry, marks) => missingOf(entry, id, marks).length > 0,
}));

export const TOGGLES = new Map([...FLAGS, ...HUNT_FLAGS].map((flag) => [flag.id, flag]));

/**
 * Which of the three the availability control is set to. Both the fragment and the `<select>` are read through this:
 * the one is a reader's URL and the other is markup the script does not own, so neither can be taken at its word.
 */
export const availabilityOf = (value: string | null): Availability => (value === 'in' || value === 'out' ? value : '');

const [SHINY, XXL, XXS, PERFECT] = HUNTS;

/** The modes in the order the game's tabs run. */
export const MODES: readonly { id: Mode; label: string }[] = [
  { id: 'pokemon', label: 'Pokémon' },
  SHINY,
  { id: 'lucky', label: 'Lucky' },
  XXL,
  XXS,
  { id: 'gigantamax', label: 'G-Max' },
  { id: 'mega', label: 'Mega' },
  { id: 'shadow', label: 'Shadow' },
  { id: 'purified', label: 'Purified' },
  PERFECT,
];

const modeOf = (value: string | null): Mode => MODES.find(({ id }) => id === value)?.id ?? 'pokemon';

/** Whether only the game master says what there is to register in a mode. */
export const asksGameMaster = (mode: Mode) => mode !== 'pokemon' && mode !== 'lucky' && !isHunt(mode);

/** The entry tiles each mode that is no hunt's is about. */
const TILES: Readonly<Record<Exclude<Mode, 'pokemon' | HuntId>, readonly TileId[]>> = {
  lucky: ['lucky'],
  gigantamax: ['gigantamax'],
  mega: ['mega-1', 'mega-2', 'mega-3', 'mega-4'],
  shadow: ['shadow'],
  purified: ['purified'],
};

/**
 * Whether a species fills its tile in a mode: in the plain dex once it is in the game, and in any other once the reader
 * has marked any form or Mega of it, as the game fills a tile once any form is registered.
 */
export function registered(entry: Entry, mode: Mode, marks: Marks) {
  if (mode === 'pokemon') {
    return entry.released;
  }

  return isHunt(mode)
    ? entry.slots[mode].some(({ key }) => marks[mode].has(key))
    : entry.released && TILES[mode].some((id) => marks.tiles.has(tileKey(entry.dex, id)));
}

/** What `otherTiles` says each species has to register, or nothing in the modes that do not ask. */
type OtherTiles = ReadonlyMap<number, readonly Markable[]> | undefined;

/** What a mode has to register of a species, and nothing in the plain dex, where being in the game is enough. */
export function markableIn(entry: Entry, mode: Mode, others: OtherTiles): readonly Omit<Markable, 'icon'>[] {
  if (mode === 'pokemon') {
    return [];
  }

  return isHunt(mode)
    ? entry.slots[mode].map(({ key }) => ({ mark: { list: mode, key }, picture: null }))
    : (others?.get(entry.dex) ?? []).filter(({ icon }) => icon === mode);
}

/**
 * Whether a mode counts a species among those there are to register: every one in the plain dex, as the game does, and
 * in any other only what is registered or missing there, so that a region with nothing left to find is complete.
 */
export const counted = (entry: Entry, mode: Mode, marks: Marks, others?: OtherTiles) =>
  mode === 'pokemon' ||
  registered(entry, mode, marks) ||
  (isHunt(mode) ? missingOf(entry, mode, marks) : markableIn(entry, mode, others)).length > 0;

export function emptyState(): State {
  return { mode: 'pokemon', q: '', generation: null, availability: '', flags: new Set(), open: null, pgsharp: false };
}

export function fromFragment(fragment: string) {
  const params = new URLSearchParams(fragment);
  const state = emptyState();
  const generation = Number(params.get('g'));
  const open = Number(params.get('n'));

  state.mode = modeOf(params.get('m'));
  state.q = params.get('q') ?? '';
  state.generation = GENERATION_NUMBERS.includes(generation) ? generation : null;
  state.availability = availabilityOf(params.get('a'));
  state.flags = new Set((params.get('f') ?? '').split('.').filter((id) => TOGGLES.has(id)));
  state.open = ENTRIES.some((entry) => entry.dex === open) ? open : null;

  // One or the other, since each is a dialog over the whole page.
  state.pgsharp = state.open === null && params.get('s') === 'pgsharp';

  return state;
}

export function toFragment(state: State) {
  const params = new URLSearchParams();

  if (state.mode !== 'pokemon') {
    params.set('m', state.mode);
  }

  if (state.q.trim()) {
    params.set('q', state.q.trim());
  }

  if (state.generation) {
    params.set('g', String(state.generation));
  }

  if (state.availability) {
    params.set('a', state.availability);
  }

  // In the page's order rather than the one they were pressed in, so that one view has one fragment.
  if (state.flags.size > 0) {
    params.set('f', [...TOGGLES.keys()].filter((id) => state.flags.has(id)).join('.'));
  }

  if (state.open) {
    params.set('n', String(state.open));
  }

  if (state.pgsharp) {
    params.set('s', 'pgsharp');
  }

  return params.toString();
}

/**
 * Whether an entry answers what was typed. A number is a dex number — `25`, `#25` and `#0025` all mean Pikachu, and
 * only Pikachu, since a reader typing a number has one species in mind rather than every number with a 25 in it. Any
 * other text is part of a name, the species' own or that of a form or regional variant, compared as `contains` does, so
 * `flabebe` still finds Flabébé and `alolan vulpix` finds Vulpix. Of the two Nidoran, a sign typed finds the one with
 * it. The names are compared one at a time, so nothing matches across the end of one and the start of the next.
 *
 * A type's name finds the species whose entry shows that type for any of its forms, as `ice` finds Vulpix, as well as
 * the names with it in them: `dragon` finds both Dratini and Dragonair. Only the whole of it does, so that part of a
 * name never brings up every species of a type.
 *
 * The digits are bounded because `0*` and an unbounded `\d+` overlap, and a run of zeros that ends in anything but a
 * digit then backtracks quadratically — over a query read out of a shared link, for every entry in the grid. Seven is
 * already far past the end of the dex, so the bound turns nothing away that could have named a species.
 */
export function matchesQuery(entry: Entry, query: string, types: Types) {
  const number = query.trim().match(/^#?0*(\d{1,7})$/);

  return number
    ? entry.dex === Number(number[1])
    : [entry, ...entry.variants].some(({ name }) => contains(name, query) && !otherSign(name, query)) ||
        types[entry.dex]?.flat().some((type) => fold(type) === fold(query)) === true;
}

/**
 * Whether an entry survives every control that is set. The state, the Pokédex marks and the types are parameters rather
 * than module-scope, so the predicate is a function of what was asked for and nothing else — which is also what lets a
 * test ask it about a state no sequence of clicks would have to be replayed to reach.
 */
export function matches(entry: Entry, state: State, marks: Marks, types: Types) {
  if (!matchesQuery(entry, state.q, types)) {
    return false;
  }

  if (state.generation && entry.generation !== state.generation) {
    return false;
  }

  if (state.availability === 'in' && !entry.released) {
    return false;
  }

  if (state.availability === 'out' && entry.released) {
    return false;
  }

  // Reading the slot rather than testing `has` first, since nothing at the type level joins the two lookups. An id no
  // toggle answers to is a bug rather than a case — `fromFragment` drops them and the chips only ever add their own —
  // and an empty grid says so, where calling `test` on nothing would throw a `TypeError` and take the page down.
  return [...state.flags].every((id) => TOGGLES.get(id)?.test(entry, marks));
}

/**
 * The hunts the Missing toggles ask about and what the search is without them, where everything it then finds to
 * register in those hunts is marked. Null where something is missing, or there is nothing to register, as for a search
 * that finds no species.
 */
export function completed(state: State, marks: Marks, types: Types) {
  const hunts = HUNTS.filter(({ id }) => state.flags.has(`hunt-${id}`));
  const flags = new Set(FLAGS.filter(({ id }) => state.flags.has(id)).map(({ id }) => id));
  const rest: State = { ...state, flags };

  const slots = ENTRIES.filter((entry) => matches(entry, rest, marks, types)).flatMap((entry) =>
    hunts
      .filter(({ id }) => counted(entry, id, marks))
      .flatMap(({ id }) => entry.slots[id].map(({ key }) => marks[id].has(key))),
  );

  return slots.length > 0 && slots.every((marked) => marked) ? { hunts, rest } : null;
}

/**
 * What the controls narrow the grid to, in the words the page uses for each, less the emoji some toggles start with.
 * Not the mode, which redraws the grid and narrows nothing.
 */
export const narrowing = (state: State): string[] =>
  [
    ...GENERATIONS.filter(({ number }) => number === state.generation).map(regionsOf),
    state.q.trim(),
    state.availability && AVAILABILITY_LABELS[state.availability],
    ...[...TOGGLES].filter(([id]) => state.flags.has(id)).map(([, { label }]) => label.replace(/^\P{L}+/u, '')),
  ].filter((part) => part !== '');
