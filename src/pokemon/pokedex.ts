import AVAILABILITY from './availability.json' with { type: 'json' };
import CLASSES from './classes.json' with { type: 'json' };
import Pokemon from './pokemon.ts';
import { ALOLA, GALAR, HISUI, PALDEA } from './regions.ts';
import { SPECIES } from './species.ts';

/**
 * The National Pokédex: every species by its constant, in dex order. The species themselves come from `species.ts`, and
 * most of them have nothing more to say here.
 *
 * What `BY_HAND` says of the rest is the forms and regional variants a species comes in, with the flags kept by hand:
 * Regional, Baby and what spawns in the wild. The others are vended and marked below the table, so an entry never says
 * them: a species' class, by `pnpm vend:game-master`, and whether it and each of its regional variants is in the game
 * and has a shiny, by `pnpm vend:availability`. A single form that is not in the game, or has no shiny, where others of
 * its species do is marked on its entry all the same, as Rotom's are.
 *
 * Its own imports name the `.ts` file, so that `scripts/vend-availability.mts` can import it under Node.
 */
const POKEMON: Readonly<Record<string, Pokemon>> = Object.fromEntries(
  SPECIES.map(({ constant, dex }) => [constant, new Pokemon(dex).as(constant)]),
);

/** The costumes with no shiny out, each by its `CostumeIcon.icon`. */
export const SHINYLESS_COSTUMES: readonly string[] = AVAILABILITY.shinylessCostumes;

/**
 * A species by its constant, for code that names one. A misspelling throws rather than answering undefined, so it stops
 * the module that made it from loading, where a lookup in `POKEMON` would leave the species out and say nothing.
 */
export function speciesNamed(constant: string): Pokemon {
  const species = POKEMON[constant];

  if (species === undefined) {
    throw new Error(`no species is called ${constant}`);
  }

  return species;
}

const BY_HAND: Readonly<Record<string, (species: Pokemon) => void>> = {
  // Generation 1
  RATTATA: (species) => species.addRegion(ALOLA),
  RATICATE: (species) => species.addRegion(ALOLA),
  RAICHU: (species) => species.addRegion(ALOLA),
  SANDSHREW: (species) => species.addRegion(ALOLA),
  SANDSLASH: (species) => species.addRegion(ALOLA),
  VULPIX: (species) => species.addRegion(ALOLA),
  NINETALES: (species) => species.addRegion(ALOLA),
  DIGLETT: (species) => species.addRegion(ALOLA),
  DUGTRIO: (species) => species.addRegion(ALOLA),
  MEOWTH: (species) => species.addRegions(ALOLA, GALAR),
  PERSIAN: (species) => species.addRegion(ALOLA),
  GROWLITHE: (species) => species.addRegion(HISUI),
  ARCANINE: (species) => species.addRegion(HISUI),
  GEODUDE: (species) => species.addRegion(ALOLA),
  GRAVELER: (species) => species.addRegion(ALOLA),
  GOLEM: (species) => species.addRegion(ALOLA),
  PONYTA: (species) => species.addRegion(GALAR),
  RAPIDASH: (species) => species.addRegion(GALAR),
  SLOWPOKE: (species) => species.addRegion(GALAR),
  SLOWBRO: (species) => species.addRegion(GALAR),
  FARFETCHD: (species) => species.isRegional().addRegion(GALAR).isNotRegional(),
  GRIMER: (species) => species.addRegion(ALOLA),
  MUK: (species) => species.addRegion(ALOLA),
  VOLTORB: (species) => species.addRegion(HISUI),
  ELECTRODE: (species) => species.addRegion(HISUI),
  EXEGGUTOR: (species) => species.addRegion(ALOLA),
  MAROWAK: (species) => species.addRegion(ALOLA),
  WEEZING: (species) => species.addRegion(GALAR).doesNotSpawn(),
  KANGASKHAN: (species) => species.isRegional(),
  MR_MIME: (species) => species.isRegional().addRegion(GALAR).isNotRegional().doesNotSpawn(),
  TAUROS: (species) =>
    species.isRegional().withRegion(PALDEA).doesNotSpawn().addForms('COMBAT_BREED', 'BLAZE_BREED', 'AQUA_BREED'),
  ARTICUNO: (species) => species.addRegion(GALAR),
  ZAPDOS: (species) => species.addRegion(GALAR),
  MOLTRES: (species) => species.addRegion(GALAR),

  // Generation 2
  TYPHLOSION: (species) => species.addRegion(HISUI).doesNotSpawn(),
  PICHU: (species) => species.isBaby(),
  CLEFFA: (species) => species.isBaby(),
  IGGLYBUFF: (species) => species.isBaby(),
  TOGEPI: (species) => species.isBaby(),
  WOOPER: (species) => species.addRegion(PALDEA),
  SLOWKING: (species) => species.doesNotSpawn().addRegion(GALAR),
  UNOWN: (species) =>
    species.addForms(
      'A',
      'B',
      'C',
      'D',
      'E',
      'F',
      'G',
      'H',
      'I',
      'J',
      'K',
      'L',
      'M',
      'N',
      'O',
      'P',
      'Q',
      'R',
      'S',
      'T',
      'U',
      'V',
      'W',
      'X',
      'Y',
      'Z',
      'EXCLAMATION_MARK',
      'QUESTION_MARK',
    ),
  QWILFISH: (species) => species.addRegion(HISUI),
  HERACROSS: (species) => species.isRegional(),
  SNEASEL: (species) => species.addRegion(HISUI),
  CORSOLA: (species) => species.isRegional().addRegion(GALAR).isNotRegional().doesNotSpawn(),
  SMEARGLE: (species) => species.doesNotSpawn(),
  TYROGUE: (species) => species.isBaby(),
  SMOOCHUM: (species) => species.isBaby(),
  ELEKID: (species) => species.isBaby(),
  MAGBY: (species) => species.isBaby(),

  // Generation 3
  ZIGZAGOON: (species) => species.addRegion(GALAR),
  LINOONE: (species) => species.addRegion(GALAR),
  SHEDINJA: (species) => species.doesNotSpawn(),
  AZURILL: (species) => species.isBaby(),
  VOLBEAT: (species) => species.isRegional(),
  ILLUMISE: (species) => species.isRegional(),
  TORKOAL: (species) => species.isRegional(),
  SPINDA: (species) =>
    species
      .doesNotSpawn()
      .addForms(
        'PATTERN_1',
        'PATTERN_2',
        'PATTERN_3',
        'PATTERN_4',
        'PATTERN_5',
        'PATTERN_6',
        'PATTERN_7',
        'PATTERN_8',
        'PATTERN_9',
      )
      .addForms(
        'PATTERN_10',
        'PATTERN_11',
        'PATTERN_12',
        'PATTERN_13',
        'PATTERN_14',
        'PATTERN_15',
        'PATTERN_16',
        'PATTERN_17',
        'PATTERN_18',
        'PATTERN_19',
        'PATTERN_20',
      )
      .isNotReleased(),
  ZANGOOSE: (species) => species.isRegional(),
  SEVIPER: (species) => species.isRegional(),
  LUNATONE: (species) => species.isRegional(),
  SOLROCK: (species) => species.isRegional(),
  CASTFORM: (species) => species.addForms('NORMAL', 'SUNNY', 'RAINY', 'SNOWY'),
  KECLEON: (species) => species.doesNotSpawn(),
  TROPIUS: (species) => species.isRegional(),
  WYNAUT: (species) => species.isBaby(),
  RELICANTH: (species) => species.isRegional(),
  DEOXYS: (species) => species.addForms('NORMAL', 'ATTACK', 'DEFENSE', 'SPEED'),

  // Generation 4
  BUDEW: (species) => species.isBaby(),
  BURMY: (species) => species.addForms('PLANT_CLOAK', 'SANDY_CLOAK', 'TRASH_CLOAK'),
  WORMADAM: (species) => species.addForms('PLANT_CLOAK', 'SANDY_CLOAK', 'TRASH_CLOAK'),
  PACHIRISU: (species) => species.isRegional(),
  CHERRIM: (species) => species.addForms('OVERCAST', 'SUNSHINE'),
  SHELLOS: (species) => species.isRegional().addForms('WEST_SEA', 'EAST_SEA'),
  GASTRODON: (species) => species.isRegional().addForms('WEST_SEA', 'EAST_SEA'),
  CHINGLING: (species) => species.isBaby(),
  BONSLY: (species) => species.isBaby(),
  MIME_JR: (species) => species.isBaby().isRegional(),
  HAPPINY: (species) => species.isBaby(),
  CHATOT: (species) => species.isRegional(),
  SPIRITOMB: (species) => species.doesNotSpawn(),
  MUNCHLAX: (species) => species.isBaby(),
  RIOLU: (species) => species.isBaby(),
  HIPPOPOTAS: (species) => species.addForms('MALE', 'FEMALE'),
  HIPPOWDON: (species) => species.addForms('MALE', 'FEMALE'),
  CARNIVINE: (species) => species.isRegional(),
  MANTYKE: (species) => species.isBaby(),
  ROTOM: (species) =>
    species.doesNotSpawn().addForms('NORMAL', 'WASH').addForms('HEAT', 'FROST', 'MOW', 'FAN').isNotShinyEligible(),
  UXIE: (species) => species.doesSpawn().isRegional(),
  MESPRIT: (species) => species.doesSpawn().isRegional(),
  AZELF: (species) => species.doesSpawn().isRegional(),
  DIALGA: (species) => species.addForms('ALTERED_FORME', 'ORIGIN_FORME'),
  PALKIA: (species) => species.addForms('ALTERED_FORME', 'ORIGIN_FORME'),
  GIRATINA: (species) => species.addForms('ALTERED_FORME', 'ORIGIN_FORME'),
  SHAYMIN: (species) => species.addForms('LAND_FORME', 'SKY_FORME'),
  ARCEUS: (species) =>
    species.addForms(
      'NORMAL',
      'BUG',
      'DARK',
      'DRAGON',
      'ELECTRIC',
      'FAIRY',
      'FIGHTING',
      'FIRE',
      'FLYING',
      'GHOST',
      'GRASS',
      'GROUND',
      'ICE',
      'POISON',
      'PSYCHIC',
      'ROCK',
      'STEEL',
      'WATER',
    ),

  // Generation 5
  SAMUROTT: (species) => species.addRegion(HISUI).doesNotSpawn(),
  PANSAGE: (species) => species.isRegional(),
  SIMISAGE: (species) => species.isRegional(),
  PANSEAR: (species) => species.isRegional(),
  SIMISEAR: (species) => species.isRegional(),
  PANPOUR: (species) => species.isRegional(),
  SIMIPOUR: (species) => species.isRegional(),
  THROH: (species) => species.isRegional(),
  SAWK: (species) => species.isRegional(),
  LILLIGANT: (species) => species.addRegion(HISUI).doesNotSpawn(),
  BASCULIN: (species) => species.addForms('RED_STRIPED', 'BLUE_STRIPED').isRegional().addForm('WHITE_STRIPED'),
  DARUMAKA: (species) => species.addRegion(GALAR),
  DARMANITAN: (species) =>
    species
      .addForm('STANDARD_MODE')
      .addForm('ZEN_MODE')
      .isNotReleased()
      .withRegion(GALAR)
      .addForm('STANDARD_MODE')
      .addForm('ZEN_MODE')
      .isNotReleased(),
  MARACTUS: (species) => species.isRegional(),
  SIGILYPH: (species) => species.isRegional(),
  YAMASK: (species) => species.addRegion(GALAR),
  ZORUA: (species) => species.addRegion(HISUI),
  ZOROARK: (species) => species.doesNotSpawn().addRegion(HISUI),
  DEERLING: (species) => species.addForms('SPRING_FORM', 'SUMMER_FORM', 'AUTUMN_FORM', 'WINTER_FORM'),
  SAWSBUCK: (species) => species.addForms('SPRING_FORM', 'SUMMER_FORM', 'AUTUMN_FORM', 'WINTER_FORM'),
  FRILLISH: (species) => species.addForms('MALE', 'FEMALE'),
  JELLICENT: (species) => species.addForms('MALE', 'FEMALE'),
  STUNFISK: (species) => species.addRegion(GALAR),
  BOUFFALANT: (species) => species.isRegional(),
  BRAVIARY: (species) => species.addRegion(HISUI).doesNotSpawn(),
  HEATMOR: (species) => species.isRegional(),
  DURANT: (species) => species.isRegional(),
  LARVESTA: (species) => species.doesNotSpawn(),
  VOLCARONA: (species) => species.doesNotSpawn(),
  TORNADUS: (species) => species.addForms('INCARNATE_FORME', 'THERIAN_FORME'),
  THUNDURUS: (species) => species.addForms('INCARNATE_FORME', 'THERIAN_FORME'),
  LANDORUS: (species) => species.addForms('INCARNATE_FORME', 'THERIAN_FORME'),
  KYUREM: (species) => species.addForms('NORMAL', 'BLACK', 'WHITE'),
  KELDEO: (species) => species.addForms('ORDINARY_FORM', 'RESOLUTE_FORM'),
  MELOETTA: (species) => species.addForm('ARIA_FORME').addForm('PIROUETTE_FORME').isNotReleased(),
  GENESECT: (species) => species.addForms('NORMAL', 'DOUSE_DRIVE', 'SHOCK_DRIVE', 'BURN_DRIVE', 'CHILL_DRIVE'),

  // Generation 6
  SCATTERBUG: (species) => species.doesNotSpawn(),
  SPEWPA: (species) => species.doesNotSpawn(),
  VIVILLON: (species) =>
    species
      .doesNotSpawn()
      .addForms(
        'ICY_SNOW',
        'POLAR',
        'TUNDRA',
        'CONTINENTAL',
        'GARDEN',
        'ELEGANT',
        'MEADOW',
        'MODERN',
        'MARINE',
        'ARCHIPELAGO',
        'HIGH_PLAINS',
        'SANDSTORM',
        'RIVER',
        'MONSOON',
        'SAVANNA',
        'SUN',
        'OCEAN',
        'JUNGLE',
      )
      .addForms('FANCY', 'POKE_BALL')
      .isNotReleased(),
  PYROAR: (species) => species.addForms('MALE', 'FEMALE'),
  FLABEBE: (species) =>
    species
      .addForms('RED_FLOWER', 'YELLOW_FLOWER', 'BLUE_FLOWER')
      .isRegional()
      .addForms('ORANGE_FLOWER', 'WHITE_FLOWER'),
  FLOETTE: (species) =>
    species
      .addForms('RED_FLOWER', 'YELLOW_FLOWER', 'BLUE_FLOWER')
      .isRegional()
      .addForms('ORANGE_FLOWER', 'WHITE_FLOWER'),
  FLORGES: (species) =>
    species
      .addForms('RED_FLOWER', 'YELLOW_FLOWER', 'BLUE_FLOWER')
      .isRegional()
      .addForms('ORANGE_FLOWER', 'WHITE_FLOWER'),
  FURFROU: (species) =>
    species
      .addForm('NATURAL_FORM')
      .addForms(
        'HEART_TRIM',
        'STAR_TRIM',
        'DIAMOND_TRIM',
        'DEBUTANTE_TRIM',
        'MATRON_TRIM',
        'DANDY_TRIM',
        'LA_REINE_TRIM',
        'KABUKI_TRIM',
        'PHARAOH_TRIM',
      )
      .doesNotSpawn(),
  MEOWSTIC: (species) => species.addForms('MALE', 'FEMALE'),
  AEGISLASH: (species) => species.addForm('SHIELD_FORME').addForm('BLADE_FORME').doesNotSpawn(),
  HAWLUCHA: (species) => species.isRegional(),
  SLIGGOO: (species) => species.addRegion(HISUI).doesNotSpawn(),
  GOODRA: (species) => species.addRegion(HISUI).doesNotSpawn(),
  KLEFKI: (species) => species.isRegional(),
  PUMPKABOO: (species) => species.addForms('AVERAGE_SIZE', 'SMALL_SIZE', 'LARGE_SIZE', 'SUPER_SIZE'),
  GOURGEIST: (species) => species.addForms('AVERAGE_SIZE', 'SMALL_SIZE', 'LARGE_SIZE', 'SUPER_SIZE'),
  AVALUGG: (species) => species.addRegion(HISUI).doesNotSpawn(),
  ZYGARDE: (species) => species.addForms('TEN_PERCENT_FORME', 'FIFTY_PERCENT_FORME', 'COMPLETE_FORME'),
  HOOPA: (species) => species.addForms('CONFINED', 'UNBOUND'),

  // Generation 7
  DECIDUEYE: (species) => species.addRegion(HISUI).doesNotSpawn(),
  ORICORIO: (species) => species.isRegional().addForms('BAILE_STYLE', 'POM_POM_STYLE', 'PAU_STYLE', 'SENSU_STYLE'),
  LYCANROC: (species) => species.doesNotSpawn().addForms('MIDDAY_FORM', 'MIDNIGHT_FORM', 'DUSK_FORM'),
  WISHIWASHI: (species) => species.addForm('SOLO_FORM').addForm('SCHOOL_FORM').doesNotSpawn(),
  MUDSDALE: (species) => species.doesNotSpawn(),
  COMFEY: (species) => species.isRegional(),
  PYUKUMUKU: (species) => species.doesNotSpawn(),
  SILVALLY: (species) =>
    species.addForms(
      'NORMAL',
      'BUG',
      'DARK',
      'DRAGON',
      'ELECTRIC',
      'FAIRY',
      'FIGHTING',
      'FIRE',
      'FLYING',
      'GHOST',
      'GRASS',
      'GROUND',
      'ICE',
      'POISON',
      'PSYCHIC',
      'ROCK',
      'STEEL',
      'WATER',
    ),
  MINIOR: (species) => species.addForm('METEOR_FORM').doesNotSpawn().addForm('CORE_FORM'),
  MIMIKYU: (species) => species.addForm('DISGUISED_FORM').addForm('BUSTED_FORM').doesNotSpawn(),
  BUZZWOLE: (species) => species.isRegional(),
  PHEROMOSA: (species) => species.isRegional(),
  XURKITREE: (species) => species.isRegional(),
  CELESTEELA: (species) => species.isRegional(),
  KARTANA: (species) => species.isRegional(),
  NECROZMA: (species) => species.addForms('NORMAL', 'DUSK_MANE', 'DAWN_WINGS').addForm('ULTRA').isNotReleased(),
  STAKATAKA: (species) => species.isRegional(),
  BLACEPHALON: (species) => species.isRegional(),
  MELTAN: (species) => species.doesSpawn(),

  // Generation 8
  TOXEL: (species) => species.isBaby(),
  TOXTRICITY: (species) => species.addForms('AMPED_FORM', 'LOW_KEY_FORM'),
  SINISTEA: (species) => species.addForms('PHONY_FORM', 'ANTIQUE_FORM'),
  POLTEAGEIST: (species) => species.addForms('PHONY_FORM', 'ANTIQUE_FORM'),
  SNOM: (species) => species.doesNotSpawn(),
  FROSMOTH: (species) => species.doesNotSpawn(),
  STONJOURNER: (species) => species.isRegional(),
  EISCUE: (species) => species.addForms('ICE_FACE', 'NOICE_FACE'),
  INDEEDEE: (species) => species.doesNotSpawn().addForms('MALE', 'FEMALE'),
  MORPEKO: (species) => species.doesNotSpawn().addForms('FULL_BELLY_MODE', 'HANGRY_MODE'),
  ZACIAN: (species) => species.addForms('HERO_OF_MANY_BATTLES', 'CROWNED_SWORD'),
  ZAMAZENTA: (species) => species.addForms('HERO_OF_MANY_BATTLES', 'CROWNED_SHIELD'),
  ETERNATUS: (species) => species.addForms('NORMAL', 'ETERNAMAX'),
  URSHIFU: (species) => species.addForms('SINGLE_STRIKE_STYLE', 'RAPID_STRIKE_STYLE'),
  CALYREX: (species) => species.addForms('NORMAL', 'ICE_RIDER', 'SHADOW_RIDER'),
  ENAMORUS: (species) => species.addForms('INCARNATE_FORME', 'THERIAN_FORME'),

  // Generation 9
  OINKOLOGNE: (species) => species.addForms('MALE', 'FEMALE'),
  MAUSHOLD: (species) => species.doesNotSpawn().addForms('FAMILY_OF_THREE', 'FAMILY_OF_FOUR'),
  SQUAWKABILLY: (species) =>
    species.addForms('GREEN_PLUMAGE', 'BLUE_PLUMAGE').isRegional().addForms('YELLOW_PLUMAGE', 'WHITE_PLUMAGE'),
  MASCHIFF: (species) => species.doesNotSpawn(),
  MABOSSTIFF: (species) => species.doesNotSpawn(),
  SHROODLE: (species) => species.doesNotSpawn(),
  GRAFAIAI: (species) => species.doesNotSpawn(),
  BRAMBLIN: (species) => species.doesNotSpawn(),
  BRAMBLEGHAST: (species) => species.doesNotSpawn(),
  FLITTLE: (species) => species.doesNotSpawn(),
  ESPATHRA: (species) => species.doesNotSpawn(),
  PALAFIN: (species) => species.addForms('ZERO_FORM', 'HERO_FORM'),
  TATSUGIRI: (species) => species.isRegional().addForms('CURLY_FORM', 'DROOPY_FORM', 'STRETCHY_FORM'),
  DUDUNSPARCE: (species) => species.doesNotSpawn().addForms('TWO_SEGMENT_FORM', 'THREE_SEGMENT_FORM'),
  GIMMIGHOUL: (species) => species.doesNotSpawn().addForm('ROAMING_FORM').addForm('CHEST_FORM').isNotReleased(),
  GHOLDENGO: (species) => species.doesNotSpawn(),
  POLTCHAGEIST: (species) => species.addForms('COUNTERFEIT_FORM', 'ARTISAN_FORM'),
  SINISTCHA: (species) => species.addForms('UNREMARKABLE_FORM', 'MASTERPIECE_FORM'),
  OGERPON: (species) => species.addForm('TEAL_MASK'),
  TERAPAGOS: (species) => species.addForms('NORMAL_FORM', 'TERASTAL_FORM', 'STELLAR_FORM'),
};

for (const [constant, declare] of Object.entries(BY_HAND)) {
  declare(speciesNamed(constant));
}

// What is vended, by the name each answers to. A species' forms follow it, and only ever lose what is missing here, so
// a form marked on its entry stays as it is marked.
for (const { pokemon } of Object.values(POKEMON).flatMap((species) => species.parts)) {
  const name = String(pokemon);

  pokemon.inEveryForm();

  if (CLASSES.legendary.includes(pokemon.dex)) {
    pokemon.isLegendary();
  }

  if (CLASSES.mythical.includes(pokemon.dex)) {
    pokemon.isMythical();
  }

  if (CLASSES.ultraBeast.includes(pokemon.dex)) {
    pokemon.isUltraBeast();
  }

  if (AVAILABILITY.unreleased.includes(name)) {
    pokemon.isNotReleased();
  }

  if (AVAILABILITY.shinyless.includes(name)) {
    pokemon.isNotShinyEligible();
  }
}

// The dex is fully declared, so freeze it: a builder called from anywhere else now throws rather than quietly mutating
// this shared, exported table (see Pokemon#freeze).
for (const species of Object.values(POKEMON)) {
  species.freeze();
}

export default POKEMON;
