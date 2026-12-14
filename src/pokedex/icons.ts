/**
 * Where a species' picture comes from, and the name of the icon each species asks for. Everything that resolves,
 * downloads or fetches an icon reads the directory from here, so none of them can disagree about where icons live.
 */

/**
 * Where `pogo_assets` keeps the form icons. The 256×256 renders rather than the smaller ones beside them, because
 * `Images/Pokemon/Addressable Assets` stopped being filled — last commit 2025-10-05 against 2026-09-25 — and the 270
 * files it is missing include every form of Mimikyu, Cramorant and Squawkabilly. Nothing distinguishes a stale listing
 * from a current one, both answering `truncated: false`, so those forms simply went unnarrowed. A signature is a hue
 * histogram normalised by its own pixel count, so the larger render scores the same.
 */
export const ICON_DIR = 'Images/Pokemon - 256x256/Addressable Assets';

/** `pogo_assets` itself, which the form icons and the type icons the battle tool reads are both under. */
const POGO_ASSETS = 'https://raw.githubusercontent.com/PokeMiners/pogo_assets/master/';

export const ICON_BASE = `${POGO_ASSETS}${encodeURI(ICON_DIR)}/`;

/** Where `pogo_assets` keeps the backgrounds' pictures, which `download.mts` lists to spell each name as its file. */
export const BACKGROUND_DIR = 'Images/LocationCards';

/**
 * Where this site keeps its stills of the backgrounds whose effect `pogo_assets` cannot give, relative to the page.
 * `PUBLISHED` in `artifact.mts` copies the directory into the site as it stands.
 */
export const STILL_DIR = 'backgrounds/';

/**
 * A still of a background as the game draws it, its effect over its picture, by the effect's name in the game master's
 * `vfxAddress`. The effect is a Unity animation in the game's own files, which `pogo_assets` does not hold, and the
 * picture under it is sometimes all but black: `bgfx_Mega` plays over `sb_GoTour2026_mega`, whose brightest pixel is
 * 44 of 255. So each still is Serebii's (`serebii.net/pokemongo/locationcard/<name>.jpg`, listed on
 * `serebii.net/pokemongo/backgrounds.shtml`), copied into `STILL_DIR` on 2026-12-14 as WebP under the name of its
 * Serebii file.
 *
 * Most are 512×512 as Serebii has them. Seven are screenshots of a phone, and show the game's close button: those
 * larger were cut square, keeping the top, and scaled to 512×512, and `mewtwo`, `megamewtwo` and
 * `10thanniversarycelebration` first lost their top 150 rows, which held the phone's status bar. `gofest2025zacian` is
 * 300×300, the only size Serebii serves it in. Serebii names the Mewtwo cards' stills Mewtwo and Mega Mewtwo, taken
 * here as `_001` and `_002` in that order.
 *
 * Only Serebii's stills that show more than the picture are here: a third of its special backgrounds are the picture
 * alone, which `pogo_assets` already gives. `bgfx_Champions_2026` and `bgfx_Duolingo` are here although nothing was
 * measured against them, their pictures being missing from `pogo_assets`.
 */
export const STILLS: Readonly<Record<string, string>> = {
  bgfx_Mega: 'gotour2026mega',
  bgfx_Diamond: 'gotour2026diamond',
  bgfx_Gold: 'gotour2026gold',
  bgfx_Pearl: 'gotour2026pearl',
  bgfx_Ruby: 'gotour2026ruby',
  bgfx_Sapphire: 'gotour2026sapphire',
  bgfx_Silver: 'gotour2026silver',
  bgfx_X: 'gotour2026x',
  bgfx_Y: 'gotour2026y',
  bgfx_White: 'gotourunovawhite',
  bgfx_Fusion: 'gotourunovablackwhite',
  bgfx_N: 'gotourenigma',
  bgfx_goFest_2025_rock_001: 'ancientsrecoveredregirock',
  bgfx_goFest_2025_rock_002: 'ancientsrecoveredregice',
  bgfx_goFest_2025_rock_003: 'ancientsrecoveredregisteel',
  bgfx_goFest_2025_rock_004: 'ancientsrecoveredregieleki',
  bgfx_goFest_2025_rock_005: 'ancientsrecoveredregidrago',
  bgfx_goFest_2025_rock_006: 'ancientsrecoveredregigigas',
  bgfx_goFest_2025_sword: 'gofest2025zacian',
  bgfx_goFest_2025_shield: 'gofest2025zamazenta',
  bgfx_9thAnni: '9thanniversary',
  bgfx_10thAnni: '10thanniversary',
  bgfx_10thAnniGlobe: '10thanniversarycelebration',
  bgfx_goFest_2026_global: 'roadoflegends',
  bgfx_goFest_2026_mewtwo_001: 'mewtwo',
  bgfx_goFest_2026_mewtwo_002: 'megamewtwo',
  bgfx_gowa_2026: 'gowildarea2026',
  bgfx_CommunityDay_2026: 'communityday2026',
  bgfx_WorldSpecial: 'pokemonworldchampionships2026',
  bgfx_diaDeMuertos_2026: 'diademuertos2026',
  bgfx_arraia_2026: 'pokemongoarraia2026',
  bgfx_PatternsWild: 'patternofthewild',
  bgfx_MidAutumn: 'moonlight',
  bgfx_Diwali_2026: 'festivaloflights',
  bgfx_Champions_2026: 'pokemonchampions',
  bgfx_Duolingo: 'duolingo',
};

/**
 * The pictures too dark to draw without their effect, which a card with no still for its effect leaves out rather than
 * draw black. Each is a picture `pogo_assets` held on 2026-12-13 whose mean brightness was under 20 of 255; the next
 * darkest, `sb_GoTour2026_y`, measured 35 and shows its shapes. Serebii has no still of Kyurem Black or the crowned
 * Sword and Shield, which play over `sb_GoTour2025_black`, or of Mega 2's `bgfx_MegaPlus` over `sb_GoTour2026_mega`.
 */
const DARK = new Set([
  'sb_black',
  'sb_GoTour2026_mega',
  'sb_GoFest2026_mewtwo',
  'sb_GoTour2025_black',
  'sb_PatternWild',
]);

/**
 * What to draw behind a Pokémon for its background's picture and effect: this site's still where it has one for the
 * effect, relative to the page, and otherwise the picture as `pogo_assets` keeps it — 512×512, the art filling all but
 * the bottom sixth, which is clear — unless it is one of the `DARK` few. Null where there is nothing to draw.
 */
export function backgroundArt(image: string | null, effect: string | null): string | null {
  const still = effect === null ? undefined : STILLS[effect];

  if (still !== undefined) {
    return `${STILL_DIR}${still}.webp`;
  }

  return image === null || DARK.has(image) ? null : `${POGO_ASSETS}${BACKGROUND_DIR}/${encodeURIComponent(image)}.png`;
}

/** How many icons to fetch at once. Each is some 24 KB, so the time goes on round trips rather than bytes. */
export const FETCH_BATCH = 16;

/** The file `pogo_assets` holds a type's round icon in, which the battle tool caches under the same name. */
export const typeIconFile = (type: string) => `POKEMON_TYPE_${type.toUpperCase()}.png`;

/** Where a type's round icon is fetched from: by the Pokédex's type badges, and by the battle tool reading the HUD. */
export const typeIcon = (type: string) => `${POGO_ASSETS}Images/Types/${typeIconFile(type)}`;

/** PokeAPI's pixel sprites, which cover the national dex by number with a shiny beside each. */
const PIXEL_BASE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/';

/**
 * The species whose icon the dex number cannot derive, keyed by dex number as a string because JSON has no other kind
 * of key. A name is the icon to ask for instead of the derived one; `null` is a species the game has no artwork for.
 */
export type Icons = Readonly<Record<string, string | null>>;

/** The icon name the dex number alone derives, which is the right one for most of the dex. */
export const ordinaryIcon = (dex: number) => `pm${dex}.icon.png`;

/** The shiny beside a plain icon: the same name with `.s` ahead of the suffix, as the game's own assets are named. */
export const shinyIcon = (icon: string) => icon.replace(/[.]icon[.]png$/, '.s.icon.png');

/**
 * The picture to show for a species: the game's own render where there is one, and PokeAPI's pixel sprite where there
 * is not. `icons` is empty until the vended file arrives, which leaves the derived name — right for most of the dex,
 * and a species it is wrong for goes without a picture until the file lands.
 */
export function spriteOf(dex: number, shiny: boolean, icons: Icons): string {
  const icon = dex in icons ? icons[dex] : ordinaryIcon(dex);

  if (icon === null || icon === undefined) {
    return `${PIXEL_BASE}${shiny ? 'shiny/' : ''}${dex}.png`;
  }

  return ICON_BASE + (shiny ? shinyIcon(icon) : icon);
}
