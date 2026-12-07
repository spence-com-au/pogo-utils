/**
 * Export-only function atoms: pills that read `name(args)` and ask something the game's own search cannot. Each entry
 * is a function the parser recognises by name, the judge answers client-side against the export, and `clauses.js`
 * refuses to spell for the phone — the design settled is that these never round-trip to Pokémon GO's search box.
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
   * A row whose `costume` is null is one the export named by its enum alone, where the game master has no human name
   * to match against — unknowable, so unsure. An empty array is no costume at all, which is `no`. The judge never
   * sees a zero-length argument: `parse.ts` rejects `costume()` and `costume( )` before the tree is built.
   */
  costume: (args, row) => {
    const [needle] = args;

    if (needle === undefined) {
      return null;
    }

    if (row.costume === null) {
      return null;
    }

    const asked = needle.toLowerCase();

    return row.costume.some((name) => name.toLowerCase().includes(asked));
  },
};

const REGISTRY: readonly Atom[] = [{ name: 'costume', label: 'Costume (specific)', arity: 1 }];

/** Every atom by its name, for the parser, the judge and the refuse-to-compile check. */
export const ATOMS: ReadonlyMap<string, Atom> = new Map(REGISTRY.map((atom) => [atom.name, atom]));

/**
 * Whether a typed word names a registered atom. The parser consults this on `name(`: true turns it into a function
 * call, false lets `(` keep its grouping meaning. Case-insensitive, since the game and the rest of the catalogue are.
 */
export const isAtomName = (name: string): boolean => ATOMS.has(name.toLowerCase());

/** The judge for a named atom, or null where the name is not registered. */
export const judgeOf = (name: string): AtomJudge | null => JUDGES[name.toLowerCase()] ?? null;

/**
 * Every atom leaf in the tree, in the order a walk visits them. Used by `clausesOf` to refuse a compile when the tree
 * carries anything export-only, and by the UI to decide whether the send-to-phone affordance should be disabled.
 *
 * Returns the leaves themselves so a caller can name each one in a refusal, since several in one tree are a single
 * error message rather than one per clause.
 */
export function atomsIn(node: Node): { name: string; args: readonly string[] }[] {
  if (!isGroup(node)) {
    return node.kind === 'atom' ? [{ name: node.name, args: node.args }] : [];
  }

  return node.parts.flatMap(atomsIn);
}
