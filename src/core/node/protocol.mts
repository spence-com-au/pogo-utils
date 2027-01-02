/**
 * What the game's protocol, as its typings give it, says of the backgrounds and the costumes: the numbers the export
 * gives each by, and the kinds, names, pictures and effects read against them. The protocol is the only place that
 * numbers a background or a costume, and the game master names them by their enums' names alone.
 */

import { said } from '../../errors.ts';
import { titleise } from '../../pokemon/names.ts';
import { nameOf } from '../../pokemon/species.ts';
import type { Background, Costume } from '../game-master.mts';
import type { Template } from './templates.mts';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

/**
 * The game's protocol as the community decodes it, from the `@na-ji/pogo-protos` dev dependency. Its `LocationCard`
 * and `Costume` enums are the only place that names the numbers the export gives a background and a costume by. A
 * package rather than a download, so the lockfile pins it, Dependabot proposes each new one for CI to test, and what
 * needs it reads it off the disk. Its typings, read as text, rather than its module, which is six times the size and
 * would have to be run to be read, and cannot run here: `pnpm-workspace.yaml` drops the `protobufjs` it loads, whose
 * 6.x carries advisories no patched release of that line fixes.
 */
const PROTOS = '@na-ji/pogo-protos/compiled.d.ts';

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
 * the one card number the user's export gives that the package's `LocationCard` enum (2.270.0) lacks, on 7 Cubone, all
 * of them caught during Día de Muertos 2026, whose Cubone came with a special background. That card is the one the game
 * master lists that the enum does not name.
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
 * `protocol.test.mts` hands it the ways a new version of the package could break it.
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
 * The pictures `pogo_assets` holds under another name than the game master's `imageUrl`, each matched by hand to the
 * file that shows its background. This one shows Waikiki Beach and Diamond Head, and is named in full as the later
 * World Championships' are, `lc_Wcs2025_anaheim` and `lc_Wcs2026_sanFrancisco`.
 */
const RENAMED_PICTURES: Readonly<Record<string, string>> = { lc_wcs2024: 'lc_Wcs2024_honolulu' };

/**
 * Every background's picture by its number in the `LocationCard` enum: the name the game master's `imageUrl` gives it,
 * spelt as `files`, the listing of `BACKGROUND_DIR`, spells its file, which `backgroundArt` finds it by. Only the cards
 * the game master lists have one, 281 of 435 on 2027-01-02. `pogo_assets` held all 263 distinct pictures for them, 253
 * spelt as the game master spells them, 9 in other capitals and the one in `RENAMED_PICTURES`. One the listing lacks is
 * vended as the game master spells it: it draws nothing rather than a broken image, and fills in once `pogo_assets` has
 * it under that name.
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
      spelt.get(`${(RENAMED_PICTURES[image] ?? image).toLowerCase()}.png`) ?? image,
    ]),
  );
}

/**
 * Every background's effect by its number in the `LocationCard` enum: the animation the game master's `vfxAddress`
 * names, which the game plays over the picture and `STILLS` in `pokedex/icons.ts` has stills of. 56 of the 281 cards
 * had one on 2026-12-13, all of them special backgrounds.
 */
export const backgroundEffectsOf = (typings: string, templates: readonly Template[]): Record<number, string> =>
  settingOf(typings, templates, 'vfxAddress');

/**
 * The words of a card's name that do not read right lower-cased, as they come between the underscores: run-together
 * place and event names, and the few short words that are words rather than initials. The game's own text has no name
 * for any background, so a card's name is all there is to go by.
 */
const CARD_WORDS: Readonly<Record<string, string>> = {
  '10ANI2026': '10th Anniversary 2026',
  '9THANNIVERSARY': '9th Anniversary',
  'AIRADVENTURES': 'Air Adventures',
  'BUENOSAIRES': 'Buenos Aires',
  'CAR': 'Car',
  'CHA': 'Pokémon Champions',
  'CITYSAFARI': 'City Safari',
  'COMICCON': 'Comic Con',
  'COMMUNITYDAY': 'Community Day',
  'CON': 'Concierge',
  'DAY': 'Day',
  'DE': 'de',
  'DECEMBERCDRECAP': 'December Community Day Recap',
  'DIA': 'Día',
  'DIADELOSMUERTOS': 'Día de los Muertos',
  'EMEA': 'EMEA',
  'FOL': 'Festival of Lights',
  'GG': '10th Anniversary Coin',
  'GOFEST': 'GO Fest',
  'GOTOUR': 'GO Tour',
  'GOWA': 'GO Wild Area',
  'HONGKONG': 'Hong Kong',
  'JERSEYCITY': 'Jersey City',
  'JP': 'Japan',
  'KR': 'South Korea',
  'LASVEGAS': 'Las Vegas',
  'LATAM': 'LATAM',
  'LATW': 'LATW',
  'LEGO': 'LEGO',
  'LOS': 'los',
  'LOSANGELES': 'Los Angeles',
  'LOTTE': 'Lotte Giants',
  'MEXICOCITY': 'Mexico City',
  'MIDAUTUMN': 'Mid-Autumn',
  'MIE': 'Mie',
  'MY': 'Malaysia',
  'NEWTAIPEICITY': 'New Taipei City',
  'NO': 'Night Out',
  'NT': 'National Trust',
  'NUI': 'Nui',
  'PH': 'Philippines',
  'POK': 'Pokopia',
  'POKELID': 'Poké Lid',
  'PPK': 'PokéPark KANTO',
  'RDJ': 'Rio de Janeiro',
  'RED': 'Red',
  'RIODEJANEIRO': 'Rio de Janeiro',
  'RIODEJANIERO': 'Rio de Janeiro',
  'ROADTRIP': 'Road Trip',
  'SANFRANCISCO': 'San Francisco',
  'SAOPAULO': 'São Paulo',
  'SDPADRES': 'San Diego Padres',
  'SEP': 'Sep',
  'SG': 'Singapore',
  'SUN': 'Sun',
  'TAIPEICITY': 'Taipei City',
  'TBRAYS': 'Tampa Bay Rays',
  'TH': 'Thailand',
  'TPC30': 'Pokémon 30th Anniversary',
  'TW': 'Taiwan',
  'WCS': 'World Championships',
};

/**
 * The cards whose name is given whole rather than read off the card, where the card's own words say too little:
 * `LC_SPECIALBACKGROUND_PTR_001` reads `PTR`, and its effect is Duolingo's. A year still goes last, and a
 * name two cards share still takes the second card's number.
 */
const CARD_NAMES: Readonly<Record<string, string>> = {
  // PGT's background list calls this one, the Eternatus picture `sb_GoFest2025_Eternatus`, the Dark Skies Background.
  LC_SPECIALBACKGROUND_2025_GLOBAL_GOFEST_DD_001: 'Global GO Fest Dark Skies 2025',

  // Read `Extra 2025 1` off the card, but its picture and effect are both 2026's.
  LC_SPECIALBACKGROUND_EXTRA_2025_01: 'Festival of Colors 2026',
  LC_SPECIALBACKGROUND_PTR_001: 'Duolingo',

  // The event its effect names, `bgfx_Horizons_2026`, rather than the season it fell in.
  LC_SPECIALBACKGROUND_S24_SEP_2026: 'Pokémon Horizons 2026',

  // The event of https://pokemongo.com/en/news/tw-floral-picnic-2026, by the English name Serebii gives it. Its picture
  // is `lc_taipeiFlowerFestival_2026`, but `LC_2026_TAIPEI_FLOWER_FESTIVAL` is another card.
  LC_SPECIALBACKGROUND_EXTRA_2025_02: 'Taipei Floral Picnic 2026',

  // Each team by the name the game gives it, rather than its colour: `sb_TeamLeader_blue` is Blanche's.
  LC_SPECIALBACKGROUND_TEAM_BLUE: 'Team Mystic',
  LC_SPECIALBACKGROUND_TEAM_RED: 'Team Valor',
  LC_SPECIALBACKGROUND_TEAM_YELLOW: 'Team Instinct',

  // The National Trust's places, each the one its card's picture names: `lc_nationalTrust_angleseyAbbey`.
  LC_NT_1: 'National Trust Anglesey Abbey',
  LC_NT_2: 'National Trust Attingham Park',
  LC_NT_3: 'National Trust Belton House',
  LC_NT_4: 'National Trust Calke Abbey',
  LC_NT_5: 'National Trust Chirk Castle',
  LC_NT_6: 'National Trust Cliveden',
  LC_NT_7: 'National Trust Clumber Park',
  LC_NT_8: 'National Trust Dunham Massey',
  LC_NT_9: 'National Trust Fountains Abbey',
  LC_NT_10: 'National Trust Gibside',
  LC_NT_11: 'National Trust Hanbury Hall',
  LC_NT_12: 'National Trust Hardwick',
  LC_NT_13: 'National Trust Killerton',
  LC_NT_14: 'National Trust Kingston Lacy',
  LC_NT_15: 'National Trust Lacock',
  LC_NT_16: 'National Trust Lyme Park',
  LC_NT_17: 'National Trust Mottisfont',
  LC_NT_18: 'National Trust Mount Stewart',
  LC_NT_19: 'National Trust Nymans',
  LC_NT_20: 'National Trust Polesden Lacey',
  LC_NT_21: 'National Trust Scotney Castle',
  LC_NT_22: 'National Trust Stourhead',
  LC_NT_23: 'National Trust Stowe',
  LC_NT_24: 'National Trust Tredegar House',
  LC_NT_25: 'National Trust Trelissick',
  LC_NT_26: 'National Trust Tyntesfield',
  LC_NT_27: 'National Trust Wimpole',

  // Major League Baseball's teams, each the one its card's picture names, `lc_MLB_marlins`, and the year of the first
  // game it was given at, since a later season can give the same card again. The cards from 15 on have no picture to
  // take a team from.
  LC_2024_MLB_001: 'MLB Miami Marlins 2024',
  LC_2024_MLB_002: 'MLB Seattle Mariners 2024',
  LC_2024_MLB_003: 'MLB Cleveland Guardians 2025',
  LC_2024_MLB_004: 'MLB Tampa Bay Rays 2025',
  LC_2024_MLB_005: 'MLB Milwaukee Brewers 2025',
  LC_2024_MLB_006: 'MLB Washington Nationals 2025',
  LC_2024_MLB_007: 'MLB Arizona Diamondbacks 2025',
  LC_2024_MLB_008: 'MLB Chicago White Sox 2025',
  LC_2024_MLB_009: 'MLB Baltimore Orioles 2025',
  LC_2024_MLB_010: 'MLB New York Mets 2025',
  LC_2024_MLB_011: 'MLB San Francisco Giants 2025',
  LC_2024_MLB_012: 'MLB Boston Red Sox 2025',
  LC_2024_MLB_013: 'MLB Minnesota Twins 2025',
  LC_2024_MLB_014: 'MLB Texas Rangers 2025',

  // The National Football League's, in the same way. The cards from 3 on have no picture.
  LC_2025_NFL_001: 'NFL Arizona Cardinals 2025',
  LC_2025_NFL_002: 'NFL Arizona Cardinals 2026',

  // Nippon Professional Baseball's teams and grounds, each the one its card's picture names:
  // `lc_2026_NPB_yomiuriGiants`.
  LC_2026_NPB_001: 'Yokohama Stadium 2026',
  LC_2026_NPB_002: 'Yomiuri Giants 2026',
  LC_2026_NPB_003: 'Tokyo Yakult Swallows 2026',
  LC_2026_NPB_004: 'Hanshin Tigers 2026',
  LC_2026_NPB_005: 'Rakuten Eagles 2026',
  LC_2026_NPB_006: 'Hiroshima Carp 2026',
  LC_2026_NPB_007: 'Toyama All-Stars 2026',
  LC_2026_NPB_008: 'SoftBank Hawks 2026',
  LC_2026_NPB_009: 'Kyocera Dome 2026',
  LC_2026_NPB_010: 'Belluna Dome 2026',
  LC_2026_NPB_011: 'ZOZO Marine Stadium 2026',
  LC_2026_NPB_012: 'Chunichi Dragons 2026',
  LC_2026_NPB_013: 'Hokkaido Fighters 2026',

  // The Tokyo wards of a stamp rally, each the one its card's picture names: `lc_TokMun_shinagawa`. The place goes
  // first in these and the two sets below, since a card on the Search page cuts a long name short.
  LC_TOKMUN_STAMP_01: 'Shinagawa Tokyo Stamp Rally',
  LC_TOKMUN_STAMP_02: 'Koto Tokyo Stamp Rally',
  LC_TOKMUN_STAMP_03: 'Minato Tokyo Stamp Rally',

  // The Pokémon Centers of Japan's stamp rally, each the one its card's picture names: `lc_pokecenter_sapporo`. Card 19
  // has no picture to name it by.
  LC_JAPAN_STAMP_RALLY_1: 'Sapporo Pokémon Center Stamp Rally',
  LC_JAPAN_STAMP_RALLY_2: 'Tohoku Pokémon Center Stamp Rally',
  LC_JAPAN_STAMP_RALLY_3: 'Tokyo DX Pokémon Center Stamp Rally',
  LC_JAPAN_STAMP_RALLY_4: 'Mega Tokyo Pokémon Center Stamp Rally',
  LC_JAPAN_STAMP_RALLY_5: 'Shibuya Pokémon Center Stamp Rally',
  LC_JAPAN_STAMP_RALLY_6: 'Skytree Town Pokémon Center Stamp Rally',
  LC_JAPAN_STAMP_RALLY_7: 'Tokyo Bay Pokémon Center Stamp Rally',
  LC_JAPAN_STAMP_RALLY_8: 'Yokohama Pokémon Center Stamp Rally',
  LC_JAPAN_STAMP_RALLY_9: 'Nagoya Pokémon Center Stamp Rally',
  LC_JAPAN_STAMP_RALLY_10: 'Kanazawa Pokémon Center Stamp Rally',
  LC_JAPAN_STAMP_RALLY_11: 'Kyoto Pokémon Center Stamp Rally',
  LC_JAPAN_STAMP_RALLY_12: 'Osaka DX Pokémon Center Stamp Rally',
  LC_JAPAN_STAMP_RALLY_13: 'Osaka Pokémon Center Stamp Rally',
  LC_JAPAN_STAMP_RALLY_14: 'Hiroshima Pokémon Center Stamp Rally',
  LC_JAPAN_STAMP_RALLY_15: 'Kagawa Pokémon Center Stamp Rally',
  LC_JAPAN_STAMP_RALLY_16: 'Fukuoka Pokémon Center Stamp Rally',
  LC_JAPAN_STAMP_RALLY_17: 'Okinawa Pokémon Center Stamp Rally',
  LC_JAPAN_STAMP_RALLY_18: 'Pokémon GO Lab Stamp Rally',

  // The museums of the European Space Agency event, each as https://pokemongo.com/en/news/european-space-agency-event
  // names it, since the picture's name can mislead: the Deutsches Museum's is `lc_ESA_spaceCenterGermany`.
  LC_EMEA_MUSEUM_01: 'Space Expo Noordwijk ESA',
  LC_EMEA_MUSEUM_02: 'Deutsches Museum Nuremberg ESA',
  LC_EMEA_MUSEUM_03: 'Science Museum London ESA',
  LC_EMEA_MUSEUM_04: 'Euro Space Center Transinne ESA',
  LC_EMEA_MUSEUM_05: 'Museu de les Ciències València ESA',
  LC_EMEA_MUSEUM_06: 'Cité de l’espace Toulouse ESA',

  // The Carnival cards name a country, `BR` and `FR`, where the 2026 ones named a city.
  LC_2027_BR_CARNIVAL: 'Brazil Carnival 2027',
  LC_2027_FR_CARNIVAL: 'France Carnival 2027',

  // `Special`, from its picture, `sb_WorldSpecial_Blue`, tells it from the costume titled `World Championships 2026`.
  LC_SPECIALBACKGROUND_2026_WCS: 'World Championships Special 2026',
};

/**
 * Each season's title by its number, as the game names the season. Its picture runs the words together,
 * `sb_Season19_DelightfulDays`, and spells season 17's `DuelDestiny`.
 */
const SEASON_TITLES: Readonly<Record<number, string>> = {
  17: 'Dual Destiny',
  18: 'Might and Mastery',
  19: 'Delightful Days',
  20: 'Tales of Transformation',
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

  // A word run into its number, `SEASON17`, `S18` and `KR2025`, is two words, and an `S` alone is a season, named with
  // its title where `SEASON_TITLES` has one.
  const [, letters, digits] = /^([A-Z]+)(\d+)$/.exec(word) ?? [];

  if (letters !== undefined && digits !== undefined) {
    const number = Number(digits);

    if (letters === 'S' || letters === 'SEASON') {
      const title = SEASON_TITLES[number];

      return title === undefined ? `Season ${number}` : `Season ${number} ${title}`;
    }

    return `${cardWord(letters)} ${number}`;
  }

  return word.length <= 3 ? word : titleise(word);
}

/** A name with its year moved to the end, wherever the card put it: `2026 Community Day` is `Community Day 2026`. */
function yearLast(name: string): string {
  const words = name.split(' ');
  const at = words.findIndex((word) => /^20\d\d$/.test(word));

  return at === -1 ? name : [...words.toSpliced(at, 1), words[at]].join(' ');
}

/**
 * Every background's name by its number in the `LocationCard` enum, read off the enum's own name since nothing else
 * names one: `LC_2024_MLB_015` is `MLB 15 2024`, and `LC_SPECIALBACKGROUND_2026_COMMUNITYDAY` is `Community Day 2026`,
 * the year last wherever the card puts it. A card numbered `1` that no other card shares the rest of its name with
 * drops the number, which says nothing there: `LC_2023_NYC_GOFEST_001` is `NYC GO Fest 2023`. A card in `CARD_NAMES`
 * takes its name from there instead, its year moved last too.
 *
 * Every name is one card's alone, so Search can tell the backgrounds apart by name: a name read off two cards is given
 * the later card's number, as `LC_SPECIALBACKGROUND_2025_S18` and `…_SEASON18` both read `Season 18 Might and Mastery
 * 2025`, and the second is `Season 18 Might and Mastery 2025 (#110)`.
 */
export function backgroundNamesOf(typings: string): Record<number, string> {
  const named = [...locationCardsOf(typings)].map(([card, number]) => {
    const whole = CARD_NAMES[card];

    if (whole !== undefined) {
      return [number, whole] as const;
    }

    const bare = card.replace(/^LC_(SPECIAL_?BACKGROUND_)?/, '');

    // A `LATW` card ends in a species, spelled as the species is: `2026_LATW_HO_OH` comes out `LATW Ho-Oh 2026`.
    const [, before = bare, species] = /^(.*_LATW)_(.+)$/.exec(bare) ?? [];
    const words = before.split('_').map(cardWord);

    return [number, [...words, ...(species === undefined ? [] : [nameOf(species)])].join(' ')] as const;
  });

  // How many cards share each name but its last number, `2024 MLB` sixteen of them, before the year moves.
  const stems = new Map<string, number>();

  for (const [, name] of named) {
    const stem = name.replace(/ \d+$/, '');

    stems.set(stem, (stems.get(stem) ?? 0) + 1);
  }

  const names: Record<number, string> = {};

  const taken = new Set<string>();

  for (const [number, name] of named.toSorted(([one], [two]) => one - two)) {
    const stem = name.slice(0, -2);
    const short = yearLast(name.endsWith(' 1') && stems.get(stem) === 1 ? stem : name);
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
 * one off its icon, so the two meet: `JAN_2020_NOEVOLVE = 11` is `Jan 2020`, unable to evolve.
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
export function fromProtocol<T>(read: (typings: string) => T): T {
  const path = createRequire(import.meta.url).resolve(PROTOS);

  try {
    return read(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`${path}: ${said(error)}`, { cause: error });
  }
}
