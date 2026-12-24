/**
 * A costume title: the name Search shows for a costume, on a card and in its label, in the details, over a results
 * group and in the Search box's list. The game's English text has no name for any costume, so the game master's is the
 * constant in its files with only the capitals changed, `Gofest 2026 Cap Red`, which is shown as
 * `GO Fest 2026 Cap Red`.
 *
 * Only what is shown changes. A row keeps the game master's name, which its picture, its evolutions and the export's
 * own `formName` are looked up by.
 */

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
export const costumeTitle = (name: string): string =>
  TITLES[name] ??
  name
    .replace(FORM_LETTER, '')
    .replace(FIRST, '$1$2')
    .split(' ')
    .map((word) => WORDS[word] ?? word)
    .join(' ');

/**
 * What `costume(…)` finds a costume by: its title, and the game master's name for it, which a search saved before the
 * titles were shown is written with.
 */
export const costumeSpellings = (name: string): string[] => [costumeTitle(name), name];
