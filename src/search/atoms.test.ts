/**
 * Export-only function atoms: `costume(…)` and whatever `atoms.ts` grows to carry. The three things worth pinning are
 * that the parser reads the call exactly where it is meant to (and leaves `(` grouping everywhere else), that the
 * judge answers the row against the registered judge function, and that `clauses.js` refuses to spell the pill for
 * the phone — three ends of the same wire, which is why they sit in one file rather than threaded through three.
 */

import { expect, test } from 'vitest';

import { type GameData } from '../core/game-master.mts';
import { fixture } from '../testing/fixture.js';
import { parseSnapshot, rowsOf } from '../tools/inventory/snapshot.mts';
import { atomsIn, ATOMS, isAtomName, judgeOf } from './atoms.js';
import { cardsOf } from './cards.js';
import { clausesOf } from './clauses.js';
import { judging } from './judge.js';
import { read } from './parse.js';
import { emptyState, fromFragment, toFragment } from './query.js';
import { group, isGroup, leafText, type Leaf, type Node } from './tree.js';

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

test('`name(args)` reads as an atom only where `name` is registered', () => {
  // `costume` is registered; the pill is one atom with its substring argument, not a term plus a bracketed group.
  const leaf = onlyLeaf('costume(gofest 2026)');

  expect(leaf).toEqual({ kind: 'atom', name: 'costume', args: ['gofest 2026'], negated: false });
});

test('a space between the name and the open paren leaves `(` as a grouping bracket', () => {
  /*
   * `costume (x)` with a space is no function call: the atom check refuses a trailing-whitespace word. The token
   * stays `costume` the term and `(x)` an ordinary group — which, since the grammar carries no implicit operator,
   * reaches the parser as a missing-operator refusal rather than an AND. The point this test pins is that the error
   * is the ordinary grammar's, not the atom path's.
   */
  const { tree, error } = read('costume & (pikachu)');

  expect({ error }).toEqual({ error: null });
  expect(tree && isGroup(tree) ? tree.parts.length : 0).toBe(2);
});

test('an unregistered name does not trigger the atom rule', () => {
  /*
   * A name that happens to be the catalogue's `shiny` term still reaches the ordinary tokenisation because `shiny` is
   * not a registered atom. `shiny & (lucky)` is the term `shiny` AND a group holding `lucky`, both of them kept by
   * the grammar untouched where no atom lives.
   */
  const { tree, error } = read('shiny & (lucky)');

  expect(error).toBeNull();
  expect(tree && isGroup(tree) ? tree.parts.length : 0).toBe(2);
});

test('a bare `(x)` is still ordinary grouping', () => {
  // The registry-adjacency rule leaves `(` alone where no adjacent name precedes it.
  const leaf = onlyLeaf('(shiny)');

  expect(leaf).toEqual({ kind: 'term', id: 'shiny', negated: false });
});

test('`costume()` and whitespace-only args are a parse error', () => {
  // `costume` takes one argument. Zero arguments and an all-whitespace argument both come out zero after trimming.
  expect(refusedFor('costume()')).toMatch(/takes 1 argument.*not 0/);
  expect(refusedFor('costume(   )')).toMatch(/takes 1 argument.*not 0/);
});

test('an unclosed `(` is a parse error named after the atom', () => {
  expect(refusedFor('costume(gofest 2026')).toMatch(/costume\(.*never closed/);
});

test('arity mismatches are refused', () => {
  // `costume` is strictly one argument, so a second one is wrong even though the comma reads cleanly.
  expect(refusedFor('costume(gofest, holiday)')).toMatch(/takes 1 argument.*not 2/);
});

test('a negated atom carries the `!` onto the pill', () => {
  const leaf = onlyLeaf('!costume(gofest 2026)');

  expect(leaf).toEqual({ kind: 'atom', name: 'costume', args: ['gofest 2026'], negated: true });
});

test('the name is matched case-insensitively', () => {
  // Registered as `costume` but typable as `Costume`; both reach the same atom.
  const leaf = onlyLeaf('Costume(Gofest)');

  expect(leaf.kind).toBe('atom');
});

test('the atom composes with existing operators', () => {
  /*
   * `&` / `,` / `!` all work on the atom pill the same way they work on any other leaf. The tree holds the operators
   * — compilation to the game string is where the atom is refused, not in the arrangement itself.
   */
  const { tree, error } = read('costume(gofest 2026) & shiny');

  expect({ error }).toEqual({ error: null });
  expect(tree && isGroup(tree) ? tree.parts.length : 0).toBe(2);
});

test('`(a&b),(c&d)` grouping still works beside the atom rule', () => {
  // The registry-adjacency rule leaves ordinary grouping untouched.
  const { error } = read('(pikachu&shiny),(pumpkaboo&xxl)');

  expect(error).toBeNull();
});

test('the costume judge is a case-insensitive substring match on the resolved human name', () => {
  // Pikachu Gofest 2026 Cap Red: the resolved costume name is `Gofest 2026 Cap Red`.
  const pikachu = ROWS.find((row) => row.raw.formName === 'PikachuGofest2026CapRed');

  if (!pikachu) {
    throw new Error('fixture has no PikachuGofest2026CapRed');
  }

  expect(pikachu.costume).not.toBeNull();

  const costume = judgeOf('costume');

  if (!costume) {
    throw new Error('costume atom has no judge');
  }

  // Matches: substring inside the name, case-insensitive, spaces preserved on both sides.
  expect(costume(['Gofest 2026'], pikachu)).toBe(true);
  expect(costume(['gofest 2026'], pikachu)).toBe(true);
  expect(costume(['Cap Red'], pikachu)).toBe(true);

  // Does not match per the design: spaces are not elided, so joining the words together misses.
  expect(costume(['Gofest2026'], pikachu)).toBe(false);

  // Does not match: a substring that is not inside the costume name.
  expect(costume(['Halloween'], pikachu)).toBe(false);
});

test('a row with no costume answers `no` to a specific-costume query', () => {
  // A plain Charmander: no costume at all. A specific substring is false, not unsure.
  const plain = ROWS.find((row) => row.raw.formName === 'CharmanderNormal');

  if (!plain) {
    throw new Error('fixture has no CharmanderNormal');
  }

  const costume = judgeOf('costume');

  expect(costume?.(['anything'], plain)).toBe(false);
});

test('`clausesOf` refuses a tree carrying an atom, naming each by its function', () => {
  /*
   * The atom cannot be spelled for the phone's search box, so a tree carrying one has no clauses. The refusal names
   * the atom so a reader sees which clause pulled the string outside what the game can answer.
   */
  const atom: Leaf = { kind: 'atom', name: 'costume', args: ['gofest 2026'], negated: false };
  const tree: Node = group('all', [atom, { kind: 'term', id: 'shiny', negated: false }]);

  const { clauses, error } = clausesOf(tree);

  expect(clauses).toEqual([]);
  expect(error).not.toBeNull();
  expect(error).toMatch(/costume\(/);
});

test('`clausesOf` composes clauses as before when no atom is present', () => {
  // Regression guard: adding atom detection must not change the normal path.
  const tree: Node = group('all', [
    { kind: 'term', id: 'shiny', negated: false },
    { kind: 'term', id: 'lucky', negated: false },
  ]);

  const { clauses, error } = clausesOf(tree);

  expect(error).toBeNull();
  expect(clauses).toEqual(['shiny', 'lucky']);
});

test('`isAtomName` is case-insensitive and only accepts registered names', () => {
  expect(isAtomName('costume')).toBe(true);
  expect(isAtomName('COSTUME')).toBe(true);
  expect(isAtomName('shiny')).toBe(false);
  expect(isAtomName('')).toBe(false);
});

test('`atomsIn` walks a tree and returns every atom leaf in order', () => {
  const a: Leaf = { kind: 'atom', name: 'costume', args: ['one'], negated: false };
  const b: Leaf = { kind: 'atom', name: 'costume', args: ['two'], negated: true };
  const tree: Node = group('all', [a, { kind: 'term', id: 'shiny', negated: false }, group('any', [b])]);

  expect(atomsIn(tree)).toEqual([
    { name: 'costume', args: ['one'] },
    { name: 'costume', args: ['two'] },
  ]);
});

test('the costume atom is in the registry with arity 1', () => {
  // A pin for the design decision that `costume` is strictly unary. Future atoms (`cpBetween(100, 200)`) land here.
  expect(ATOMS.get('costume')).toMatchObject({ name: 'costume', arity: 1 });
});

test('an atom round-trips through a shared-link fragment', () => {
  /*
   * A costume search a reader copies as a link has to come back as the same atom at the other end — otherwise the
   * clipboard button, the fragment encoder and the parser all know the atom but the link does not, and a shared
   * search silently drops its one export-only clause.
   */
  const atom: Leaf = { kind: 'atom', name: 'costume', args: ['Gofest 2026'], negated: false };
  const state = { ...emptyState(), tree: group('all', [atom]) };

  const round = fromFragment(toFragment(state));

  expect(round.tree).toEqual(state.tree);
});

test('the whole-tree `judge` does not short-circuit atom pills to `yes`', () => {
  /*
   * Regression against a bug where `tree.ts::text` returned null for atoms: `judge()`'s own fast path reads a null-
   * text leaf as "asks nothing" and answers `yes` for every row, so `costume(gofest 2026)` would have matched every
   * Pokémon in the export. The fix is that an atom's text is `name(args)` — non-null — so `judge()` descends into
   * the leaf and reaches the registered judge function.
   */
  const pikachu = ROWS.find((row) => row.raw.formName === 'PikachuGofest2026CapRed');
  const plain = ROWS.find((row) => row.raw.formName === 'CharmanderNormal');

  if (!pikachu || !plain) {
    throw new Error('fixture missing a dressed or an undressed row');
  }

  const judge = judging({ rows: ROWS, data: DATA, now: new Date(2026, 11, 1, 12).getTime() });
  const tree = group('all', [{ kind: 'atom', name: 'costume', args: ['gofest 2026'], negated: false }]);

  expect(judge(tree, pikachu)).toBe('yes');
  expect(judge(tree, plain)).toBe('no');
});

test('an atom pill has non-null text so `spread` and `size` carry it', () => {
  // Second half of the same regression: `spread()` and `size()` both read a null text as "nothing to write" and
  // drop the pill, so `cards.ts` laying out a typed query with brackets would lose the atom from the cards.
  const atom: Leaf = { kind: 'atom', name: 'costume', args: ['Gofest 2026'], negated: false };

  expect(leafText(atom)).toBe('costume(Gofest 2026)');

  // A typed query that needs to be spread into cards (brackets around an atom) still carries the atom to a pill.
  const { tree } = read('(costume(Gofest 2026) & shiny) , lucky');

  expect(tree).not.toBeNull();

  if (!tree) {
    throw new Error('read returned null');
  }

  // The atom shows up somewhere in the laid-out cards — walked here to tolerate however `asCards` arranges them.
  const cards = cardsOf(tree);
  const atoms = atomsIn(cards);

  expect(atoms).toContainEqual({ name: 'costume', args: ['Gofest 2026'] });
});

test('a fragment with an unknown atom name drops that pill', () => {
  // A link that rotted past a renamed atom restores what still means something, as the term/range readers do.
  const fragment = toFragment({
    ...emptyState(),
    tree: group('all', [{ kind: 'atom', name: 'costume', args: ['x'], negated: false }]),
  });

  // Hand-mangle the atom's name so the registry no longer recognises it. The `_` separates tokens in a fragment.
  const mangled = fragment.replace(/costume/, 'notanatom');
  const round = fromFragment(mangled);

  // The tree's single atom is dropped, leaving an empty `all`.
  expect(round.tree).toEqual(group('all', []));
});
