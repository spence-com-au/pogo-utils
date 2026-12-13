/**
 * The species the Search box's typeahead offers, and what a row of them writes. Kept out of the page for the reason
 * `query.js` is: what a row means is worth being able to check without a DOM around it.
 *
 * The list is the Pokédex rather than a copy of it, and only the released species are offered — one the game has not
 * put out cannot be in the storage this string is typed into.
 *
 * Forms and regional variants are left out. The game searches the name it shows, and that name is the species' —
 * `pokemon_name_0019` is `Rattata` for the Alolan one as much as the Kantonian — so `Alolan Rattata` answers to
 * nothing, and the Region chips are how a reader asks for that.
 *
 * A family is written rather than expanded: `+charmander` goes to the game as it stands, the row being what the reader
 * picked, and Compact is what writes it as `4-6` where that is shorter.
 */

import { fold, nameOf } from '../pokemon/names.js';
import POKEMON from '../pokemon/pokedex.js';
import { PUNCTUATION } from './parse.js';
import { IDS_BY_TERM } from './terms.js';

/** One species the list can offer: its name, and the folded form every keystroke is compared against. */
interface Species {
  name: string;
  folded: string;
}

/**
 * Whether a name goes to the game as the one term it looks like. Type: Null is the one species name that does not,
 * its colon being an OR; so a row is never offered for it, and the Pokédex's own *Search for it* and *Search its
 * family* links read the same check. Exported so the Pokédex can share it rather than copy the pattern.
 *
 * The list is `parse.js`'s own: `&` and `|` are AND, `,`, `;` and `:` are OR, `!` is NOT and `(` and `)` are refused.
 * There is no quoting, so a name holding one of these would be split silently on the way out — a row writing
 * `type: null` goes to the game as `type` OR ` null`, and `parse.js` reads the same pasted string back as two pills.
 *
 * It holds only while Type: Null is unreleased, and nothing can say yet how the game reads a species it does not
 * carry: `772` should find the species, but nothing shows `+772` finds its family. When the game ships it, the
 * canary in `species.test.ts` fires and the handling is settled against what the game actually does.
 */
export const writeable = (name: string): boolean => ![...name].some((c) => Object.hasOwn(PUNCTUATION, c));

/**
 * Every species of a dex that can be in your boxes, in the dex's order, so the suggestions for `char` read as a family
 * rather than alphabetically. The folded form is kept beside the name, being what every keystroke is compared against.
 *
 * A name holding a game operator is left out: there is no spelling of it the game reads as the one term the row
 * stands for, so a row offering it would hand back a pill the string disagrees with (`writeable`). Only Type: Null
 * fits, and it is unreleased.
 *
 * Takes the dex as an argument so a test can offer from one made for the case, rather than from the game's, whose
 * releases are Niantic's to make.
 */
export const offerable = (dex: Record<string, { released: boolean }>): Species[] =>
  Object.entries(dex)
    .filter(([, species]) => species.released)
    .map(([constant]) => nameOf(constant))
    .filter(writeable)
    .map((name) => ({ name, folded: fold(name) }));

const SPECIES = offerable(POKEMON);

/** Every species' name the list can offer, in dex order: what `species(…)` and `family(…)` are offered from. */
export const SPECIES_NAMES: readonly string[] = SPECIES.map(({ name }) => name);

/**
 * Every species as the name a search sees and the dex number it answers to. The name is the one the game displays and
 * the typeahead's species row writes, lower case, so `farfetch'd` reaches Farfetch'd and the constant's own `farfetchd`
 * reaches nothing, as it does in the game.
 */
const NUMBERED = Object.entries(POKEMON).map(([constant, species]) => ({
  dex: Number(species),
  name: nameOf(constant).toLowerCase(),
}));

/**
 * The species a fragment of a name reaches, as dex numbers, or null where the answer cannot be trusted — the gate every
 * name has to pass before Compact writes it shorter (`optimise.ts`) or `bySpecies` writes it a clause of its own
 * (`clauses.ts`).
 *
 * Two readings of a partial name are in play and the sources do not agree on which the game uses. The wiki's table says
 * `T` "Returns all Pokémon that begins with T (including nicknames)", where this page's own help has a partial name
 * matching anywhere in it. `char` reaches Charmander under both readings; `saur` reaches Bulbasaur under one and
 * nothing under the other. So a fragment whose two readings disagree is refused rather than guessed at. That costs
 * `saur` and `mime` their reductions and leaves every reduction that is taken true whichever reading is right.
 *
 * The community phrase list looks like it settles this and does not: both its rows saying a name matches "anywhere"
 * are *Pokédex* rows, where its storage row for `{name}` gives `vulpix` and `vulp` — two prefixes. Widening this on
 * those quotations would trade every shortened name for a search that finds nothing.
 */
export function dexOf(fragment: string): number[] | null {
  const contains = holding(fragment);
  const begins = contains.filter((species) => species.name.startsWith(fragment.toLowerCase()));

  // Anything beginning with the fragment contains it, so one set is inside the other and equal sizes are equal sets.
  if (contains.length === 0 || contains.length !== begins.length) {
    return null;
  }

  return contains.map((species) => species.dex);
}

/** Every species a fragment of a name could reach under either reading `dexOf` weighs, as dex numbers. */
export const reachable = (fragment: string): number[] => holding(fragment).map((species) => species.dex);

/** The species with a fragment anywhere in their name, which takes in those starting with it. */
function holding(fragment: string) {
  // Folded for the game's own reading, so a pill the reader pasted as `Pikachu` or inherited from a shared URL still
  // reaches what it names: `NUMBERED.name` is kept lower case, and the catalogue terms all are too.
  const folded = fragment.toLowerCase();

  // A catalogue term is no name to the game. `dark` is the Dark type, where read as a name it reaches Darkrai alone:
  // the pill `dark` would be written `491`, a ruled-out `!dark` letting every other Dark type through, and `+darkrai`
  // would be cut to `+dark`, the type's text behind a `+`, which nothing says the game reads as a family.
  return IDS_BY_TERM.has(folded) ? [] : NUMBERED.filter((species) => species.name.includes(folded));
}

/**
 * How many rows are offered at once, the list being a shortcut past spelling a name rather than a way to read the dex.
 * Only the first species carries its family's row, so eight rows is seven species.
 */
const LIMIT = 8;

/** Shorter than this names too much of the dex for eight rows to say anything useful about it. */
const SHORTEST = 2;

/** The game's mark for a species and the rest of its evolutionary line, written in front of the name. */
const FAMILY = '+';

/** One row of the list: a species, and whether the row asks for its family rather than for the species alone. */
export interface Offer {
  name: string;
  family: boolean;
}

/**
 * The species a name being typed matches, prefixes first — `char` finds Charmander before Hitmonchan — and each of the
 * two groups in dex order. None for a fragment under `SHORTEST`.
 */
export function matching(value: string, species: readonly Species[] = SPECIES): string[] {
  const needle = fold(value);

  if (needle.length < SHORTEST) {
    return [];
  }

  const starting = [];
  const containing = [];

  for (const { name, folded } of species) {
    const at = folded.indexOf(needle);

    if (at === 0) {
      starting.push(name);
    } else if (at > 0) {
      containing.push(name);
    }
  }

  return [...starting, ...containing];
}

/**
 * What the list offers for the name being typed, in the order `matching` finds them.
 *
 * A family is a row of its own rather than a mode over the list, so which of the two searches a row writes is settled
 * by taking that row and nothing else. **Only the first species has one**, directly beneath it: a family row under
 * every species doubled the list, and the reader after another species' family narrows to it by typing on, at which
 * point it is first. The `+` marker asks for families alone, every match its family and none its species, as a reader
 * who typed it has already said which of the two they mean.
 */
export function suggestions(value: string, species: readonly Species[] = SPECIES): Offer[] {
  const typed = value.trim();
  const family = typed.startsWith(FAMILY);
  const matched = matching(family ? typed.slice(FAMILY.length) : typed, species);

  const offers = family
    ? matched.map((name) => ({ name, family: true }))
    : matched.flatMap((name, at) => [{ name, family: false }, ...(at === 0 ? [{ name, family: true }] : [])]);

  return offers.slice(0, LIMIT);
}

/**
 * A row as the search writes it. The offer is the whole of the answer — nothing about what was typed reaches this, not
 * even a marker the reader put there themselves, which is the whole of why a family is a row rather than a mode: what a
 * row writes is decided by taking it, and there is nothing else left to have changed it.
 *
 * Written in lower case, matching the placeholder and every term the chips write. The game does not care, and a string
 * that is lower case throughout reads as one thing rather than as two pasted together.
 */
export const written = (offer: Offer) => (offer.family ? FAMILY : '') + offer.name.toLowerCase();

/**
 * The row the arrow keys land on, from the one now active and a step of one either way. `-1` is no row: what was typed.
 *
 * One slot more than there are rows, so arrowing off either end lands on what was typed rather than wrapping straight
 * past it: the reader can always get their own text back the way they came.
 */
export const stepped = (active: number, step: -1 | 1, rows: number) => ((active + step + rows + 2) % (rows + 1)) - 1;

/**
 * The row Tab lands on, from the one now active, or Shift+Tab with `back`. The rows sit in the tab order between the
 * box and whatever follows it: Tab goes from what was typed onto the first row and on down, and Shift+Tab back up to
 * what was typed. Past either end is `undefined`, where the focus leaves the box as Tab would take it with no list
 * open, so the list never holds a keyboard reader in.
 */
export function tabbed(active: number, back: boolean, rows: number): number | undefined {
  const next = active + (back ? -1 : 1);

  return next < -1 || next >= rows ? undefined : next;
}
