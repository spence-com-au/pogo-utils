/**
 * Export-only function atoms: pills that read `name(args)` and ask something the game's own search cannot. Each entry
 * is a function the parser recognises by name, the judge answers client-side against the export, and `clauses.js`
 * refuses to spell for the phone — the design settled is that these never round-trip to Pokémon GO's search box.
 *
 * The first entries are `costume`, which the game buckets as a single term where the export carries the specific
 * name, and `ivsGreaterThan`, which asks for an IV percentage the game's own search cannot express — it reads only
 * bar-bucketed `0attack`/`1attack`/… spans, never the three IVs summed into a 0-100 scale. Future entries
 * (`cpBetween(100, 200)` and the like) register the same way: a name, an arity, a label, and the judge that reads
 * one row off the export.
 *
 * Parsing a typed `costume(gofest 2026)` is a context-sensitive rule: `(` keeps its grouping meaning everywhere else,
 * and `name(` is a function call only where the name is one of these registry entries. That is the whole of what lets
 * `(pikachu&shiny)` go on grouping while `costume(gofest)` becomes an atom.
 *
 * A registry name's own case is preserved on screen — the pill reads `ivsGreaterThan(80)` rather than
 * `ivsgreaterthan(80)` — and lookups are case-insensitive because every reader lowercases the name first. See the
 * `ATOMS` map construction below.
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

  /**
   * Strict `>` against the appraisal's overall IV percentage, which is `100 * (attack + defense + stamina) / 45`.
   * Every Pokémon the export carries holds the three IVs, so the answer is always `yes` or `no` where the argument is
   * a number — the row is never unsure on this one.
   *
   * A non-numeric argument reads as unsure: `ivsGreaterThan(abc)` has nothing to compare against, and the three-valued
   * `yes`/`no`/`unsure` convention says a question that cannot be answered leaves every row unsettled rather than
   * filtering silently. `parse.ts` already rejects an empty argument, so the needle below is always something.
   *
   * Strict rather than inclusive, as `100 * (11+12+13) / 45` is exactly `80` and `ivsGreaterThan(80)` is meant to read
   * as "above 80%", not "at or above". A reader who wants `≥` writes `ivsGreaterThan(79)` or whatever threshold sits
   * one notch below the cutoff; the same convention `cpBetween(…)` and friends will carry when they land.
   */
  ivsgreaterthan: (args, row) => {
    const [needle] = args;

    if (needle === undefined) {
      return null;
    }

    const threshold = Number(needle);

    if (!Number.isFinite(threshold)) {
      return null;
    }

    const percent = ((row.iv.attack + row.iv.defense + row.iv.stamina) * 100) / 45;

    return percent > threshold;
  },
};

const REGISTRY: readonly Atom[] = [
  { name: 'costume', label: 'Costume (specific)', arity: 1 },
  { name: 'ivsGreaterThan', label: 'IV percentage above…', arity: 1 },
];

/**
 * Every atom by its name, for the parser, the judge and the refuse-to-compile check. Keys are lowercased on insertion
 * so a registry entry can hold a camelCase name for display (the pill reads `ivsGreaterThan(80)`) while every lookup
 * is case-insensitive — tokenise lowercases the typed name before `atomPill` asks for it, and `query.ts` does the
 * same on a link's name token.
 */
export const ATOMS: ReadonlyMap<string, Atom> = new Map(REGISTRY.map((atom) => [atom.name.toLowerCase(), atom]));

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
