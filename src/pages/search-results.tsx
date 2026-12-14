/**
 * The reader's own Pokémon the search finds, drawn under the query as cards in a grid of three (two on a phone), the
 * way the game's storage screen lays them out: CP over the picture with the status marks in the corners round it, then
 * the name, the costume and the moves. Read from the PGSharp export the 📱 panel holds, so nothing shows until one is
 * read or opened there. A search the export cannot settle for every Pokémon draws no cards at all, only the pills it
 * could not check, as `results.ts` says why.
 *
 * **Only the cards in view are drawn.** An account holds thousands of Pokémon, and every pill pressed judges them all
 * again, so a grid that drew each one would rebuild thousands of cards a press. Every card is the same height, which
 * lets the grid stand at its full height while it holds only the rows near the window, the rest of it empty space a
 * scroll brings rows into.
 *
 * **Grouped, each card is a group.** The Group list gathers the matches into one card per group, with how many it holds
 * where a Pokémon's CP would be, and pressing one opens it: the grid then holds that group's Pokémon, with a way back
 * to the groups. Which group is open is the page's own and not the link's, so a reload or a shared link arrives on the
 * groups. A group card takes the same lines a Pokémon's does, so a grid of either is still one height of card.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Fragment, type VNode } from 'preact';

import { fetchOk, once } from '../core/browser/fetch.js';
import type { GameData, IVs } from '../core/game-master.mts';
import { said } from '../errors.js';
import { copyText, copyWhenReady } from '../dom.js';
import { copyHint } from '../platform.js';
import { POKEMON_ICONS } from '../generated.js';
import { backgroundArt, type Icons } from '../pokedex/icons.js';
import { Sprite } from '../sprite.js';
import { useInventory } from '../inventory-store.js';
import { expanded, type Lookup } from '../search/filters.js';
import { groupsOf, oneSpecies, sampleOf, type ResultsGroup, type Word } from '../search/groups.js';
import { cardLabel, pokedexLink, sectionsOf, stepFrom, type Fact } from '../search/detail.js';
import { resultsOf, shownName, sorted, sprites } from '../search/results.js';
import { standInBySlices, type Judge } from '../search/stand-in.js';
import { isLegacyMove } from '../search/terms.js';
import { GROUP_FIELDS, SORTS, type GroupField, type Sort, type View } from '../search/view.js';
import { useDismiss } from '../popover.js';
import type { Node } from '../search/tree.js';
import type { Moves } from '../core/moves.mts';
import type { Row } from '../tools/inventory/snapshot.mts';

/**
 * The table `build:sprites` writes of the species whose picture the dex number cannot derive, which the Pokédex draws
 * them out of and so does a card drawn as its species. Fetched once, as the game data is, so coming back to the page
 * asks for it no more.
 */
const pokemonIcons = once(async (): Promise<Icons> => (await fetchOk(POKEMON_ICONS)).json() as Promise<Icons>);

/** Columns the virtualizer assumes before the first measurement comes back; the real count is read off the grid. */
const COLUMNS = 3;

/** The rows of cards drawn past each edge of the window, so a quick scroll does not outrun them. */
const OVERSCAN = 4;

/** The rows drawn before the first card has been measured: enough to fill a tall window. */
const FIRST_ROWS = 8;

const STAR = (
  <svg class="fav" viewBox="0 0 24 24" width="18" height="18" role="img" aria-label="Favourite">
    <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.5L12 17.3 6.1 20.5l1.3-6.5L2.5 9.4l6.6-.8z" />
  </svg>
);

/**
 * The Max `X` — two sweeping blades crossing, a crown between the upper arms and three strikes below the centre —
 * traced from the game's own emblem, which marks Dynamax and Gigantamax alike.
 */
const MAX = (
  <svg viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
    <path d="M9.5 14.3Q9.5 13.7 19.3 17.6Q29.1 21.5 36.6 26.3Q44.1 31 45 30.7Q45.8 30.4 47.8 22.9Q49.7 15.4 50.6 16.5Q51.4 17.6 53.1 24.3Q54.7 31 55.6 31Q56.4 31 57.6 29.9Q58.7 28.8 66.8 24.3Q74.9 19.8 81.9 17Q88.8 14.2 89.7 14.5Q90.5 14.8 85.5 18.2Q80.4 21.5 75.1 26.6Q69.8 31.6 69.3 31.6Q68.7 31.6 61.7 38.9Q54.7 46.1 53.4 48.4Q52 50.6 50.9 51.2Q49.7 51.7 41.9 42.8Q34.1 33.8 33.6 33.8Q33 33.8 26.9 28Q20.7 22.1 16.2 18.8Q11.7 15.4 10.6 15.1Q9.5 14.8 9.5 14.3ZM28 53.9Q38 44.4 41.4 47.8Q44.7 51.1 46.1 53.6Q47.5 56.1 44.7 59.8Q41.9 63.4 38.8 69.6Q35.8 75.7 35.2 76.3Q34.6 76.8 24 78.8Q13.4 80.7 6.7 83.5Q0 86.3 9 74.9Q17.9 63.4 28 53.9ZM57.6 49.5Q62 44.4 63.4 45.3Q64.8 46.1 65.4 47.2Q65.9 48.3 60.9 54.2Q55.9 60.1 54.8 58.7Q53.6 57.3 53.4 55.9Q53.1 54.5 57.6 49.5ZM63.7 56.7Q68.7 50.6 69.3 50.6Q69.8 50.6 71.5 52.8Q73.2 55 67.1 61.7Q60.9 68.4 59.8 65.6Q58.7 62.8 63.7 56.7ZM70.1 64Q76 57.3 84.1 65.9Q92.2 74.6 96.1 80.4Q100 86.3 92.5 83.3Q84.9 80.2 75.2 78.5Q65.4 76.8 64.6 75.2Q63.7 73.5 64 72.1Q64.2 70.7 70.1 64Z" />
  </svg>
);

/**
 * The red clouds, swirled black, that the game draws over a Gigantamax Pokémon, traced from its artwork in two layers
 * and set above the sprite rather than in the overlays: the overlay `X` is the same as Dynamax's, so the clouds are
 * what tells the two apart.
 */
const CLOUDS = (
  <svg class="clouds" viewBox="19 46 59 15.5" aria-hidden="true">
    <path
      class="cloud"
      d="M23.8 47.2Q24.7 46.8 26.8 47.2Q28.9 47.6 28.9 47.9Q28.9 48.2 29.5 48.2Q30 48.2 30.2 48.5Q30.3 48.8 31.1 49.1Q31.9 49.3 32.2 49.6Q32.5 49.9 32.4 50.8Q32.2 51.8 32.8 51.8Q33.3 51.8 33.6 52.7Q33.9 53.5 34.2 53.7Q34.4 53.8 34.4 54.2Q34.4 54.6 34 55Q33.6 55.4 32.5 55.6Q31.4 55.7 30.9 55.3Q30.3 54.9 29.9 55.5Q29.4 56 29.2 57.3Q28.9 58.5 28.6 58.5Q28.3 58.5 27.6 59.3Q26.9 60.1 26 60Q25 59.9 24.5 59.4Q23.9 58.8 22.7 58.5Q21.4 58.2 20.5 56.7Q19.7 55.1 19.9 53.1Q20 51 21.3 49.9Q22.5 48.8 22.7 48.2Q22.8 47.6 23.8 47.2ZM57.1 47.3Q57.8 46.8 59.3 47.1Q60.8 47.4 61.3 48Q61.7 48.5 62.8 47.7Q63.9 46.8 65.3 46.8Q66.7 46.8 67.1 47.2Q67.5 47.6 68.1 47.4Q68.6 47.1 70 47.3Q71.4 47.4 72.3 47.8Q73.1 48.2 73.1 48.5Q73.1 48.8 73.7 49.2Q74.2 49.6 74.3 50.6Q74.4 51.5 75 52Q75.6 52.4 75.7 53.7Q75.8 54.9 75.6 55.2Q75.3 55.4 74.4 55.3Q73.6 55.1 72.5 56.1Q71.4 57.1 71 57.1Q70.6 57.1 70 58.1Q69.4 59 68.6 59.2Q67.8 59.3 67.7 59.7Q67.5 60.1 66.8 60.4Q66.1 60.7 65 60.6Q63.9 60.4 63.6 59.7Q63.3 59 63.1 59Q62.8 59 62.3 59.7Q61.7 60.4 60.9 60.6Q60 60.7 59.2 60.4Q58.3 60.1 58.1 59.6Q57.8 59 57.3 59Q56.7 59 56.4 58.8Q56.1 58.5 55.3 58.8Q54.4 59 52.9 58.9Q51.4 58.8 51.1 58.4Q50.8 57.9 49.7 57.5Q48.6 57.1 47.9 56.1Q47.2 55.1 47.1 53.9Q46.9 52.6 46.3 52Q45.6 51.3 45.6 50.5Q45.6 49.6 46.4 49.3Q47.2 49 47.5 48.6Q47.8 48.2 48.8 48.2Q49.7 48.2 50.4 47.8Q51.1 47.4 52.7 47.3Q54.2 47.1 55.3 47.5Q56.4 47.9 57.1 47.3ZM42 51.9Q42.5 51.3 43.5 51.4Q44.4 51.5 44.4 52.5Q44.4 53.5 44.2 54.1Q43.9 54.6 42.9 54.6Q41.9 54.6 41.7 54.3Q41.4 54 41.4 53.2Q41.4 52.4 42 51.9Z"
    />
    <path
      class="swirl"
      fill-rule="evenodd"
      d="M25 47.8Q25 47.6 25.4 47.6Q25.8 47.6 25.8 47.8Q25.8 47.9 25 48.1Q24.2 48.2 24.2 48.1Q24.2 47.9 24.6 47.9Q25 47.9 25 47.8ZM53.1 48.1Q53.1 47.9 54.5 48.2Q55.8 48.5 56.4 49.1Q56.9 49.6 57.6 49.5Q58.3 49.3 58.2 48.6Q58.1 47.9 59.4 48.1Q60.6 48.2 60.9 48.8Q61.1 49.3 60.7 49.3Q60.3 49.3 60.2 49.7Q60 50.1 60.3 50.4Q60.6 50.7 60.9 50.7Q61.1 50.7 61.4 51Q61.7 51.3 61.7 51.6Q61.7 51.8 62 52Q62.2 52.1 62.1 53Q61.9 53.8 62.5 53.2Q63.1 52.6 63.1 52.2Q63.1 51.8 62.7 51.6Q62.2 51.3 62.1 50.6Q61.9 49.9 63.1 50Q64.2 50.1 64.8 50.7Q65.3 51.3 65.3 51.9Q65.3 52.4 65.2 52.4Q65 52.4 65.2 53.7Q65.3 54.9 65.2 55Q65 55.1 64.6 55Q64.2 54.9 64.1 56Q63.9 57.1 63.4 57.7Q62.8 58.2 62.5 58.2Q62.2 58.2 62.1 58.5Q61.9 58.8 61.3 58.9Q60.6 59 60.6 58.9Q60.6 58.8 60 58.7Q59.4 58.5 59.3 58.2Q59.2 57.9 59.5 57.9Q59.7 57.9 60 57.5Q60.3 57.1 60.6 57.1Q60.8 57.1 61 56.7Q61.1 56.3 60.7 56.4Q60.3 56.5 60.3 56.7Q60.3 56.8 59.9 56.8Q59.4 56.8 59.4 56.7Q59.4 56.5 58.3 56.5Q57.2 56.5 57.2 56.7Q57.2 56.8 56.4 56.8Q55.6 56.8 55.6 57Q55.6 57.1 55 57Q54.4 56.8 54.6 57.1Q54.7 57.4 55 57.4Q55.3 57.4 55.3 57.7Q55.3 57.9 54.2 58.1Q53.1 58.2 53.1 58.4Q53.1 58.5 52.7 58.5Q52.2 58.5 52.2 58.2Q52.2 57.9 53.2 57.8Q54.2 57.6 54.3 57.4Q54.4 57.1 52.6 57.3Q50.8 57.4 50.8 57.3Q50.8 57.1 50.1 57Q49.4 56.8 49.4 56.6Q49.4 56.3 49.2 56.2Q48.9 56 48.9 55.7Q48.9 55.4 48.6 55.3Q48.3 55.1 48.3 54.7Q48.3 54.3 48.2 54.3Q48.1 54.3 48.1 53.2Q48.1 52.1 48.2 52.1Q48.3 52.1 48.5 51.3Q48.6 50.4 49 50.3Q49.4 50.1 49.4 49.9Q49.4 49.6 49.7 49.6Q50 49.6 50 49.3Q50 49 50.3 49Q50.6 49 50.7 48.8Q50.8 48.5 52 48.4Q53.1 48.2 53.1 48.1ZM63.9 48.2Q63.9 47.9 64.1 48.1Q64.2 48.2 64.3 48.1Q64.4 47.9 65.3 47.9Q66.1 47.9 66.1 48.3Q66.1 48.8 65.7 48.9Q65.3 49 65 48.8Q64.7 48.5 64.3 48.5Q63.9 48.5 63.9 48.2ZM48.6 48.7Q48.6 48.5 48.8 48.5Q48.9 48.5 48.8 48.9Q48.6 49.3 48.1 49.7Q47.5 50.1 47.5 50.6Q47.5 51 47.2 51.3Q46.9 51.5 46.8 51.4Q46.7 51.3 46.7 50.3Q46.7 49.3 47 49.3Q47.2 49.3 47.2 49.2Q47.2 49 47.7 49.2Q48.1 49.3 48.1 49.1Q48.1 48.8 48.4 48.8Q48.6 48.8 48.6 48.7ZM68.4 49.1Q68.6 48.5 69.6 48.7Q70.6 48.8 70.7 48.9Q70.8 49 70.7 49.7Q70.6 50.4 71.3 51.1Q71.9 51.8 71.9 52.2Q71.9 52.6 71.5 52.9Q71.1 53.2 71.1 53.6Q71.1 54 70.9 54Q70.6 54 70.6 54.2Q70.6 54.3 70.3 54.3Q70 54.3 70 54.1Q70 53.8 69.7 53.7Q69.4 53.5 69.3 53.1Q69.2 52.6 68.2 52.5Q67.2 52.4 67.1 51.3Q66.9 50.1 67.2 49.9Q67.5 49.6 67.8 49.6Q68.1 49.6 68.4 49.1ZM25.8 49.1Q25.8 48.8 26.7 48.8Q27.5 48.8 27.5 49.2Q27.5 49.6 27.1 50Q26.7 50.4 26.6 51Q26.4 51.5 26.6 51.5Q26.7 51.5 26.7 52Q26.7 52.4 27.1 52.8Q27.5 53.2 28.2 53.2Q28.9 53.2 28.8 53.4Q28.6 53.5 28.6 54.3Q28.6 55.1 27.9 55.3Q27.2 55.4 27.2 55.6Q27.2 55.7 26.8 55.6Q26.4 55.4 26.4 55.3Q26.4 55.1 26 55.1Q25.6 55.1 25.5 54.2Q25.3 53.2 24.8 52.8Q24.2 52.4 24.3 52Q24.4 51.5 24.5 51.5Q24.7 51.5 24.5 51.3Q24.4 51 24.9 50.9Q25.3 50.7 25.3 50.2Q25.3 49.6 25.6 49.5Q25.8 49.3 25.8 49.1ZM23.2 50Q23.3 49.3 23.5 49.5Q23.6 49.6 24 49.5Q24.4 49.3 24.4 49.8Q24.4 50.4 24.2 50.4Q23.9 50.4 23.6 51.4Q23.3 52.4 22.8 52.5Q22.2 52.6 22.2 53.2Q22.2 53.8 21.8 53.9Q21.4 54 21.5 53.6Q21.7 53.2 21.8 53.2Q21.9 53.2 21.9 52.8Q21.9 52.4 22.2 52.3Q22.5 52.1 22.5 51.7Q22.5 51.3 22.8 51Q23.1 50.7 23.2 50ZM29.2 49.8Q29.2 49.6 29.9 49.6Q30.6 49.6 30.6 49.9Q30.6 50.1 30.7 50.1Q30.8 50.1 30.8 50.8Q30.8 51.5 30.3 52.1Q29.7 52.6 29.3 52.6Q28.9 52.6 28.4 52.2Q27.8 51.8 28 51.7Q28.1 51.5 28 51Q27.8 50.4 28.5 50.2Q29.2 49.9 29.2 49.8ZM72.1 50.6Q71.9 49.6 72.5 50.2Q73.1 50.7 73.4 50.7Q73.6 50.7 73.4 50.9Q73.3 51 73.4 51.6Q73.6 52.1 73.4 52.4Q73.1 52.6 72.8 52.6Q72.5 52.6 72.7 52.4Q72.8 52.1 72.5 51.8Q72.2 51.5 72.1 50.6ZM31.4 50.6Q31.4 50.1 31.8 50.3Q32.2 50.4 32.2 50.7Q32.2 51 31.8 51Q31.4 51 31.4 50.6ZM54.2 50.7Q53.6 50.7 53.5 50.9Q53.3 51 54.3 51.2Q55.3 51.3 55 51Q54.7 50.7 54.2 50.7ZM42.3 52Q42.8 51.5 43.5 51.7Q44.2 51.8 43.9 53.1Q43.6 54.3 42.7 54.2Q41.7 54 41.7 53.8Q41.7 53.5 41.8 53.7Q41.9 53.8 42.2 53.7Q42.5 53.5 42.4 53Q42.2 52.4 42.1 52.4Q41.9 52.4 41.9 52.7Q41.9 52.9 41.8 52.9Q41.7 52.9 41.7 52.7Q41.7 52.4 42.3 52ZM56.4 52.4Q56.1 51.8 56 51.8Q55.8 51.8 55.8 52.1Q55.8 52.4 56 52.4Q56.1 52.4 56.1 52.7Q56.1 52.9 56.4 52.9Q56.7 52.9 56.4 52.4ZM73.8 52.7Q73.9 52.4 74.2 52.4Q74.4 52.4 74.7 52.7Q75 52.9 75 53.2Q75 53.5 75.3 53.7Q75.6 53.8 75.6 54.2Q75.6 54.6 75.3 54.9Q75 55.1 73.8 54.9Q72.5 54.6 72.5 54.3Q72.5 54 72.7 54Q72.8 54 72.7 53.8Q72.5 53.5 72.8 53.5Q73.1 53.5 73.1 53.2Q73.1 52.9 73.4 52.9Q73.6 52.9 73.8 52.7ZM31.6 53.2Q31.7 52.6 32.7 52.8Q33.6 52.9 33.6 53.6Q33.6 54.3 33.8 54.3Q33.9 54.3 33.8 54.7Q33.6 55.1 33.1 55.1Q32.5 55.1 32.5 55.3Q32.5 55.4 31.8 55.3Q31.1 55.1 31.1 54.5Q31.1 53.8 31.3 53.8Q31.4 53.8 31.6 53.2ZM54.2 53.2Q53.9 52.9 53.8 53.1Q53.6 53.2 53.8 53.2Q53.9 53.2 53.9 53.8Q53.9 54.3 54.1 54.3Q54.2 54.3 54.3 53.9Q54.4 53.5 54.2 53.2ZM66.8 53.8Q66.7 52.9 67 53.2Q67.2 53.5 67.5 53.5Q67.8 53.5 68.4 54.2Q68.9 54.9 69.3 55Q69.7 55.1 69.7 55.8Q69.7 56.5 69.9 56.7Q70 56.8 69.7 57Q69.4 57.1 69.3 57.5Q69.2 57.9 68.9 57.9Q68.6 57.9 68.4 58.2Q68.1 58.5 68.1 58.8Q68.1 59 67.5 58.9Q66.9 58.8 66.9 58.7Q66.9 58.5 66.5 58.5Q66.1 58.5 66.1 58.1Q66.1 57.6 66.3 57.6Q66.4 57.6 66.4 57.4Q66.4 57.1 66.8 56.6Q67.2 56 67.2 55.3Q67.2 54.6 67.1 54.6Q66.9 54.6 66.8 53.8ZM23.1 54.2Q23.1 54 23.8 54.3Q24.4 54.6 24.9 55.3Q25.3 56 25.7 56Q26.1 56 26.1 56.2Q26.1 56.3 27.4 56.2Q28.6 56 28.6 56.3Q28.6 56.5 28.8 56.5Q28.9 56.5 28.8 57Q28.6 57.4 28.8 57.5Q28.9 57.6 28.6 57.6Q28.3 57.6 28.2 58.1Q28.1 58.5 27.8 58.5Q27.5 58.5 27 59.1Q26.4 59.6 25.9 59.5Q25.3 59.3 25 58.9Q24.7 58.5 23.8 58.5Q22.8 58.5 22.8 58.2Q22.8 57.9 22.3 57.5Q21.7 57.1 21.7 56.3Q21.7 55.4 21.5 55.3Q21.4 55.1 21.7 54.9Q21.9 54.6 22.5 54.5Q23.1 54.3 23.1 54.2ZM53.6 54.9Q53.6 54.6 53.5 54.8Q53.3 54.9 52.6 54.9Q51.9 54.9 51.9 55Q51.9 55.1 52.8 55.1Q53.6 55.1 53.6 54.9ZM76.6 54.9Q76.7 54.6 77 54.8Q77.2 54.9 77.2 55.2Q77.2 55.4 76.8 55.3Q76.4 55.1 76.6 54.9ZM36.9 55.7Q36.9 55.1 37.2 55.3Q37.5 55.4 37.4 55.9Q37.2 56.3 37.1 56.3Q36.9 56.3 36.9 55.7ZM65.3 59.2Q65.6 58.8 65.9 58.8Q66.1 58.8 66.1 58.9Q66.1 59 65.9 59.3Q65.6 59.6 65.3 59.6Q65 59.6 65.3 59.2ZM63.9 60Q63.9 59.9 64.5 59.9Q65 59.9 65 60Q65 60.1 65.4 60.1Q65.8 60.1 65.8 60.3Q65.8 60.4 64.9 60.3Q63.9 60.1 63.9 60Z"
    />
  </svg>
);

/**
 * The overlay icon for each status flag the card can carry, keyed by the kind `badgesOf` returns, each after Pokémon
 * GO's own mark: three concave-sided stars for shiny, the shadow flame, the ray burst for purified, a daisy cluster for
 * background, and the Max `X` for Dynamax and Gigantamax both. The flame and the `X` are traced from the game's
 * artwork; the rest are drawn to its shapes. Each takes `currentColor`, which the stylesheet sets.
 */
const OVERLAYS: Record<string, VNode> = {
  // Three concave-sided four-point stars in a cluster — the game's own shiny mark.
  shiny: (
    <svg viewBox="0 0 48 48" fill="currentColor" aria-hidden="true">
      <path d="M14 2 Q 15.5 11 25 13 Q 15.5 15 14 25 Q 12.5 15 3 13 Q 12.5 11 14 2 Z" />
      <path d="M38 18 Q 39 24 46 26 Q 39 28 38 34 Q 37 28 30 26 Q 37 24 38 18 Z" />
      <path d="M22 28 Q 23 34 29 36 Q 23 38 22 46 Q 21 38 15 36 Q 21 34 22 28 Z" />
    </svg>
  ),

  // The game's shadow flame: a tall tongued body with a lick to its left and one curling off its base.
  shadow: (
    <svg viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
      <path d="M41.9 1.9Q45 0 45.8 0Q46.6 0 46.6 0.9Q46.6 1.7 45.8 2.8Q45 3.8 44.4 5.7Q43.7 7.6 44.4 9.9Q45 12.2 47.7 14.7Q50.4 17.2 54.8 19.5Q59.2 21.8 61.1 24Q63 26.1 63.5 29Q63.9 31.9 63.1 36.8Q62.2 41.6 62.2 44.1Q62.2 46.6 62.6 49Q63 51.3 64.5 54Q66 56.7 67.1 57.6Q68.1 58.4 68.9 58.4Q69.7 58.4 70.4 57.8Q71 57.1 71 56.1Q71 55 69.8 53.2Q68.5 51.3 68.9 48.6Q69.3 45.8 69.1 43.3Q68.9 40.8 69.3 40.8Q69.7 40.8 72.3 42.3Q74.8 43.7 77.3 46Q79.8 48.3 79.8 48.8Q79.8 49.2 81.1 50.7Q82.4 52.1 83.2 55.3Q84 58.4 83.2 62.4Q82.4 66.4 81.1 69.1Q79.8 71.8 74.6 77.5Q69.3 83.2 67.2 87.8Q65.1 92.4 62.2 94.8Q59.2 97.1 55.7 98.4Q52.1 99.6 49.6 99.6Q47.1 99.6 42.7 98.1Q38.2 96.6 33.2 96.2Q28.2 95.8 24 94.8Q19.7 93.7 17.2 91.8Q14.7 89.9 13.9 88.5Q13 87 12.4 84.5Q11.8 81.9 11.8 81.3Q11.8 80.7 12.4 80.5Q13 80.3 13.9 81.1Q14.7 81.9 17.2 83.2Q19.7 84.5 22 85.1Q24.4 85.7 25.9 85.7Q27.3 85.7 26.9 84.7Q26.5 83.6 25.9 83.2Q25.2 82.8 25.2 82.4Q25.2 81.9 22.7 78.8Q20.2 75.6 20.2 73.9Q20.2 72.3 20.8 71Q21.4 69.7 21.4 67.2Q21.4 64.7 20.2 60.9Q18.9 57.1 18.7 52.9Q18.5 48.7 20.2 45.2Q21.8 41.6 22.3 41.6Q22.7 41.6 23.3 43.5Q23.9 45.4 25.2 47.5Q26.5 49.6 26.9 50Q27.3 50.4 28.2 50.4Q29 50.4 29 50Q29 49.6 29.4 49.4Q29.8 49.2 31.5 45.6Q33.2 42 34.1 39.1Q34.9 36.1 34.9 33Q34.9 29.8 33.8 25.2Q32.8 20.6 33 16Q33.2 11.3 34.5 9Q35.7 6.7 37.2 5.3Q38.7 3.8 41.9 1.9ZM21 16.6Q24.4 15.5 25 15.5Q25.6 15.5 25.9 16.4Q26.1 17.2 23.8 18.3Q21.4 19.3 19.5 21.6Q17.6 23.9 17.6 25.6Q17.6 27.3 19.1 29.2Q20.6 31.1 21 32.8Q21.4 34.5 21 35.8Q20.6 37 20 37.4Q19.3 37.8 17 42.2Q14.7 46.6 14.3 46.6Q13.9 46.6 12.2 45Q10.5 43.3 8.4 39.3Q6.3 35.3 6.3 30.9Q6.3 26.5 7 25.5Q7.6 24.4 10.1 22.3Q12.6 20.2 15.1 18.9Q17.6 17.6 21 16.6ZM89.3 76.3Q89.5 73.5 91.2 75.4Q92.9 77.3 93.3 78.8Q93.7 80.3 93.7 83Q93.7 85.7 93.1 87.2Q92.4 88.7 90.8 90.4Q89.1 92 86.2 93.5Q83.2 95 83 95.4Q82.8 95.8 82.2 95.8Q81.5 95.8 78 97.7Q74.4 99.6 72.9 99.8Q71.4 100 71.2 99Q71 97.9 71.7 95.2Q72.3 92.4 73.8 89.5Q75.2 86.6 77.3 84.9Q79.4 83.2 83.4 82.2Q87.4 81.1 88.3 80.1Q89.1 79 89.3 76.3Z" />
    </svg>
  ),

  // The game's purified mark: eight rounded rays round a hollow centre, the straight four longer than the diagonals.
  purified: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.6"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="M12 1V8.1M12 15.9V23M1 12H8.1M15.9 12H23M6.6 6.6L9.3 9.3M17.4 6.6L14.7 9.3M6.6 17.4L9.3 14.7M17.4 17.4L14.7 14.7" />
    </svg>
  ),

  // A daisy cluster — the game's special-background stamp. One large daisy and two smaller, each eight petals round a
  // centre dot, as it reads over the sprite in Pokémon GO's storage.
  background: (
    <svg viewBox="0 0 48 48" fill="currentColor" aria-hidden="true">
      <g transform="translate(14, 22)">
        <ellipse cx="0" cy="-8" rx="2.5" ry="5" />
        <ellipse cx="0" cy="-8" rx="2.5" ry="5" transform="rotate(45)" />
        <ellipse cx="0" cy="-8" rx="2.5" ry="5" transform="rotate(90)" />
        <ellipse cx="0" cy="-8" rx="2.5" ry="5" transform="rotate(135)" />
        <ellipse cx="0" cy="-8" rx="2.5" ry="5" transform="rotate(180)" />
        <ellipse cx="0" cy="-8" rx="2.5" ry="5" transform="rotate(225)" />
        <ellipse cx="0" cy="-8" rx="2.5" ry="5" transform="rotate(270)" />
        <ellipse cx="0" cy="-8" rx="2.5" ry="5" transform="rotate(315)" />
        <circle cx="0" cy="0" r="2.5" />
      </g>
      <g transform="translate(35, 14)">
        <ellipse cx="0" cy="-5" rx="1.5" ry="3" />
        <ellipse cx="0" cy="-5" rx="1.5" ry="3" transform="rotate(45)" />
        <ellipse cx="0" cy="-5" rx="1.5" ry="3" transform="rotate(90)" />
        <ellipse cx="0" cy="-5" rx="1.5" ry="3" transform="rotate(135)" />
        <ellipse cx="0" cy="-5" rx="1.5" ry="3" transform="rotate(180)" />
        <ellipse cx="0" cy="-5" rx="1.5" ry="3" transform="rotate(225)" />
        <ellipse cx="0" cy="-5" rx="1.5" ry="3" transform="rotate(270)" />
        <ellipse cx="0" cy="-5" rx="1.5" ry="3" transform="rotate(315)" />
        <circle cx="0" cy="0" r="1.6" />
      </g>
      <g transform="translate(36, 36)">
        <ellipse cx="0" cy="-3.5" rx="1" ry="2.2" />
        <ellipse cx="0" cy="-3.5" rx="1" ry="2.2" transform="rotate(45)" />
        <ellipse cx="0" cy="-3.5" rx="1" ry="2.2" transform="rotate(90)" />
        <ellipse cx="0" cy="-3.5" rx="1" ry="2.2" transform="rotate(135)" />
        <ellipse cx="0" cy="-3.5" rx="1" ry="2.2" transform="rotate(180)" />
        <ellipse cx="0" cy="-3.5" rx="1" ry="2.2" transform="rotate(225)" />
        <ellipse cx="0" cy="-3.5" rx="1" ry="2.2" transform="rotate(270)" />
        <ellipse cx="0" cy="-3.5" rx="1" ry="2.2" transform="rotate(315)" />
        <circle cx="0" cy="0" r="1.1" />
      </g>
    </svg>
  ),

  dynamax: MAX,
  gigantamax: MAX,
};

/**
 * The moves on a Pokémon's card: the fast and charged moves the export read, slash-separated, each one marked
 * `(legacy)` where `isLegacyMove` says so. The line keeps its two-line slot even when the export recorded no move, so
 * every card stays the height the grid counts on, and a set too long for two lines is cut short, whole in its title.
 */
function MovesLine({ dex, form, moves }: { dex: number | null; form: string | null; moves: Moves }) {
  const names = [moves.fast, ...moves.charged].filter((name): name is string => name !== null && name !== '');
  const legacy = names.map((name) => isLegacyMove(dex, form, name));

  return (
    <span
      class={names.length === 0 ? 'moves none' : 'moves'}
      title={names.map((name, index) => (legacy[index] ? `${name} (legacy)` : name)).join(' / ')}
    >
      <span class="list">
        {names.map((name, index) => (
          <span key={index} class="move">
            {index > 0 && ' / '}
            {name}
            {legacy[index] && <em> (legacy)</em>}
          </span>
        ))}
      </span>
    </span>
  );
}

/**
 * The status marks a card carries, each with the words a screen reader is given for its corner icon. Lucky is not among
 * them: it stays as the sprite's gold ring, so it is not drawn in the overlays beside it.
 */
function badgesOf(row: Row): { kind: string; label: string }[] {
  return [
    row.shiny && { kind: 'shiny', label: 'Shiny' },
    row.shadow && { kind: 'shadow', label: 'Shadow' },
    row.purified && { kind: 'purified', label: 'Purified' },
    row.max === 'dynamax' && { kind: 'dynamax', label: 'Dynamax' },
    row.max === 'gigantamax' && { kind: 'gigantamax', label: 'Gigantamax' },
    row.background !== 'none' && {
      kind: 'background',
      label: row.backgroundName === null ? 'Background' : `Background: ${row.backgroundName}`,
    },
  ].filter((badge) => badge !== false);
}

/**
 * Which corner of the card each overlay sits in: shiny at top left, across from the favourite star; the shadow or
 * purified flag and the Max `X` at the sprite's bottom left; a background at its bottom right.
 */
const CORNERS: Record<string, 'top-left' | 'bottom-left' | 'bottom-right'> = {
  shiny: 'top-left',
  shadow: 'bottom-left',
  purified: 'bottom-left',
  dynamax: 'bottom-left',
  gigantamax: 'bottom-left',
  background: 'bottom-right',
};

function Overlays({ marks, corner }: { marks: { kind: string; label: string }[]; corner: string }) {
  return (
    <span class={`overlays ${corner}`}>
      {marks
        .filter(({ kind }) => CORNERS[kind] === corner)
        .map(({ kind, label }) => (
          <span key={kind} class={`overlay ${kind}`} role="img" aria-label={label}>
            {OVERLAYS[kind]}
          </span>
        ))}
    </span>
  );
}

/**
 * The middle of a card: the picture, between the marks that go in its bottom corners, with the Gigantamax clouds behind
 * it where `clouds` asks for them and its background's art behind that, as the game draws a Pokémon in front of its
 * background. Both cards draw it, so a group's card stays a Pokémon card's height.
 *
 * A null `sprite` is a species with no picture, drawn as a question mark; an undefined one is a group of many species,
 * which has no one Pokémon to draw and leaves the portrait empty.
 *
 * The art is what `backgroundArt` makes of the background's `image` and `effect`, and the stage's own background rather
 * than an image of its own: a picture `pogo_assets` lacks, of which the site has no copy, draws nothing, where an image
 * would draw a broken one, and a stage the grid has not drawn fetches none. The art's path is resolved against the page
 * here, since a `url()` reached through a custom property is resolved against the stylesheet that reads it.
 */
function Stage({
  marks,
  sprite,
  clouds = false,
  image = null,
  effect = null,
}: {
  marks: { kind: string; label: string }[];
  sprite: string | null | undefined;
  clouds?: boolean;
  image?: string | null;
  effect?: string | null;
}) {
  const art = backgroundArt(image, effect);

  return (
    <span
      class={art === null ? 'stage' : 'stage art'}
      style={art === null ? undefined : { '--art': `url("${new URL(art, document.baseURI).href}")` }}
    >
      <Overlays marks={marks} corner="bottom-left" />
      <span class="portrait">
        {clouds && CLOUDS}
        {sprite === null ? (
          <span class="unknown" aria-hidden="true">
            ?
          </span>
        ) : (
          sprite !== undefined && <Sprite src={sprite} size={256} />
        )}
      </span>
      <Overlays marks={marks} corner="bottom-right" />
    </span>
  );
}

/** The line under a card's name: the costume it wears and the background it shows, each where it has one. */
const extraOf = (row: Row) =>
  [row.costume?.length === 1 ? row.costume[0] : null, row.backgroundName].filter(Boolean).join(' · ');

/**
 * One Pokémon's card. The whole card is the button that opens its detail, its label telling a screen reader what the
 * pictures round the sprite show.
 */
function Card({
  row,
  sprite,
  place,
  of,
  onOpen,
}: {
  row: Row;
  sprite: string | null;
  place: number;
  of: number;
  onOpen: () => void;
}) {
  const marks = badgesOf(row);

  return (
    <li class="slot" aria-posinset={place} aria-setsize={of}>
      <button
        type="button"
        class={row.lucky ? 'mon lucky' : 'mon'}
        aria-label={cardLabel(
          row,
          marks.map(({ label }) => label),
        )}
        onClick={onOpen}
      >
        <span class="top">
          <Overlays marks={marks} corner="top-left" />
          <span class="cp">
            <small>CP</small> {row.cp}
          </span>
          {row.favourite && STAR}
        </span>
        <Stage
          marks={marks}
          sprite={sprite}
          clouds={row.max === 'gigantamax'}
          image={row.backgroundImage}
          effect={row.backgroundEffect}
        />
        <span class="name">{shownName(row)}</span>
        {/* Only a costume the export settled on: an enum it gives without a name lists every candidate, as the sprite
         * and the judge both read it. The line stays, empty, without either, so every card keeps the same height. */}
        <span class="extra" title={extraOf(row) || undefined}>
          {extraOf(row)}
        </span>
        <MovesLine dex={row.dex} form={row.form} moves={row.moves} />
      </button>
    </li>
  );
}

/**
 * Which rows of cards are near the window, how tall a row is with the gap under it, and how many columns the grid is
 * laying out at the current width — read off the stylesheet, since the breakpoint drops from three to two on a phone.
 */
interface Lines {
  first: number;
  last: number;
  height: number;
  columns: number;
}

/**
 * The rows of cards `[first, last)` to draw of a grid of `lines` rows, `height` apart, whose top is `top` pixels below
 * the top of a window `tall` pixels high. Never none while the grid has a row: a grid drawing no card has none to
 * measure, so it is held to at least the row nearest the window, even far above or below it.
 */
export function linesInView(top: number, tall: number, height: number, lines: number) {
  const first = Math.min(Math.max(0, Math.floor(-top / height) - OVERSCAN), Math.max(0, lines - 1));
  const last = Math.min(lines, Math.max(first + 1, Math.ceil((tall - top) / height) + OVERSCAN));

  return { first, last };
}

/**
 * How tall a shown grid's row is, the gap under it included, and how many columns it lays out, read off the page.
 * Either is 0 when the page cannot tell: the height while no card is drawn.
 */
function shapeOf(list: HTMLElement) {
  const one = list.querySelector('li');
  const style = getComputedStyle(list);

  return {
    height: one === null ? 0 : one.offsetHeight + (parseFloat(style.rowGap) || 0),
    columns: style.gridTemplateColumns.split(/\s+/).filter(Boolean).length,
  };
}

/**
 * A grid of `items` that draws only the rows of cards near the window. It measures a card rather than knowing its size,
 * since the stylesheet sizes cards to the column, and measures again whenever the window scrolls or resizes or the
 * items change, which is when the cards near the window can.
 *
 * A `hidden` grid stops measuring, since a hidden list has no rows to measure and would read a card's height as 0 and
 * its columns off an unresolved `repeat(…)`. It keeps the rows it last drew instead, and measures again when it is
 * shown, so it comes back as tall as it was and the page can be scrolled back to where it stood.
 */
function Grid<T>({
  items,
  keyOf,
  card,
  label,
  hidden = false,
}: {
  items: readonly T[];
  keyOf: (item: T) => string | number;
  card: (item: T, place: number, of: number) => VNode;
  label: string;
  hidden?: boolean;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const [view, setView] = useState<Lines>({ first: 0, last: FIRST_ROWS, height: 0, columns: COLUMNS });
  const lines = Math.ceil(items.length / view.columns);

  useLayoutEffect(() => {
    const list = listRef.current;

    if (list === null || hidden) {
      return;
    }

    let frame = 0;

    const measure = () => {
      const shape = shapeOf(list);
      const columns = shape.columns || view.columns;
      const height = shape.height || view.height;

      if (height === 0) {
        return;
      }

      const colLines = Math.ceil(items.length / columns);
      const { first, last } = linesInView(list.getBoundingClientRect().top, innerHeight, height, colLines);

      setView((was) =>
        was.first === first && was.last === last && was.height === height && was.columns === columns
          ? was
          : { first, last, height, columns },
      );
    };

    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };

    measure();
    addEventListener('scroll', later, { passive: true });
    addEventListener('resize', later);

    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('scroll', later);
      removeEventListener('resize', later);
    };
  }, [items, lines, view.height, view.columns, hidden]);

  const start = Math.min(view.first, Math.max(0, lines - 1));
  const end = Math.min(lines, Math.max(start + 1, view.last));
  const shown = items.slice(start * view.columns, end * view.columns);

  /*
   * The space the undrawn rows would take, as padding above and below the drawn ones, so the scrollbar and the page
   * under the grid sit where they would with every card drawn. None until a card has been measured.
   */
  const above = start * view.height;
  const below = (lines - end) * view.height;

  return (
    <ul
      ref={listRef}
      class="mons"
      aria-label={label}
      hidden={hidden}
      style={{ paddingTop: `${above}px`, paddingBottom: `${below}px` }}
    >
      {shown.map((item, index) => (
        <Fragment key={keyOf(item)}>{card(item, start * view.columns + index + 1, items.length)}</Fragment>
      ))}
    </ul>
  );
}

/** A group's label as its card and the heading show it. */
const textOf = (label: readonly Word[]) => label.map(({ text }) => text).join(' · ');

/** A group's label as a screen reader is told it, where a mark such as `♂` has a word. */
const spokenOf = (label: readonly Word[]) => label.map(({ spoken: word }) => word).join(', ');

/** How many Pokémon a group holds, as its card and its heading count them. */
const counted = (count: number) => `${count} Pokémon`;

/**
 * One group's card, the same lines as a Pokémon's: how many it holds in a badge where a favourite's star would be, the
 * CP left out, the picture of what the group has in common, the first word of its label as the name and the rest where
 * a costume and a background go. The moves line stays, empty, so the card is a Pokémon card's height. The whole card is
 * the button that opens the group, its label telling a screen reader the count the badge shows.
 */
function GroupCard({
  group,
  sample,
  sprite,
  place,
  of,
  onOpen,
}: {
  group: ResultsGroup;
  sample: Row;
  sprite: string | null | undefined;
  place: number;
  of: number;
  onOpen: (card: HTMLElement) => void;
}) {
  const marks = badgesOf(sample);
  const [first, ...rest] = group.label;

  return (
    <li class="slot" aria-posinset={place} aria-setsize={of}>
      <button
        type="button"
        class={sample.lucky ? 'mon group lucky' : 'mon group'}
        aria-label={`${spokenOf(group.label)}: ${counted(group.rows.length)}`}
        title={textOf(group.label)}
        onClick={(event) => onOpen(event.currentTarget)}
      >
        <span class="top">
          <Overlays marks={marks} corner="top-left" />
          <span class="count">{group.rows.length}</span>
        </span>
        <Stage marks={marks} sprite={sprite} image={sample.backgroundImage} effect={sample.backgroundEffect} />
        <span class="name">{first?.text ?? ''}</span>
        <span class="extra">{textOf(rest)}</span>
        <span class="moves none" />
      </button>
    </li>
  );
}

/**
 * The Group button and the list it opens: the fields to group by, ticked in any order and kept in the list's own, since
 * a group is one card whichever field was picked first. The button names what is picked, so the grouping is on screen
 * while the list is shut. A press outside, focus leaving or Escape shuts it, as the top bar's menus do.
 */
function Grouping({ group, onGroup }: { group: readonly GroupField[]; onGroup: (group: GroupField[]) => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const names = GROUP_FIELDS.filter(({ id }) => group.includes(id)).map(({ label }) => label);
  const says = names.length === 0 ? 'Group' : `Group: ${names.join(', ')}`;

  useDismiss(open, () => setOpen(false), rootRef);

  return (
    <div class="grouping" ref={rootRef}>
      <button
        type="button"
        class="group-by"
        title={says}
        aria-expanded={open}
        aria-controls="groupFields"
        onClick={() => setOpen((was) => !was)}
      >
        {says}
      </button>
      <fieldset id="groupFields" class="group-fields" hidden={!open}>
        <legend>Group by</legend>
        {GROUP_FIELDS.map(({ id, label }) => (
          <label key={id}>
            <input
              type="checkbox"
              checked={group.includes(id)}
              onChange={(event) =>
                onGroup(event.currentTarget.checked ? [...group, id] : group.filter((field) => field !== id))
              }
            />
            {label}
          </label>
        ))}
      </fieldset>
    </div>
  );
}

/**
 * A search the game can read that finds the same Pokémon, for a search it cannot, worked out once pressed: it judges
 * terms over every Pokémon, which is too long to spend on each change to the search. It is worked out a slice at a
 * time, with a bar to show how far it has got, and pressing again copies what it found without working it out again.
 * What it found, or is still working out, goes once the Pokémon found change.
 */
function StandInCopy({ rows, matches, judge }: { rows: readonly Row[]; matches: readonly Row[]; judge: Judge }) {
  const [found, setFound] = useState<{ query: string | null; copied: boolean } | null>(null);

  // The search being worked out, and how far it has got once it has taken longer than a slice.
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState<number | null>(null);
  const working = useRef<AbortController | null>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const foldRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    setFound(null);
    setBusy(false);
    setShare(null);

    return () => {
      working.current?.abort();
      working.current = null;
    };
  }, [rows, matches]);

  // Where the clipboard refused, the search is opened and selected for the reader to copy themselves, as the hint
  // asks. It is opened here on every refusal rather than by an `open` prop, which Preact writes only when it changes: a
  // reader who folded it after one refusal would otherwise be told to copy a search they cannot see after the next. The
  // box is focused first, since a text box shows its selection and copies it only while focused, and scrolled back to
  // where the search starts once selecting it has scrolled to where it ends.
  useLayoutEffect(() => {
    const box = boxRef.current;

    if (found?.copied === false && box !== null) {
      if (foldRef.current !== null) {
        foldRef.current.open = true;
      }

      box.focus();
      box.setSelectionRange(0, box.value.length);
      box.scrollTop = 0;
    }
  }, [found]);

  async function copy() {
    if (found !== null && found.query !== null) {
      setFound({ query: found.query, copied: await copyText(found.query) });

      return;
    }

    if (working.current !== null) {
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    const sliced = standInBySlices(rows, matches, judge, { onShare: setShare, signal });
    const query = sliced.then((one) => one?.query ?? null);

    working.current = controller;
    setBusy(true);

    // The clipboard is asked at once, while the press is fresh, and given the search when it lands.
    const copied = await copyWhenReady(query);

    if (signal.aborted) {
      return;
    }

    working.current = null;
    setBusy(false);
    setShare(null);

    try {
      setFound({ query: await query, copied });
    } catch (error) {
      console.error(`stand-in: ${said(error)}`);
    }
  }

  if (found?.query === null) {
    return <p class="stand-in">No search in the game finds exactly these Pokémon.</p>;
  }

  // The search can run to thousands of characters, so once it is on the clipboard it is folded away, there to look at
  // when asked for. Where the clipboard refused, the layout effect above opens it. It sits in a read-only text box so
  // that Select All, by keys or a phone's menu, takes the search rather than the whole page.
  return (
    <div class="stand-in">
      <button type="button" class="back" aria-disabled={busy} onClick={copy}>
        Copy a search for these
      </button>
      {share !== null && <progress value={share} aria-label="Finding a search" />}
      {found !== null && (
        <>
          <span>
            {found.copied ? 'Copied.' : `${copyHint(navigator)}.`} It finds these Pokémon while your storage matches
            this export.
          </span>
          <details ref={foldRef}>
            <summary>Show the search</summary>
            <textarea
              ref={boxRef}
              aria-label="Search for these"
              value={found.query}
              rows={8}
              readOnly
              spellcheck={false}
            />
          </details>
        </>
      )}
    </div>
  );
}

/** The pills that left a Pokémon unsure, as code in the heading that refuses the search. */
function Unchecked({ terms }: { terms: readonly string[] }) {
  return (
    <>
      {terms.map((term, index) => (
        <span key={term}>
          {index > 0 && (index === terms.length - 1 ? ' or ' : ', ')}
          <code>{term}</code>
        </span>
      ))}
    </>
  );
}

/** The three IVs as the game's appraisal draws them, a bar out of 15 each, with the number beside it. */
function Appraisal({ ivs }: { ivs: IVs }) {
  return (
    <>
      <span class="bars">
        {(
          [
            ['Attack', ivs.attack],
            ['Defence', ivs.defense],
            ['HP', ivs.stamina],
          ] as const
        ).map(([name, value]) => (
          <span key={name} class="bar">
            <span class="stat">{name}</span>
            <span
              class={value === 15 ? 'track full' : 'track'}
              role="meter"
              aria-label={name}
              aria-valuemin={0}
              aria-valuemax={15}
              aria-valuenow={value}
            >
              <span class="fill" style={{ width: `${(value / 15) * 100}%` }} />
            </span>
            <span class="value">{value}</span>
          </span>
        ))}
      </span>
    </>
  );
}

/** One row of a section, drawn the way its kind asks. */
function FactValue({ fact }: { fact: Fact }) {
  switch (fact.kind) {
    case 'text':
      return <>{fact.text}</>;
    case 'ivs':
      return <Appraisal ivs={fact.ivs} />;
    case 'moves':
      return (
        <>
          {fact.moves.map(({ name, legacy }, index) => (
            <span key={index} class="move">
              {name}
              {legacy && <em> (legacy)</em>}
            </span>
          ))}
        </>
      );
    case 'pills':
      return (
        <span class="tags">
          {fact.pills.map((pill) => (
            <span key={pill} class="tag">
              {pill}
            </span>
          ))}
        </span>
      );
    case 'lines':
      return (
        <>
          {fact.lines.map((line, index) => (
            <span key={index} class="line">
              {line}
            </span>
          ))}
        </>
      );
  }
}

/**
 * What the detail dialog shows of one Pokémon: its card drawn large at the top, between the arrows that step through
 * the results, then everything else the export holds of it, section by section.
 */
function Detail({
  row,
  sprite,
  step,
  first,
  last,
}: {
  row: Row;
  sprite: string | null;
  step: (by: number) => void;
  first: boolean;
  last: boolean;
}) {
  const marks = badgesOf(row);
  const prevRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  /*
   * A step to either end disables the arrow just pressed, which drops the focus out of the dialog and the arrow keys
   * with it, so it is handed to the other arrow, as the Pokédex's dialog does. With one Pokémon left both are disabled,
   * and Close takes it.
   */
  useEffect(() => {
    const dialog = prevRef.current?.closest('dialog');

    if (document.activeElement !== document.body || !dialog?.open) {
      return;
    }

    if (first && last) {
      dialog.querySelector<HTMLButtonElement>('.close')?.focus();
    } else {
      (last ? prevRef : nextRef).current?.focus();
    }
  }, [row.index, first, last]);

  return (
    <>
      <div class={row.lucky ? 'mon head lucky' : 'mon head'}>
        <span class="top">
          <Overlays marks={marks} corner="top-left" />
          <span class="cp">
            <small>CP</small> {row.cp}
          </span>
          {row.favourite && STAR}
        </span>
        <div class="hero">
          <button
            ref={prevRef}
            type="button"
            class="step prev"
            aria-label="Previous Pokémon"
            disabled={first}
            onClick={() => step(-1)}
          >
            ‹
          </button>
          <Stage
            marks={marks}
            sprite={sprite}
            clouds={row.max === 'gigantamax'}
            image={row.backgroundImage}
            effect={row.backgroundEffect}
          />
          <button
            ref={nextRef}
            type="button"
            class="step next"
            aria-label="Next Pokémon"
            disabled={last}
            onClick={() => step(1)}
          >
            ›
          </button>
        </div>
        <h2 id="monName">{shownName(row)}</h2>
        {row.lucky && <p class="lucky-word">Lucky</p>}
      </div>

      {sectionsOf(row).map(({ title, facts }) => (
        <section key={title} class="facts-section">
          <h3>{title}</h3>
          <dl>
            {facts.map((fact) => (
              <Fragment key={fact.label}>
                <dt>{fact.label}</dt>
                <dd class={fact.kind}>
                  <FactValue fact={fact} />
                </dd>
              </Fragment>
            ))}
          </dl>
        </section>
      ))}
    </>
  );
}

/**
 * The results of `tree` against the export the 📱 panel holds, laid out as `view` says. `folded` and `onFold` hand the
 * fold in from the page, so the collapsed set carried on storage covers both foldable Search panels through the one
 * key — the Filters heading reads and writes it the same way. Only the match-count path is foldable: the empty and
 * unchecked paths carry a single line each, so there is nothing a fold could usefully hide.
 *
 * The grouping and the order are the page's state, since the link carries them; `onGroup` and `onSort` hand a change
 * back up. Which group is open is this panel's alone.
 */
export function Results({
  tree,
  filters,
  view,
  onGroup,
  onSort,
  folded,
  onFold,
  local,
  data,
  judge,
}: {
  tree: Node;
  filters: Lookup;
  view: View;

  /** The game data the export was read against, and the judge over its Pokémon, which the page's box asks too. */
  data: GameData | null;
  judge: Judge | null;

  /**
   * Whether the search holds a function only the export can answer, so Copy is off and a stand-in is offered. An open
   * results group is offered one whatever the search holds.
   */
  local: boolean;
  onGroup: (group: GroupField[]) => void;
  onSort: (sort: Sort) => void;
  folded: boolean;
  onFold: () => void;
}) {
  const { rows, status } = useInventory();
  const [icons, setIcons] = useState<Icons>({});
  const { group, sort } = view;
  const grouped = group.length > 0;
  const held = rows !== null;

  /*
   * The group open, by its key, and how far down the window its card sat when it was pressed, so going back lands on
   * that card. A key rather than the group or its place, since every new search or order builds the groups afresh and
   * can move the open one while it is open.
   */
  const [openKey, setOpenKey] = useState<string | null>(null);
  const cameFrom = useRef<{ key: string; top: number } | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  /*
   * The species' pictures. The cards are drawn without waiting for them, as the Pokédex's are: until they land, a card
   * drawn as its species asks for the name its dex number derives, which is right for most of the dex.
   */
  useEffect(() => {
    if (held) {
      pokemonIcons().then(setIcons, (error: unknown) =>
        console.error(`${POKEMON_ICONS}: ${said(error)} — some cards will show no picture`),
      );
    }
  }, [held]);

  const spriteOf = useMemo(() => (data ? sprites(data, icons) : null), [data, icons]);

  /*
   * The search with each `filter(…)` in it replaced by what the filter holds, so the cards are what Copy finds. It is
   * worked out on every render, as the page reads the filters afresh and a save changes what one holds, and the
   * results only again where it comes out different.
   */
  const asked = JSON.stringify(expanded(tree, filters));
  const searched = useMemo(() => JSON.parse(asked) as Node, [asked]);
  const found = useMemo(() => (rows && judge ? resultsOf(searched, rows, judge) : null), [searched, rows, judge]);
  const matches = useMemo(() => (found && 'matches' in found ? found.matches : null), [found]);
  const groups = useMemo(() => (matches && grouped ? groupsOf(matches, group, sort) : null), [matches, group, sort]);
  const ungrouped = useMemo(() => (matches && !grouped ? sorted(matches, sort) : []), [matches, grouped, sort]);
  const opened = groups?.find(({ key }) => key === openKey) ?? null;

  /*
   * The Pokémon whose detail is open, by its row's index, and the cards its arrows step through: the open group's, or
   * every match where the cards are not grouped. A new search can take it out of that list while it is open, which
   * leaves it showing with nowhere to step.
   */
  const [openMon, setOpenMon] = useState<number | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cards = opened?.rows ?? (groups === null ? ungrouped : []);
  const at = openMon === null ? -1 : cards.findIndex(({ index }) => index === openMon);
  const shown = openMon === null ? null : (rows?.find(({ index }) => index === openMon) ?? null);

  // A new grouping is a new set of groups, none of them the one open.
  const fields = group.join(',');

  useEffect(() => {
    cameFrom.current = null;
    setOpenKey(null);
  }, [fields]);

  // A new search keeps the group open while it still finds some of it, and shuts it once it finds none.
  useEffect(() => {
    if (found !== null && openKey !== null && opened === null) {
      cameFrom.current = null;
      setOpenKey(null);
    }
  }, [found, openKey, opened]);

  /*
   * Opening a group brings the top of the panel into view, the group's few cards sitting where the first groups did,
   * and puts focus on the way back, the card pressed being gone. Going back puts the group's card where it sat in the
   * window and focus on it again, once the grid has drawn it. Its row is worked out from where the group is in the list
   * now and the grid's rows as they are now, so a new order, search or width while it was open still finds it. The grid
   * draws by where the window is, so it draws the card a frame or two after the scroll that brings it back, and a grid
   * whose rows changed while hidden is the right height only once it has drawn again, so the scroll is checked each of
   * those frames. A group shut by a new grouping or a search that no longer finds it has no card to go back to, so the
   * page stays where it is.
   */
  useLayoutEffect(() => {
    if (openKey !== null) {
      backRef.current?.focus({ preventScroll: true });

      // Below the string the page keeps stuck to the top of the window, which would otherwise cover the heading, and
      // the gap the page leaves under it, read off the page rather than copied out of the stylesheet.
      const section = sectionRef.current;
      const top = section?.getBoundingClientRect().top ?? 0;
      const gap = section?.parentElement ? parseFloat(getComputedStyle(section.parentElement).rowGap) || 0 : 0;
      const covered = (document.querySelector('.output')?.getBoundingClientRect().bottom ?? 0) + gap;

      if (top < covered) {
        scrollBy({ top: top - covered });
      }

      return;
    }

    const back = cameFrom.current;
    const index = back === null ? -1 : (groups?.findIndex(({ key }) => key === back.key) ?? -1);
    const list = sectionRef.current?.querySelector<HTMLElement>('ul.mons') ?? null;

    cameFrom.current = null;

    if (back === null || index < 0 || list === null) {
      return;
    }

    const reveal = () => {
      const { height, columns } = shapeOf(list);

      if (height > 0 && columns > 0) {
        scrollBy({ top: list.getBoundingClientRect().top + Math.floor(index / columns) * height - back.top });
      }
    };

    reveal();

    let frame = 0;

    const settle = (tries: number) => {
      frame = requestAnimationFrame(() => {
        reveal();

        const card = list.querySelector<HTMLElement>(`li[aria-posinset="${index + 1}"] button`);

        if (card !== null) {
          card.focus({ preventScroll: true });
        } else if (tries > 1) {
          settle(tries - 1);
        }
      });
    };

    settle(4);

    return () => cancelAnimationFrame(frame);
  }, [openKey]);

  // A search that can no longer list Pokémon has none to show the detail of.
  useEffect(() => {
    if (matches === null && openMon !== null) {
      setOpenMon(null);
    }
  }, [matches, openMon]);

  /*
   * The dialog is opened and shut from the state rather than beside it, as the Pokédex's is, so Escape, Close and a
   * press on the backdrop all come down to the state going back to none.
   */
  useEffect(() => {
    const dialog = dialogRef.current;

    if (dialog === null) {
      return;
    }

    if (shown !== null && !dialog.open) {
      dialog.showModal();
    } else if (shown === null && dialog.open) {
      dialog.close();
    }
  }, [shown]);

  /** The grid of Pokémon cards on screen: the open group's, or the ungrouped matches. */
  const shownGrid = () => sectionRef.current?.querySelector<HTMLElement>('ul.mons:not([hidden])') ?? null;

  /**
   * Scrolls the page behind the dialog so the card `place` in the grid is in view, so closing the dialog lands where
   * the reader stepped to. The grid draws only the rows near the window, so the card may not be drawn yet: where it
   * goes is worked out from its row and the row height instead.
   */
  function bringIntoView(place: number) {
    const list = shownGrid();

    if (list === null) {
      return;
    }

    const { height, columns } = shapeOf(list);

    if (height === 0 || columns === 0) {
      return;
    }

    const top = list.getBoundingClientRect().top + Math.floor(place / columns) * height;
    const covered = document.querySelector('.output')?.getBoundingClientRect().bottom ?? 0;

    if (top < covered || top + height > innerHeight) {
      scrollBy({ top: top - (covered + innerHeight - height) / 2 });
    }
  }

  /** Step to the neighbouring card, so the arrows walk the cards in the order the reader sees them. */
  function step(by: number) {
    const to = stepFrom(at, by, cards.length);
    const target = to === null ? undefined : cards[to];

    if (to !== null && target) {
      setOpenMon(target.index);
      bringIntoView(to);
    }
  }

  /**
   * Hands the focus back to the card of the Pokémon last shown, which after stepping is not the one pressed, once the
   * grid has drawn it: it draws by where the window is, so a card scrolled to is drawn a frame or two later.
   */
  function refocus(place: number) {
    const find = (tries: number) => {
      requestAnimationFrame(() => {
        const card = shownGrid()?.querySelector<HTMLElement>(`li[aria-posinset="${place + 1}"] button`) ?? null;

        if (card !== null) {
          card.focus({ preventScroll: true });
        } else if (tries > 1) {
          find(tries - 1);
        }
      });
    };

    find(4);
  }

  if (rows === null || found === null || spriteOf === null) {
    return (
      <section class="results" aria-label="Your Pokémon">
        <p class="empty">
          {status.state === 'reading' || held
            ? 'Reading your Pokémon…'
            : 'No export open yet. Connect your phone or open your PGSharp export with 📱 in the top bar to see which of your Pokémon match.'}
        </p>
      </section>
    );
  }

  /*
   * The same heading as the count, so the live region a screen reader is following stays the one element and reads the
   * refusal out as it would a new count.
   */
  if ('unchecked' in found) {
    return (
      <section class="results" aria-labelledby="resultsLabel">
        <div class="results-head">
          <h2 id="resultsLabel" aria-live="polite">
            Can't check <Unchecked terms={found.unchecked} /> against your export
          </h2>
        </div>
        <p class="empty">Run this search in the game instead.</p>
      </section>
    );
  }

  const total = `${found.matches.length} of ${rows.length} match`;

  // A stand-in is offered for the Pokémon of an open group, which no search Copy writes finds alone, and for those of a
  // search Copy is off for. Not for none of them, nor for all, which the empty search already finds.
  const wanted = opened?.rows ?? found.matches;
  const offered = !folded && (local || opened !== null) && wanted.length > 0 && wanted.length < rows.length;
  const heading =
    opened !== null
      ? `${textOf(opened.label)} · ${counted(opened.rows.length)}`
      : groups !== null
        ? `${total} · ${groups.length} ${groups.length === 1 ? 'group' : 'groups'}`
        : total;

  return (
    <section ref={sectionRef} class="results" aria-labelledby="resultsLabel">
      <div class="results-head">
        {/*
         * The count sits inside a button so the whole heading row is the fold control, matching the Filters panel
         * above. `aria-live` stays on the `<h2>`, so a screen reader still reads the new count out even while the grid
         * is folded — a reader editing the query can tell what a change does without unfolding.
         */}
        <h2 id="resultsLabel" aria-live="polite">
          <button type="button" class="fold" aria-controls="resultsBody" aria-expanded={!folded} onClick={onFold}>
            {heading}
          </button>
        </h2>
        {/*
         * The grouping and the order only arrange the cards, so they are hidden with them: visible without a grid to
         * arrange, they would look like controls that do nothing. Count orders groups, so it is offered only while the
         * cards are grouped.
         */}
        {!folded && (
          <div class="arrange">
            <Grouping group={group} onGroup={onGroup} />
            <label class="sort">
              <span class="sr">Sort by</span>
              <select value={sort} onChange={(event) => onSort(event.currentTarget.value as Sort)}>
                {SORTS.filter(({ id }) => grouped || id !== 'count').map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </div>

      {/*
       * The Pokémon the game data does not know yet, which the search could not judge and the cards leave out. Said
       * outside the fold, since a reader counting on the cards needs it whether or not they are shown. A search the
       * game cannot read is not sent there, and the stand-in finds the cards alone, so neither finds them.
       */}
      {found.unknown.length > 0 && (
        <p class="empty">
          Not checked: {counted(found.unknown.length)} the site doesn't know yet.{' '}
          {local
            ? `${found.unknown.length === 1 ? "It isn't" : "They aren't"} among these.`
            : `Run this search in the game to include ${found.unknown.length === 1 ? 'it' : 'them'}.`}
        </p>
      )}

      {offered && opened === null && judge !== null && <StandInCopy rows={rows} matches={wanted} judge={judge} />}

      {/*
       * The grid is not rendered while folded — rather than kept in the DOM under `hidden` — because its virtualiser
       * measures card height through `offsetHeight` and column count off `grid-template-columns`. A hidden grid gives
       * `offsetHeight` 0 (plus the computed row gap) and an unresolved `repeat(N, …)` that splits into three tokens,
       * so a measurement taken while folded commits a degenerate view — short rows, three columns — and nothing
       * re-measures on unfold (no scroll or resize fires, the layout effect's deps do not change). Unmounting and
       * remounting the grid on the fold gives it a fresh layout effect that reads real dimensions every time. The
       * body `<div>` stays with its id so `aria-controls="resultsBody"` keeps pointing at a real node.
       *
       * Each grid is keyed by what it holds, so moving between the groups and a group's Pokémon starts the one arrived
       * at from the top rather than from where the other was scrolled to. The groups' grid stays mounted, hidden, while
       * a group is open: remounted, it would start short, with no card measured, and the scroll back to a group far
       * down the list would stop at the bottom of that short page. Hidden, it keeps the rows it last drew and measures
       * again once it is shown.
       */}
      <div id="resultsBody" hidden={folded}>
        {!folded && opened !== null && (
          <>
            <button ref={backRef} type="button" class="back" onClick={() => setOpenKey(null)}>
              ← All groups
            </button>
            {offered && judge !== null && <StandInCopy rows={rows} matches={wanted} judge={judge} />}
            <Grid
              key="opened"
              items={opened.rows}
              keyOf={(row) => row.index}
              card={(row, place, of) => (
                <Card row={row} sprite={spriteOf(row)} place={place} of={of} onOpen={() => setOpenMon(row.index)} />
              )}
              label={textOf(opened.label)}
            />
          </>
        )}
        {!folded && groups !== null && (
          <Grid
            key="groups"
            hidden={opened !== null}
            items={groups}
            keyOf={({ key }) => key}
            card={(one, place, of) => {
              const sample = sampleOf(one, group);

              return (
                <GroupCard
                  group={one}
                  sample={sample}
                  sprite={oneSpecies(one) ? spriteOf(sample) : undefined}
                  place={place}
                  of={of}
                  onOpen={(card) => {
                    cameFrom.current = { key: one.key, top: card.getBoundingClientRect().top };
                    setOpenKey(one.key);
                  }}
                />
              );
            }}
            label="Groups"
          />
        )}
        {!folded && groups === null && (
          <Grid
            key="matches"
            items={ungrouped}
            keyOf={(row) => row.index}
            card={(row, place, of) => (
              <Card row={row} sprite={spriteOf(row)} place={place} of={of} onOpen={() => setOpenMon(row.index)} />
            )}
            label="Matches"
          />
        )}
      </div>

      {/*
       * One dialog, filled in for whichever Pokémon is open. A modal <dialog> brings the focus trap and Escape to
       * close. Focus opens on Close rather than on the first button, which is the step back and not where a reader who
       * has just picked a Pokémon means to be.
       */}
      <dialog
        ref={dialogRef}
        class="modal mon-detail"
        aria-labelledby="monName"
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') {
            step(-1);
          } else if (event.key === 'ArrowRight') {
            step(1);
          }
        }}

        // A click on the backdrop lands on the dialog itself, but so does one on the gaps between the dialog's own
        // parts, and on a phone the blank foot of a short entry. Only one outside the dialog's box is the backdrop.
        onClick={(event) => {
          const dialog = event.currentTarget;
          const { left, right, top, bottom } = dialog.getBoundingClientRect();
          const { clientX: x, clientY: y } = event;

          if (event.target === dialog && (x < left || x > right || y < top || y > bottom)) {
            dialog.close();
          }
        }}
        onClose={() => {
          setOpenMon(null);

          if (at !== -1) {
            refocus(at);
          }
        }}
      >
        {shown !== null && (
          <>
            <div class="body">
              <Detail
                row={shown}
                sprite={spriteOf(shown)}
                step={step}
                first={at <= 0}
                last={at === -1 || at >= cards.length - 1}
              />
            </div>
            <div class="buttons">
              {shown.dex !== null && (
                <a class="dex-link" href={pokedexLink(shown.dex)}>
                  Open in Pokédex
                </a>
              )}
              <button type="button" class="confirm close" autofocus onClick={() => dialogRef.current?.close()}>
                Close
              </button>
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}
