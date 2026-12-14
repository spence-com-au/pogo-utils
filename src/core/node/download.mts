/**
 * The game master, the string table and the icon listing, downloaded and cached on disk, which is the half of
 * `../game-master.mts` only the CLIs have: a browser has no disk to keep a week's copy on, and the pages read the
 * vended `data/game-master.json` the build publishes rather than the 23 MB it is made from.
 *
 * Every download is cached for a week, the game master being 19 MB and a scan of a few thousand Pokémon not the moment
 * to discover the network is down.
 */

import { said } from '../../errors.ts';
import { BACKGROUND_DIR, ICON_BASE, ICON_DIR, ordinaryIcon, shinyIcon } from '../../pokedex/icons.ts';
import { nameOf, titleise } from '../../pokemon/names.ts';
import { fetchOk } from '../fetch-ok.mts';
import {
  MAX_LEVEL,
  type Background,
  type CombatMove,
  type Costume,
  type CostumeIcon,
  type Evolution,
  type Form,
  type GameData,
  type Move,
  type PokemonClass,
} from '../game-master.mts';
import { decodePng, type Image } from '../png.mts';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

/**
 * The game master as alexelgt's bot dumps it from the game, about once a day: the array of `{ templateId, data }` the
 * templates below are read from, current within a day or so of each season's rebalance of moves. How current matters
 * to `pnpm battle`, which judges every shield and throw by the power, energy and move pools in it.
 */
const GAME_MASTER = 'https://raw.githubusercontent.com/alexelgt/game_masters/master/GAME_MASTER.json';

/** The English string table, from PokeMiners' `pogo_assets`, there being none beside alexelgt's game master. */
const STRINGS =
  'https://raw.githubusercontent.com/PokeMiners/pogo_assets/master/Texts/Latest%20APK/JSON/i18n_english.json';

/**
 * The game's protocol as the community decodes it, from the `@na-ji/pogo-protos` dev dependency. Its `LocationCard`
 * and `Costume` enums are the only place that names the numbers the export gives a background and a costume by. A
 * package rather than a download, so the lockfile pins it, Dependabot proposes each new one for CI to test, and a scan
 * or a test reads it off the disk. Its typings, read as text, rather than its module, which is six times the size and
 * would have to be run to be read, and cannot run here: `pnpm-workspace.yaml` drops the `protobufjs` it loads, whose
 * 6.x carries advisories no patched release of that line fixes.
 */
const PROTOS = '@na-ji/pogo-protos/compiled.d.ts';

/**
 * What `pogo_assets` holds under `ICON_DIR`, the only thing that says whether a form has artwork at all. The contents
 * endpoint caps at 1,000 entries and would truncate silently, where this one answers `truncated: false`.
 */
const ICON_INDEX =
  'https://api.github.com/repos/PokeMiners/pogo_assets/git/trees/master:' + encodeURIComponent(ICON_DIR);

/**
 * Where that listing is cached, derived from `ICON_DIR` rather than written down beside it. `cached` keys on the file
 * name and a week's grace alone, so a fixed name across a change of directory answers the new URL with the old
 * directory's listing until the week is out.
 *
 * Exported for `seedCache` in `test-cache.mts`, which seeds a cache to keep the tests off the network: a name
 * transcribed there would seed a file the reader no longer asks for, and the test would pass on a download it meant to
 * have prevented.
 */
export const ICON_CACHE = `icons-${ICON_DIR.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}.json`;

/**
 * What `pogo_assets` holds under `BACKGROUND_DIR`, which spells each picture's name as its file is. The game master
 * writes `lc_citysafari2025_amsterdam` for the file `lc_CitySafari2025_amsterdam.png`, nine pictures differing so on
 * 2026-12-13, and a raw file's URL is case-sensitive.
 */
const BACKGROUND_INDEX =
  'https://api.github.com/repos/PokeMiners/pogo_assets/git/trees/master:' + encodeURIComponent(BACKGROUND_DIR);

/**
 * Where that listing is cached, derived from `BACKGROUND_DIR` as `ICON_CACHE` is, and exported for the same tests.
 */
export const BACKGROUND_CACHE = `pictures-${BACKGROUND_DIR.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}.json`;

/**
 * Each file the listing of `BACKGROUND_DIR` cached under `dir` names, against the blob git holds it as, for
 * `vend-game-master.mts` to keep the site's copies of the pictures in step with. Null where the listing was never
 * cached, and so never read, which the vend refuses: `cachedAs` keeps it only once it has read the whole of it.
 */
export function backgroundBlobs(dir: string): ReadonlyMap<string, string> | null {
  const path = join(dir, BACKGROUND_CACHE);

  if (!existsSync(path)) {
    return null;
  }

  const listing = JSON.parse(readFileSync(path, 'utf8')) as { tree?: { path: string; type: string; sha: string }[] };

  return new Map((listing.tree ?? []).filter((entry) => entry.type === 'blob').map((entry) => [entry.path, entry.sha]));
}

/**
 * Where the game master is cached, named for whose dump it is and derived from `GAME_MASTER` for the reason
 * `ICON_CACHE` is: a fixed name across a change of source answers the new one with the old one's copy until the week
 * is out. Exported for `seedCache`, which seeds it.
 */
export const GAME_MASTER_CACHE = `game-master-${new URL(GAME_MASTER).pathname.split('/')[1]?.toLowerCase()}.json`;

/** Where the string table is cached, exported for `seedCache` as `ICON_CACHE` is. */
export const STRINGS_CACHE = 'english.json';

const WEEK = 7 * 24 * 60 * 60 * 1000;

/**
 * Where the downloads are kept between runs, under the working directory and resolved against it once, as the module
 * loads. Absolute because a relative one spins a core forever once the working directory is deleted: `cached`'s
 * recursive `mkdirSync` retries a relative path's `ENOENT` without end on Node 24, which Node fixed in 26.11.0 and has
 * not backported ([nodejs/node#66268](https://github.com/nodejs/node/issues/66268)). Resolved here, a directory already
 * gone throws `ENOENT` from `process.cwd()` before anything starts, and one deleted later is made again.
 */
export const CACHE = resolve('.cache/inventory');

/** A move as trainer battles have it, which a `COMBAT_` template holds. */
interface CombatTemplate {
  type: string;
  power?: number;
  energyDelta?: number;
  durationTurns?: number;
  vfxName?: string;
  buffs?: {
    buffActivationChance?: number;
    attackerAttackStatStageChange?: number;
    attackerDefenseStatStageChange?: number;
    targetAttackStatStageChange?: number;
    targetDefenseStatStageChange?: number;
  };
}

interface Template {
  templateId: string;
  data: {
    pokemonSettings?: {
      pokemonId: string;
      type: string;
      type2?: string;
      stats: { baseAttack?: number; baseDefense?: number; baseStamina?: number };
      quickMoves?: string[];
      cinematicMoves?: string[];
      eliteQuickMove?: string[];
      eliteCinematicMove?: string[];
      nonTmCinematicMoves?: string[];
      shadow?: { shadowChargeMove?: string; purifiedChargeMove?: string };

      /** The family the species sits in, which every form shares with every other form in the same evolution line. */
      familyId?: string;

      /** How far the form walks as a buddy for each candy, in kilometres: 1, 3, 5 or 20. */
      kmBuddyDistance?: number;

      /** `POKEMON_CLASS_LEGENDARY`, `POKEMON_CLASS_MYTHIC` or `POKEMON_CLASS_ULTRA_BEAST`, and absent on the rest. */
      pokemonClass?: string;

      /**
       * Each evolution: the id of the target species, and what gates it where the game asks for more than candy. A mega
       * evolution is a branch too, where the `temporaryEvolution` names the kind and no `evolution` the target.
       */
      evolutionBranch?: {
        evolution?: string;
        evolutionItemRequirement?: string;
        noCandyCostViaTrade?: boolean;
        kmBuddyDistanceRequirement?: number;
        mustBeBuddy?: boolean;
        questDisplay?: { questRequirementTemplateId?: string }[];
        temporaryEvolution?: string;

        /** The candy the evolution costs, absent where it costs none, as Zygarde's costs Zygarde Cells alone. */
        candyCost?: number;

        /** `MALE` or `FEMALE` on a branch only that gender takes, as Snorunt's to Froslass is `FEMALE`. */
        genderRequirement?: 'MALE' | 'FEMALE';
      }[];

      /** The `_NOEVOLVE` costumes the form evolves in all the same, by the enum's name: `APRIL_2020_NOEVOLVE`. */
      allowNoevolveEvolution?: string[];

      /**
       * The form's name, or its number where it is too new for the names the dump was made with: `3362` for Zubat's
       * Halloween 2026 costume, the week it arrived.
       */
      form?: string | number;

      /**
       * The forms this one changes into, and the charged moves each change hands over: Kyurem's Freeze Shock. A change
       * that fuses with another species, or splits from one, names it in `componentPokemonSettings`: Zekrom on
       * Kyurem's change into its Black form, as `FUSE`, and on the Black form's change back, as `UNFUSE`.
       */
      formChange?: {
        availableForm: string[];
        moveReassignment?: { cinematicMoves?: { replacementMoves?: string[] }[] };
        componentPokemonSettings?: { pokedexId?: string; formChangeType?: string };
      }[];

      /** The change of form mid-battle, by the forms it turns into: Minior's `MINIOR_METEOR`, Cramorant's two. */
      ibfc?: { alternateForm?: string; AlternateForms?: string[] };

      /**
       * Each Mega Evolution or Primal Reversion, `TEMP_EVOLUTION_MEGA_Y` and the like, with its own stats and types,
       * and its mega move by the id of the `COMBAT_VM_MOVE_` template that holds it.
       */
      tempEvoOverrides?: {
        tempEvoId?: string;
        stats?: { baseAttack?: number; baseDefense?: number; baseStamina?: number };
        typeOverride1?: string;
        typeOverride2?: string;
        specialMove?: string;
      }[];
    };
    formSettings?: {
      pokemon: string;
      forms?: { form: string | number; isCostume?: boolean }[];
    };

    /** The move's type, and the animation it plays, which a mega move shares with the move it is a stronger copy of. */
    moveSettings?: { pokemonType?: string; vfxName?: string };

    /** A move's Adventure Effect, which only the moves that have one carry a template of. */
    nonCombatMoveSettings?: object;

    combatMove?: CombatTemplate;
    pokemonExtendedSettings?: {
      sizeSettings: {
        xxsLowerBound: number;
        xsLowerBound: number;
        mLowerBound: number;
        mUpperBound: number;
        xlUpperBound: number;
        xxlUpperBound: number;
      };
    };
    typeEffective?: { attackType: string; attackScalar: number[] };
    playerLevel?: { cpMultiplier: number[] };

    /** How a form's wild spawns split between the genders, or `genderlessPercent` alone where it has none. */
    genderSettings?: { gender: { malePercent?: number; femalePercent?: number; genderlessPercent?: number } };

    /**
     * A background still in use, by its name in the `LocationCard` enum, its kind where the template states it, and
     * `CROP_BLEED` for one a trainer's profile can show.
     */
    locationCardSettings?: {
      locationCard: string;
      cardType?: string;
      cardTreatment?: string;
      imageUrl?: string;
      vfxAddress?: string;
    };
  };
}

/**
 * The order of `typeEffective.attackScalar`, which is the game's `PokemonType` enum from `NORMAL` = 1. The templates
 * themselves come alphabetically and name only the attacking type, so nothing in the game master states it.
 */
const SCALAR_ORDER = [
  'NORMAL',
  'FIGHTING',
  'FLYING',
  'POISON',
  'GROUND',
  'ROCK',
  'BUG',
  'GHOST',
  'STEEL',
  'FIRE',
  'WATER',
  'GRASS',
  'ELECTRIC',
  'PSYCHIC',
  'ICE',
  'DRAGON',
  'DARK',
  'FAIRY',
];

/**
 * The game master's `pokemonClass` values by what `Form.pokemonClass` calls them. A value not here is vended as no
 * class, and `pokedex.test.ts` then fails on whatever species it was given to.
 */
const CLASSES: Record<string, PokemonClass> = {
  POKEMON_CLASS_LEGENDARY: 'legendary',
  POKEMON_CLASS_MYTHIC: 'mythical',
  POKEMON_CLASS_ULTRA_BEAST: 'ultraBeast',
};

/** What a form has to be called to be the species' ordinary one, which decides its display name and its icon alike. */
const ORDINARY = /(^|_)NORMAL$/;

/**
 * A form named for the year of the event that handed it out, as `CHARMANDER_GOGGLES_2026` and
 * `PIKACHU_GOFEST_2024_MTIARA` are, which the game counts as a costume whether or not the game master says `isCostume`.
 *
 * Checked in the game on 2026-12-11 (#1606): `costume` found 2,254 where `isCostume` alone gave 2,116, the 138 between
 * them every Goggles 2026 Charmander and Charizard, Swim 2025 Psyduck and Copy 2019 Pikachu held, four forms the game
 * master lists without the flag. No field of theirs sets them apart from a regional form, but the name does: of the
 * game master's 1,482 forms that day, 106 were named for a year, 98 of them with `isCostume` and eight without — the
 * four, and the Goggles 2026 Charmeleon and Copy 2019 Venusaur, Charizard and Blastoise, which the account holds none
 * of. The 18 costumes named for no year, as `MEWTWO_A` and `PIKACHU_DOCTOR`, all carry the flag.
 */
const EVENT_YEAR = /_20\d\d(_|$)/;

/**
 * The charged moves a form gains with the change into it where no `formChange` says so, by the form's name. The game
 * master gives Origin Forme Dialga and Palkia the Altered Forme's pools and no change into either, but they hold Roar
 * of Time and Spacial Rend: a Pixel 8 Pro showed Palkia's, and PvPoke's `dialga_origin` and `palkia_origin` list both.
 */
const GRANTED: Record<string, string[]> = {
  DIALGA_ORIGIN: ['ROAR_OF_TIME'],
  PALKIA_ORIGIN: ['SPACIAL_REND'],
};

/**
 * How the game names each kind of temporary evolution, by its `tempEvoId`. The number is the one its name has in the
 * string table, `pokemon_name_0150_0003` being Mega Mewtwo Y: the game's own enum, which the game master never states,
 * any more than it states `SCALAR_ORDER`, and the `tempEvolution` a Mega is vended with. The name is for a Mega the
 * table does not name yet, as 13 of the 63 went unnamed on 2026-11-10, and is how it names every one of the 50 it does.
 */
const TEMPORARY: Record<string, { number: string; name: (species: string) => string }> = {
  TEMP_EVOLUTION_MEGA: { number: '0001', name: (species) => `Mega ${species}` },
  TEMP_EVOLUTION_MEGA_X: { number: '0002', name: (species) => `Mega ${species} X` },
  TEMP_EVOLUTION_MEGA_Y: { number: '0003', name: (species) => `Mega ${species} Y` },
  TEMP_EVOLUTION_PRIMAL: { number: '0004', name: (species) => `Primal ${species}` },
};

/**
 * Which file holds a form's artwork, or null where the directory holds none.
 *
 * The name is the form's own rather than a number: `assetBundleValue` is not how these assets are named and is not even
 * unique, Zygarde's 50% and Complete 50% both carrying `1`. Two candidates for a named form, the species prefix being
 * kept for some and dropped for others with nothing in the game master saying which. Measured over 1,352 non-costume
 * forms, 262 resolve trimmed and 34 full, and **none resolve both ways**, so asking the index settles it.
 *
 * The bare `pm{dex}.icon.png` is a third candidate and **only** for the ordinary form, 14 families' worth: no
 * `fNORMAL` exists for Frillish, so its male would be the one member of its pair with no icon. Only the ordinary one,
 * because offered to `RAIKOU_S` it would hand two forms one signature — the indecision `assetBundleValue` caused. And
 * a fallback rather than a replacement, `GENESECT_NORMAL` having an `fNORMAL` and no bare name at all.
 */
function iconName(index: ReadonlySet<string>, dex: number, suffix: string, form: string | undefined): string | null {
  const named = form === undefined ? [] : [`pm${dex}.f${suffix}.icon.png`, `pm${dex}.f${form}.icon.png`];
  const ordinary = form === undefined || ORDINARY.test(suffix);
  const names = ordinary ? [...named, `pm${dex}.icon.png`] : named;

  return names.find((name) => index.has(name)) ?? null;
}

/**
 * The files one directory of `pogo_assets` holds, cached as `file`, or none where it cannot be read, `without` saying
 * what that costs. An improvement rather than a prerequisite for both of its callers, so failing to read one costs a
 * scan nothing more than that.
 */
async function listingOf(
  dir: string,
  file: string,
  url: string,
  refresh: boolean,
  without: string,
): Promise<ReadonlySet<string>> {
  try {
    // Refused rather than read: a truncated listing is the stale directory's failure by another route — every name it
    // carries resolves, and the ones it dropped go unread with nothing to say so. Thrown from the decode so `cachedAs`
    // drops the copy, which kept would answer for the week. Headroom under the tree endpoint's 7 MB limit is not a
    // guard.
    const listing = await cachedAs(dir, file, url, refresh, (bytes) => {
      const parsed = JSON.parse(String(bytes)) as { tree?: { path: string }[]; truncated?: boolean };

      if (parsed.truncated) {
        throw new Error('the listing is truncated, so it names only some of the files');
      }

      return parsed;
    });

    return new Set((listing.tree ?? []).map((entry) => entry.path));
  } catch (error) {
    console.error(`  ${said(error)}; ${without}`);

    return new Set();
  }
}

/**
 * The artwork's listing, which makes a form's artwork addressable without probing for it: fetching the files that exist
 * beats probing every candidate name, and it is what lets a family short of one icon be reported once ahead of the
 * download rather than discovered as a 404 per form on every scan.
 */
const iconIndex = (dir: string, refresh: boolean) =>
  listingOf(dir, ICON_CACHE, ICON_INDEX, refresh, 'no form is narrowed by its artwork');

/**
 * Each name in one enum of the protocol's typings against its number, leaving out the 0 every enum opens with for
 * unset, which the export writes for none at all.
 *
 * Throws on typings it cannot read a value out of, rather than giving an empty table, which the vend would publish and
 * the Search page would read as everything the enum numbers unknown.
 */
function enumOf(typings: string, name: string): Map<string, number> {
  const body = new RegExp(`\\benum ${name} \\{([^}]*)\\}`).exec(typings)?.[1];

  if (body === undefined) {
    throw new Error(`they hold no \`${name}\` enum`);
  }

  const values = new Map<string, number>();

  for (const [, key = '', number] of body.matchAll(/(\w+) = (\d+)/g)) {
    if (number !== '0') {
      values.set(key, Number(number));
    }
  }

  if (values.size === 0) {
    throw new Error(`their \`${name}\` enum names nothing as \`NAME = 1\``);
  }

  return values;
}

/**
 * Backgrounds the protocol package does not number yet, each by the number the export gives it, matched by hand. 340 is
 * the one card number the user's export gives that the package's `LocationCard` enum (2.270.0) lacks, on 7 Cubone
 * caught from 28 to 31 October 2026, in Día de Muertos 2026, whose Cubone came with a special background. That card is
 * the one the game master lists that the enum does not name.
 *
 * Checked in the game on 2026-12-10: `104&specialbackground` found those 7 Cubone, and `104&profilebackground` none.
 *
 * Read only where the package names neither the card nor its number, so the package's own numbering wins once it has
 * one, and `download.test.mts` fails once it does: either the entry can go, or the match was wrong.
 */
export const UNNUMBERED_CARDS: Readonly<Record<string, number>> = {
  LC_SPECIALBACKGROUND_DIA_DE_LOS_MUERTOS_2026: 340,
};

/** Every card's name against its number: the `LocationCard` enum, and `UNNUMBERED_CARDS` in the gaps it leaves. */
function locationCardsOf(typings: string): Map<string, number> {
  const cards = enumOf(typings, 'LocationCard');
  const numbers = new Set(cards.values());

  for (const [name, number] of Object.entries(UNNUMBERED_CARDS)) {
    if (!cards.has(name) && !numbers.has(number)) {
      cards.set(name, number);
    }
  }

  return cards;
}

/**
 * Every background's kind by its number in the `LocationCard` enum of the protocol's typings. The game master states
 * the kind of 80 of the 281 cards it lists, and lists none of the other 154 the enum names (on 2026-12-09). So a card
 * it does not state goes by its name, as every special background it states is named `LC_SPECIAL…` and no location
 * card is.
 *
 * Exported for `download.test.mts`, which hands it the ways a new version of the package could break it.
 */
export function backgroundsOf(typings: string, templates: readonly Template[] = []): Record<number, Background> {
  const stated = new Map<string, string | undefined>();

  for (const { data } of templates) {
    if (data.locationCardSettings) {
      stated.set(data.locationCardSettings.locationCard, data.locationCardSettings.cardType);
    }
  }

  const cards: Record<number, Background> = {};

  for (const [name, number] of locationCardsOf(typings)) {
    const type = stated.get(name);

    cards[number] =
      type === 'SPECIAL_BACKGROUND' || (type !== 'LOCATION_CARD' && name.startsWith('LC_SPECIAL'))
        ? 'special'
        : 'location';
  }

  return cards;
}

/** One of the game master's `locationCardSettings`, by the `LocationCard` number of each card it is set on. */
function settingOf(
  typings: string,
  templates: readonly Template[],
  field: 'imageUrl' | 'vfxAddress',
): Record<number, string> {
  const set = new Map(
    templates.flatMap(({ data }) => {
      const { locationCard, [field]: value } = data.locationCardSettings ?? {};

      return locationCard === undefined || value === undefined || value === '' ? [] : [[locationCard, value]];
    }),
  );

  const cards: Record<number, string> = {};

  for (const [card, number] of locationCardsOf(typings)) {
    const value = set.get(card);

    if (value !== undefined) {
      cards[number] = value;
    }
  }

  return cards;
}

/**
 * Every background's picture by its number in the `LocationCard` enum: the name the game master's `imageUrl` gives it,
 * spelt as `files`, the listing of `BACKGROUND_DIR`, spells its file, which `backgroundArt` finds it by. Only the cards
 * the game master lists have one, 281 of the 435 the enum names on 2026-12-13. `pogo_assets` held 263 distinct
 * pictures for them, 249 spelt as the game master spells them, 9 in other capitals and 5 not at all. One the listing
 * lacks is vended as the game master spells it: it draws nothing rather than a broken image, and fills in once
 * `pogo_assets` has it under that name.
 *
 * Exported for `download.test.mts`.
 */
export function backgroundImagesOf(
  typings: string,
  templates: readonly Template[],
  files: ReadonlySet<string> = new Set(),
): Record<number, string> {
  const spelt = new Map([...files].map((file) => [file.toLowerCase(), file.replace(/[.]png$/u, '')]));

  return Object.fromEntries(
    Object.entries(settingOf(typings, templates, 'imageUrl')).map(([number, image]) => [
      number,
      spelt.get(`${image.toLowerCase()}.png`) ?? image,
    ]),
  );
}

/**
 * Every background's effect by its number in the `LocationCard` enum: the animation the game master's `vfxAddress`
 * names, which the game plays over the picture and `STILLS` in `pokedex/icons.ts` has stills of. 56 of the 281 cards
 * had one on 2026-12-13, all of them special backgrounds.
 *
 * Exported for `download.test.mts`.
 */
export const backgroundEffectsOf = (typings: string, templates: readonly Template[]): Record<number, string> =>
  settingOf(typings, templates, 'vfxAddress');

/**
 * The words of a card's name that do not read right lower-cased, as they come between the underscores: run-together
 * place and event names, and the few short words that are words rather than initials. The game's own text has no name
 * for any background, so a card's name is all there is to go by.
 */
const CARD_WORDS: Readonly<Record<string, string>> = {
  '9THANNIVERSARY': '9th Anniversary',
  '10ANI2026': '10th Anniversary 2026',
  'AIRADVENTURES': 'Air Adventures',
  'BUENOSAIRES': 'Buenos Aires',
  'CAR': 'Car',
  'CITYSAFARI': 'City Safari',
  'COMICCON': 'Comic Con',
  'COMMUNITYDAY': 'Community Day',
  'DAY': 'Day',
  'DE': 'de',
  'DECEMBERCDRECAP': 'December Community Day Recap',
  'DIA': 'Día',
  'DIADELOSMUERTOS': 'Día de los Muertos',
  'EMEA': 'EMEA',
  'GOFEST': 'GO Fest',
  'GOTOUR': 'GO Tour',
  'GOWA': 'GO Wild Area',
  'HONGKONG': 'Hong Kong',
  'JERSEYCITY': 'Jersey City',
  'LASVEGAS': 'Las Vegas',
  'LATAM': 'LATAM',
  'LATW': 'LATW',
  'LEGO': 'LEGO',
  'LOS': 'los',
  'LOSANGELES': 'Los Angeles',
  'MEXICOCITY': 'Mexico City',
  'MIDAUTUMN': 'Mid-Autumn',
  'MIE': 'Mie',
  'NEWTAIPEICITY': 'New Taipei City',
  'NUI': 'Nui',
  'POKELID': 'Poké Lid',
  'RDJ': 'Rio de Janeiro',
  'RED': 'Red',
  'RIODEJANEIRO': 'Rio de Janeiro',
  'RIODEJANIERO': 'Rio de Janeiro',
  'ROADTRIP': 'Road Trip',
  'SANFRANCISCO': 'San Francisco',
  'SAOPAULO': 'São Paulo',
  'SDPADRES': 'San Diego Padres',
  'SEP': 'Sep',
  'SUN': 'Sun',
  'TAIPEICITY': 'Taipei City',
  'TBRAYS': 'Tampa Bay Rays',
};

/** One word of a card's name: `CARD_WORDS`'s spelling, initials kept, a count without its zeros and the rest titled. */
function cardWord(word: string): string {
  const spelled = CARD_WORDS[word];

  if (spelled !== undefined) {
    return spelled;
  }

  if (/^\d+$/.test(word)) {
    return String(Number(word));
  }

  // A word run into its number, `SEASON17`, `S18` and `KR2025`, is two words, and an `S` alone is a season.
  const [, letters, digits] = /^([A-Z]+)(\d+)$/.exec(word) ?? [];

  if (letters !== undefined && digits !== undefined) {
    return `${letters === 'S' ? 'Season' : cardWord(letters)} ${Number(digits)}`;
  }

  return word.length <= 3 ? word : titleise(word);
}

/**
 * Every background's name by its number in the `LocationCard` enum, read off the enum's own name since nothing else
 * names one: `LC_2024_MLB_008` is `2024 MLB 8`, and `LC_SPECIALBACKGROUND_2025_SEASON19` is `2025 Season 19`. A card
 * numbered `1` that no other card shares the rest of its name with drops the number, which says nothing there:
 * `LC_2023_NYC_GOFEST_001` is `2023 NYC GO Fest`.
 *
 * Every name is one card's alone, so Search can tell the backgrounds apart by name: a name read off two cards is given
 * the later card's number, as `LC_SPECIALBACKGROUND_2025_S18` and `…_SEASON18` both read `2025 Season 18`, and the
 * second is `2025 Season 18 (#110)`.
 *
 * Exported for `download.test.mts`.
 */
export function backgroundNamesOf(typings: string): Record<number, string> {
  const named = [...locationCardsOf(typings)].map(([card, number]) => {
    const bare = card.replace(/^LC_(SPECIAL_?BACKGROUND_)?/, '');

    // A `LATW` card ends in a species, spelled as the species is: `2026_LATW_HO_OH` is `2026 LATW Ho-Oh`.
    const [, before = bare, species] = /^(.*_LATW)_(.+)$/.exec(bare) ?? [];
    const words = before.split('_').map(cardWord);

    return [number, [...words, ...(species === undefined ? [] : [nameOf(species)])].join(' ')] as const;
  });

  // How many cards share each name but its last number, `2024 MLB` thirty of them.
  const stems = new Map<string, number>();

  for (const [, name] of named) {
    const stem = name.replace(/ \d+$/, '');

    stems.set(stem, (stems.get(stem) ?? 0) + 1);
  }

  const names: Record<number, string> = {};

  const taken = new Set<string>();

  for (const [number, name] of named.toSorted(([one], [two]) => one - two)) {
    const stem = name.slice(0, -2);
    const short = name.endsWith(' 1') && stems.get(stem) === 1 ? stem : name;
    const own = taken.has(short) ? `${short} (#${number})` : short;

    taken.add(own);
    names[number] = own;
  }

  return names;
}

/**
 * The number of every background a trainer's profile can show, in order: the cards the game master gives
 * `cardTreatment: CROP_BLEED`. That is every location card it lists and 3 of its 65 special backgrounds on 2026-12-10,
 * among them GO Wild Area 2026's. Checked in the game that day on a box of 877 Pokémon with a background:
 * `profilebackground` found 286, the 202 with a location card and the 84 with GO Wild Area 2026's, which no other
 * template field sets apart from the special backgrounds it did not find. `backgroundEligibilityStatus: ELIGIBLE`, read
 * here before, marks only 105 of the 216 location cards, and the game found the other 111 all the same.
 *
 * A card it gives that the protocol's typings do not name yet is left out, which leaves a Pokémon with it as unsure as
 * its kind is. Empty where the game master gives none, which `vend-game-master.mts` refuses to publish.
 */
export function profileBackgroundsOf(typings: string, templates: readonly Template[]): number[] {
  const cropped = new Set(
    templates.flatMap(({ data }) =>
      data.locationCardSettings?.cardTreatment === 'CROP_BLEED' ? [data.locationCardSettings.locationCard] : [],
    ),
  );

  return [...locationCardsOf(typings)]
    .filter(([name]) => cropped.has(name))
    .map(([, number]) => number)
    .sort((a, b) => a - b);
}

/**
 * Every costume by its number in the `Costume` enum of the protocol's typings, named as `CostumeIcon` names the same
 * one off its icon, so the two meet: `JAN_2020_NOEVOLVE = 11` is `Jan 2020`, unable to evolve. Exported for
 * `download.test.mts`.
 */
export function costumesOf(typings: string): Record<number, Costume> {
  const costumes: Record<number, Costume> = {};

  for (const [name, number] of enumOf(typings, 'Costume')) {
    const [, base = name, noEvolve] = /^(.+?)(_NOEVOLVE)?$/.exec(name) ?? [];

    costumes[number] = { name: titleise(base), evolves: noEvolve === undefined };
  }

  return costumes;
}

/** What `read` makes of the installed protocol package's typings, naming the file where it cannot. */
function fromProtocol<T>(read: (typings: string) => T): T {
  const path = createRequire(import.meta.url).resolve(PROTOS);

  try {
    return read(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`${path}: ${said(error)}`, { cause: error });
  }
}

type PokemonSettings = NonNullable<Template['data']['pokemonSettings']>;

/** The English string table, which the download holds as one flat array of keys and values alternating. */
function stringsOf(flat: string[]): Map<string, string> {
  const strings = new Map<string, string>();

  for (let i = 0; i + 1 < flat.length; i += 2) {
    strings.set(flat[i] ?? '', flat[i + 1] ?? '');
  }

  return strings;
}

/** The name the game gives a `POKEMON_TYPE_` value, or the one `titleise` makes of it where the table has none. */
const typeNamer = (strings: ReadonlyMap<string, string>) => (type: string) => {
  const key = type.replace(/^POKEMON_TYPE_/, '').toLowerCase();

  return strings.get(`pokemon_type_${key}`) ?? titleise(key);
};

type TypeName = ReturnType<typeof typeNamer>;

/** The forms the game master marks as costumes, by the form as the form settings give it. */
function costumeFormsOf(templates: Template[]): Set<string | number> {
  const costumes = new Set<string | number>();

  for (const { data } of templates) {
    for (const f of data.formSettings?.forms ?? []) {
      if (f.isCostume || (typeof f.form === 'string' && EVENT_YEAR.test(f.form))) {
        costumes.add(f.form);
      }
    }
  }

  return costumes;
}

/** Every move, and the ways to find one. */
interface Moves {
  moves: Move[];
  byId: Map<string, Move>;

  // The name and the type against the number the game gives the move, which the export names a Pokémon's moves by.
  moveNumbers: GameData['moveNumbers'];
  moveTypes: GameData['moveTypes'];

  // Each charged move by the animation it plays, the first-numbered where several share one: what names a mega move.
  animations: Map<string, Move>;
}

function movesOf(templates: Template[], strings: ReadonlyMap<string, string>, typeName: TypeName): Moves {
  const moves: Move[] = [];
  const byId = new Map<string, Move>();
  const moveNumbers: GameData['moveNumbers'] = {};
  const moveTypes: GameData['moveTypes'] = {};
  const animations = new Map<string, Move>();

  for (const { templateId, data } of templates) {
    // `movementId` is a name for most moves and a bare number for a few, so the template's own id is the one to read.
    const match = /^V(\d{4})_MOVE_(\w+)$/.exec(templateId);
    const id = match?.[2];

    if (!data.moveSettings || !match || id === undefined) {
      continue;
    }

    const fast = id.endsWith('_FAST');
    const move = { name: strings.get(`move_name_${match[1]}`) ?? titleise(id.replace(/_FAST$/, '')), fast };
    const { pokemonType, vfxName: animation } = data.moveSettings;

    moves.push(move);
    byId.set(id, move);
    moveNumbers[Number(match[1])] = move.name;

    if (pokemonType !== undefined) {
      moveTypes[Number(match[1])] = typeName(pokemonType);
    }

    if (!fast && animation !== undefined && !animations.has(animation)) {
      animations.set(animation, move);
    }
  }

  return { moves, byId, moveNumbers, moveTypes, animations };
}

const combatOf = (
  typeName: TypeName,
  { type, power, energyDelta, durationTurns, buffs }: CombatTemplate,
): CombatMove => ({
  type: typeName(type),
  power: power ?? 0,
  energy: energyDelta ?? 0,
  turns: (durationTurns ?? 0) + 1,

  // Secret Sword carries an empty `buffs`, which changes nothing.
  ...(buffs?.buffActivationChance && {
    buffs: {
      chance: buffs.buffActivationChance,
      ownAttack: buffs.attackerAttackStatStageChange,
      ownDefense: buffs.attackerDefenseStatStageChange,
      theirAttack: buffs.targetAttackStatStageChange,
      theirDefense: buffs.targetDefenseStatStageChange,
    },
  }),
});

function combatMovesOf(
  templates: Template[],
  strings: ReadonlyMap<string, string>,
  typeName: TypeName,
): GameData['combat'] {
  const combat: GameData['combat'] = {};

  for (const { templateId, data } of templates) {
    const match = /^COMBAT_V(\d{4})_MOVE_(\w+)$/.exec(templateId);
    const name = match && (strings.get(`move_name_${match[1]}`) ?? titleise(match[2]?.replace(/_FAST$/, '') ?? ''));

    // A name can be several templates — Blastoise's own 90-power Hydro Pump beside everyone's 130, Weather Ball once
    // per type — and the screen shows only the name, so the first-numbered stands for it: the ordinary move, or for a
    // move varying by type, its first type. Splash and Transform have no power at all rather than a power of 0.
    if (data.combatMove && name && !(name in combat)) {
      combat[name] = combatOf(typeName, data.combatMove);
    }
  }

  return combat;
}

/**
 * A mega move is a template of its own, `COMBAT_VM_MOVE_` and the id a Mega's `specialMove` names, with no name in the
 * string table: Mega Mewtwo Y's is Future Sight's animation at 130 power for 80 energy. It is named for the move whose
 * animation it plays, with the `+` the game gives Apex Lugia's Aeroblast+: `FUTURE SIGHT+` is what its button reads,
 * and how PvPoke names all 18 it lists. Each of the 19 shares its animation with exactly one charged move.
 *
 * Adds each one to `moves` and `combat` too, which hold the game master's other moves already.
 */
function megaMovesOf(
  templates: Template[],
  animations: ReadonlyMap<string, Move>,
  moves: Move[],
  combat: GameData['combat'],
  typeName: TypeName,
): Map<string, Move> {
  const megaMoves = new Map<string, Move>();

  for (const { templateId, data } of templates) {
    const special = /^COMBAT_VM_MOVE_(\w+)$/.exec(templateId)?.[1];

    if (data.combatMove && special !== undefined) {
      const { vfxName = '' } = data.combatMove;
      const name = `${animations.get(vfxName)?.name ?? titleise(vfxName)}+`;
      const known = moves.find((m) => m.name === name);
      const move = known ?? { name, fast: false };

      if (!known) {
        moves.push(move);
      }

      combat[name] ??= combatOf(typeName, data.combatMove);
      megaMoves.set(special, move);
    }
  }

  return megaMoves;
}

/**
 * The moves with an Adventure Effect, which have a `NON_COMBAT_` template beside their others, numbered as the move is,
 * and a mega move has one under the mega move's own id: `NON_COMBAT_V0394_MOVE_ROAR_OF_TIME`, and Mega Mewtwo Y's
 * `NON_COMBAT_VM_MOVE_TEMP_EVOLUTION_MEGA_Y_V0150_POKEMON_MEWTWO`.
 */
function adventureMovesOf(
  templates: Template[],
  moveNumbers: GameData['moveNumbers'],
  megaMoves: ReadonlyMap<string, Move>,
): Set<string> {
  const adventure = new Set<string>();

  for (const { templateId, data } of templates) {
    const number = /^NON_COMBAT_V(\d{4})_MOVE_/.exec(templateId)?.[1];
    const mega = /^NON_COMBAT_VM_MOVE_(\w+)$/.exec(templateId)?.[1];
    const name = number === undefined ? megaMoves.get(mega ?? '')?.name : moveNumbers[Number(number)];

    if (data.nonCombatMoveSettings && name !== undefined) {
      adventure.add(name);
    }
  }

  return adventure;
}

function effectivenessOf(templates: Template[], typeName: TypeName): GameData['effectiveness'] {
  const effectiveness: GameData['effectiveness'] = {};

  for (const { data } of templates) {
    if (data.typeEffective) {
      const { attackType, attackScalar } = data.typeEffective;

      effectiveness[typeName(attackType)] = Object.fromEntries(
        SCALAR_ORDER.map((type, i) => [typeName(type), attackScalar[i] ?? 1]),
      );
    }
  }

  return effectiveness;
}

/**
 * What a change of form hands over, by the form changed into: Black Kyurem's Freeze Shock is in neither its pools nor
 * Kyurem's, only in the `moveReassignment` of the change from one to the other, which Kyurem's bare template and its
 * `_NORMAL` one both carry. Hence a set of the pool's moves, which also holds Keldeo's Sacred Sword only once.
 */
function grantedMovesOf(templates: Template[]): Map<string, string[]> {
  const granted = new Map(Object.entries(GRANTED));

  for (const { data } of templates) {
    for (const change of data.pokemonSettings?.formChange ?? []) {
      const replacements = (change.moveReassignment?.cinematicMoves ?? []).flatMap((m) => m.replacementMoves ?? []);

      for (const form of change.availableForm) {
        granted.set(form, [...(granted.get(form) ?? []), ...replacements]);
      }
    }
  }

  return granted;
}

/**
 * A form's size bands, which are in a template of their own, named for the form's with `EXTENDED_` in front: every one
 * of them but Minior's eight Meteor forms has one.
 */
function sizeBandsOf(templates: Template[]): Map<string, Form['heights']> {
  const heights = new Map<string, Form['heights']>();

  for (const { templateId, data } of templates) {
    const size = data.pokemonExtendedSettings?.sizeSettings;

    if (size) {
      heights.set(templateId.replace(/^EXTENDED_/, ''), [
        size.xxsLowerBound,
        size.xsLowerBound,
        size.mLowerBound,
        size.mUpperBound,
        size.xlUpperBound,
        size.xxlUpperBound,
      ]);
    }
  }

  return heights;
}

/** The forms whose spawns are all genderless, a form's genders being on its `SPAWN_` template as its sizes are. */
const genderlessOf = (templates: Template[]) =>
  new Set(
    templates.flatMap(({ templateId, data }) =>
      data.genderSettings?.gender.genderlessPercent === undefined ? [] : [templateId.replace(/^SPAWN_/, '')],
    ),
  );

/** The forms a species takes only in battle, which are named by the change into them, on its bare template. */
const battleOnlyOf = (templates: Template[]) =>
  new Set(
    templates.flatMap(({ data }) => {
      const { alternateForm, AlternateForms = [] } = data.pokemonSettings?.ibfc ?? {};

      return alternateForm === undefined ? AlternateForms : [alternateForm, ...AlternateForms];
    }),
  );

/**
 * The species name a `pokemonId` has, for naming the target of an evolution branch: the branches hold the id —
 * `GENGAR`, `SLOWKING` — and the one with the display name is the species' own template.
 */
function speciesNamesOf(templates: Template[], strings: ReadonlyMap<string, string>): Map<string, string> {
  const speciesName = new Map<string, string>();

  for (const { templateId, data } of templates) {
    const match = /^V(\d{4})_POKEMON_(.*)$/.exec(templateId);
    const settings = data.pokemonSettings;

    if (settings && match && !speciesName.has(settings.pokemonId)) {
      speciesName.set(settings.pokemonId, strings.get(`pokemon_name_${match[1]}`) ?? titleise(settings.pokemonId));
    }
  }

  return speciesName;
}

/** What `formsOf` reads a form's template against, each table made by a pass of its own over the game master. */
interface FormTables {
  index: ReadonlySet<string>;
  strings: ReadonlyMap<string, string>;
  typeName: TypeName;
  costumes: ReadonlySet<string | number>;
  byId: ReadonlyMap<string, Move>;
  megaMoves: ReadonlyMap<string, Move>;
  granted: ReadonlyMap<string, string[]>;
  heights: ReadonlyMap<string, Form['heights']>;
  genderless: ReadonlySet<string>;
  battleOnly: ReadonlySet<string>;
  speciesName: ReadonlyMap<string, string>;
}

function evolutionsOf(
  branches: NonNullable<PokemonSettings['evolutionBranch']>,
  speciesName: ReadonlyMap<string, string>,
): Evolution[] {
  return branches.flatMap((branch): Evolution[] => {
    // A mega evolution lives in `evolutionBranch` too, with its `temporaryEvolution` kind and no `evolution`
    // target. The real evolutions are the ones with a target, and `tempEvoOverrides` already carries the Mega.
    if (branch.evolution === undefined) {
      return [];
    }

    return [
      {
        species: speciesName.get(branch.evolution) ?? titleise(branch.evolution),
        item: branch.evolutionItemRequirement !== undefined,
        trade: branch.noCandyCostViaTrade === true,

        // The game draws the branch with a buddy requirement — hearts, distance, time of day — as a task. The
        // quest template id is the game's own marker for it (`ESPEON_EVOLUTION_QUEST`), and `mustBeBuddy` covers
        // the branches that were quests before the template was given a name.
        quest: branch.questDisplay !== undefined || branch.mustBeBuddy === true,
        ...(branch.genderRequirement !== undefined && {
          gender: branch.genderRequirement === 'MALE' ? 'male' : 'female',
        }),
        ...(!branch.candyCost && { noCandy: true as const }),
      },
    ];
  });
}

/**
 * The Mega that `override` makes of `form`, the ordinary form it is one of the overrides of, which keeps that form's
 * moves and adds its mega move, where it has one. None where the game names no Mega for the override.
 */
function megaOf(
  override: NonNullable<PokemonSettings['tempEvoOverrides']>[number],
  settings: PokemonSettings,
  number: string,
  form: Form,
  { index, strings, typeName, megaMoves }: FormTables,
): Form | undefined {
  const { tempEvoId = '', stats, typeOverride1, typeOverride2, specialMove = '' } = override;
  const kind = TEMPORARY[tempEvoId];
  const species = kind && (strings.get(`pokemon_name_${number}_${kind.number}`) ?? kind.name(form.species));

  if (!kind || !species) {
    return undefined;
  }

  const kindName = tempEvoId.replace(/^TEMP_EVOLUTION_/, '');
  const artwork = iconName(index, form.dex, kindName, `${settings.pokemonId}_${kindName}`);
  const megaMove = megaMoves.get(specialMove);

  return {
    dex: form.dex,
    species,
    form: null,
    costume: false,
    icon: artwork,
    shiny: artwork !== null && index.has(shinyIcon(artwork)) ? shinyIcon(artwork) : null,
    types: [typeOverride1, typeOverride2].filter((t) => t !== undefined).map(typeName),
    attack: stats?.baseAttack ?? 0,
    defense: stats?.baseDefense ?? 0,
    stamina: stats?.baseStamina ?? 0,
    heights: null,
    candyKm: form.candyKm,
    moves: megaMove ? [...form.moves, megaMove] : form.moves,
    family: form.family,
    evolutions: [],
    shadowOnly: false,
    tempEvolution: Number(kind.number),
    ...(megaMove && { megaMove: megaMove.name }),
  };
}

/** Each form of each species, and each Mega its ordinary form has. */
function formsOf(templates: Template[], tables: FormTables): { forms: Form[]; megas: Form[] } {
  const { index, strings, typeName, costumes, byId, granted, heights, genderless, battleOnly, speciesName } = tables;
  const forms: Form[] = [];
  const megas: Form[] = [];
  const bare = new Map<number, Form>();

  for (const { templateId, data } of templates) {
    const settings = data.pokemonSettings;
    const match = /^V(\d{4})_POKEMON_(.*)$/.exec(templateId);

    if (!settings || !match) {
      continue;
    }

    // A form's template is named for it after the dex — `V0034_POKEMON_NIDOKING_NORMAL` holds `NIDOKING_NORMAL`, as all
    // 1,465 named ones in the dump do — so the template names a form that arrived as its number.
    const name = typeof settings.form === 'number' ? match[2] : settings.form;
    const dex = Number(match[1]);
    const { baseAttack = 0, baseDefense = 0, baseStamina = 0 } = settings.stats;
    const prefix = `${settings.pokemonId}_`;
    const suffix = name?.startsWith(prefix) ? name.slice(prefix.length) : (name ?? '');
    const icon = iconName(index, dex, suffix, name);
    const shiny = icon === null ? null : shinyIcon(icon);

    // What a TM teaches the form, which is every move the game's `@special` leaves out.
    const taught = new Set([...(settings.quickMoves ?? []), ...(settings.cinematicMoves ?? [])]);

    // An override with no `tempEvoId` is no Mega: Hisuian Zorua's sets only how far off it stands as a raid boss, and
    // the Copy 2019 Blastoise's only its camera.
    const tempEvolutions = (settings.tempEvoOverrides ?? []).flatMap(({ tempEvoId = '' }) => {
      const kind = TEMPORARY[tempEvoId];

      return kind ? [Number(kind.number)] : [];
    });
    const form: Form = {
      dex,
      species: strings.get(`pokemon_name_${match[1]}`) ?? titleise(settings.pokemonId),

      // Nidoran's is `NIDORAN_NORMAL` under a `pokemonId` of `NIDORAN_FEMALE`, so the prefix test alone misses it. A
      // species with no forms at all, as Ogerpon is upstream, has nothing to test and is ordinary too.
      form: name === undefined || ORDINARY.test(suffix) ? null : titleise(suffix),

      // By the form as the form settings give it too, which is the number where the name is missing.
      costume: settings.form !== undefined && costumes.has(settings.form),
      icon,
      shiny: shiny !== null && index.has(shiny) ? shiny : null,
      types: [settings.type, settings.type2].filter((t) => t !== undefined).map(typeName),
      attack: baseAttack,
      defense: baseDefense,
      stamina: baseStamina,
      heights: heights.get(templateId) ?? null,
      candyKm: settings.kmBuddyDistance ?? null,

      // A handful of pool entries are bare numbers where every move template is named, so some do not resolve; the
      // reader falls back on the whole list when nothing in the pool fits, which is also what covers a move the game
      // has since dropped from the pool of a Pokémon still holding it.
      moves: [
        ...new Set([
          ...(settings.quickMoves ?? []),
          ...(settings.eliteQuickMove ?? []),
          ...(settings.cinematicMoves ?? []),
          ...(settings.eliteCinematicMove ?? []),
          ...(settings.nonTmCinematicMoves ?? []),
          ...[settings.shadow?.shadowChargeMove, settings.shadow?.purifiedChargeMove].filter((m) => m !== undefined),
          ...(granted.get(name ?? '') ?? []),
        ]),
      ].flatMap((id) => {
        const move = byId.get(id);

        return move === undefined ? [] : [taught.has(id) ? move : { ...move, special: true as const }];
      }),

      // The game master gives every species template a `familyId`, so a form without one is a species the dump has
      // dropped a field from. Keep the species' id as the fallback, since the form's own identity is more useful than
      // the empty string a search `+<name>` would read as nothing.
      family: settings.familyId ?? settings.pokemonId,
      evolutions: evolutionsOf(settings.evolutionBranch ?? [], speciesName),

      // Named as `costumesOf` names the enum's, so `APRIL_2020_NOEVOLVE` is the `April 2020` a costumed row wears.
      ...(settings.allowNoevolveEvolution !== undefined && {
        allowNoEvolve: settings.allowNoevolveEvolution.map((costume) => titleise(costume.replace(/_NOEVOLVE$/, ''))),
      }),

      // No field says a form exists only as a shadow. What says it is the move shadowing one teaches: Frustration on
      // every form that has a shadow at all but the two Apex forms, whose `shadowChargeMove` is their own Aeroblast+
      // and Sacred Fire+. `RAIKOU_S` and its kind keep Frustration, and nothing in the data says they are shadows.
      shadowOnly: (settings.shadow?.shadowChargeMove ?? 'FRUSTRATION') !== 'FRUSTRATION',
      ...(battleOnly.has(name ?? '') && { battleOnly: true }),

      // A fused form carries the change that splits it as surely as the unfused one carries the change that fuses it.
      ...(settings.formChange?.some((change) => change.componentPokemonSettings !== undefined) && { fusion: true }),
      ...(genderless.has(templateId) && { genderless: true }),
      ...(settings.pokemonClass !== undefined &&
        settings.pokemonClass in CLASSES && { pokemonClass: CLASSES[settings.pokemonClass] }),
      ...(tempEvolutions.length > 0 && { tempEvolutions }),
    };

    // A Mega is the ordinary form's, whose bare template and `_NORMAL` one both carry it, as some costumes do too.
    for (const override of form.costume || form.form !== null ? [] : (settings.tempEvoOverrides ?? [])) {
      const mega = megaOf(override, settings, match[1] ?? '', form, tables);

      if (mega && !megas.some((known) => known.species === mega.species)) {
        megas.push(mega);
      }
    }

    // A species with forms is listed once bare and once per form, the bare entry repeating the `_NORMAL` one. Keep it
    // only for species that have nothing else.
    if (name === undefined) {
      bare.set(dex, form);
    } else {
      forms.push(form);
    }
  }

  for (const [dex, form] of bare) {
    if (!forms.some((f) => f.dex === dex)) {
      forms.push(form);
    }
  }

  return { forms, megas };
}

/**
 * The bare `pm{dex}.icon.png` of a species none of whose forms has artwork of its own, which `iconName` holds back from
 * a named form so that two forms never share one picture: Scatterbug's and Spewpa's 20 patterns are all named, and
 * `pogo_assets` holds a render of each species and none of a pattern. Kept apart from the forms so the scan, which
 * narrows a form by its artwork, still has nothing to tell them apart by, while the Pokédex has a picture.
 */
function speciesIconsOf(forms: Form[], index: ReadonlySet<string>): Record<number, string> {
  const speciesIcons: Record<number, string> = {};

  for (const dex of new Set(forms.map((f) => f.dex))) {
    const own = forms.filter((f) => f.dex === dex && !f.costume);

    if (own.every((f) => f.icon === null) && index.has(ordinaryIcon(dex))) {
      speciesIcons[dex] = ordinaryIcon(dex);
    }
  }

  return speciesIcons;
}

const shinyOf = (index: ReadonlySet<string>, icon: string) => (index.has(shinyIcon(icon)) ? shinyIcon(icon) : null);

/**
 * The game master's costumes and the ones only the artwork knows, as `CostumeIcon` describes. `_NOEVOLVE` is a second
 * icon for a costume the game also hands out unable to evolve, which the judge needs to tell `item`, `tradeevolve` and
 * `evolvequest` yes from no: a costume name with both icons has two entries here, one per icon. Form-costumes carry
 * their own `evolutions` on the Form, so their `evolves` is null — the judge reads the form's branches rather than the
 * base's.
 */
function costumeIconsOf(forms: Form[], index: ReadonlySet<string>): CostumeIcon[] {
  const costumed: CostumeIcon[] = forms.flatMap((f) =>
    f.costume && f.form !== null && f.icon !== null
      ? [{ dex: f.dex, name: f.form, icon: f.icon, shiny: f.shiny, evolves: null }]
      : [],
  );

  for (const icon of index) {
    const match = /^pm(\d+)\.c([A-Z0-9_]+?)(_NOEVOLVE)?\.icon\.png$/.exec(icon);

    if (match) {
      costumed.push({
        dex: Number(match[1]),
        name: titleise(match[2] ?? ''),
        icon,
        shiny: shinyOf(index, icon),
        evolves: match[3] === undefined,
      });
    }
  }

  return costumed;
}

/** Gigantamax is no form in the game master, so the artwork is the only thing that says which species have it. */
function gigantamaxIconsOf(index: ReadonlySet<string>): GameData['gigantamaxIcons'] {
  const gigantamaxIcons: GameData['gigantamaxIcons'] = {};

  for (const icon of index) {
    const match = /^pm(\d+)\.fGIGANTAMAX\.icon\.png$/.exec(icon);

    if (match) {
      gigantamaxIcons[Number(match[1])] = { icon, shiny: shinyOf(index, icon) };
    }
  }

  return gigantamaxIcons;
}

/** The CP multiplier of every level and half level up to `MAX_LEVEL`. */
function cpmOf(templates: Template[]): [number, number][] {
  const table = templates.find((t) => t.data.playerLevel)?.data.playerLevel?.cpMultiplier ?? [];
  const cpm: [number, number][] = [];

  for (let level = 1; level <= MAX_LEVEL; level++) {
    const here = table[level - 1];
    const next = table[level];

    if (here === undefined) {
      throw new Error(`the game master has no CP multiplier for level ${level}`);
    }

    cpm.push([level, here]);

    // A half level's multiplier is the root mean square of the two either side of it; the table only holds whole ones.
    if (level < MAX_LEVEL && next !== undefined) {
      cpm.push([level + 0.5, Math.sqrt((here * here + next * next) / 2)]);
    }
  }

  return cpm;
}

export async function loadGameData(cacheDir: string, refresh = false): Promise<GameData> {
  const templates = (await cachedJson(cacheDir, GAME_MASTER_CACHE, GAME_MASTER, refresh)) as Template[];
  const index = await iconIndex(cacheDir, refresh);
  const pictures = await listingOf(
    cacheDir,
    BACKGROUND_CACHE,
    BACKGROUND_INDEX,
    refresh,
    "no background picture's name is spelt as its file is",
  );
  const flat = ((await cachedJson(cacheDir, STRINGS_CACHE, STRINGS, refresh)) as { data: string[] }).data;
  const strings = stringsOf(flat);
  const typeName = typeNamer(strings);
  const { moves, byId, moveNumbers, moveTypes, animations } = movesOf(templates, strings, typeName);
  const combat = combatMovesOf(templates, strings, typeName);
  const megaMoves = megaMovesOf(templates, animations, moves, combat, typeName);
  const { forms, megas } = formsOf(templates, {
    index,
    strings,
    typeName,
    costumes: costumeFormsOf(templates),
    byId,
    megaMoves,
    granted: grantedMovesOf(templates),
    heights: sizeBandsOf(templates),
    genderless: genderlessOf(templates),
    battleOnly: battleOnlyOf(templates),
    speciesName: speciesNamesOf(templates, strings),
  });
  const speciesIcons = speciesIconsOf(forms, index);
  const costumed = costumeIconsOf(forms, index);
  const gigantamaxIcons = gigantamaxIconsOf(index);
  const cpm = cpmOf(templates);

  const protocol = fromProtocol((typings) => ({
    costumes: costumesOf(typings),
    backgrounds: backgroundsOf(typings, templates),
    backgroundNames: backgroundNamesOf(typings),
    backgroundImages: backgroundImagesOf(typings, templates, pictures),
    backgroundEffects: backgroundEffectsOf(typings, templates),
    profileBackgrounds: profileBackgroundsOf(typings, templates),
  }));

  return {
    forms: forms.sort((a, b) => a.dex - b.dex),
    costumeIcons: costumed.sort((a, b) => a.dex - b.dex || a.icon.localeCompare(b.icon)),
    costumes: protocol.costumes,
    moves,
    moveNumbers,
    moveTypes,
    backgrounds: protocol.backgrounds,
    backgroundNames: protocol.backgroundNames,
    backgroundImages: protocol.backgroundImages,
    backgroundEffects: protocol.backgroundEffects,
    profileBackgrounds: protocol.profileBackgrounds,
    species: [...new Set(forms.map((f) => f.species))],
    speciesIcons,
    gigantamaxIcons,
    types: [...new Set(forms.flatMap((f) => f.types))],
    megas: megas.sort((a, b) => a.dex - b.dex),
    cpm,
    combat,
    adventure: [...adventureMovesOf(templates, moveNumbers, megaMoves)],
    effectiveness: effectivenessOf(templates, typeName),
  };
}

/**
 * `GITHUB_TOKEN` for GitHub's API, and for nowhere else: the artwork listing is the one download it answers, and with
 * no token it answers an address only 60 times an hour, which a few cold runs and anything else on the network can
 * spend.
 */
function authorised(url: string): Record<string, string> {
  const token = process.env.GITHUB_TOKEN;

  return token && new URL(url).host === 'api.github.com' ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * A download kept under `dir` for a week, or the copy from before where the network fails. Throws where there is
 * neither.
 */
export async function cached(dir: string, file: string, url: string, refresh: boolean): Promise<Buffer> {
  const path = join(dir, file);

  if (!refresh && existsSync(path) && Date.now() - statSync(path).mtimeMs < WEEK) {
    return readFileSync(path);
  }

  // Ungated, because the week's grace above already gates it: this line is reached only where the copy is missing or
  // out of date, so it prints on the cold or stale run and never on the warm one. That is also the run that has minutes
  // of silence to account for, and a flag cannot be added once the wait has started.
  console.error(`Downloading ${url}`);

  let bytes: Buffer;

  try {
    // `fetch` rejects rather than answering when there is no network at all, which is the case a stale copy is most
    // wanted for, so the fallback has to cover a throw as well as a status: `fetchOk` makes the status one too.
    const response = await fetchOk(url, { headers: authorised(url) });

    bytes = Buffer.from(await response.arrayBuffer());
  } catch (error) {
    const reason = said(error);

    // Naming the URL rather than leaning on the line above it, so a `fetch failed; using the copy from before` says
    // which file went stale rather than reading as a continuation of whichever `Downloading` was last printed, which
    // with downloads running at once need not be the line before it.
    if (existsSync(path)) {
      console.error(`  ${url}: ${reason}; using the copy from before`);
      return readFileSync(path);
    }

    throw new Error(`${url}: ${reason}`, { cause: error });
  }

  // Written beside the copy and renamed over it, because the week's grace above trusts any file it finds: one cut short
  // by a scan killed mid-write or a full disk would otherwise be read back, and fail to parse, until the week was out.
  const partial = `${path}.${process.pid}`;

  mkdirSync(dir, { recursive: true });
  writeFileSync(partial, bytes);
  renameSync(partial, path);

  return bytes;
}

/**
 * A download read into whatever it holds, with the URL named whichever step failed. `response.ok` passes a 200
 * carrying an error page in place of JSON or a PNG, so the bytes that will not decode are the ones already cached and
 * the download that fetched them is over.
 *
 * Named here rather than at the two callers, because they are the ones that cannot: each relays a failure as a
 * two-space continuation rather than a crash, and a message naming nothing says neither which of the three files nor
 * which icon went unread.
 *
 * The copy is dropped rather than kept, this being the only place that knows it is no good — `cached` would read it
 * back for the rest of the week, past its own `Downloading` line. Dropped whether it was downloaded here or read off
 * disk, bytes that do not decode being no more use on a second reading than a first.
 */
export async function cachedAs<T>(
  dir: string,
  file: string,
  url: string,
  refresh: boolean,
  decode: (bytes: Buffer) => T,
): Promise<T> {
  const bytes = await cached(dir, file, url, refresh);

  try {
    return decode(bytes);
  } catch (error) {
    rmSync(join(dir, file), { force: true });

    throw new Error(`${url}: ${said(error)}`, { cause: error });
  }
}

async function cachedJson(dir: string, file: string, url: string, refresh: boolean): Promise<unknown> {
  return cachedAs(dir, file, url, refresh, (bytes) => JSON.parse(String(bytes)));
}

/** An icon out of the cache beside the game master, downloaded the first time it is asked for. */
export const cachedIcon =
  (dir: string, refresh = false) =>
  (file: string): Promise<Image> =>
    cachedAs(join(dir, 'icons'), file, ICON_BASE + file, refresh, decodePng);
