/**
 * The feed filters PGSharp saves for the nearby feed — which spawns it is looking for. What `feedFilters` answers lands
 * straight in `personal.sections.pokemon`'s items. Each watches what the reader has yet to mark on the Pokédex page
 * that the wild turns up, `watchedFor` in `src/pokedex/marks.ts`.
 */

import { watchedFor, type Marks } from '../pokedex/marks.js';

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

/**
 * The feed filters for what these Pokédex marks leave missing. One with no species left to watch is left out rather
 * than written: it would load cleanly and never alert, which reads on the device as a feed filter still waiting.
 */
export const feedFilters = (marks: Marks) =>
  [
    {
      ...baseShinyHuntingFilter,
      name: 'Shiny Hunting',
      pokemons: watchedFor('shiny', marks),
    },
    {
      ...baseFilter,
      name: '100%',
      distance: 10,
      maxIV: 100,
      minIV: 100,
      notif: true,
      priority: 0,
      pokemons: watchedFor('perfect', marks),
    },
    {
      ...baseFilter,
      name: 'XXL',
      size: 5,
      pokemons: watchedFor('xxl', marks),
    },
    {
      ...baseFilter,
      name: 'XXS',
      size: 1,
      pokemons: watchedFor('xxs', marks),
    },
  ].filter(({ pokemons }) => pokemons.length > 0);
