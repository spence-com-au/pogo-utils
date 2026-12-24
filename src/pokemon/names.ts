/**
 * What a species and its forms are called on the page, as against the constant `pokedex.js` binds them to. Shared by
 * the search builder, which offers the names to type, and the Pokédex, which shows them — so a name corrected here is
 * corrected on both.
 */

/**
 * The species whose name its constant cannot be spelled back out of. An underscore stands for something different
 * every time — a space in `IRON_HANDS`, a hyphen in `HO_OH`, a full stop and a space in `MR_MIME`, a symbol no
 * keyboard has in `NIDORAN_F` — and `FARFETCHD` and `FLABEBE` lost a character outright. So these eighteen are written
 * out and every other name is derived from its constant.
 *
 * Each is the name the game displays, from PokeMiners' string table, checked against pokemondb's GO Pokédex. An entry
 * whose constant `pokedex.js` has since renamed leaves that species named the way its constant reads, which is a name
 * looking odd rather than a page that fails.
 *
 * Keyed by `string` rather than by the constants it holds, so `nameOf` takes any constant and answers from the table
 * or from `titleise`; naming them would make the fallback unreachable to the checker.
 */
const SPELLINGS: Record<string, string> = {
  NIDORAN_F: 'Nidoran♀',
  NIDORAN_M: 'Nidoran♂',
  FARFETCHD: "Farfetch'd",
  MR_MIME: 'Mr. Mime',
  HO_OH: 'Ho-Oh',
  MIME_JR: 'Mime Jr.',
  PORYGON_Z: 'Porygon-Z',
  FLABEBE: 'Flabébé',
  TYPE_NULL: 'Type: Null',
  JANGMO_O: 'Jangmo-o',
  HAKAMO_O: 'Hakamo-o',
  KOMMO_O: 'Kommo-o',
  SIRFETCHD: "Sirfetch'd",
  MR_RIME: 'Mr. Rime',
  WO_CHIEN: 'Wo-Chien',
  CHIEN_PAO: 'Chien-Pao',
  TING_LU: 'Ting-Lu',
  CHI_YU: 'Chi-Yu',
};

/**
 * Text with its first letter capitalised and the rest left as written: `no buddy level` is `No buddy level`.
 *
 * `charAt` rather than `text[0]`, which is `string | undefined` to the checker because the text could be empty — as a
 * segment `titleise` splits would be given a constant spelled `A__B`. None is, checked over every constant
 * `pokedex.js` binds, every form name hung off one and every species, form, type and move constant in the game master.
 * Worth saying rather than assuming, because where the two do differ `charAt` writes a name with a stray space where
 * the index read threw, and quietly is the worse of the two ways to be wrong.
 */
export const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** A constant as its name reads, right for every species SPELLINGS does not speak for: `IRON_HANDS` is `Iron Hands`. */
export const titleise = (constant: string): string => constant.toLowerCase().split('_').map(capitalise).join(' ');

/**
 * The form names the constant-to-words rule gets wrong: the two Unown that are punctuation, a percentage the constant
 * had to spell out, three whose hyphen, accent or apostrophe was dropped, and three the games write with a lower-case
 * `of` where `titleise` capitalises every segment alike. Every other form reads the way `titleise` writes it.
 */
const FORM_SPELLINGS: Record<string, string> = {
  EXCLAMATION_MARK: '!',
  QUESTION_MARK: '?',
  TEN_PERCENT_FORME: '10% Forme',
  FIFTY_PERCENT_FORME: '50% Forme',
  POM_POM_STYLE: 'Pom-Pom Style',
  PAU_STYLE: "Pa'u Style",
  POKE_BALL: 'Poké Ball',
  HERO_OF_MANY_BATTLES: 'Hero of Many Battles',
  FAMILY_OF_THREE: 'Family of Three',
  FAMILY_OF_FOUR: 'Family of Four',
};

/**
 * A species' name, from the constant it is bound to: `IRON_HANDS` is `Iron Hands`, `HO_OH` is `Ho-Oh`.
 */
export const nameOf = (constant: string): string => SPELLINGS[constant] ?? titleise(constant);

/**
 * A form's name, from the name `pokedex.ts` files it under: `COMBAT_BREED` is `Combat Breed`.
 */
export const formNameOf = (form: string): string => FORM_SPELLINGS[form] ?? titleise(form);

/**
 * A name folded to what a reader will actually type: lower case, with the accents taken off, and with everything that
 * is not a letter or a digit dropped. `flabebe` finds Flabébé from a keyboard that cannot easily write it, and
 * `farfetchd`, `mrmime`, `typenull` and `hooh` find the species whose names `SPELLINGS` spells with punctuation no
 * reader types.
 *
 * Separators go the same way as the punctuation rather than becoming spaces, because a hyphen is read both ways and one
 * fold has to answer both: `Porygon-Z` is typed `porygon z` as readily as `porygonz`, and `Ho-Oh` as `ho oh` or `hooh`.
 * Every consumer only compares the folded name with the folded query, as `contains` and `nearestFirst` do, so nothing
 * reads an offset back into the unfolded name and dropping a character cannot misplace anything.
 */
export const fold = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^\p{Letter}\p{Number}]/gu, '');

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
 * one only folding to it, a sign being all that tells `Nidoran♂` from `Nidoran♀`. Text the fold leaves nothing of, an
 * empty box or a sign alone, is typed whole of no name, and finds them all in the order they came. A name is matched by
 * any of its `spellings`, and goes by the nearest of them.
 */
export function nearestFirst(
  names: readonly string[],
  typed: string,
  spellings: (name: string) => readonly string[] = (name) => [name],
): string[] {
  const lowered = typed.trim().toLowerCase();
  const asked = fold(typed);

  if (asked === '') {
    return [...names];
  }

  const spelt = [];
  const whole = [];
  const starting = [];
  const holding = [];

  for (const name of names) {
    const written = spellings(name);
    const folded = written.map(fold);

    if (written.some((one) => one.toLowerCase() === lowered)) {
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
