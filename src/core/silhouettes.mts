/**
 * The battle silhouettes: each form icon's outline, cell by cell as a party card draws it, which the battle tool's
 * `party.mts` lays over the card. How big the card is and how it is divided into cells is here with the outlining,
 * since the two have to be cut alike.
 *
 * `pnpm battle` outlines the icons for itself. A page would have to fetch every one of them first, so
 * `scripts/vend-silhouettes.mts` outlines them once into `data/silhouettes.json`, which is what `encodeSilhouettes`
 * writes and `decodeSilhouettes` reads.
 */

import { said } from '../errors.ts';
import { FETCH_BATCH, ICON_BASE } from '../pokemon/pogo-assets.ts';
import type { Download } from './fetch-ok.mts';
import { fielded, type GameData } from './game-master.mts';
import { decodePng, type Image } from './png.mts';

/** A form's outline as a card draws it, cell by cell across the card: 1 where the Pokémon is. */
export type Silhouette = Uint8Array;

export interface Icon {
  species: string;
  silhouette: Silhouette;
}

/** Half a party card's side, in screen widths whichever way it runs, the cards being square. */
export const CARD_HALF = 0.088;

/** How wide the game draws an icon's whole canvas on a card, in screen widths, fitted to the committed cards. */
const ICON = 0.2;

/** How many cells a card is divided into each way: some 2.6 pixels apiece on a 720-wide screen. */
export const GRID = 48;

/** Where a cell's centre falls, either way, from the card's centre, in screen widths. */
export const offset = (cell: number) => -CARD_HALF + ((cell + 0.5) * 2 * CARD_HALF) / GRID;

export function silhouetteOfIcon(icon: Image): Silhouette {
  const silhouette = new Uint8Array(GRID * GRID);

  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const u = Math.floor((offset(i) / ICON + 0.5) * icon.width);
      const v = Math.floor((offset(j) / ICON + 0.5) * icon.height);
      const inside = u >= 0 && v >= 0 && u < icon.width && v < icon.height;

      silhouette[j * GRID + i] = inside && (icon.data[(v * icon.width + u) * 4 + 3] ?? 0) >= 128 ? 1 : 0;
    }
  }

  return silhouette;
}

/**
 * Every form icon the game master names, its Megas' among them, with the species it belongs to: the icons a party card
 * is read against, a Mega's card being drawn as the Mega. An icon several forms share is outlined once, for the species
 * of the last of them, which is the same species for every icon shared today.
 */
export function formIcons(data: GameData): Map<string, string> {
  return new Map(fielded(data).forms.flatMap((form) => (form.icon ? [[form.icon, form.species] as const] : [])));
}

/**
 * Every form's outline that could be had, by its icon, from one `download` per form icon. One that cannot be had is
 * left out for the caller to answer for, since the two answer differently: `pnpm battle` reads the party without it,
 * and `pnpm vend:silhouettes` asks again and then refuses.
 *
 * `FETCH_BATCH` at a time, and in the order the game master lists the forms rather than the order the downloads finish,
 * so a vend over the same upstream writes the same file.
 */
export async function silhouettesFor(data: GameData, download: Download): Promise<Map<string, Icon>> {
  const icons = [...formIcons(data)];
  const read: (readonly [string, Icon])[] = [];

  for (let at = 0; at < icons.length; at += FETCH_BATCH) {
    const batch = icons.slice(at, at + FETCH_BATCH).map(async ([icon, species]) => {
      try {
        const silhouette = await download(icon, ICON_BASE + icon, (bytes) => silhouetteOfIcon(decodePng(bytes)));

        return [[icon, { species, silhouette }] as const];
      } catch (error) {
        console.error(`  ${said(error)}; its forms are left out`);

        return [];
      }
    });

    read.push(...(await Promise.all(batch)).flat());
  }

  return new Map(read);
}

/**
 * The silhouettes as the site publishes them: by form icon, its species and its cells packed eight to a byte, the
 * first cell in the top bit, in base64. A cell is a bit, so a form is `GRID²/8` bytes, 288 at a grid of 48, where its
 * icon is some 30 KB of PNG. JSON rather than bytes of its own, so a page reads it with `response.json()`, the base64
 * costs a third that the server's gzip mostly takes back, and a re-vend's diff is one line per form that changed.
 */
export type Silhouettes = Record<string, [species: string, cells: string]>;

/** How many bytes a silhouette packs into, eight cells to each. */
const PACKED = Math.ceil((GRID * GRID) / 8);

export function encodeSilhouettes(icons: ReadonlyMap<string, Icon>): Silhouettes {
  return Object.fromEntries(
    [...icons].map(([icon, { species, silhouette }]) => {
      const packed = new Uint8Array(PACKED);

      silhouette.forEach((cell, at) => {
        packed[at >> 3] = (packed[at >> 3] ?? 0) | (cell << (7 - (at & 7)));
      });

      return [icon, [species, btoa(String.fromCharCode(...packed))]];
    }),
  );
}

/**
 * The silhouettes `encodeSilhouettes` packed, by form icon. Refused where one is not the size this grid packs into,
 * which is the asset vended for a grid since changed: read anyway, every card would be laid over the wrong cells.
 */
export function decodeSilhouettes(asset: Silhouettes): Map<string, Icon> {
  return new Map(
    Object.entries(asset).map(([icon, [species, cells]]) => {
      const packed = Uint8Array.from(atob(cells), (char) => char.charCodeAt(0));

      if (packed.length !== PACKED) {
        throw new Error(`${icon} packs into ${packed.length} bytes, not ${PACKED}: run \`pnpm vend:silhouettes\``);
      }

      const silhouette = new Uint8Array(GRID * GRID).map((_, at) => ((packed[at >> 3] ?? 0) >> (7 - (at & 7))) & 1);

      return [icon, { species, silhouette }];
    }),
  );
}
