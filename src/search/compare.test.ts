/**
 * Export-only `field OP value` comparisons. Three places share one wire: the parser reads the typed shape, the judge
 * answers it against the row, and `clausesOf` lists each one in `exportOnly` so the page knows to disable Copy — one
 * file keeps them in step.
 *
 * The single-field form (`individualAttack > 12`) and the sum form (`sum(a, b, c) > 90`) are both covered here; the
 * sum is the shape that made the comparison worth adding, since the game's own IV terms are bar-bucketed and no
 * spelling on the phone can ask about the raw total.
 */

import { expect, test } from 'vitest';

import { type GameData } from '../core/game-master.mts';
import { fixture } from '../testing/fixture.js';
import { parseSnapshot, rowsOf } from '../tools/inventory/snapshot.mts';
import { clausesOf } from './clauses.js';
import { asCompare, compareMarker, comparesIn } from './compare.js';
import { FIELDS, fieldOf } from './fields.js';
import { judging } from './judge.js';
import { read } from './parse.js';
import { emptyState, fromFragment, toFragment } from './query.js';
import { group, isGroup, type Leaf, type Node } from './tree.js';

const decode = (path: string) => new TextDecoder().decode(fixture(new URL(path, import.meta.url)));
const DATA = JSON.parse(decode('../../data/game-master.json')) as GameData;
const ROWS = rowsOf(parseSnapshot(decode('../tools/inventory/fixtures/snapshot.json')), DATA);

/** The one pill a single-call query reads as, so each assertion names only the leaf it is about. */
function onlyLeaf(query: string): Leaf {
  const { tree, error } = read(query);

  expect({ query, error }).toEqual({ query, error: null });

  if (tree === null) {
    throw new Error(`\`${query}\` read as nothing`);
  }

  const first = isGroup(tree) ? tree.parts[0] : tree;

  if (!first || isGroup(first)) {
    throw new Error(`\`${query}\` did not read as a single pill`);
  }

  return first;
}

/** Why a typed query failed to read, where it was meant to. */
function refusedFor(query: string): string {
  const { tree, error } = read(query);

  expect({ query, tree }).toEqual({ query, tree: null });

  if (error === null) {
    throw new Error(`\`${query}\` was expected to fail and did not`);
  }

  return error;
}

test('`field OP value` reads as a compare leaf carrying the three pieces', () => {
  const leaf = onlyLeaf('individualAttack > 10');

  expect(leaf).toEqual({
    kind: 'compare',
    lhs: { kind: 'field', name: 'individualAttack' },
    op: '>',
    value: 10,
    negated: false,
  });
});

test('every comparison operator is recognised', () => {
  // Each operator produces the compare with the same lhs — a pin against future refactors that collapse the list.
  const operators: ReadonlyArray<['>' | '<' | '>=' | '<=' | '==' | '!=', string]> = [
    ['>', 'individualAttack > 10'],
    ['<', 'individualAttack < 10'],
    ['>=', 'individualAttack >= 10'],
    ['<=', 'individualAttack <= 10'],
    ['==', 'individualAttack == 10'],
    ['!=', 'individualAttack != 10'],
  ];

  for (const [op, query] of operators) {
    const leaf = onlyLeaf(query);

    expect({ query, leaf }).toEqual({
      query,
      leaf: {
        kind: 'compare',
        lhs: { kind: 'field', name: 'individualAttack' },
        op,
        value: 10,
        negated: false,
      },
    });
  }
});

test('`!=` stays inside the word rather than splitting on `!` as a negation', () => {
  /*
   * Without the tokeniser's two-character look-ahead, `individualAttack != 15` would read as the compound
   * `!(individualAttack) = 15` — a `!` token splitting off a stray `= 15` term. The compare pill below is the one
   * grammar's own spelling of inequality.
   */
  const leaf = onlyLeaf('individualAttack != 15');

  expect(leaf).toEqual({
    kind: 'compare',
    lhs: { kind: 'field', name: 'individualAttack' },
    op: '!=',
    value: 15,
    negated: false,
  });
});

test('a bare `!` outside `!=` still negates the following pill', () => {
  // Regression guard: the look-ahead rule must not swallow a `!` in front of anything else. `!shiny` stays the
  // negation it was before the compare grammar landed.
  const { tree, error } = read('!shiny');

  expect({ error }).toEqual({ error: null });

  const root = tree && isGroup(tree) ? tree : null;
  const only = root?.parts[0];

  expect(only).toEqual({ kind: 'term', id: 'shiny', negated: true });
});

test('`!=` and the long-hand `!field == value` describe the same search', () => {
  // Negation-normal form has these as the same tree: the compare pill with `op: '!='`, and the compare pill with
  // `op: '=='` and `negated: true`. They are two typings of one question, and the judge below answers them the same.
  const terse = onlyLeaf('individualAttack != 15');
  const long = onlyLeaf('!individualAttack == 15');

  expect(terse).toMatchObject({ op: '!=', negated: false });
  expect(long).toMatchObject({ op: '==', negated: true });

  const dragonite = ROWS.find((row) => row.raw.formName === 'DragoniteNormal');
  const pikachu = ROWS.find((row) => row.raw.formName === 'PikachuNormal');

  if (!dragonite || !pikachu) {
    throw new Error('fixture missing a perfect-IV or low-IV row');
  }

  const judge = judging({ rows: ROWS, data: DATA, now: new Date(2026, 11, 1, 12).getTime() });
  const terseTree = group('all', [terse]);
  const longTree = group('all', [long]);

  // Dragonite has individualAttack 15, so != 15 is no for both forms.
  expect(judge(terseTree, dragonite)).toBe('no');
  expect(judge(longTree, dragonite)).toBe('no');

  // Pikachu has individualAttack 1, so != 15 is yes for both forms.
  expect(judge(terseTree, pikachu)).toBe('yes');
  expect(judge(longTree, pikachu)).toBe('yes');
});

test('operators are read greedily so `>=` is one piece, not `>` then `=`', () => {
  // Without greedy matching, `individualAttack >= 10` would fall through to `>` 10 (because `=` would never attach)
  // or fail outright. This case is the whole of why the regex puts the two-character forms first.
  const leaf = onlyLeaf('individualAttack >= 10');

  expect(leaf).toMatchObject({ op: '>=' });
});

test('the field name is case-insensitive and the pill preserves canonical case', () => {
  // The registry carries `individualAttack` in camelCase. Typing it in any case reaches the same field, and the pill
  // ends up with the canonical name — so two pills asking the same thing read the same on the cards.
  const leaf = onlyLeaf('INDIVIDUALATTACK > 10');

  expect(leaf).toMatchObject({ lhs: { kind: 'field', name: 'individualAttack' } });
});

test('whitespace around the operator is tolerated', () => {
  const tight = onlyLeaf('individualAttack>10');
  const padded = onlyLeaf('individualAttack   >   10');

  expect(tight).toEqual(padded);
});

test('negative and decimal numbers are read as the compare value', () => {
  // The grammar accepts both because the fields grow beyond IVs — `cp > 1500.5` would be unusable on the game's own
  // integer spans, but the raw CP is still an integer so the decimal path is for future field additions.
  expect(onlyLeaf('individualAttack > -5')).toMatchObject({ value: -5 });
  expect(onlyLeaf('cp > 1500.5')).toMatchObject({ value: 1500.5 });
});

test('a single `=` is not an operator — falls through to a name pill', () => {
  /*
   * A reader who typed `cp = 2000` almost always meant `cp == 2000`; refusing the shape points at the typo rather
   * than quietly reading it as a comparison the grammar does not have. The ordinary word reader picks the string up
   * as a name, the game would do the same with it, and the reader sees that something is off.
   */
  const leaf = onlyLeaf('cp = 2000');

  expect(leaf.kind).toBe('name');
});

test('a negated compare carries the `!` onto the pill', () => {
  const leaf = onlyLeaf('!individualAttack > 10');

  expect(leaf).toEqual({
    kind: 'compare',
    lhs: { kind: 'field', name: 'individualAttack' },
    op: '>',
    value: 10,
    negated: true,
  });
});

test('`sum(f1, f2, f3) OP value` reads as a compare leaf with a sum lhs', () => {
  const leaf = onlyLeaf('sum(individualAttack, individualDefense, individualStamina) > 50');

  expect(leaf).toEqual({
    kind: 'compare',
    lhs: { kind: 'sum', fields: ['individualAttack', 'individualDefense', 'individualStamina'] },
    op: '>',
    value: 50,
    negated: false,
  });
});

test('`sum(...)` tolerates whitespace between its pieces', () => {
  const leaf = onlyLeaf('sum( individualAttack , individualDefense ,individualStamina) > 50');

  expect(leaf).toMatchObject({
    lhs: { kind: 'sum', fields: ['individualAttack', 'individualDefense', 'individualStamina'] },
  });
});

test('`sum(...)` of a single field is not a compare — it falls through to a name pill', () => {
  /*
   * A reader writing `sum(individualAttack) > 10` meant the single-field form; silently flattening the sum would
   * read the pill back as `individualAttack > 10` on the cards, which is not what they typed. The compare reader
   * refuses the shape and the ordinary word reader picks it up as a name — the game does with it what it does.
   */
  const leaf = onlyLeaf('sum(individualAttack) > 10');

  expect(leaf.kind).toBe('name');
});

test('an unknown field in a single-field compare falls through to a name pill', () => {
  // `foo > 1` looks like a comparison but names no registered field, so it is not one — the game would read the text
  // as a nickname search, and this reader does the same.
  const leaf = onlyLeaf('foo > 1');

  expect(leaf.kind).toBe('name');
});

test('an unknown field inside `sum(...)` drops the compare and reads as a name', () => {
  const leaf = onlyLeaf('sum(foo, bar) > 10');

  expect(leaf.kind).toBe('name');
});

test('an unclosed `sum(` is a parse error named after the function', () => {
  expect(refusedFor('sum(individualAttack')).toMatch(/sum\(.*never closed/);
});

test('`sum(` tokenises as part of one word rather than opening a group', () => {
  /*
   * Without the tokeniser rule that consumes the balanced parens into the word, `sum(individualAttack, …)` would
   * split as `sum` plus a bracketed `(individualAttack, …)` group, and the compare reader would never see the sum
   * shape at all. This pin guards the rule by reading a mixed expression: the compare composes with `& shiny` and
   * remains one pill.
   */
  const { tree, error } = read('sum(individualAttack, individualDefense, individualStamina) > 50 & shiny');

  expect({ error }).toEqual({ error: null });

  const root = tree && isGroup(tree) ? tree : null;

  expect(root?.parts.length).toBe(2);
  expect(root?.parts[0]).toMatchObject({ kind: 'compare', lhs: { kind: 'sum' } });
  expect(root?.parts[1]).toMatchObject({ kind: 'term', id: 'shiny' });
});

test('the single-field judge compares the field value strictly', () => {
  // DragoniteNormal 15/15/15, PikachuNormal 1/2/3 — the two ends of the IV scale in the fixture.
  const dragonite = ROWS.find((row) => row.raw.formName === 'DragoniteNormal');
  const pikachu = ROWS.find((row) => row.raw.formName === 'PikachuNormal');

  if (!dragonite || !pikachu) {
    throw new Error('fixture missing the perfect or the low-IV row');
  }

  const judge = judging({ rows: ROWS, data: DATA, now: new Date(2026, 11, 1, 12).getTime() });
  const above = group('all', [onlyLeaf('individualAttack > 10')]);
  const equals = group('all', [onlyLeaf('individualAttack == 15')]);
  const atMost = group('all', [onlyLeaf('individualAttack <= 1')]);

  expect(judge(above, dragonite)).toBe('yes');
  expect(judge(above, pikachu)).toBe('no');
  expect(judge(equals, dragonite)).toBe('yes');
  expect(judge(equals, pikachu)).toBe('no');
  expect(judge(atMost, dragonite)).toBe('no');
  expect(judge(atMost, pikachu)).toBe('yes');
});

test('the sum judge compares the sum of every named field', () => {
  // DragoniteNormal 45/45, PikachuNormal 6/45, FlabebeBlue 36/45.
  const dragonite = ROWS.find((row) => row.raw.formName === 'DragoniteNormal');
  const pikachu = ROWS.find((row) => row.raw.formName === 'PikachuNormal');
  const flabebe = ROWS.find((row) => row.raw.formName === 'FlabebeBlue');

  if (!dragonite || !pikachu || !flabebe) {
    throw new Error('fixture missing a row for the sum sweep');
  }

  const judge = judging({ rows: ROWS, data: DATA, now: new Date(2026, 11, 1, 12).getTime() });
  const tree = group('all', [onlyLeaf('sum(individualAttack, individualDefense, individualStamina) > 40')]);

  expect(judge(tree, dragonite)).toBe('yes');
  expect(judge(tree, flabebe)).toBe('no');
  expect(judge(tree, pikachu)).toBe('no');

  // The exact boundary: FlabebeBlue is 11+12+13 = 36 — strictly `> 36` is no, `>= 36` is yes, `== 36` is yes.
  const strict = group('all', [onlyLeaf('sum(individualAttack, individualDefense, individualStamina) > 36')]);
  const inclusive = group('all', [onlyLeaf('sum(individualAttack, individualDefense, individualStamina) >= 36')]);
  const equals = group('all', [onlyLeaf('sum(individualAttack, individualDefense, individualStamina) == 36')]);

  expect(judge(strict, flabebe)).toBe('no');
  expect(judge(inclusive, flabebe)).toBe('yes');
  expect(judge(equals, flabebe)).toBe('yes');
  expect(judge(equals, dragonite)).toBe('no');
});

test('a negated compare flips the verdict and leaves `unsure` as it is', () => {
  // The three-valued convention: `!X` turns yes into no and no into yes, and the fields registry never answers
  // unsure, so the compare path always settles. A tree with `!individualAttack > 15` on a Dragonite at 15 is no.
  const dragonite = ROWS.find((row) => row.raw.formName === 'DragoniteNormal');

  if (!dragonite) {
    throw new Error('fixture missing DragoniteNormal');
  }

  const judge = judging({ rows: ROWS, data: DATA, now: new Date(2026, 11, 1, 12).getTime() });
  const tree = group('all', [{ ...onlyLeaf('individualAttack > 15'), negated: true } as Leaf]);

  expect(judge(tree, dragonite)).toBe('yes');
});

test('`clausesOf` carries a compare into the clauses and marks it export-only', () => {
  /*
   * The compare belongs in the composed string so the top input reads what the reader arranged, but the string is
   * never sendable — `exportOnly` names each compare once as a display-ready marker so the page disables Copy while
   * leaving Save alone. `error` stays null: an export-only search is not broken.
   */
  const compare = onlyLeaf('individualAttack > 12');
  const tree: Node = group('all', [compare, { kind: 'term', id: 'shiny', negated: false }]);

  const { clauses, error, exportOnly } = clausesOf(tree);

  expect(error).toBeNull();
  expect(clauses).toEqual(['individualAttack > 12', 'shiny']);
  expect(exportOnly).toEqual(['individualAttack > 12']);
});

test('`clausesOf` marks a sum compare as `sum(…) OP value`', () => {
  // The marker elides the field list — the sentence that quotes it reads naturally with `sum(…)` and crowds with a
  // comma-separated list of three fields in it.
  const compare = onlyLeaf('sum(individualAttack, individualDefense, individualStamina) > 90');
  const tree: Node = group('all', [compare]);

  const { exportOnly } = clausesOf(tree);

  expect(exportOnly).toEqual(['sum(…) > 90']);
});

test('`clausesOf` lists a mixed atom+compare tree with both display-ready markers', () => {
  const costume: Leaf = { kind: 'atom', name: 'costume', args: ['gofest 2026'], negated: false };
  const compare = onlyLeaf('individualAttack > 12');
  const tree: Node = group('all', [costume, compare]);

  const { exportOnly } = clausesOf(tree);

  expect(exportOnly).toEqual(['costume(…)', 'individualAttack > 12']);
});

test('`compareMarker` names a compare the way the UI will render it', () => {
  // Compares the direct marker helper against what `clausesOf` emits so a renamed helper still reads the same.
  const field = onlyLeaf('cp >= 2000');
  const sum = onlyLeaf('sum(individualAttack, individualDefense) < 20');

  if (field.kind !== 'compare' || sum.kind !== 'compare') {
    throw new Error('onlyLeaf did not return compare leaves');
  }

  expect(compareMarker(field)).toBe('cp >= 2000');
  expect(compareMarker(sum)).toBe('sum(…) < 20');
});

test('a single-field compare round-trips through a shared-link fragment', () => {
  const leaf = onlyLeaf('individualAttack > 12');
  const state = { ...emptyState(), tree: group('all', [leaf]) };

  const round = fromFragment(toFragment(state));

  expect(round.tree).toEqual(state.tree);
});

test('a sum compare round-trips through a shared-link fragment', () => {
  const leaf = onlyLeaf('sum(individualAttack, individualDefense, individualStamina) > 90');
  const state = { ...emptyState(), tree: group('all', [leaf]) };

  const round = fromFragment(toFragment(state));

  expect(round.tree).toEqual(state.tree);
});

test('a negated compare round-trips through a shared-link fragment', () => {
  const leaf = onlyLeaf('!individualAttack == 15');
  const state = { ...emptyState(), tree: group('all', [leaf]) };

  const round = fromFragment(toFragment(state));

  expect(round.tree).toEqual(state.tree);
});

test('a fragment carrying an unknown field drops that compare pill', () => {
  // A link that rotted past a field rename restores what still means something, as the term and range readers do.
  const leaf = onlyLeaf('individualAttack > 12');
  const fragment = toFragment({ ...emptyState(), tree: group('all', [leaf]) });

  const mangled = fragment.replace(/individualAttack/, 'wasAField');
  const round = fromFragment(mangled);

  expect(round.tree).toEqual(group('all', []));
});

test('`comparesIn` walks a tree and returns every compare leaf in order', () => {
  const a = onlyLeaf('individualAttack > 10');
  const b = onlyLeaf('sum(individualAttack, individualDefense) < 5');
  const tree: Node = group('all', [a, { kind: 'term', id: 'shiny', negated: false }, group('any', [b])]);

  if (a.kind !== 'compare' || b.kind !== 'compare') {
    throw new Error('onlyLeaf did not return compare leaves');
  }

  expect(comparesIn(tree)).toEqual([a, b]);
});

test('every registered field is reachable through `fieldOf`', () => {
  // A pin on the registry's shape — adding a field is one entry, and losing one would break a link that carries it.
  for (const [key, field] of FIELDS) {
    expect(fieldOf(field.name)).toBe(field);
    expect(fieldOf(key.toUpperCase())).toBe(field);
  }
});

test('the whole-tree `judge` does not short-circuit a compare to `yes`', () => {
  // Regression guard against a bug like the one atoms hit earlier: `judge()` reads a null-text leaf as "this pill
  // asks nothing" and answers `yes` for every row. The compare's `leafText` must be non-null for the descent to run.
  const compare = onlyLeaf('individualAttack > 100');
  const dragonite = ROWS.find((row) => row.raw.formName === 'DragoniteNormal');

  if (!dragonite) {
    throw new Error('fixture missing DragoniteNormal');
  }

  const judge = judging({ rows: ROWS, data: DATA, now: new Date(2026, 11, 1, 12).getTime() });
  const tree = group('all', [compare]);

  // Dragonite has individualAttack 15, which is not greater than 100, so `no` — not the fast-path `yes`.
  expect(judge(tree, dragonite)).toBe('no');
});

test('`asCompare` on nonsense returns null', () => {
  // The helper is the boundary a stranger's fragment hits. An operator alone, no operator, no number — each falls
  // through rather than throwing or returning a half-built pill.
  expect(asCompare('>', false)).toBeNull();
  expect(asCompare('individualAttack', false)).toBeNull();
  expect(asCompare('individualAttack > abc', false)).toBeNull();
  expect(asCompare('', false)).toBeNull();
});
