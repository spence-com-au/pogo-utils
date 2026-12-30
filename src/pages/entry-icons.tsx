/**
 * The marks a species' Pokédex entry is drawn with: the icon in the corner of each entry tile, the genders and the Poké
 * Ball ahead of the number. Each takes `currentColor`, which the stylesheet sets.
 */

import type { VNode } from 'preact';

import type { Gender, TileIcon } from '../pokedex/entry-tiles.js';
import { OVERLAYS } from './search-icons.js';

/** The set square the game marks a size with, and what is ahead of it: a plus for XXL and a minus for XXS. */
const size = (sign: string) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path fill="currentColor" fill-rule="evenodd" d="M21 4v16H5zM17.5 12.5l-4 4h4z" />
    <path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d={sign} />
  </svg>
);

/** One of the three stars in a row that mark a 100%. */
const star = (x: number) => (
  <path
    key={x}
    transform={`translate(${x} 12)`}
    d="M0-3.4l1 2.1 2.3.3-1.7 1.6.4 2.3L0 1.8-2 2.9l.4-2.3L-3.3-1l2.3-.3z"
  />
);

/** Each tile's icon, after the game's own: the overlays the Search page draws where the game uses the same mark. */
export const TILE_ICONS: Readonly<Record<TileIcon, VNode | undefined>> = {
  shiny: OVERLAYS.shiny,
  shadow: OVERLAYS.shadow,
  purified: OVERLAYS.purified,
  gigantamax: OVERLAYS.gigantamax,
  xxl: size('M6 3v6M3 6h6'),
  xxs: size('M3 6h6'),

  // Three stars in a row, between a dot above and one below.
  perfect: (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {[4, 12, 20].map(star)}
      <circle cx="12" cy="4.5" r="1.2" />
      <circle cx="12" cy="19.5" r="1.2" />
    </svg>
  ),

  // The glitter of a Lucky Pokémon's background: specks of three sizes round a large one.
  lucky: (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <circle cx="19" cy="9" r="2" />
      <circle cx="5.5" cy="15.5" r="2" />
      <circle cx="16.5" cy="17.5" r="1.5" />
      <circle cx="6.5" cy="8" r="1.5" />
      <circle cx="13" cy="4.5" r="1.2" />
      <circle cx="21.5" cy="14" r="1.2" />
      <circle cx="2.5" cy="11" r="1.2" />
      <circle cx="10.5" cy="20" r="1.2" />
    </svg>
  ),

  // The Mega emblem's twisted strands, with a rung across each turn of them.
  mega: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.2"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="M8 2c0 6 9 6 9 11s-5 5-5 9M17 3c0 5-9 5-9 10s4 5 4 9M9.5 5.5h6M9 13.5h7" />
    </svg>
  ),
};

/** ♂ and ♀ as the game draws them, as strokes: a font's own can come out as an emoji. */
export const GENDER_ICONS: Readonly<Record<Gender, VNode>> = {
  male: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true">
      <circle cx="10" cy="14" r="4.8" />
      <path d="M13.5 10.5L19 5M13.5 5H19v5.5" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  ),
  female: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true">
      <circle cx="12" cy="8.5" r="4.8" />
      <path d="M12 13.5V21M8.5 17.5h7" stroke-linecap="round" />
    </svg>
  ),
};

/** The Poké Ball the game puts ahead of the number of a species caught. */
export const POKE_BALL = (
  <svg class="ball" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 1a11 11 0 0 1 10.9 9.5h-5.7a5.4 5.4 0 0 0-10.4 0H1.1A11 11 0 0 1 12 1zM12 23A11 11 0 0 1 1.1 13.5h5.7a5.4 5.4 0 0 0 10.4 0h5.7A11 11 0 0 1 12 23z" />
    <circle cx="12" cy="12" r="3.2" />
  </svg>
);
