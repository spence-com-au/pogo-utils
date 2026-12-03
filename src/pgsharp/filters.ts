/**
 * The filters PGSharp saves for the nearby feed — which spawns it is looking for. A real export carries these in
 * `personal.sections.pokemon.items`, each item a `{attrMode, checkAll, distance, …, name, pokemons}` in exactly the
 * shape this module builds — read off a real backup, byte-for-byte the same fields in the same order.
 *
 * The section hash walks these same objects through `canonicalize`, which handles numbers but not `Pokemon` (an
 * instance of a class, not one of its primitives), so `pokemonItems` folds each list to dex numbers before handing the
 * items off. `JSON.stringify` on its own would call `Pokemon.toJSON()` and emit the number either way — but the hash
 * is what the app recomputes on import, so the two walks have to agree on what a filter is.
 */

import { filterRegion, filterRegional, species, WILD_SPAWN_FILTERS, SHINY_HUNTING_FILTERS } from '../filters/narrow.js';
import PERFECT_IV_POKEMON from '../filters/perfect-ivs.js';
import SHINY_POKEMON from '../filters/shiny.js';
import XXL_POKEMON from '../filters/xxl.js';
import XXS_POKEMON from '../filters/xxs.js';
import { HISUI } from '../pokemon/pokedex.js';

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

const baseShinyHuntingFilter = {
  ...baseFilter,
  onlyShiny: true,
};

const filters = [
  {
    ...baseShinyHuntingFilter,
    name: 'Shiny Hunting',
    pokemons: species(SHINY_POKEMON, ...SHINY_HUNTING_FILTERS),
  },
  {
    ...baseShinyHuntingFilter,
    name: 'Shiny Hunting (Hisuian)',
    form: 3,
    pokemons: species(SHINY_POKEMON, ...SHINY_HUNTING_FILTERS, filterRegion(HISUI)),
  },
  {
    ...baseShinyHuntingFilter,
    name: 'Regional Shiny Hunting',
    pokemons: species(SHINY_POKEMON, ...SHINY_HUNTING_FILTERS, filterRegional),
  },
  {
    ...baseFilter,
    name: '100%',
    distance: 10,
    maxIV: 100,
    minIV: 100,
    notif: true,
    priority: 0,
    pokemons: species(PERFECT_IV_POKEMON, ...WILD_SPAWN_FILTERS),
  },
  {
    ...baseFilter,
    name: 'XXL',
    size: 5,
    pokemons: species(XXL_POKEMON, ...WILD_SPAWN_FILTERS),
  },
  {
    ...baseFilter,
    name: 'XXS',
    size: 1,
    pokemons: species(XXS_POKEMON, ...WILD_SPAWN_FILTERS),
  },
];

// A filter whose every species has been caught or narrowed away is left out rather than written: a feed watching for
// nothing loads cleanly and never alerts, which reads on the device as a feed still waiting. Dropping it here means the
// hunt lists can shrink to nothing — the Hisuian one does as its last species are caught — without anything to unpick.
const FILTERS = filters.filter((filter) => filter.pokemons.length > 0);

export default FILTERS;

/**
 * The same filters in the shape `personal.sections.pokemon.items` carries: `Pokemon[]` folded to the dex numbers the
 * app stores, so the section hash (which walks these objects rather than their JSON) reads what the backup carries. A
 * `pokemons: f.pokemons.map(Number)` override keeps `pokemons` where the spread put it — that key already exists, so
 * the write sets a value without moving it.
 */
export const pokemonItems = () => FILTERS.map((filter) => ({ ...filter, pokemons: filter.pokemons.map(Number) }));
