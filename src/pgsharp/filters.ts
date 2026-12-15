/**
 * The feed filters PGSharp saves for the nearby feed — which spawns it is looking for. The default export lands
 * straight in `personal.sections.pokemon`'s items: `Pokemon`'s `toJSON` is the dex number PGSharp stores (see
 * `src/pokemon/pokemon.ts`), which is both what `JSON.stringify` writes into the file and what `canonicalize` hashes,
 * so each feed filter's rich `pokemons` list round-trips as the plain numbers a real PGSharp backup carries.
 * `src/pokedex/entries.test.ts` cross-checks each hunt list against the feed filter named for it — the predicate is a
 * `Pokemon` — which is the other half of why the list stays rich at the source.
 */

import { species, WILD_SPAWN_FILTERS, SHINY_HUNTING_FILTERS } from '../filters/narrow.js';
import PERFECT_IV_POKEMON from '../filters/perfect-ivs.js';
import SHINY_POKEMON from '../filters/shiny.js';
import XXL_POKEMON from '../filters/xxl.js';
import XXS_POKEMON from '../filters/xxs.js';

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

// A feed filter whose every species has been caught or narrowed away is left out rather than written: a feed filter
// watching for nothing loads cleanly and never alerts, which reads on the device as a feed filter still waiting.
// Dropping it here means the hunt lists can shrink to nothing without anything to unpick.
export default filters.filter((filter) => filter.pokemons.length > 0);
