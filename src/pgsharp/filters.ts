/**
 * The filters PGSharp saves for the nearby feed — which spawns it is looking for. `pokemonItems` turns the list into
 * the items of the backup's `personal.sections.pokemon`, re-emitting each filter's `pokemons` as plain dex numbers,
 * which is what PGSharp stores and what the real backup this was reverse-engineered from carries. The list has to stay
 * rich at the source anyway because `src/pokedex/entries.test.ts` cross-checks each hunt against the filter named for
 * it — the predicate is a `Pokemon`, not a number — and `canonicalize` in `hlxbkup.mts` walks an object's keys rather
 * than calling `toJSON`, so a `Pokemon` in the emitted items would hash over its internal fields instead of its number.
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
const included = filters.filter((filter) => filter.pokemons.length > 0);

export default included;

/**
 * The items a backup's `personal.sections.pokemon` holds — the same filters the default export carries, with each
 * `pokemons` list collapsed to plain dex numbers. The field order is kept by destructuring `pokemons` out of the
 * source filter, spreading what is left (insertion order: `attrMode` through `name`) and appending `pokemons` at the
 * end — matching the twenty-one-field order `filters.test.ts` pins to what PGSharp itself wrote. The stable byte
 * order only moves the file; `canonicalize` sorts keys for the hash, so the two are not the same claim.
 */
export const pokemonItems = () =>
  included.map(({ pokemons, ...rest }) => ({ ...rest, pokemons: pokemons.map(Number) }));
