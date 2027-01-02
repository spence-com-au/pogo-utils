/**
 * The Pokédex as the page reads it: every species in `pokedex.js`, with its name, generation, what is true of it, its
 * forms and what of it the reader can mark as registered. Kept out of the page so what an entry says is readable
 * without a DOM around it.
 *
 * Nothing here is the reader's own: an entry says what there is to mark, and `marks.ts` what they have marked.
 */

import POKEMON from '../pokemon/pokedex.js';
import { nameOf } from '../pokemon/species.js';
import { GENERATIONS } from '../pokemon/generations.js';
import type Pokemon from '../pokemon/pokemon.js';
import { NEVER_TRADED } from '../pokemon/trades.js';
import { declaredAsForms, variantsOf, type Variant } from '../pokemon/variants.js';

/**
 * A key of `Pokemon` answering a boolean, which is all a category asks about one. Derived rather than written out,
 * because the class carries a builder method beside almost every flag and a method is truthy for every species — so a
 * category naming one would file the whole dex under it. Against this it is a `TS2820`; against `keyof Pokemon` it is
 * silent.
 */
export type Flag = { [K in keyof Pokemon]: Pokemon[K] extends boolean ? K : never }[keyof Pokemon];

/**
 * The hunts, in the order the page shows them: what a species can be registered as that the nearby feed can look for.
 * `label` is the name the game gives the hunt's tab, and `word` what a sentence calls it.
 */
export const HUNTS = [
  { id: 'shiny', label: 'Shiny', word: 'shiny' },
  { id: 'xxl', label: 'XXL', word: 'XXL' },
  { id: 'xxs', label: 'XXS', word: 'XXS' },
  { id: 'perfect', label: '100%', word: '100%' },
] as const;

/**
 * The hunts by id, which the Pokédex's modes name too. Read off `HUNTS` itself, so a mode can name only a hunt that is
 * there, and one renamed or dropped there is a compile error at every mode that named it.
 */
export type HuntId = (typeof HUNTS)[number]['id'];

export const isHunt = (value: unknown): value is HuntId => HUNTS.some(({ id }) => id === value);

/**
 * A Pokédex slot, one thing a hunt registers: a single form for the shiny hunt, and the species whole for the others.
 * The game divides them so — Alolan Meowth's entry draws a SHINY tile and no other. Only what is in the game is a slot,
 * with its shiny out for the shiny hunt, so what nobody can register is never missing.
 *
 * `key` is what a Pokédex mark is stored under. `spawns` is whether the wild turns it up, which is all PGSharp's nearby
 * feed and Live PokeMap can show.
 */
export interface Slot {
  key: string;
  name: string;
  spawns: boolean;
}

/**
 * One row of the dex as the page reads it. Exported for `pages/pokedex.tsx` and `pokedex/state.ts`, which render and
 * filter these and have no other source for what an entry carries.
 */
export interface Entry {
  dex: number;
  name: string;
  generation: number | null;
  species: Pokemon;
  variants: Variant[];
  released: boolean;
  shiny: boolean;
  spawns: boolean;
  categories: Flag[];

  /** What each hunt has to register of this species, in the order of its forms. */
  slots: Readonly<Record<HuntId, readonly Slot[]>>;
}

/**
 * The categories a species can belong to, as the getter on `Pokemon` that says so. Legendary, Mythical, Ultra Beast and
 * Baby are exclusive in practice; Regional is not, which is why this is a list of flags rather than a single field.
 */
export const CATEGORIES: readonly { id: Flag; label: string }[] = [
  { id: 'legendary', label: 'Legendary' },
  { id: 'mythical', label: 'Mythical' },
  { id: 'ultraBeast', label: 'Ultra Beast' },
  { id: 'baby', label: 'Baby' },
  { id: 'regional', label: 'Regional' },
];

/**
 * The generation a dex number falls in, or null for one past the last generation `pokemon/generations.js` knows about.
 * The generations are in dex order, so the first whose `last` the number reaches is the one it belongs to.
 */
export const generationOf = (dex: number) => GENERATIONS.find(({ last }) => dex <= last)?.number ?? null;

export const GENERATION_NUMBERS = GENERATIONS.map(({ number }) => number);

/**
 * What each hunt has to register of a species. A species declared as forms is those forms, Unown being its letters and
 * no plain Unown beside them, where one with a regional variant is itself and the variant both.
 */
function slotsOf(parts: readonly Pick<Variant, 'key' | 'name' | 'pokemon'>[]): Entry['slots'] {
  const released = parts.filter(({ pokemon }) => pokemon.released);

  const shiny = released
    .filter(({ pokemon }) => pokemon.shinyEligible && !declaredAsForms(pokemon))
    .map(({ key, name, pokemon }) => ({ key, name, spawns: pokemon.spawns }));

  const spawns = released.some(({ pokemon }) => pokemon.spawns);
  const whole = released.length > 0 ? parts.slice(0, 1).map(({ key, name }) => ({ key, name, spawns })) : [];

  return { shiny, xxl: whole, xxs: whole, perfect: whole };
}

/**
 * One row for a species.
 *
 * The species-level answers ask the species and its variants together: an entry is in the game if any of it is, and
 * has a shiny if any released part of it does — Galarian Darumaka's shiny is still a Darumaka shiny to hunt. `spawns`
 * reads the same way, so Paldean Tauros not spawning does not stop Tauros from counting as a wild spawn.
 *
 * Exported so a test can hand it a species built for the case rather than one the dex happens to carry.
 */
export function entryOf(constant: string, species: Pokemon): Entry {
  const name = nameOf(constant);
  const key = String(species.dex);
  const variants = variantsOf(species, name, key);
  const all = [species, ...variants.map(({ pokemon }) => pokemon)];
  const released = all.filter((pokemon) => pokemon.released);

  return {
    dex: species.dex,
    name,
    generation: generationOf(species.dex),
    species,
    variants,
    released: released.length > 0,
    shiny: released.some((pokemon) => pokemon.shinyEligible),
    spawns: released.some((pokemon) => pokemon.spawns),
    categories: CATEGORIES.filter(({ id }) => all.some((pokemon) => pokemon[id])).map(({ id }) => id),
    slots: slotsOf([{ key, name, pokemon: species }, ...variants]),
  };
}

/**
 * Whether a species is left out of a hunt until it is registered there, where any other species' tile is drawn as a
 * silhouette. The game does so in the 100%, XXL and XXS hunts for the Mythicals and for Eternatus, which it never
 * trades. Zygarde is the one other species that is no Mythical and never traded, and is taken to be the same. The game
 * does it with a Mythical's shiny too, and with Meltan, which the page shows all the same, as ones to look for: Meltan
 * is the one of them that spawns.
 */
export const isLeftOut = ({ name, categories, spawns }: Entry, hunt: HuntId) =>
  hunt !== 'shiny' && !spawns && (categories.includes('mythical') || NEVER_TRADED.includes(name.toLowerCase()));

/** One row per species, in dex order. */
export const ENTRIES: readonly Entry[] = Object.entries(POKEMON).map(([constant, species]) =>
  entryOf(constant, species),
);

export const ENTRY_BY_DEX: ReadonlyMap<number, Entry> = new Map(ENTRIES.map((entry) => [entry.dex, entry]));

/** The dex number zero-padded to four places and bare, as the game has it under a tile and ahead of an entry's name. */
export const tileNumber = (dex: number) => String(dex).padStart(4, '0');
