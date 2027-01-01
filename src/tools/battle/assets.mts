/**
 * What a battle reads the screen against beyond the game master, PvPoke's meta and the silhouettes: the type icons,
 * fetched through the `Download` the caller hands over, as `meta.mts` fetches PvPoke's files and `silhouettes.mts` the
 * form icons.
 */

import { said } from '../../errors.ts';
import { typeIcon, typeIconFile } from '../../pokemon/pogo-assets.ts';
import type { Download } from '../../core/fetch-ok.mts';
import type { GameData } from '../../core/game-master.mts';
import { decodePng, type Image } from '../../core/png.mts';

/**
 * The game's own icon for each type, which the minigame's bubbles and the HUD's type icons are told by. A type whose
 * icon cannot be had is swiped at in rows, as before the bubbles were aimed at, and its icon in the HUD is read as no
 * type, which is said to `warn` once for them all: they come from one host and so mostly fail together, and the Battle
 * tab shows only the latest few lines.
 */
export async function typeIcons(
  data: GameData,
  download: Download,
  warn: (line: string) => void,
): Promise<Record<string, Image>> {
  const missing: { type: string; why: string }[] = [];

  const read = await Promise.all(
    data.types.map(async (type) => {
      try {
        return [[type, await download(typeIconFile(type), typeIcon(type), decodePng)] as const];
      } catch (error) {
        missing.push({ type, why: said(error) });

        return [];
      }
    }),
  );

  if (missing[0]) {
    const types = missing.length === data.types.length ? '' : ` for ${missing.map(({ type }) => type).join(', ')}`;

    warn(`  Could not load the type icons${types}, so bubbles are swiped at in rows: ${missing[0].why}`);
  }

  return Object.fromEntries(read.flat());
}
