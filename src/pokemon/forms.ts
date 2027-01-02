/**
 * A form title: the name Search shows for a form, on a card and in its label, in the details, over a results group and
 * in the Search box's list. The game master names a form by the end of its constant, which is a code for some: Zacian's
 * `Hero` is "Hero of Many Battles" to the game and on the Pokédex page.
 *
 * Only what is shown changes. A row keeps the game master's name, which its picture and the export's own `formName` are
 * looked up by. Its own module rather than part of `names.ts`, which every page loads for `contains` and `fold`.
 */

import { fold, formNameOf } from './names.ts';
import { withAdjective } from './regions.ts';

/** The constants of Spinda's patterns, which the game master counts from `00` and `pokedex.ts` from `PATTERN_1`. */
const PATTERNS = Object.fromEntries(
  Array.from({ length: 20 }, (_, index) => [String(index).padStart(2, '0'), `PATTERN_${index + 1}`]),
);

/**
 * The forms the game master has other words for than `pokedex.ts` files them under, each with its constant there. By
 * species, since one word can be several forms': Palafin's `Hero` is "Hero Form" to the game, and an `S` is the Apex
 * form of Lugia and Ho-Oh alone. The Pokédex keeps no forms of those two, so `APEX` is only spelt as one of its own.
 */
const FILED: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'Cherrim': { Sunny: 'SUNSHINE' },
  'Dudunsparce': { Two: 'TWO_SEGMENT_FORM', Three: 'THREE_SEGMENT_FORM' },
  'Ho-Oh': { S: 'APEX' },
  'Lugia': { S: 'APEX' },
  'Oricorio': { Pau: 'PAU_STYLE', Pompom: 'POM_POM_STYLE' },
  'Scatterbug': { Pokeball: 'POKE_BALL' },
  'Spewpa': { Pokeball: 'POKE_BALL' },
  'Spinda': PATTERNS,
  'Unown': { 'Exclamation Point': 'EXCLAMATION_MARK' },
  'Vivillon': { Pokeball: 'POKE_BALL' },
  'Zacian': { Hero: 'HERO_OF_MANY_BATTLES' },
  'Zamazenta': { Hero: 'HERO_OF_MANY_BATTLES' },
  'Zygarde': { 'Ten Percent': 'TEN_PERCENT_FORME', 'Fifty Percent': 'FIFTY_PERCENT_FORME' },
};

/** The constant a form is filed under, or would be, from the game master's name for it: `La Reine` is `LA_REINE`. */
export function formConstant(species: string, form: string): string {
  const filed = FILED[species] ?? {};

  // The form can be read from a file, which may name what every object inherits, such as `constructor`.
  return (Object.hasOwn(filed, form) ? filed[form] : undefined) ?? form.toUpperCase().replaceAll(' ', '_');
}

/**
 * The title of the form the game master calls `form`: the Pokédex's name for it without the `Form`, `Forme` or `Style`,
 * which a name in brackets does without, as `Deoxys (Attack)` does. A regional form's starts with the adjective.
 */
export const formTitle = (species: string, form: string): string =>
  withAdjective(formNameOf(formConstant(species, form))).replace(/ (?:Forme?|Style)$/, '');

/**
 * A form title in words, to be typed or read out, which are the game master's for Unown's `!` and `?`: an atom cannot
 * hold a `!`, which rules out what follows it, and a screen reader passes over either.
 */
export function formWords(species: string, form: string): string {
  const title = formTitle(species, form);

  return fold(title) === '' ? form : title;
}

/** The game master's names in `FILED` by the form title each has. */
const BY_TITLE = new Map<string, Set<string>>();

for (const [species, forms] of Object.entries(FILED)) {
  for (const form of Object.keys(forms)) {
    const title = formTitle(species, form);

    BY_TITLE.set(title, (BY_TITLE.get(title) ?? new Set()).add(form));
  }
}

/** The other names a form with this title can have in the game master, which find it as well: `S` for `Apex`. */
export const otherNamesOf = (title: string): readonly string[] => [...(BY_TITLE.get(title) ?? [])];
