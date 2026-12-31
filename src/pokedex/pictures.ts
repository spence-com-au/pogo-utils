/**
 * Which picture each of the reader's own Pokémon is drawn with, wherever one is: a card on the Search page, and a
 * costume in its species' Pokédex entry.
 */

import type { GameData } from '../core/game-master.mts';
import { ICON_BASE } from '../pokemon/pogo-assets.js';
import type { Row } from '../tools/inventory/snapshot.mts';
import { spriteOf, type Icons } from './icons.js';

/** A form's or a costume's artwork in `pogo_assets`, with no `icon` where the game has none of its own for it. */
interface Artwork {
  icon: string | null;
  shiny: string | null;
}

/**
 * The picture of a Pokémon with this artwork, in its shiny colouring where there is one, and in the one both genders
 * share unless the female has her own.
 *
 * A form with no artwork of its own draws its species' only where the game has nothing finer: each of Scatterbug's
 * patterns is the one render, where Ultra Necrozma drawn as the plain species would be the wrong Pokémon.
 */
export function pictureFrom(
  artwork: Artwork,
  { dex, shiny, gender }: { dex: number; shiny: boolean; gender: Row['gender'] },
  { speciesIcons, femaleIcons = {} }: Pick<GameData, 'speciesIcons'> & Partial<Pick<GameData, 'femaleIcons'>>,
): string | null {
  if (artwork.icon === null) {
    return spriteOf(dex, shiny, { [dex]: speciesIcons[dex] ?? null });
  }

  const drawn = (gender === 'female' ? femaleIcons[artwork.icon] : undefined) ?? artwork;

  return ICON_BASE + (shiny && drawn.shiny !== null ? drawn.shiny : drawn.icon);
}

/**
 * Each Pokémon's picture: its own form's, or its costume's, in its shiny colouring where it is shiny and the game has
 * one, and the species' where the game data has no such form. A costume is looked for among the forms first, where the
 * newer ones are, then among the costumes the game data keeps apart from them, such as Cubone's `Fall 2023`, and one
 * with no picture yet draws the Pokémon without it. One the game's enum numbers is no form, so it is looked for among
 * those kept apart first: Pikachu has two called `Gofest 2022`, a scarf that is a form and flowers that are numbered.
 * Null for a species the game data does not know.
 *
 * The species' picture is the one the Pokédex draws, out of `icons`, the table `build:sprites` writes. A group's card
 * is drawn as its species wherever the cards are not grouped by form, and a species the game draws only as a form —
 * Minior, Mimikyu, Unown — has no ordinary form to find, while the name its dex number derives is one `pogo_assets`
 * does not hold for most of them. A form the game has no artwork for draws the pixel sprite, or the species' render
 * where `speciesIcons` holds one, as Scatterbug's and Spewpa's patterns do.
 *
 * A Gigantamax Pokémon is drawn Gigantamax where `gigantamaxIcons` holds its species, and as any other where it does
 * not: a game master vended before that table, or a species whose render `pogo_assets` does not have yet.
 *
 * A female is drawn as one where `femaleIcons` holds a picture of her own for the form or costume, and otherwise in the
 * one both genders share, as most species are.
 */
export function sprites(
  {
    forms,
    costumeIcons,
    speciesIcons,
    gigantamaxIcons = {},
    femaleIcons = {},
  }: Pick<GameData, 'forms' | 'costumeIcons' | 'speciesIcons'> &
    Partial<Pick<GameData, 'gigantamaxIcons' | 'femaleIcons'>>,
  icons: Icons,
): (row: Row) => string | null {
  const byName = new Map<string, Artwork>();

  for (const form of forms) {
    const key = `${form.dex} ${form.form ?? ''}`;

    if (!byName.has(key)) {
      byName.set(key, form);
    }
  }

  // The costumes the game's enum numbers, which are the ones whose `evolves` is not null.
  const numbered: typeof byName = new Map();

  // One drawn on a form other than the ordinary, as Pumpkaboo's is on each of its sizes, is kept by the form as well.
  for (const costume of costumeIcons) {
    const key = `${costume.dex} ${costume.form === undefined ? '' : `${costume.form} `}${costume.name}`;

    if (!byName.has(key)) {
      byName.set(key, costume);
    }

    if (costume.evolves !== null && !numbered.has(key)) {
      numbered.set(key, costume);
    }
  }

  return (row) => {
    if (row.dex === null) {
      return null;
    }

    // A Gigantamax Pokémon looks the same whatever its form, so its render wins over the form's.
    const gigantamax = row.max === 'gigantamax' ? gigantamaxIcons[row.dex] : undefined;

    if (gigantamax !== undefined) {
      return ICON_BASE + (row.shiny && gigantamax.shiny !== null ? gigantamax.shiny : gigantamax.icon);
    }

    const costume = row.costume?.length === 1 ? row.costume[0] : undefined;
    const wearing = (pictures: typeof byName) =>
      pictures.get(`${row.dex} ${row.form} ${costume}`) ?? pictures.get(`${row.dex} ${costume}`);
    const dressed =
      costume === undefined
        ? undefined
        : ((row.costumeEvolves === null ? undefined : wearing(numbered)) ?? wearing(byName));

    // A costume newer than `pogo_assets` is a form with no picture until its next update.
    const art = dressed?.icon ? dressed : byName.get(`${row.dex} ${row.form ?? ''}`);

    if (art === undefined) {
      return spriteOf(row.dex, row.shiny, icons);
    }

    return pictureFrom(art, { dex: row.dex, shiny: row.shiny, gender: row.gender }, { speciesIcons, femaleIcons });
  };
}

/**
 * Whether the Gigantamax clouds go over the picture `sprites` gave a Pokémon. A Gigantamax render has clouds of its own
 * and its head where these would sit, so they go only over a Gigantamax Pokémon drawn as any other.
 */
export const cloudsOver = (row: Row, sprite: string | null): boolean =>
  row.max === 'gigantamax' && !sprite?.includes('.fGIGANTAMAX.');
