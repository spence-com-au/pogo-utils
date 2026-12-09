/**
 * The committed icons the battle readers' tests read screens against. Kept apart from `test-run.mts`, which starts an
 * engine of its own as it is imported, so that a reader's test can take these without one.
 */

import { decodePng } from '../../../core/png.mts';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { silhouetteOfIcon } from '../party.mts';
import { iconColour } from '../typing.mts';
import { DATA } from '../../../testing/game-master.mts';

export const fixture = (name: string) =>
  decodePng(readFileSync(fileURLToPath(new URL(`../fixtures/${name}.png`, import.meta.url))));

/** Every committed form icon's silhouette, by the species the game master names it for. */
export const ICONS = readdirSync(new URL('../fixtures/icons/', import.meta.url)).map((icon) => ({
  species: DATA.forms.find((form) => form.icon === icon)?.species ?? icon,
  silhouette: silhouetteOfIcon(fixture(`icons/${icon.replace(/[.]png$/, '')}`)),
}));

/** The game's icon for each type, by the game master's type names. */
export const TYPE_ICONS = Object.fromEntries(
  DATA.types.map((type) => [type, fixture(`types/POKEMON_TYPE_${type.toUpperCase()}`)]),
);

/** Each type's colour, as `run` reads the HUD's icons by. */
export const TYPE_COLOURS = Object.fromEntries(
  Object.entries(TYPE_ICONS).map(([type, icon]) => [type, iconColour(icon)]),
);
