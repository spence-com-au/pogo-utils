/**
 * Local-only function atoms: pills written `name(value)` that ask something the game's own search cannot. Each entry is
 * a function the parser recognises by name, the judge answers client-side against the export, and `clauses.js` reports
 * as local-only so the page disables Copy — these never reach Pokémon GO's search box, though their text still sits in
 * the top input so the reader can see what their arrangement means.
 *
 * Parsing a typed `costume(gofest 2026)` is a context-sensitive rule: `(` keeps its grouping meaning everywhere else,
 * and `name(` is a call only where the name is one of these entries. That is the whole of what lets `(pikachu&shiny)`
 * go on grouping while `costume(gofest)` becomes an atom.
 *
 * **A call holds one value.** `,`, `&`, `|`, `!`, `;` and `:` mean the same inside brackets as outside them or nothing
 * at all, so they are refused inside a call and the outside form suggested: `costume(a),costume(b)` says what
 * `costume(a,b)` might have meant without a second meaning for a comma. Of the game master's form, costume and species
 * names only Type: Null holds one, and a text value folds punctuation away, so `species(type null)` finds it. A
 * nickname holding one can only be found by the words either side of it, as in the game.
 */

import { type Row } from '../tools/inventory/snapshot.mts';
import { among, dateRange, holds, numberRangeUpTo, text, type Kind } from './kinds.js';
import { isGroup, type Leaf, type Node } from './tree.js';

/** True or false where the export settles the atom, null where the row cannot answer. Mirrors `judge.ts`'s `Answer`. */
export type Answer = boolean | null;

/** One registered function atom. */
export interface Atom {
  /** The function name as it is typed, lowercased. */
  name: string;

  /** What the atom's row in the Search box's list is called. */
  label: string;

  /** What goes between the brackets, which the Search box says under the atom's row. */
  help: string;

  /** The value between the brackets as the pill keeps it, trimmed, or a throw saying why it cannot be read. */
  value: (typed: string) => string;

  /** What the atom answers of one row, given a value `value` accepted. */
  judge: (value: string, row: Row) => Answer;
}

/** An atom pill. */
type Call = Extract<Leaf, { kind: 'atom' }>;

/** The punctuation that would mean something outside a call, and so is refused inside one. */
const OUTSIDE = /([,&|!;:])/u;

/**
 * An atom whose value is read as `kind` reads it. The kind runs on every row judged as well as on the way in, which
 * keeps the tree holding nothing but the text the reader typed; a fold or a date is cheap beside the walk it sits in.
 */
function atom<T>(name: string, label: string, kind: Kind<T>, judge: (value: T, row: Row) => Answer): Atom {
  return {
    name,
    label,
    help: kind.help,
    value: (typed) => {
      const value = typed.trim();

      if (value === '') {
        throw new Error(`\`${name}(…)\` needs a value between its brackets`);
      }

      if (OUTSIDE.test(value)) {
        // The reader's own pieces, each in a call of its own, with the punctuation between them where it means that.
        const outside = value
          .split(OUTSIDE)
          .map((piece) => (OUTSIDE.test(piece) ? piece : piece.trim() && `${name}(${piece.trim()})`))
          .join('');

        throw new Error(`\`${name}(…)\` takes one value. Try \`${outside}\``);
      }

      kind(value);

      return value;
    },
    judge: (value, row) => judge(kind(value), row),
  };
}

/** One IV, which runs from 0 to 15. */
const IV = numberRangeUpTo(15, 'One IV');

const REGISTRY: readonly Atom[] = [
  /*
   * The costume names on the row, including the costume forms such as Bulbasaur's `Fall 2019`, which the export files
   * under `costume` too. Several names are a costume the export named only by its enum, and null one the game master
   * has no name for at all.
   */
  atom('costume', 'Costume (specific)', text, (needle, row) => among(needle, row.costume)),

  /*
   * The form that is not a costume: Alola, Origin, an Unown's letter. An ordinary form has no name and so is no, while
   * a species the game master could not resolve has no form to look at either way.
   */
  atom('form', 'Form (specific)', text, (needle, row) =>
    among(needle, row.species === null ? null : row.form === null ? [] : [row.form]),
  ),

  /*
   * Anywhere in the nickname, where the game's bare word matches the start of a nickname or a species alike, so a tag
   * kept in the middle of one — `Great PvP` — can be found. The export always carries the field, the schema refusing
   * one without it, and keeps it empty for a Pokémon never given a nickname, which is no.
   */
  atom('nickname', 'Nickname (contains)', text, (needle, row) =>
    among(needle, row.nickname === null ? [] : [row.nickname]),
  ),

  /*
   * Anywhere in the species' English name and nowhere else: not its form, costume, dex number or family, which have
   * terms of their own, nor its nickname. A species the game master could not resolve has no name to look in.
   */
  atom('species', 'Species (contains)', text, (needle, row) =>
    among(needle, row.species === null ? null : [row.species]),
  ),

  /*
   * The IVs as numbers, where the game's search only has appraisal bars (`4attack`) and stars (`3*`): the three added
   * up, and each on its own for a PvP search such as `attack(0)`. The export carries every IV of every Pokémon, so
   * these always answer. `stamina` rather than `hp`, which the game already reads as the HP range.
   */
  atom('iv', 'IV total', numberRangeUpTo(45, 'An IV total'), (span, { iv }) =>
    holds(span, iv.attack + iv.defense + iv.stamina),
  ),
  atom('attack', 'Attack IV (exact)', IV, (span, row) => holds(span, row.iv.attack)),
  atom('defense', 'Defence IV (exact)', IV, (span, row) => holds(span, row.iv.defense)),
  atom('stamina', 'HP IV (exact)', IV, (span, row) => holds(span, row.iv.stamina)),

  /*
   * When it was caught, against a span of the reader's own calendar: `caught(2024)` runs from midnight on New Year's
   * Day to the last moment of New Year's Eve where the reader is. A row the export gives no catch date cannot say,
   * either way round.
   */
  atom('caught', 'Catch date', dateRange, ({ from, before }, row) =>
    row.caught === null ? null : (from === null || row.caught >= from) && (before === null || row.caught < before),
  ),
];

/** Every atom by its name, for the parser, the judge and `clausesOf`'s `localOnly` listing. */
export const ATOMS: ReadonlyMap<string, Atom> = new Map(REGISTRY.map((one) => [one.name, one]));

/**
 * Whether a typed word names a registered atom. The parser consults this on `name(`: true turns it into a call, false
 * lets `(` keep its grouping meaning. Case-insensitive, since the game and the rest of the catalogue are.
 */
export const isAtomName = (name: string): boolean => ATOMS.has(name.toLowerCase());

/**
 * Every atom pill in the tree, in the order a walk visits them. `clausesOf` names each function from these once in its
 * `localOnly` field, which the page reads to disable Copy while leaving the composed string and Save alone.
 */
export function atomsIn(node: Node): Call[] {
  if (!isGroup(node)) {
    return node.kind === 'atom' ? [node] : [];
  }

  return node.parts.flatMap(atomsIn);
}
