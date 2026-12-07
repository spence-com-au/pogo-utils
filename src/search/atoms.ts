/**
 * Export-only function atoms: pills that read `name(args)` and ask something the game's own search cannot. Each entry
 * is a function the parser recognises by name, the judge answers client-side against the export, and `clauses.js`
 * reports as export-only so the page disables Copy — the design settled is that these never reach Pokémon GO's
 * search box, though their text still sits in the top input so the reader can see what their arrangement means.
 *
 * The first entry is `costume`, which the game buckets as a single term where the export carries the specific name.
 * Future entries (`cpBetween(100, 200)` and the like) register the same way: a name, an arity, a label, and the judge
 * that reads one row off the export.
 *
 * Parsing a typed `costume(gofest 2026)` is a context-sensitive rule: `(` keeps its grouping meaning everywhere else,
 * and `name(` is a function call only where the name is one of these registry entries. That is the whole of what lets
 * `(pikachu&shiny)` go on grouping while `costume(gofest)` becomes an atom.
 */

import { type Row } from '../tools/inventory/snapshot.mts';
import { isGroup, type Node } from './tree.js';

/** True or false where the export settles the atom, null where the row cannot answer. Mirrors `judge.ts`'s `Answer`. */
export type Answer = boolean | null;

/** What each atom reads of one row, given its arguments. */
export type AtomJudge = (args: readonly string[], row: Row) => Answer;

/** One registered function atom. */
export interface Atom {
  /** The function name as it is typed, lowercased. */
  name: string;

  /** What the chip the catalogue will carry is called. Future-facing — not surfaced in V1. */
  label: string;

  /** The exact number of arguments the atom takes. `costume` takes one; `cpBetween` would take two. */
  arity: number;
}

/**
 * The judges by name, kept apart from the registry so the registry can be read without the judges when all a reader
 * wants is the shape (the parser and the UI).
 */
const JUDGES: Record<string, AtomJudge> = {
  /**
   * Case-insensitive substring match of the argument against each resolved human costume name on the row. Spaces are
   * preserved on both sides, which is what the shared design settled: `costume(Gofest 2026)` matches `Gofest 2026 Cap
   * Red` and `costume(Gofest2026)` does not.
   *
   * `row.costume` may be one name or several — several when the export's enum resolves to more than one candidate and
   * the game master cannot pick between them. The three answers follow from that: **yes** when every candidate
   * contains the needle (the Pokémon is one of these, and all of them match), **no** when none does (none of the
   * candidates is the costume the reader asked for), and **unsure** when some match and some do not (one of the
   * candidates is the real costume but the row does not say which). `null` costume is the same unknowable shape:
   * the export named the costume by its enum alone and the game master has no human form for it.
   *
   * An empty array is no costume at all, which is `no`. The judge never sees a zero-length argument: `parse.ts`
   * rejects `costume()` and `costume( )` before the tree is built.
   */
  costume: (args, row) => {
    const [needle] = args;

    if (needle === undefined || row.costume === null) {
      return null;
    }

    if (row.costume.length === 0) {
      return false;
    }

    const asked = needle.toLowerCase();
    const matches = row.costume.map((name) => name.toLowerCase().includes(asked));

    if (matches.every((hit) => hit)) {
      return true;
    }

    if (matches.every((hit) => !hit)) {
      return false;
    }

    return null;
  },
};

const REGISTRY: readonly Atom[] = [{ name: 'costume', label: 'Costume (specific)', arity: 1 }];

/** Every atom by its name, for the parser, the judge and `clausesOf`'s `exportOnly` listing. */
export const ATOMS: ReadonlyMap<string, Atom> = new Map(REGISTRY.map((atom) => [atom.name, atom]));

/**
 * Whether a typed word names a registered atom. The parser consults this on `name(`: true turns it into a function
 * call, false lets `(` keep its grouping meaning. Case-insensitive, since the game and the rest of the catalogue are.
 */
export const isAtomName = (name: string): boolean => ATOMS.has(name.toLowerCase());

/** The judge for a named atom, or null where the name is not registered. */
export const judgeOf = (name: string): AtomJudge | null => JUDGES[name.toLowerCase()] ?? null;

/**
 * Every atom leaf in the tree, in the order a walk visits them. `clausesOf` uses it to populate its `exportOnly`
 * field — the page reads that to disable Copy while leaving the composed string and Save alone.
 *
 * Returns the leaves themselves so a caller can name each one, since several atoms in one tree are a single note
 * listing each function once rather than one note per clause.
 */
export function atomsIn(node: Node): { name: string; args: readonly string[] }[] {
  if (!isGroup(node)) {
    return node.kind === 'atom' ? [{ name: node.name, args: node.args }] : [];
  }

  return node.parts.flatMap(atomsIn);
}
