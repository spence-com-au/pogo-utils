/**
 * What a form is called on the page, as against the constant `pokedex.ts` files it under, and how any name is matched
 * with what a reader types. Shared by the search builder, which offers the names to type, and the Pokédex, which shows
 * them, so a name corrected here is corrected on both. A species' name is `species.ts`'s.
 */

/**
 * Text with its first letter capitalised and the rest left as written: `no buddy level` is `No buddy level`.
 *
 * `charAt` rather than `text[0]`, which is `string | undefined` to the checker because the text could be empty — as a
 * segment `titleise` splits would be given a constant spelled `A__B`. None is, checked over every species'
 * constant, every form name hung off one and every species, form, type and move constant in the game master.
 * Worth saying rather than assuming, because where the two do differ `charAt` writes a name with a stray space where
 * the index read threw, and quietly is the worse of the two ways to be wrong.
 */
export const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** A constant as its name reads, where it lost nothing but the spaces: `COMBAT_BREED` is `Combat Breed`. */
export const titleise = (constant: string): string => constant.toLowerCase().split('_').map(capitalise).join(' ');

/**
 * The form names the constant-to-words rule gets wrong: the two Unown that are punctuation, percentages the constant
 * had to spell out, eight whose hyphen, accent or apostrophe was dropped, and three the games write with a lower-case
 * `of` where `titleise` capitalises every segment alike. Every other form reads the way `titleise` writes it.
 *
 * The two `COMPLETE_` ones are the game master's alone. The game calls them "10% Forme" and "50% Forme" as it does the
 * two without, so what tells them apart is kept.
 */
const FORM_SPELLINGS: Record<string, string> = {
  EXCLAMATION_MARK: '!',
  QUESTION_MARK: '?',
  TEN_PERCENT_FORME: '10% Forme',
  FIFTY_PERCENT_FORME: '50% Forme',
  COMPLETE_TEN_PERCENT: 'Complete 10%',
  COMPLETE_FIFTY_PERCENT: 'Complete 50%',
  TWO_SEGMENT_FORM: 'Two-Segment Form',
  THREE_SEGMENT_FORM: 'Three-Segment Form',
  RED_STRIPED: 'Red-Striped',
  BLUE_STRIPED: 'Blue-Striped',
  WHITE_STRIPED: 'White-Striped',
  POM_POM_STYLE: 'Pom-Pom Style',
  PAU_STYLE: "Pa'u Style",
  POKE_BALL: 'Poké Ball',
  HERO_OF_MANY_BATTLES: 'Hero of Many Battles',
  FAMILY_OF_THREE: 'Family of Three',
  FAMILY_OF_FOUR: 'Family of Four',
};

/**
 * A form's name, from the name `pokedex.ts` files it under: `COMBAT_BREED` is `Combat Breed`.
 */
export const formNameOf = (form: string): string => FORM_SPELLINGS[form] ?? titleise(form);

/**
 * A name folded to what a reader will actually type: lower case, with the accents taken off, and with everything that
 * is not a letter or a digit dropped. `flabebe` finds Flabébé from a keyboard that cannot easily write it, and
 * `farfetchd`, `mrmime`, `typenull` and `hooh` find the species whose names have punctuation no reader types.
 *
 * Separators go the same way as the punctuation rather than becoming spaces, because a hyphen is read both ways and one
 * fold has to answer both: `Porygon-Z` is typed `porygon z` as readily as `porygonz`, and `Ho-Oh` as `ho oh` or `hooh`.
 * Every consumer only compares one folded text with another, as `contains` and `nearestFirst` do, so nothing reads an
 * offset back into the unfolded name and dropping a character cannot misplace anything.
 *
 * It is also how a form is found under the names the export, the game master and the Pokédex each give it: the export's
 * `AdventureHat2020` is the game master's `Adventure Hat 2020`, and its ASCII `Flabebe` the `Flabébé` whose prefix
 * would otherwise never strip.
 */
export const fold = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^\p{Letter}\p{Number}]/gu, '');

/**
 * A name folded as `fold` folds it but for its symbols, emoji among them, which stay: `Nidoran♂` and `Nidoran♀` are two
 * names, as are `CP <1500` and `CP >1500`. For telling a reader's own names apart, where a symbol can be all that does.
 */
export const foldKeepingSymbols = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^\p{Letter}\p{Number}\p{Symbol}]/gu, '');

/**
 * Whether what was typed has a sign that `name` has another in the place of, as `nidoran♂` has to Nidoran♀: a sign is
 * all that tells the two apart, so one typed asks for the one with it. A name with no sign is told from none by it.
 */
export function otherSign(name: string, typed: string): boolean {
  const [own = '', asked = ''] = [name, typed].map((text) => text.replace(/\P{Symbol}/gu, ''));

  return own !== '' && !own.includes(asked);
}

/**
 * Whether a name, of an event or a place as much as a species, has what was typed anywhere in it, both folded:
 * `pokemon` finds Pokémon and `5 star` finds 5-star. Text the fold leaves nothing of, such as `×`, is compared as typed
 * instead: folded to nothing, it would be part of every name. An empty box is, and finds them all.
 */
export function contains(name: string, typed: string): boolean {
  const asked = fold(typed);

  return asked === '' ? name.toLowerCase().includes(typed.trim().toLowerCase()) : fold(name).includes(asked);
}

/**
 * The names with what was typed anywhere in them, both folded, the nearest to it first: one typed whole, then those
 * starting with it, then the rest, each group in the order it was given. A name spelt as it was typed comes ahead of
 * one only folding to it, a sign being all that tells `Nidoran♂` from `Nidoran♀`. Text the fold leaves nothing of, such
 * as a sign alone, is compared as typed, as `contains` does. An empty box is too, and finds them all in the order they
 * came. A name is matched by any of its `spellings`, and goes by the nearest of them.
 */
export function nearestFirst(
  names: readonly string[],
  typed: string,
  spellings: (name: string) => readonly string[] = (name) => [name],
): string[] {
  const lower = (text: string) => text.toLowerCase();
  const lowered = lower(typed.trim());
  const folds = fold(typed) === '' ? lower : fold;
  const asked = folds(lowered);

  const spelt = [];
  const whole = [];
  const starting = [];
  const holding = [];

  for (const name of names) {
    const written = spellings(name);
    const folded = written.map(folds);

    if (written.some((one) => lower(one) === lowered)) {
      spelt.push(name);
    } else if (folded.includes(asked)) {
      whole.push(name);
    } else if (folded.some((one) => one.startsWith(asked))) {
      starting.push(name);
    } else if (folded.some((one) => one.includes(asked))) {
      holding.push(name);
    }
  }

  return [...spelt, ...whole, ...starting, ...holding];
}
