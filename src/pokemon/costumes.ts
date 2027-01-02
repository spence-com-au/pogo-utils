/**
 * A costume title: the name Search shows for a costume, on a card and in its label, in the details, over a results
 * group and in the Search box's list. The game's English text has no name for any costume, so the game master's is the
 * constant in its files with only the capitals changed, `Gofest 2026 Cap Red`, which is shown as
 * `GO Fest 2026 Cap Red`.
 *
 * Only what is shown changes. A row keeps the game master's name, which its picture, its evolutions and the export's
 * own `formName` are looked up by.
 */

import type { Row } from '../inventory/snapshot.mts';
import { remembered } from '../remembered.js';

/**
 * The costumes whose name in the game's files says nothing of what is worn, or says it in a code. Mewtwo alone has one
 * called `A`. Each goes by the name it has in a post on `pokemongo.com` or on Leek Duck, whose pages draw a costume by
 * its icon's file with that name under it, and one that neither settles keeps its code. The event is left out where
 * what is worn says enough, since a card on a phone has room for some 20 letters.
 */
const TITLES: Readonly<Record<string, string>> = {
  '2020': '2020 Glasses',
  '2021': '2021 Glasses',
  '2022': '2022 Glasses',
  'A': 'Armored',
  'Coin A1': '9th Anniversary Coin',
  'Coin A2 2026': '10th Anniversary Coin',
  'Copy 2019': 'Clone',
  'Costume 1': 'World Cap',
  'Costume 2': 'New Year’s Hat',
  'Gems 1 2021': 'Lucas’s Hat',
  'Gems 2 2021': 'Dawn’s Hat',
  'Gofest 2024 Mscarf': 'Night Scarf',
  'Gofest 2024 Mtiara': 'Moon Crown',
  'Gofest 2024 Sscarf': 'Day Scarf',
  'Gofest 2024 Stiara': 'Sun Crown',
  'Gotour 2024 A': 'Lucas’s Hat',
  'Gotour 2024 A 02': 'Dawn’s Hat',
  'Gotour 2024 B': 'Rei’s Cap',
  'Gotour 2024 B 02': 'Akari’s Kerchief',
  'Gotour 2025 A': 'Hilbert’s Hat',
  'Gotour 2025 A 02': 'Hilda’s Hat',
  'Gotour 2025 B': 'Nate’s Visor',
  'Gotour 2025 B 02': 'Rosa’s Visor',
  'Gotour 2026 A': 'Red’s Hat',
  'Gotour 2026 A 02': 'Leaf’s Hat',
  'Gotour 2026 B': 'Ethan’s Hat',
  'Gotour 2026 B 02': 'Lyra’s Hat',
  'Gotour 2026 C': 'Calem’s Hat',
  'Gotour 2026 C 02': 'Serena’s Hat',
  'K 2026 A 01': 'Hanbok',
  'Pxp 2026': 'Cosmog-themed Spacesuit',
  'Spring 2026 A': 'Spring 2026 Cap',
  'Spring 2026 B': 'Spring 2026 Hat',
  'Summer 2023 A': 'Malachite Crown',
  'Summer 2023 B': 'Aquamarine Crown',
  'Summer 2023 C': 'Quartz Crown',
  'Summer 2023 D': 'Pyrite Crown',
  'Summer 2023 E': 'Amethyst Crown',
  'Vs 2019': 'Libre',
};

/**
 * The names the game's files give to one costume on some species and to another on others, with the title of the one
 * each species wears, as Leek Duck's shiny checklist tells them apart.
 */
const TITLES_BY_SPECIES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'Costume 2020': {
    Gengar: 'Halloween 2020',
    Lapras: 'Scarf',
    Pikachu: '4th Anniversary Balloons',
    Sableye: 'Litwick Hat',
  },
  'Pi': {
    Pikachu: 'Detective Hat',
    Raichu: 'Detective Hat',
    Slowpoke: 'Hat',
  },
};

/** The titles of Pikachu's two costumes the game's files call `Gofest 2022`, each saying what is worn. */
const GOFEST_2022 = { flowers: 'GO Fest 2022 Flowers', scarf: 'GO Fest 2022 Scarf' };

/** The words that are run together or cut short, as `CARD_WORDS` in `protocol.mts` spells out a background's. */
const WORDS: Readonly<Record<string, string>> = {
  Anniv: 'Anniversary',
  Feb: 'February',
  Gofest: 'GO Fest',
  Gotour: 'GO Tour',
  Jan: 'January',
  Philippine: 'Philippines',
  Tcg: 'TCG',
  Tshirt: 'T-shirt',
  Wcs: 'World Championships',
  Wildarea: 'GO Wild Area',
};

/**
 * The form underneath that a costume's name starts with, which the name in front of the costume already says: Antique
 * or Phony for Sinistea's and Polteageist's, as in `A Halloween 2026 01`, and Paldean for Wooper's `Paldea Winter 2026
 * 01`.
 */
const FORM = /^(?:[AP]|Paldea) (?=\p{Letter})/u;

/**
 * A last `01` on a name with a year in it, which says nothing there: `Winter 2026 01`. One after a lone letter stays,
 * as it may have an `02` beside it, which `Gotour 2026 A` has.
 */
const FIRST = /^(.*\b20\d\d)( .*[^ ]{2})? 01$/u;

/** The game master's `name` for a costume in whole words: `Wildarea 2026 01` is `GO Wild Area 2026`. */
const spelledOut = remembered((name) =>
  name
    .replace(FORM, '')
    .replace(FIRST, '$1$2')
    .split(' ')
    .map((word) => WORDS[word] ?? word)
    .join(' '),
);

/** The title of the costume the game master calls `name` on a Pokémon of `species`, null where that is not known. */
export const costumeTitle = (name: string, species: string | null): string =>
  TITLES_BY_SPECIES[name]?.[species ?? ''] ?? TITLES[name] ?? spelledOut(name);

/**
 * What `costume(…)` finds a costume by: its title, and the game master's name for it, in whole words, without a last
 * `01` and as it stands, any of which a search saved before the costume had that title is written with.
 */
export const costumeSpellings = (name: string, species: string | null): string[] => [
  ...new Set([costumeTitle(name, species), spelledOut(name), name.replace(FIRST, '$1$2'), name]),
];

/** The names that have a title of their own above, with every title each has. */
const TITLED = [
  ...Object.entries(TITLES).map(([name, title]) => ({ name, titles: [title] })),
  ...Object.entries(TITLES_BY_SPECIES).map(([name, titles]) => ({ name, titles: Object.values(titles) })),
  { name: 'Gofest 2022', titles: Object.values(GOFEST_2022) },
];

/**
 * What the Search box offers a costume with this title by: the title, and each name in `TITLED` that has it, in whole
 * words, so `costume(go fest 2024` is offered `Day Scarf`, which it finds.
 */
export const titleSpellings = (title: string): string[] => [
  title,
  ...TITLED.filter(({ titles }) => titles.includes(title)).map(({ name }) => spelledOut(name)),
];

/** What an export says of a Pokémon's costume, and of whose it is. */
type Worn = Pick<Row, 'species' | 'costume' | 'costumeEvolves'>;

/**
 * The title of the costume a Pokémon wears, or of each it could be wearing where the export does not settle on one.
 *
 * Of Pikachu's two called `Gofest 2022`, the flowers are given by number and the scarf is a form, which has a null
 * `costumeEvolves`.
 */
export function wornTitles({ species, costume, costumeEvolves }: Worn): string[] {
  return species === 'Pikachu' && costume?.length === 1 && costume[0] === 'Gofest 2022'
    ? [costumeEvolves === null ? GOFEST_2022.scarf : GOFEST_2022.flowers]
    : (costume ?? []).map((name) => costumeTitle(name, species));
}

/**
 * Whether a Pokémon the export gives no costume may be wearing one all the same: its form is one the game master lacks,
 * which could be a new costume or a new regional form.
 */
export const maybeCostumed = ({ costume, unknownForm }: Pick<Row, 'costume' | 'unknownForm'>): boolean =>
  unknownForm && costume?.length === 0;

/** What `costume(…)` finds each costume a Pokémon could be wearing by, or null where the game master names none. */
export function wornSpellings(worn: Worn & Pick<Row, 'unknownForm'>): string[][] | null {
  if (maybeCostumed(worn)) {
    return null;
  }

  const titles = wornTitles(worn);

  return worn.costume?.map((name, at) => [titles[at] ?? name, ...costumeSpellings(name, worn.species)]) ?? null;
}
