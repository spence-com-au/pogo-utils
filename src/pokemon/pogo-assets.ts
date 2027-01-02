/**
 * Where PokeMiners' `pogo_assets` keeps the game's pictures and text, and the name it gives a species' icon. The pages,
 * the tools and the scripts all take an address from here, so none of them can disagree about where a file is.
 */

/**
 * The fork that PokeMiners' own copy is updated from, which that copy can trail by weeks: on 2 January 2027 it still
 * lacked Mega Clefable's picture, added here on 10 November 2026.
 */
const REPOSITORY = 'JabLuszko/pogo_assets';

/** What a file's path in `pogo_assets` follows, to fetch it. */
export const POGO_ASSETS = `https://raw.githubusercontent.com/${REPOSITORY}/master/`;

/**
 * Where GitHub lists the files `pogo_assets` holds under `dir`. The contents endpoint caps at 1,000 entries and would
 * truncate silently, where this one answers `truncated: false`.
 */
export const listingUrl = (dir: string) =>
  `https://api.github.com/repos/${REPOSITORY}/git/trees/master:${encodeURIComponent(dir)}`;

/**
 * Where `pogo_assets` keeps the form icons. The 256×256 renders rather than the smaller ones beside them, because
 * `Images/Pokemon/Addressable Assets` stopped being filled — last commit 2025-10-05 against 2026-09-25 — and the 270
 * files it is missing include every form of Mimikyu, Cramorant and Squawkabilly. Nothing distinguishes a stale listing
 * from a current one, both answering `truncated: false`, so those forms simply went unnarrowed. A signature is a hue
 * histogram normalised by its own pixel count, so the larger render scores the same.
 */
export const ICON_DIR = 'Images/Pokemon - 256x256/Addressable Assets';

export const ICON_BASE = `${POGO_ASSETS}${encodeURI(ICON_DIR)}/`;

/** Where `pogo_assets` keeps the backgrounds' pictures, which `download.mts` lists to spell each name as its file. */
export const BACKGROUND_DIR = 'Images/LocationCards';

/** Where `vend-game-master.mts` downloads each picture from, to keep the site's copy of it in `PICTURES`. */
export const BACKGROUND_BASE = `${POGO_ASSETS}${BACKGROUND_DIR}/`;

/** How many icons to fetch at once. Each is some 24 KB, so the time goes on round trips rather than bytes. */
export const FETCH_BATCH = 16;

/** The file `pogo_assets` holds a type's round icon in, which the battle tool caches under the same name. */
export const typeIconFile = (type: string) => `POKEMON_TYPE_${type.toUpperCase()}.png`;

/** Where a type's round icon is fetched from: by the Pokédex's type badges, and by the battle tool reading the HUD. */
export const typeIcon = (type: string) => `${POGO_ASSETS}Images/Types/${typeIconFile(type)}`;

/** The icon name the dex number alone derives, which is the right one for most of the dex. */
export const ordinaryIcon = (dex: number) => `pm${dex}.icon.png`;

/** The shiny beside a plain icon: the same name with `.s` ahead of the suffix, as the game's own assets are named. */
export const shinyIcon = (icon: string) => icon.replace(/[.]icon[.]png$/, '.s.icon.png');
