/**
 * The names in a search that no Pokémon has, for the notes under the Search box. A word the game does not know is read
 * as a name, which can be a nickname or a tag, so none is refused. But `pikchu` is more likely a slip, and
 * `shiny legendary` two terms with the `&` between them left out.
 */

import { fold } from '../pokemon/names.js';
import POKEMON from '../pokemon/pokedex.js';
import { nameOf } from '../pokemon/species.js';
import type { Owned } from './complete.js';
import { sameValue, starts } from './kinds.js';
import { words } from './parse.js';
import { SHORTCUTS } from './terms.js';
import { isGroup, type Node } from './tree.js';

/** What `unknownNames` finds, each once and as it was typed. */
export interface UnknownNames {
  names: string[];

  /** Those typed behind a `+`, without it. The game looks for no nickname or tag by one. */
  families: string[];

  /** Terms with only spaces between them, with the `&` put in. */
  unjoined: string[];
}

/** Every species' name folded, those not in the game yet as well. */
const SPECIES = new Set(Object.keys(POKEMON).map((constant) => fold(nameOf(constant))));

/**
 * Whether what was typed is anywhere in a species' name. Neither source says for certain that the game finds `saur`
 * (`dexOf`), so it is not called unknown, and nor is `mrmi`, which finds Mr. Mime on the page.
 */
function inSpecies(typed: string) {
  const asked = fold(typed);

  return [...SPECIES].some((name) => name.includes(asked));
}

/** Whether text goes to the game as a name, where `dark` and `cp1500-` do not. */
const isName = (text: string) => words(text).every(({ leaf }) => leaf.kind === 'name');

/** Whether a word is a term or a span. Not a dex number, which in `shadow 96` is more likely part of a nickname. */
const isTerm = (word: string) =>
  words(word).every(({ leaf }) => leaf.kind === 'term' || (leaf.kind === 'range' && leaf.id !== 'dex'));

/** Whether the game reads a name as a span instead, as it does `counter`, which another note says (`clauses.ts`). */
const isSwallowed = (name: string) =>
  SHORTCUTS.some(({ finds, phrase }) => finds !== null && name.toLowerCase().startsWith(phrase));

/** Whether words are terms, with one species at most among them: no Pokémon is two. */
function areTerms(typed: readonly string[]) {
  const others = typed.filter((word) => !isTerm(word));

  return others.length < typed.length && others.length < 2 && others.every((word) => SPECIES.has(fold(word)));
}

/** Whether a nickname starts with a name or a tag is it, as the results find a Pokémon by either. */
const isOwn = (name: string, { nickname = [], tag = [] }: Owned) =>
  nickname.some((one) => starts(one, name)) || tag.some((one) => sameValue(one) === sameValue(name));

/**
 * The names in a tree that no species has, nor any nickname or tag in the open export, `owned` being what it holds. One
 * that is terms with the `&` missing is only among those.
 */
export function unknownNames(tree: Node, owned: Owned = {}): UnknownNames {
  const names = new Set<string>();
  const families = new Set<string>();
  const unjoined = new Set<string>();

  const look = (node: Node) => {
    if (isGroup(node)) {
      node.parts.forEach(look);

      return;
    }

    const text = node.kind === 'name' ? node.text.trim() : '';
    const family = text.startsWith('+');
    const name = family ? text.slice(1).trim() : text;

    // An `@` asks for a move and a `#` for a tag.
    if (/^[@#]/.test(text) || !isName(text) || inSpecies(name) || (!family && isOwn(name, owned))) {
      return;
    }

    const typed = text.split(/\s+/);

    if (areTerms(typed)) {
      unjoined.add((node.negated ? '!' : '') + typed.join(' & '));
    } else if (family) {
      families.add(name);
    } else if (!isSwallowed(name)) {
      names.add(name);
    }
  };

  look(tree);

  return { names: [...names], families: [...families], unjoined: [...unjoined] };
}
