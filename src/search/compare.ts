/**
 * `field OP value` as a pill, the second kind of export-only expression beside `costume(…)`. The game's own search
 * reads IVs only through the bar-bucketed `{N}attack`/`{N}-defense`/`{N}hp` ranges, not the raw 0-15 values the export
 * records and not any sum of them, so a reader who wants "IV total above 90" has nowhere to say it in Pokémon GO's
 * language.
 *
 * Two shapes, one leaf type. A single field compares as `field OP number` — `individualAttack > 12`, `cp >= 2000`. A
 * sum is `sum(field1, field2, …) OP number` — `sum(individualAttack, individualDefense, individualStamina) > 90`.
 * Both land as `{ kind: 'compare'; lhs; op; value; negated }`, so the judge reads one path and `clauses.ts` names a
 * sum as `sum(…)` without listing every field.
 *
 * The operators are `>`, `<`, `>=`, `<=`, `==` and `!=`. Equality is written `==` the way most programming languages
 * do, which rules out the "typed one `=` when I meant assignment" misread. `!` is the parser's negation at word level
 * everywhere else, so `individualAttack != 15` only reads as the inequality because the tokeniser treats `!=` as a
 * two-character piece rather than a `!` followed by a `=`. See `parse.ts`'s tokeniser for the look-ahead rule.
 *
 * `asCompare` is the whole of what this file exports as a parser hook. `parse.ts`'s `pill()` calls it first on every
 * word, and a word that is neither a single-field nor a sum comparison falls through to the existing term / range /
 * name readers. `comparesIn` walks a tree and names each compare pill once, which `clausesOf` uses for `exportOnly`.
 */

import { fieldOf } from './fields.js';
import { type CompareOp, type ComparisonLhs, type Leaf, type Node, isGroup } from './tree.js';

/**
 * The operator pattern, multi-character alternatives first so greedy matching reads `>=`, `<=`, `==` and `!=` each
 * as one piece rather than as their first characters followed by `=`. Shared with the sum regex below so one place
 * carries the list of operators. `=` alone is deliberately NOT accepted — a reader who typed one almost always meant
 * `==`, and the alternative reading (assignment) does not exist in the grammar, so refusing the shape points at the
 * typo rather than quietly answering a different question.
 */
const OP = `(>=|<=|==|!=|>|<)`;

/** The number pattern a comparison compares against: an optional sign, an integer, and an optional decimal tail. */
const NUMBER = `(-?\\d+(?:\\.\\d+)?)`;

/** `field OP value` — a single identifier on the left. The field name is resolved through `fields.ts` below. */
const FIELD_COMPARE = new RegExp(`^(\\w+)\\s*${OP}\\s*${NUMBER}$`);

/** `sum(f1, f2, …) OP value` — the identifier list inside the parens is split further by `splitSumFields`. */
const SUM_COMPARE = new RegExp(`^sum\\s*\\(\\s*(\\w+(?:\\s*,\\s*\\w+)*)\\s*\\)\\s*${OP}\\s*${NUMBER}$`, 'i');

/** The fields inside a `sum(...)` call, split on commas and trimmed. Returns null where a name resolves to no field. */
function splitSumFields(raw: string): string[] | null {
  const canonical: string[] = [];

  // Replace each typed name with its canonical camelCase so the pill reads the same however the reader spelled it,
  // and bail the first time a name does not resolve so the compare falls through to the ordinary word readers.
  for (const name of raw.split(/\s*,\s*/)) {
    const field = fieldOf(name.trim());

    if (field === null) {
      return null;
    }

    canonical.push(field.name);
  }

  return canonical;
}

/**
 * The compare pill a word reads as, or null where the word is not a comparison at all or names a field the registry
 * does not carry. Null rather than an error so `pill()` can fall through to its other readers: a word that happens to
 * look like `foo = 1` where `foo` is not a field is a name the reader typed, not a broken compare.
 */
export function asCompare(text: string, negated: boolean): Leaf | null {
  const sumMatch = SUM_COMPARE.exec(text);

  if (sumMatch) {
    const [, fieldsRaw, op, numberRaw] = sumMatch;
    const fields = fieldsRaw === undefined ? null : splitSumFields(fieldsRaw);

    if (fields === null || fields.length < 2) {
      // A sum of one field is just that field — the reader meant `field OP value`, not a wrapper around it. Rather
      // than quietly flatten, fall through so they see the plain-comparison form on the pill.
      return null;
    }

    const value = Number(numberRaw);

    if (!Number.isFinite(value)) {
      return null;
    }

    const lhs: ComparisonLhs = { kind: 'sum', fields };

    return { kind: 'compare', lhs, op: op as CompareOp, value, negated };
  }

  const fieldMatch = FIELD_COMPARE.exec(text);

  if (fieldMatch) {
    const [, nameRaw, op, numberRaw] = fieldMatch;
    const field = nameRaw === undefined ? null : fieldOf(nameRaw);

    if (field === null) {
      return null;
    }

    const value = Number(numberRaw);

    if (!Number.isFinite(value)) {
      return null;
    }

    const lhs: ComparisonLhs = { kind: 'field', name: field.name };

    return { kind: 'compare', lhs, op: op as CompareOp, value, negated };
  }

  return null;
}

/** The compare leaf's text as it reads on the pill — one source for the tree, the clauses and `exportOnly` display. */
export function compareText(leaf: Leaf & { kind: 'compare' }): string {
  const lhs = leaf.lhs.kind === 'field' ? leaf.lhs.name : `sum(${leaf.lhs.fields.join(', ')})`;

  return `${lhs} ${leaf.op} ${leaf.value}`;
}

/**
 * The display-ready marker `clausesOf` puts in `exportOnly` for one compare, so the UI can render it as-is in the
 * help note. `sum(individualAttack, individualDefense, individualStamina) > 90` reads as `sum(…) > 90` — the marker
 * elides the field list because naming them all crowds the sentence and `sum(…)` is enough to say what kind of
 * expression it is.
 */
export function compareMarker(leaf: Leaf & { kind: 'compare' }): string {
  const lhs = leaf.lhs.kind === 'field' ? leaf.lhs.name : 'sum(…)';

  return `${lhs} ${leaf.op} ${leaf.value}`;
}

/**
 * Every compare leaf in the tree, in walk order. `clausesOf` dedupes markers so two pills asking the same question
 * show once in the help note; returning the leaves themselves here keeps that de-dupe one line rather than growing
 * this into a bespoke collector.
 */
export function comparesIn(node: Node): (Leaf & { kind: 'compare' })[] {
  if (!isGroup(node)) {
    return node.kind === 'compare' ? [node] : [];
  }

  return node.parts.flatMap(comparesIn);
}
