/**
 * A costume title: the name Search shows for a costume, on a card and in its label, in the details, over a results
 * group and in the Search box's list. The game's English text has no name for any costume, so the game master's is the
 * constant in its files with only the capitals changed, `Gofest 2026 Cap Red`, which is shown as
 * `GO Fest 2026 Cap Red`.
 *
 * Only what is shown changes. A row keeps the game master's name, which its picture, its evolutions and the export's
 * own `formName` are looked up by.
 */

import type { Row } from '../tools/inventory/snapshot.mts';
import { remembered } from './kinds.js';

/** The costumes whose name in the game's files says nothing of what is worn. Mewtwo alone has one called `A`. */
const TITLES: Readonly<Record<string, string>> = {
  'A': 'Armored',
  'Copy 2019': 'Clone',
};

/** The words that are run together or cut to initials, as `CARD_WORDS` in `protocol.mts` spells out a background's. */
const WORDS: Readonly<Record<string, string>> = {
  Gofest: 'GO Fest',
  Gotour: 'GO Tour',
  Tcg: 'TCG',
  Tshirt: 'T-shirt',
  Wcs: 'World Championships',
  Wildarea: 'GO Wild Area',
};

/**
 * The letter Sinistea's and Polteageist's costumes start with, for the Antique or Phony form underneath, which the name
 * in front of the costume already says: `A Halloween 2026 01`.
 */
const FORM_LETTER = /^[AP] (?=\p{Letter})/u;

/**
 * A last `01` on a name with a year in it, which says nothing there: `Winter 2026 01`. One after a lone letter stays,
 * nobody having settled what `K 2026 A 01` is.
 */
const FIRST = /^(.*\b20\d\d)( .*[^ ]{2})? 01$/u;

/** The title of the costume the game master calls `name`: `Wildarea 2026 01` is `GO Wild Area 2026`. */
export const costumeTitle = remembered(
  (name) =>
    TITLES[name] ??
    name
      .replace(FORM_LETTER, '')
      .replace(FIRST, '$1$2')
      .split(' ')
      .map((word) => WORDS[word] ?? word)
      .join(' '),
);

/**
 * What `costume(…)` finds a costume by: its title, and the game master's name for it, which a search saved before the
 * titles were shown is written with.
 */
export const costumeSpellings = (name: string): string[] => [costumeTitle(name), name];

/** What an export says of a Pokémon's costume, and of whose it is. */
type Worn = Pick<Row, 'species' | 'costume' | 'costumeEvolves'>;

/**
 * The title of the costume a Pokémon wears, or of each it could be wearing where the export does not settle on one.
 *
 * Pikachu has two costumes the game master calls `Gofest 2022`, so the title of each says what is worn: the flowers,
 * which the export gives by number, or the scarf, which is a form and so has a null `costumeEvolves`.
 */
export function wornTitles({ species, costume, costumeEvolves }: Worn): string[] {
  const titles = (costume ?? []).map(costumeTitle);

  return species === 'Pikachu' && costume?.length === 1 && costume[0] === 'Gofest 2022'
    ? titles.map((title) => `${title} ${costumeEvolves === null ? 'Scarf' : 'Flowers'}`)
    : titles;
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

  return worn.costume?.map((name, at) => [titles[at] ?? name, ...costumeSpellings(name)]) ?? null;
}
