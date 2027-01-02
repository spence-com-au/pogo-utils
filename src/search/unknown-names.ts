/**
 * The names in a search that no Pokémon has, for the notes under the Search box. A word the game does not know is read
 * as a name, which can be a nickname or a tag, so none is refused. But `pikchu` is more likely a slip, and
 * `shiny legendary` two terms with the `&` between them left out.
 */

import { fold } from '../pokemon/names.js';
import POKEMON from '../pokemon/pokedex.js';
import { nameOf } from '../pokemon/species.js';
import { quoted, unquoted } from './atoms.js';
import { swallowing } from './clauses.js';
import { isOwn } from './complete.js';
import { words } from './parse.js';
import { CATEGORIES } from './terms.js';
import { isGroup, type Node } from './tree.js';
import type { Row } from '../inventory/snapshot.mts';

/** What `unknownNames` finds, each once whatever its capitals. */
export interface UnknownNames {
  /** The names, without the `+` of one that asks for a family, or what a `family(…)` or `species(…)` is around. */
  names: string[];

  /** Whether any had a `+` or was in a function, neither of which looks for a nickname or tag. */
  family: boolean;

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

/** Whether a word is a term or a range. Not a dex number, which in `shadow 96` is more likely part of a nickname. */
const isTerm = (word: string) =>
  words(word).every(({ leaf }) => leaf.kind === 'term' || (leaf.kind === 'range' && leaf.id !== 'dex'));

/** The term each of the catalogue's `aliases` is for, as `alola` for `alolan`. */
const TERM_BY_ALIAS: ReadonlyMap<string, string> = new Map(
  CATEGORIES.flatMap(({ terms }) =>
    terms.flatMap(({ term, aliases = [] }) => aliases.map((alias) => [alias.toLowerCase(), term] as const)),
  ),
);

/** A word as the term it is or is an alias of, or null for any other. */
const termFor = (word: string) => (isTerm(word) ? word : (TERM_BY_ALIAS.get(word.toLowerCase()) ?? null));

/**
 * The terms a name of several words is, as `alola` and `vulpix` for `alolan vulpix`, or null where it is not all terms.
 * One species at most is among them, since no Pokémon is two, and its own name can be several words.
 */
function termsIn(name: string): string[] | null {
  const typed = name.split(/\s+/);
  const terms = typed.map(termFor);
  const start = terms.indexOf(null);
  const end = terms.lastIndexOf(null) + 1;
  const species = start === -1 ? null : typed.slice(start, end).join(' ');

  if (species !== null) {
    terms.splice(start, end - start, species);
  }

  const isAll = terms.length > 1 && (species === null || SPECIES.has(fold(species)));

  return isAll ? terms.filter((term) => term !== null) : null;
}

/**
 * The names in a tree that no species has, nor any nickname or tag in the open export, whose Pokémon `rows` are. One
 * that is terms with the `&` missing is only among those.
 */
export function unknownNames(tree: Node, rows: readonly Pick<Row, 'nickname' | 'tags'>[] = []): UnknownNames {
  const names = new Map<string, string>();
  const unjoined = new Map<string, string>();
  let family = false;

  const look = (node: Node) => {
    if (isGroup(node)) {
      node.parts.forEach(look);

      return;
    }

    // These two ask for a Pokémon by name alone, in quotes by the whole of it.
    if (node.kind === 'atom' && ['family', 'species'].includes(node.name)) {
      const asked = unquoted(node.value);

      if (quoted(node.value) === null ? !inSpecies(asked) : !SPECIES.has(fold(asked))) {
        names.set(asked.toLowerCase(), asked);
        family = true;
      }

      return;
    }

    const text = node.kind === 'name' ? node.text.trim() : '';
    const kin = text.startsWith('+');
    const name = kin ? text.slice(1).trim() : text;

    // An `@` asks for a move and a `#` for a tag.
    if (/^[@#]/.test(text) || !isName(text) || inSpecies(name) || (!kin && isOwn(name, rows))) {
      return;
    }

    const terms = termsIn(text);

    if (terms !== null) {
      // Ruled out, it is all of the terms together that are, whichever way it was typed: the tree keeps no brackets.
      const joined = node.negated ? `!(${terms.join(' & ')})` : terms.join(' & ');

      unjoined.set(joined.toLowerCase(), joined);
    } else if (kin || swallowing(name) === undefined) {
      names.set(name.toLowerCase(), name);
      family ||= kin;
    }
  };

  look(tree);

  return { names: [...names.values()], family, unjoined: [...unjoined.values()] };
}
