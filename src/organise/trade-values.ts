/**
 * What a Pokémon is worth in a trade, as a list of searches in the Search page's own language, each with a trade value.
 * A Pokémon has the highest value whose search finds it, and none where no search does, so that what the list lacks can
 * be shown to the reader rather than guessed at. That is why each search names its species, and none finds every shiny,
 * costume or background there is.
 *
 * The first draft came from the [r/PokemonGoTrade value reference](https://pogotrades.github.io/) as its author last
 * updated it, on 16 August 2025: 3.5 moons or more is high, 2 to 3 is medium and 1 to 1.5 is low. It is one trader's
 * opinion, and nothing fetches it again, so costumes and backgrounds newer than that have to be added here by hand.
 *
 * To add one, write the search in the Search box, check the Pokémon it finds and put it here beside the others of its
 * category, under the reference's name for that. `trade-values.test.ts` fails on a name the game data does not have.
 *
 * - `+caterpie` is the species with all it evolves from and into, since the reference rates a line by the stage that is
 *   caught. A line whose stages are rated apart needs `species("Pichu")` for the higher. A bare `pichu` would find
 *   nicknames too.
 * - A line stands under one category where two rate it the same, as a regional form and the ordinary one mostly do.
 * - A costume or a background goes in quotes, so that `costume("Anniversary")` leaves out `Anniversary 2022`.
 * - Shadows, Mythicals, fused Pokémon, Crowned Zacian and Zamazenta, Zygarde and Eternatus are left out, as the game
 *   puts none of them up for a Remote Trade. So every search has `!shadow` or `purified`, and one for a species that
 *   can be fused or crowned has its form, since `+kyurem` finds Black Kyurem too.
 */

import type { Verdict } from '../search/judge.js';
import { read } from '../search/parse.js';
import { group, type Node } from '../search/tree.js';
import type { Row } from '../inventory/snapshot.mts';

export type TradeValue = 'high' | 'medium' | 'low';

/** Nothing about it that the reference would rate it apart for. */
const ORDINARY = '!costume & !background & !dynamax & !gigantamax & !shadow';

const PLAIN_SHINY = `shiny & ${ORDINARY}`;

/** One the reference shows as not shiny, most often since its shiny was not out: that would be worth more. */
const REGULAR = `!shiny & ${ORDINARY}`;

/** Its Legendary and Semi-Regional Legendary categories, which it rates by how they were caught. */
const SHINY_LEGENDARY = `${PLAIN_SHINY} &
  +articuno,+zapdos,+moltres,+mewtwo,+raikou,+entei,+suicune,+lugia,+ho-oh,+regirock,+regice,+registeel,+latias,+latios,
  +kyogre,+groudon,+rayquaza,+dialga,+palkia,+heatran,+regigigas,+giratina,+cresselia,+cobalion,+terrakion,+virizion,
  +tornadus,+thundurus,+reshiram,+zekrom,+landorus,(+kyurem & form(normal)),+xerneas,+yveltal,+tapu koko,+tapu lele,
  +tapu bulu,+tapu fini,+nihilego,+buzzwole,+pheromosa,+xurkitree,+celesteela,+kartana,+guzzlord,
  (+necrozma & form(normal)),+stakataka,+blacephalon,(+zacian,+zamazenta & form(hero)),+regieleki,+regidrago`;

export const TRADE_VALUES: readonly { search: string; value: TradeValue }[] = [
  // Anomaly. The first Detective Pikachu, a hat on a Pikachu of the wrong gender, a shiny Gardevoir in a costume and
  // the Lugia of GO Fest 2017, which looks like any other. Its Stakataka and Blacephalon are with the Global Raid
  // Background.
  {
    value: 'high',
    search: `shiny & !shadow & !background & (
      (+pikachu & (
        (costume("Feb 2019") & year2019),
        (costume("GO Tour 2023 Hat") & female),
        (costume("GO Tour 2023 Bandana") & male))),
      (species("Gardevoir") & costume("GO Fest 2021")))`,
  },
  { value: 'high', search: '!shadow & !background & +lugia & costume("One Year Anniversary")' },

  // Nightcap Snorlax
  { value: 'high', search: 'shiny & !shadow & !background & +snorlax & costume("Nightcap")' },

  // Rotom
  { value: 'high', search: `${PLAIN_SHINY} & +rotom & form("Normal")` },
  { value: 'low', search: `${REGULAR} & +rotom & form("Frost"),form("Heat"),form("Mow"),form("Wash")` },

  // Non-Pokemon Collaboration
  { value: 'high', search: 'shiny & !shadow & !background & +pikachu & costume("Fall 2018"),costume("May 2019")' },

  // Ticket Raid Background (Old)
  { value: 'high', search: 'shiny & !shadow & +kyogre,+groudon & background("Las Vegas GO Tour 2023")' },
  { value: 'high', search: 'shiny & !shadow & +latias,+latios & background("Jeju Air Adventures 2023")' },
  {
    value: 'high',
    search: `shiny & !shadow & +rayquaza,+cresselia,+xerneas,+yveltal &
      background("Osaka GO Fest 2023"),background("London GO Fest 2023"),background("NYC GO Fest 2023")`,
  },
  { value: 'high', search: 'shiny & !shadow & +dialga,+palkia & background("Los Angeles GO Tour 2024")' },

  // Hatched Costumes (Old)
  {
    value: 'high',
    search: `shiny & !shadow & !background & species("Pichu") &
      costume("One Year Anniversary"),costume("Winter 2018"),costume("New Year's Hat"),costume("Holiday 2016")`,
  },

  // Apex
  { value: 'high', search: '+lugia,+ho-oh & form("Apex") & purified' },

  // Clone
  { value: 'high', search: '!shadow & !background & +bulbasaur,+charmander,+squirtle,+pikachu & costume("Clone")' },

  // Wild Costumes (Old)
  {
    value: 'high',
    search: `shiny & !shadow & !background & (
      (+bulbasaur,+charmander,+squirtle & costume("Fall 2019")),
      (species("Pikachu") &
        costume("One Year Anniversary"),costume("Kanto 2020"),costume("Johto 2020"),costume("Hoenn 2020"),
        costume("Sinnoh 2020"),costume("Anniversary"),costume("World Cap"),costume("Winter 2020")),
      (+slowpoke & costume("2020 Glasses")),
      (+sableye & costume("Litwick Hat")))`,
  },

  // Wild Legendary. A raid, research or GO Battle League gives one at level 15 or more, so a lower one was wild. Latias
  // and Latios are worth no more wild than any other way.
  {
    value: 'high',
    search: `${PLAIN_SHINY} & +articuno,+zapdos,+moltres,+raikou,+entei,+suicune & !form(galarian) & level(-14.5)`,
  },

  // GO Fest Costume (Old)
  { value: 'high', search: 'shiny & !shadow & !background & +ponyta,+zigzagoon & costume("GO Fest 2021")' },
  {
    value: 'medium',
    search: `!shadow & !background & (
      (shiny & +bulbasaur,+charmander,+squirtle & costume("Spring 2020")),
      (shiny & +pikachu & costume("GO Fest 2021")),
      (!shiny & species("Gardevoir"),species("Flygon") & costume("GO Fest 2021")))`,
  },

  // Cosplay Pikachu
  {
    value: 'high',
    search: 'shiny & !shadow & !background & +pikachu & costume("Libre"),costume("Pop Star"),costume("Rock Star")',
  },
  { value: 'medium', search: '!shiny & !shadow & !background & +pikachu & costume("Doctor")' },

  // Non-Wild Costume (Old)
  {
    value: 'high',
    search: `shiny & !shadow & !background & (
      (+pikachu & costume("Fall 2019")),
      (species("Gengar") & costume("Halloween 2020")))`,
  },

  // Explorer Eevee, with whichever City Safari's background
  { value: 'high', search: 'shiny & !shadow & +eevee & costume("May 2023") & background' },

  // Ticket Background (Regional) and (Global)
  {
    value: 'high',
    search: `!shadow & species("Solgaleo"),species("Lunala") &
      background("Sendai GO Fest 2024"),background("Madrid GO Fest 2024"),background("NYC GO Fest 2024"),
      background("Global GO Fest Radiance 2024"),background("Global GO Fest Umbra 2024")`,
  },

  // Ticket Community Day Background
  {
    value: 'high',
    search: 'shiny & !shadow & +porygon,+cyndaquil,+bagon,+beldum & background("December Community Day Recap 2024")',
  },

  // Ticket Raid Background (New)
  {
    value: 'high',
    search: `shiny & !shadow & +latias,+latios &
      background("Bali Air Adventures 2024"),background("Surabaya Air Adventures 2024"),
      background("Yogyakarta Air Adventures 2024"),background("Jakarta Air Adventures 2024")`,
  },
  {
    value: 'high',
    search: `!shadow &
      (shiny & +nihilego,+buzzwole,+pheromosa,+xurkitree,+kartana,+guzzlord,(+necrozma & form(normal))),
      +stakataka,+blacephalon &
      background("Sendai GO Fest 2024"),background("Madrid GO Fest 2024"),background("NYC GO Fest 2024")`,
  },
  { value: 'high', search: 'shiny & !shadow & +dialga,+palkia,+toxtricity & background("Fukuoka GO Wild Area 2024")' },
  {
    value: 'high',
    search: `shiny & !shadow & +reshiram,+zekrom,(+kyurem & form(normal)) &
      background("New Taipei City GO Tour 2025"),background("Los Angeles GO Tour 2025")`,
  },
  {
    value: 'high',
    search: `!shadow & (shiny & +zacian,+zamazenta & form(hero)),species("Rillaboom") &
      background("Osaka GO Fest 2025")`,
  },

  // Regional Costumes: the Saree, the Kurta and the Jersey
  {
    value: 'high',
    search: `shiny & !shadow & !background & +pikachu &
      costume("Diwali 2024"),costume("Kurta"),costume("Indonesia 2025")`,
  },

  // Adventure Effect. Without the move, it is with the other Legendaries.
  { value: 'high', search: `${PLAIN_SHINY} & +dialga,+palkia & form("Origin") & adventureeffect` },

  // Baseball Background. The game has a card for each of the 30 teams, and the reference rates the nine that were out.
  {
    value: 'high',
    search: `shiny & !shadow & !costume & species("Pikachu") &
      background("MLB Miami Marlins 2024"),background("MLB Seattle Mariners 2024"),
      background("MLB Cleveland Guardians 2025"),background("MLB Tampa Bay Rays 2025"),
      background("MLB Milwaukee Brewers 2025"),background("MLB Washington Nationals 2025"),
      background("MLB Arizona Diamondbacks 2025"),background("MLB Chicago White Sox 2025"),
      background("MLB Baltimore Orioles 2025")`,
  },

  // Global Raid Background
  {
    value: 'high',
    search: `!shadow &
      (shiny &
        +nihilego,+buzzwole,+pheromosa,+xurkitree,+celesteela,+kartana,+guzzlord,(+necrozma & form(normal))),
      +stakataka,+blacephalon & background("Global GO Fest Ultra Wormhole 2024")`,
  },
  {
    value: 'high',
    search: 'shiny & !shadow & +kyogre,+groudon,+dialga,+palkia,+toxtricity & background("Global GO Wild Area 2024")',
  },
  {
    value: 'high',
    search: `shiny & !shadow & +cobalion,+terrakion,+virizion,+tornadus,+thundurus,+landorus,+reshiram,+zekrom,
      (+kyurem & form(normal)) &
      background("Global GO Tour Black 2025"),background("Global GO Tour White 2025")`,
  },

  // Armored Mewtwo
  { value: 'medium', search: '!shiny & !shadow & !background & +mewtwo & costume("Armored")' },

  // Team Leader Costume, with a background or none
  {
    value: 'medium',
    search: `shiny & !shadow & (
      (+ponyta & costume("Spring 2023 Valor")),
      (+lapras & costume("Spring 2023 Mystic")),
      (+elekid & costume("Spring 2023 Instinct")))`,
  },

  // Special Research Background (Global)
  {
    value: 'medium',
    search: `shiny & !shadow & !costume & (
      (+snivy,+tepig,+oshawott & background("Global GO Tour Black 2025"),background("Global GO Tour White 2025")),
      (+meditite,+stunky,+mareanie,+charcadet & background(Might and Mastery)))`,
  },

  // City Safari
  { value: 'medium', search: `${PLAIN_SHINY} & +skiddo,+mudbray` },

  // Special Research Legendary
  { value: 'medium', search: `${REGULAR} & species("Cosmog"),species("Poipole"),species("Kubfu")` },

  // True Regional. Galarian Mr. Mime, Mime Jr. and Galarian Corsola, each in another category, are rated the same.
  {
    value: 'medium',
    search: `${PLAIN_SHINY} & (species("Farfetch'd") & !form(galarian)),(+tauros & !form(paldean)),+kangaskhan,
      +mr. mime,+heracross,+corsola,+torkoal,+tropius,+relicanth,+pachirisu,+chatot,+carnivine,+maractus,+sigilyph,
      +bouffalant`,
  },
  { value: 'medium', search: `${REGULAR} & +hawlucha,+klefki,+comfey,+stonjourner` },

  // Field Research Background, (Paid), (Regional) and (Global)
  {
    value: 'medium',
    search: `shiny & !shadow & (
      (+pikachu & costume("Safari 2020") & background("Incheon Safari Zone 2024")),
      (+pikachu & costume("April 2020") & background("Cherry Blossom Festival 2025")),
      (!costume & +skiddo & background("Incheon Safari Zone 2024")),
      (!costume & +deerling & background("Cherry Blossom Festival 2025")),
      (!costume & background("Global Enigma 2025") &
        +purrloin,+pidove,+roggenrola,+woobat,+timburr,+tympole,+sandile,+darumaka,+scraggy,+sigilyph,+zorua,+joltik,
        +ferroseed,+klink))`,
  },

  // Gigantamax
  {
    value: 'medium',
    search: `shiny & !shadow & !costume & !background & gigantamax &
      +bulbasaur,+charmander,+squirtle,+caterpie,+machop,+gastly,+krabby,+lapras,+snorlax,+toxel`,
  },

  // Wild Costume (Medium)
  {
    value: 'medium',
    search: `shiny & !shadow & !background & (
      (+pikachu &
        costume("Jan 2023"),costume("New Year's Hat"),costume("November 2018"),costume("Spring 2023"),
        costume("Holiday 2016")),
      (+cubone & costume("Fall 2023")),
      (+eevee & costume("Spring 2023")),
      (+turtwig,+chimchar,+piplup & costume("Dawn's Hat"),costume("Lucas's Hat")))`,
  },

  // Wild Area Costumes
  { value: 'medium', search: 'shiny & !shadow & !background & +snorlax & costume("GO Wild Area 2024")' },

  // WCS Pikachus, with a background or none
  {
    value: 'medium',
    search: `shiny & !shadow & +pikachu &
      costume("World Championships 2022"),costume("World Championships 2023"),costume("World Championships 2024"),
      costume("World Championships 2025")`,
  },

  // Pokemon Crossover. Detective Pikachu's hat in 2023 is a costume of its own.
  {
    value: 'medium',
    search: `!shadow & !background & +pikachu & costume("Feb 2019"),(shiny &
      costume("Detective Hat"),costume("Adventure Hat 2020"),costume("TCG 2022"),costume("Horizons"))`,
  },

  // Hatched Costume (New)
  {
    value: 'medium',
    search: `shiny & !shadow & !background & (
      (+pikachu &
        costume("Halloween 2017"),costume("Anniversary"),costume("Summer 2018"),costume("Spring 2023"),
        costume("November 2018")),
      (+togepi & costume("April 2020")),
      (+smoochum & costume("Fall 2020")),
      (+happiny & costume("November 2018")))`,
  },

  // Non-Wild Costume (New)
  {
    value: 'medium',
    search: `shiny & !shadow & !background & (
      (+rattata,+nidoran♂,+gastly,+wobbuffet & costume("Jan 2020")),
      (+lapras & costume("Scarf")),
      (+dratini & costume("Fall 2023")),
      (+slakoth & costume("Summer 2024")),
      (+spheal,+eevee & costume("Holiday 2021")),
      (+shinx & costume("Fall 2020")),
      (+dedenne & costume("Winter 2024")))`,
  },

  // Dynamax. The reference shows Grookey, Scorbunny and Sobble as not shiny, since their shiny was not out, but a
  // regular one is as common as any other in Max Battles.
  {
    value: 'medium',
    search: `shiny & !shadow & !costume & !background & dynamax &
      +bulbasaur,+charmander,+squirtle,+caterpie,+machop,+gastly,+krabby,+chansey,+articuno,+zapdos,+moltres,+raikou,
      +entei,+suicune,+sableye,+beldum,+pidove,+drilbur,+darumaka,+cryogonal,+passimian,+grookey,+scorbunny,+sobble,
      +skwovet,+wooloo,+toxel,+falinks`,
  },

  // Unown
  { value: 'medium', search: `${PLAIN_SHINY} & +unown` },
  { value: 'medium', search: `${REGULAR} & +unown & form("K"),form("Q"),form("W"),form("Z")` },

  // Flying Pikachu
  { value: 'high', search: 'shiny & !shadow & !background & +pikachu & costume("Flying 5th Anniversary")' },
  {
    value: 'medium',
    search: `shiny & !shadow & !background & +pikachu &
      costume("Flying 01"),costume("Flying 02"),costume("Flying 03"),costume("Flying 04"),costume("Flying Okinawa"),
      costume("4th Anniversary Balloons")`,
  },

  // Stamp Rally Backgrounds
  {
    value: 'medium',
    search: 'shiny & !shadow & !costume & +bulbasaur,+charmander,+squirtle,+pikachu & background(Osaka Event)',
  },

  // Free Community Day Background
  {
    value: 'medium',
    search: `shiny & !shadow & !costume & (
      (background("December Community Day Recap 2024") &
        +mankey,+bellsprout,+ponyta,+chansey,+sewaddle,+tynamo,+goomy,+rowlet,+litten,+popplio,+bounsweet),
      (background("Season 17 Dual Destiny 2025") & +ralts,+karrablast,+shelmet,+sprigatito),
      (background(Might and Mastery) & +machop,+totodile,+vanillite,+fuecoco,+pawmi))`,
  },

  // Rare Wild Costume
  {
    value: 'medium',
    search: `shiny & !shadow & !background & (
      (+nidoran♀,+nidoran♂ & costume("Royal")),
      (+gastly & costume("Fall 2022"),costume("Fall 2023")),
      (+drifloon & costume("Halloween 2021")))`,
  },

  // Legendary and Semi-Regional Legendary. The Galarian Legendary Birds are rated as one from a raid.
  { value: 'high', search: `research,gbl & !form(galarian) & ${SHINY_LEGENDARY}` },
  { value: 'medium', search: SHINY_LEGENDARY },

  // Lake Trio
  { value: 'medium', search: `${PLAIN_SHINY} & +uxie,+mesprit,+azelf` },

  // Shirt Pikachu
  {
    value: 'medium',
    search: `shiny & !shadow & !background & +pikachu &
      costume("T-shirt 01"),costume("T-shirt 02"),costume("T-shirt 03"),costume("Jeju"),costume("Kariyushi")`,
  },

  // GO Tour Costume
  {
    value: 'medium',
    search: `shiny & !shadow & !background & +pikachu &
      costume("GO Tour 2023 Bandana"),costume("GO Tour 2023 Hat"),costume("Lucas's Hat"),costume("Dawn's Hat"),
      costume("Rei's Cap"),costume("Akari's Kerchief"),costume("Hilbert's Hat"),costume("Hilda's Hat"),
      costume("Nate's Visor"),costume("Rosa's Visor")`,
  },

  // GO Fest Costume (New)
  {
    value: 'medium',
    search: `shiny & !shadow & !background & (
      (+pikachu &
        costume("GO Fest 2022"),costume("Malachite Crown"),costume("Aquamarine Crown"),costume("Quartz Crown"),
        costume("Pyrite Crown"),costume("Amethyst Crown"),costume("GO Fest 2025 Monocle Blue"),
        costume("GO Fest 2025 Monocle Red"),costume("GO Fest 2025 Monocle Yellow")),
      (+pikachu,+eevee & costume("Sun Crown"),costume("Moon Crown")),
      (+eevee & costume("Day Scarf"),costume("Night Scarf")),
      (+aerodactyl & costume("Summer 2023")),
      (+snorlax & costume("GO Fest 2022")),
      (+falinks & costume("GO Fest 2025 Train Conductor")))`,
  },

  // Road Trip Backgrounds
  { value: 'medium', search: 'shiny & !shadow & +pikachu & costume("Summer 2018") & background(Road Trip 2025)' },

  // Wild Costumes (New)
  {
    value: 'medium',
    search: `shiny & !shadow & !background & (
      (+bulbasaur,+charmander,+squirtle,+pikachu,+eevee,+wurmple & costume("Jan 2020")),
      (+pikachu & costume("Halloween 2017"),costume("Safari 2020"),costume("Anniversary 2022")),
      (+squirtle,+pikachu & costume("Summer 2018")),
      (+pikachu,+stantler & costume("Winter 2018")),
      (+chansey,+eevee & costume("November 2018")),
      (+pikachu,+togepi,+buneary & costume("April 2020")),
      (+ralts,+croagunk & costume("Fall 2020")),
      (+delibird,+cubchoo & costume("Winter 2020")),
      (+caterpie,+sneasel,+blitzle & costume("Fashion 2021")),
      (+pikachu,+piplup & costume("Halloween 2021")),
      (+hoothoot & costume("Jan 2022")),
      (+vulpix,+diglett,+duskull,+absol,+pumpkaboo & costume("Fall 2022")),
      (+eevee & costume("Holiday 2022")),
      (+pikachu,+wooper & costume("Fall 2023")),
      (+slowpoke & costume("Hat")),
      (+pikachu,+psyduck & costume("Holiday 2023")),
      (+jigglypuff & costume("Jan 2024")),
      (+cottonee & costume("Spring 2024")),
      (+grimer & costume("Anniversary 2024")))`,
  },

  // Non-Wild Regional Forms
  {
    value: 'medium',
    search: `${PLAIN_SHINY} & (form(galarian) & species("Weezing"),species("Yamask")),species("Runerigus"),
      (form(hisuian) & species("Typhlosion"),species("Samurott"),species("Lilligant"),species("Braviary"),
        species("Avalugg"),species("Decidueye")),
      (+basculin & form("White-Striped"))`,
  },

  // Non-wild Spawns
  {
    value: 'medium',
    search: `${PLAIN_SHINY} & +druddigon,+pancham,+espurr,+rockruff,+turtonator,+drampa,species("Wyrdeer"),+bombirdier,
      +toxel,+charcadet`,
  },

  // Eggs Only, the babies apart from what they grow into
  {
    value: 'medium',
    search: `${PLAIN_SHINY} & species("Pichu"),species("Igglybuff"),species("Smoochum"),species("Wynaut"),
      species("Budew"),species("Happiny"),species("Chingling"),species("Bonsly"),species("Mantyke"),+sandile,+larvesta,
      +salandit`,
  },

  // Hatch Day
  { value: 'low', search: `${PLAIN_SHINY} & +cleffa,+togepi,+tyrogue,+elekid,+magby,+azurill,+munchlax,+riolu` },

  // Limited Shiny, Event Non-Wild, Scatterbug, Kecleon, Spinda and Disguised
  {
    value: 'low',
    search: `${PLAIN_SHINY} & +smeargle,+gimmighoul,+spiritomb,+scatterbug,+kecleon,+spinda,+ditto,
      (+zorua & !form(hisuian))`,
  },

  // Wild Regional Forms, for the one with an ordinary form worth more, then Furfrou and Flabébé
  { value: 'low', search: `${PLAIN_SHINY} & +farfetch'd,+furfrou,+flabébé` },

  // Semi-Regional
  {
    value: 'low',
    search: `${PLAIN_SHINY} & +volbeat,+illumise,+zangoose,+seviper,+lunatone,+solrock,+shellos,+pansage,+pansear,
      +panpour,+throh,+sawk,+basculin,+heatmor,+durant,+oricorio`,
  },

  // Wild Spawns
  {
    value: 'low',
    search: `${PLAIN_SHINY} &
      +caterpie,+pidgey,+rattata,+spearow,+ekans,+nidoran♀,+nidoran♂,+vulpix,+jigglypuff,+zubat,+oddish,+paras,+venonat,
      +diglett,+meowth,+psyduck,+growlithe,+tentacool,+geodude,+magnemite,+doduo,+seel,+grimer,+shellder,+drowzee,
      +krabby,+voltorb,+exeggcute,+cubone,+koffing,+tangela,+horsea,+goldeen,+staryu,+jynx,+pinsir,+omanyte,+kabuto,
      +sentret,+hoothoot,+ledyba,+spinarak,+chinchou,+natu,+sudowoodo,+aipom,+sunkern,+yanma,+murkrow,+misdreavus,
      +wobbuffet,+girafarig,+dunsparce,+gligar,+snubbull,+qwilfish,+shuckle,+slugma,+remoraid,+delibird,+mantine,
      +houndour,+phanpy,+stantler,+miltank,+poochyena,+zigzagoon,+wurmple,+lotad,+taillow,+wingull,+surskit,+shroomish,
      +whismur,+makuhita,+nosepass,+skitty,+aron,+meditite,+electrike,+plusle,+minun,+roselia,+gulpin,+carvanha,
      +wailmer,+numel,+spoink,+cacnea,+barboach,+corphish,+baltoy,+lileep,+anorith,+castform,+shuppet,+chimecho,
      +snorunt,+luvdisc,+bidoof,+kricketot,+cranidos,+shieldon,+burmy,+combee,+buizel,+cherubi,+drifloon,+buneary,
      +glameow,+stunky,+hippopotas,+skorupi,+croagunk,+finneon,+snover,+patrat,+lillipup,+purrloin,+munna,+pidove,
      +blitzle,+woobat,+drilbur,+audino,+tympole,+venipede,+cottonee,+petilil,+darumaka,+dwebble,+scraggy,+yamask,
      +tirtouga,+archen,+trubbish,+minccino,+gothita,+solosis,+ducklett,+deerling,+emolga,+foongus,+frillish,+joltik,
      +ferroseed,+elgyem,+cubchoo,+cryogonal,+stunfisk,+mienfoo,+golett,+pawniard,+rufflet,+vullaby,+bunnelby,+litleo,
      +spritzee,+swirlix,+inkay,+binacle,+skrelp,+clauncher,+helioptile,+tyrunt,+amaura,+dedenne,+carbink,+phantump,
      +pumpkaboo,+bergmite,+yungoos,+crabrawler,+cutiefly,+mareanie,+dewpider,+fomantis,+morelull,+oranguru,+passimian,
      +wimpod,+sandygast,+komala,+togedemaru,+bruxish,+jangmo-o,+skwovet,+wooloo,+falinks,+lechonk,+nymble,+smoliv,
      +wiglett,+cetoddle,+frigibax`,
  },

  // Boosted Wild Spawns. Kleavor is of Scyther's line but does not come from one.
  {
    value: 'low',
    search: `${PLAIN_SHINY} & +onix,+lickitung,species("Scyther"),species("Scizor"),+lapras,+aerodactyl,+pineco,
      +sneasel,+skarmory,+nincada,+sableye,+mawile,+feebas,+absol,+clamperl,+bronzor,+alomomola,+klink`,
  },

  // Community Day
  {
    value: 'low',
    search: `${PLAIN_SHINY} &
      +bulbasaur,+charmander,+squirtle,+weedle,+pikachu,+sandshrew,+mankey,+poliwag,+abra,+machop,+bellsprout,+ponyta,
      +slowpoke,+gastly,+rhyhorn,+chansey,+magikarp,+eevee,+porygon,+dratini,+chikorita,+cyndaquil,+totodile,+mareep,
      +hoppip,+wooper,+teddiursa,+swinub,+larvitar,+treecko,+torchic,+mudkip,+seedot,+ralts,+slakoth,+trapinch,+swablu,
      +duskull,+spheal,+bagon,+beldum,+turtwig,+chimchar,+piplup,+starly,+shinx,+gible,+snivy,+tepig,+oshawott,
      +roggenrola,+timburr,+sewaddle,+vanillite,+karrablast,+tynamo,+litwick,+axew,+shelmet,+deino,+chespin,+fennekin,
      +froakie,+fletchling,(+goomy & !form(hisuian)),+noibat,+rowlet,+litten,+popplio,+grubbin,+stufful,+bounsweet,
      +sprigatito,+fuecoco,+pawmi`,
  },

  // Shiny Locked
  {
    value: 'low',
    search: `${REGULAR} & (+sinistea & form("Antique")),(species("Maushold") & form("Family of Three")),
      (+enamorus & form("Incarnate")),+varoom`,
  },
];

/** Every value from the highest down, with one search of all its entries, so a Pokémon is asked of no entry twice. */
const RANKED = (['high', 'medium', 'low'] as const).map((value) => {
  const entries = TRADE_VALUES.filter((entry) => entry.value === value);

  return {
    value,
    any: group(
      'any',
      entries.flatMap(({ search }) => read(search).tree ?? []),
    ),
  };
});

/**
 * The highest value whose search `judge` answers `yes` for, or null for a Pokémon that no search finds.
 *
 * It is asked of the Pokémon without its tags. A word such as `shadow` finds a tag of that name as well, and a tag can
 * say what a Pokémon is not, as `Shadow` does on one purified since.
 */
export const tradeValueOf =
  (judge: (node: Node, row: Row) => Verdict) =>
  (row: Row): TradeValue | null => {
    const untagged = { ...row, tags: [] };

    return RANKED.find(({ any }) => judge(any, untagged) === 'yes')?.value ?? null;
  };
