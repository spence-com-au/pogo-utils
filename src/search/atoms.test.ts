/**
 * Export-only function atoms: `costume(…)`, `form(…)`, `nickname(…)`, `species(…)`, the IVs, `caught(…)` and whatever
 * `atoms.ts` grows to carry. The three things worth pinning are that the parser reads the call exactly where it is
 * meant to (and leaves `(` grouping everywhere else), that the judge answers the row against the registered judge
 * function, and that `clauses.js` lists the atom in its `exportOnly` field so the page knows to disable Copy — three
 * ends of the same wire, which is why they sit in one file rather than threaded through three.
 */

import { expect, test } from 'vitest';

import { type GameData } from '../core/game-master.mts';
import { fixture } from '../testing/fixture.js';
import { parseSnapshot, rowsOf, type Row } from '../tools/inventory/snapshot.mts';
import { atomsIn, ATOMS, isAtomName } from './atoms.js';
import { cardsOf } from './cards.js';
import { clausesOf } from './clauses.js';
import { judging } from './judge.js';
import { read } from './parse.js';
import { emptyState, fromFragment, toFragment } from './query.js';
import { group, isGroup, leafText, type Leaf, type Node } from './tree.js';

const decode = (path: string) => new TextDecoder().decode(fixture(new URL(path, import.meta.url)));
const DATA = JSON.parse(decode('../../data/game-master.json')) as GameData;
const ROWS = rowsOf(parseSnapshot(decode('../tools/inventory/fixtures/snapshot.json')), DATA);

/** The fixture's row for a form the export names, failing loudly rather than testing nothing where it has none. */
function byForm(formName: string): Row {
  const row = ROWS.find((one) => one.raw.formName === formName);

  if (!row) {
    throw new Error(`the fixture has no ${formName}`);
  }

  return row;
}

/** What the named atom answers of one row for a value as typed. */
function judged(name: string, value: string, row: Row) {
  const atom = ATOMS.get(name);

  if (!atom) {
    throw new Error(`\`${name}\` is not registered`);
  }

  return atom.judge(value, row);
}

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

test('`name(value)` reads as an atom only where `name` is registered', () => {
  // `costume` is registered; the pill is one atom with its substring value, not a term plus a bracketed group.
  expect(onlyLeaf('costume(gofest 2026)')).toEqual({
    kind: 'atom',
    name: 'costume',
    value: 'gofest 2026',
    negated: false,
  });

  expect(onlyLeaf('form(alola)')).toEqual({ kind: 'atom', name: 'form', value: 'alola', negated: false });
});

test('a space between the name and `(` falls through to the ordinary grammar, not the atom path', () => {
  /*
   * `costume (pikachu)` with a space is no function call: the atom check refuses a trailing-whitespace word. The
   * token stays `costume` the term and `(pikachu)` is an ordinary group — which, since the grammar has no implicit
   * AND, reaches the parser as a missing-operator refusal. What this pins is that the atom path did not fire: the
   * refusal is the grammar's, not one about the call's value.
   */
  const refusal = refusedFor('costume (pikachu)');

  expect(refusal).toMatch(/missing in front of `\(`/);
  expect(refusal).not.toMatch(/costume\(/);
});

test('an explicit operator between the name and `(` keeps `(` as a grouping bracket', () => {
  // The companion case: with an operator between them, `costume` is the chip term and `(pikachu)` is a group — a
  // reader who wants both can combine them that way without triggering the atom rule.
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

test('an empty or blank value is a parse error', () => {
  expect(refusedFor('costume()')).toBe('`costume(…)` needs a value between its brackets');
  expect(refusedFor('form(   )')).toBe('`form(…)` needs a value between its brackets');
});

test('a text value with nothing to look for is a parse error', () => {
  // A value that folds to nothing would be a substring of every name, which is no search at all.
  expect(refusedFor('costume(-)')).toMatch(/`-` has no letter or digit/);
});

test('an unclosed `(` is a parse error named after the atom', () => {
  expect(refusedFor('costume(gofest 2026')).toMatch(/costume\(.*never closed/);
});

test('the value is kept as typed, trimmed at its ends', () => {
  // The spaces inside are part of the value, so the pill writes back what was typed; the ones at its ends are not.
  expect(onlyLeaf('costume(  Gofest  2026 )')).toMatchObject({ value: 'Gofest  2026' });
});

test('a call takes one value, and the refusal spells out the outside form', () => {
  /*
   * Every one of the game's operators means the same inside a call's brackets as outside them or nothing at all, so
   * none is read there. The refusal rewrites the reader's own pieces each into a call of its own with the operator
   * between them, which is the query they most likely meant.
   */
  expect(refusedFor('costume(gofest,halloween)')).toBe(
    '`costume(…)` takes one value. Try `costume(gofest),costume(halloween)`',
  );
  expect(refusedFor('form(a&b)')).toBe('`form(…)` takes one value. Try `form(a)&form(b)`');
  expect(refusedFor('costume(!gofest)')).toBe('`costume(…)` takes one value. Try `!costume(gofest)`');
  expect(refusedFor('costume(a | b ; c : d)')).toBe(
    '`costume(…)` takes one value. Try `costume(a)|costume(b);costume(c):costume(d)`',
  );
});

test('a negated atom carries the `!` onto the pill', () => {
  const leaf = onlyLeaf('!costume(gofest 2026)');

  expect(leaf).toEqual({ kind: 'atom', name: 'costume', value: 'gofest 2026', negated: true });
});

test('the name is matched case-insensitively', () => {
  // Registered as `costume` but typable as `Costume`; both reach the same atom.
  expect(onlyLeaf('Costume(Gofest)')).toMatchObject({ kind: 'atom', name: 'costume' });
  expect(onlyLeaf('FORM(Alola)')).toMatchObject({ kind: 'atom', name: 'form' });
});

test('the atom composes with existing operators', () => {
  /*
   * `&` / `,` / `!` all work on the atom pill the same way they work on any other leaf. The tree holds the operators,
   * the composed string carries the atom through them as its own text, and the page handles sendability through
   * `exportOnly` rather than through the arrangement itself.
   */
  const { tree, error } = read('costume(gofest 2026) & shiny,form(alola)');

  expect({ error }).toEqual({ error: null });
  expect(tree && isGroup(tree) ? tree.parts.length : 0).toBe(2);
});

test('every string the page writes out of atom pills, it reads back into the same string', () => {
  // The round trip `parse.test.ts` sweeps for the game's own pills, held to the calls as well: a call is written as the
  // value it was typed with, so the box can always take back what the cards put in it.
  const written = (query: string) => {
    const { tree, error } = read(query);

    return tree === null ? `refused: ${error}` : clausesOf(tree).clauses.join('&');
  };

  expect(written('costume(Gofest 2026)&!form(alola)')).toBe('costume(Gofest 2026)&!form(alola)');

  for (const query of ['(costume(cap red)&shiny),form(alola)', '!(form(a),b)']) {
    const once = written(query);

    expect({ once, again: written(once) }).toEqual({ once, again: once });
    expect(once).not.toMatch(/^refused/);
  }
});

test('`(a&b),(c&d)` grouping still works beside the atom rule', () => {
  // The registry-adjacency rule leaves ordinary grouping untouched.
  const { error } = read('(pikachu&shiny),(pumpkaboo&xxl)');

  expect(error).toBeNull();
});

test('the costume judge is a folded substring match on the resolved human name, spaces kept', () => {
  // Pikachu Gofest 2026 Cap Red: the resolved costume name is `Gofest 2026 Cap Red`.
  const pikachu = byForm('PikachuGofest2026CapRed');

  expect(pikachu.costume).toEqual(['Gofest 2026 Cap Red']);

  // Matches: substring inside the name, case-insensitive, spaces kept on both sides however many were typed.
  expect(judged('costume', 'Gofest 2026', pikachu)).toBe(true);
  expect(judged('costume', 'gofest  2026', pikachu)).toBe(true);
  expect(judged('costume', 'Cap Red', pikachu)).toBe(true);

  // Does not match: spaces are not elided, so joining the words together misses.
  expect(judged('costume', 'Gofest2026', pikachu)).toBe(false);

  // Does not match: a substring that is not inside the costume name.
  expect(judged('costume', 'Halloween', pikachu)).toBe(false);
});

test('a row with no costume answers `no` to a specific-costume query', () => {
  // A plain Charmander: no costume at all. A specific substring is false, not unsure.
  expect(judged('costume', 'anything', byForm('CharmanderNormal'))).toBe(false);
});

test('a row with several costume candidates answers yes/no/unsure by all/none/some', () => {
  /*
   * The export can resolve a form enum to several candidate human names where the game master does not name one
   * uniquely. The judge's rule: `yes` only when every candidate matches the substring (the Pokémon is one of these
   * and they all match), `no` when none matches, and `unsure` when some match and some do not — the row does not
   * say which candidate is the real costume.
   */
  const multi = { ...byForm('PikachuGofest2026CapRed'), costume: ['Gofest 2026 Cap Red', 'Gofest 2026 Cap Yellow'] };

  expect(judged('costume', 'Gofest 2026', multi)).toBe(true);
  expect(judged('costume', 'Halloween', multi)).toBe(false);
  expect(judged('costume', 'Cap Red', multi)).toBe(null);
});

test('a row whose costume is `null` reads as unsure for a specific-costume query', () => {
  // The export named the costume by its enum alone and the game master has no human form for it, so a specific-
  // substring query cannot settle whether it matches.
  const enumOnly = { ...byForm('PikachuGofest2026CapRed'), costume: null };

  expect(judged('costume', 'anything', enumOnly)).toBe(null);
});

test('the form judge reads the form that is not a costume', () => {
  // Marowak's Alola form is a form; folded, so the accents and case a reader types make no difference.
  const marowak = byForm('MarowakAlola');

  expect(judged('form', 'alola', marowak)).toBe(true);
  expect(judged('form', 'ALO', marowak)).toBe(true);
  expect(judged('form', 'Alóla', marowak)).toBe(true);
  expect(judged('form', 'galar', marowak)).toBe(false);

  // Sinistea's costume sits on its Antique form, which is what `form` sees; the costume is `costume`'s alone.
  const sinistea = byForm('SinisteaAHalloween202601');

  expect(judged('form', 'antique', sinistea)).toBe(true);
  expect(judged('form', 'halloween', sinistea)).toBe(false);
});

test('an ordinary form is no to every form, and an unresolved species is unsure', () => {
  // The ordinary form has no name of its own, so nothing is in it; a Pokémon the game master could not resolve has no
  // form the export can say either way about.
  expect(judged('form', 'alola', byForm('CharmanderNormal'))).toBe(false);
  expect(judged('form', 'alola', { ...byForm('MarowakAlola'), species: null, form: null })).toBe(null);
});

test('`nickname(…)` and `species(…)` read as atoms of their own', () => {
  expect(onlyLeaf('nickname(pvp)')).toEqual({ kind: 'atom', name: 'nickname', value: 'pvp', negated: false });
  expect(onlyLeaf('!Species(Chu)')).toEqual({ kind: 'atom', name: 'species', value: 'Chu', negated: true });
});

test('the nickname judge finds the text anywhere in a nickname, and a Pokémon without one is no', () => {
  // The game's bare word only matches the start of a nickname, so a tag kept in the middle of one is the case for this.
  const nicknamed = { ...byForm('DragoniteNormal'), nickname: 'Great PvP' };

  expect(judged('nickname', 'pvp', nicknamed)).toBe(true);
  expect(judged('nickname', 'great  pvp', nicknamed)).toBe(true);
  expect(judged('nickname', 'ultra', nicknamed)).toBe(false);

  // The species is not looked at: a Dragonite with no nickname is no to `nickname(dragon)`.
  const plain = byForm('DragoniteNormal');

  expect(plain.nickname).toBeNull();
  expect(judged('nickname', 'dragon', plain)).toBe(false);

  // Nor is a Pokémon the game master could not resolve unsure: its nickname is still in the export.
  expect(judged('nickname', 'pvp', { ...nicknamed, species: null, form: null })).toBe(true);
});

test('the species judge finds the text anywhere in the English species name, and nowhere else', () => {
  const pikachu = byForm('PikachuNormal');

  expect(judged('species', 'chu', pikachu)).toBe(true);
  expect(judged('species', 'chu', { ...pikachu, species: 'Raichu' })).toBe(true);

  // Not the nickname: a Charmander called Pikachu Fan has no `chu` in its species.
  expect(judged('species', 'chu', { ...byForm('CharmanderNormal'), nickname: 'Pikachu Fan' })).toBe(false);

  // Not the form, the costume or the dex number either, each of which has a term of its own.
  expect(judged('species', 'alola', byForm('MarowakAlola'))).toBe(false);
  expect(judged('species', 'cap red', byForm('PikachuGofest2026CapRed'))).toBe(false);
  expect(judged('species', '25', pikachu)).toBe(false);
});

test('the species judge folds accents and punctuation, and an unresolved species is unsure', () => {
  const flabebe = byForm('FlabebeBlue');

  expect(flabebe.species).toBe('Flabébé');
  expect(judged('species', 'flabebe', flabebe)).toBe(true);
  expect(judged('species', 'FLABÉBÉ', flabebe)).toBe(true);

  // Type: Null is the one species holding a colon, which a call refuses; folded away, the words either side find it.
  const typeNull = { ...byForm('CharmanderNormal'), species: 'Type: Null' };

  expect(judged('species', 'type null', typeNull)).toBe(true);
  expect(refusedFor('species(type: null)')).toBe('`species(…)` takes one value. Try `species(type):species(null)`');

  expect(judged('species', 'chu', { ...byForm('PikachuNormal'), species: null, form: null })).toBe(null);
});

test('a nickname and a species are searched apart, where a bare word finds both', () => {
  // The fixture's Deoxys is nicknamed Sparky: the bare word finds it either way, each atom only by its own name.
  const judge = judging({ rows: ROWS, data: DATA, now: new Date(2026, 11, 1, 12).getTime() });
  const deoxys = byForm('DeoxysAttack');

  const asked = (query: string) => {
    const { tree } = read(query);

    if (tree === null) {
      throw new Error(`\`${query}\` read as nothing`);
    }

    return judge(tree, deoxys);
  };

  expect(deoxys.nickname).toBe('Sparky');
  expect([asked('spark'), asked('deox')]).toEqual(['yes', 'yes']);
  expect([asked('nickname(ark)'), asked('species(ark)')]).toEqual(['yes', 'no']);
  expect([asked('nickname(oxy)'), asked('species(oxy)')]).toEqual(['no', 'yes']);
});

/** The plain Charmander with its IVs set, so each IV atom is judged against numbers the test names. */
const withIVs = (attack: number, defense: number, stamina: number): Row => ({
  ...byForm('CharmanderNormal'),
  iv: { attack, defense, stamina },
});

test('the IV atoms read a number range, each spelling of it, and turn Copy off', () => {
  for (const [query, name, value] of [
    ['iv(44-)', 'iv', '44-'],
    ['iv(44..)', 'iv', '44..'],
    ['iv(37-44)', 'iv', '37-44'],
    ['attack(0..1)', 'attack', '0..1'],
    ['Defense(-1)', 'defense', '-1'],
    ['stamina(15)', 'stamina', '15'],
  ] as const) {
    expect(onlyLeaf(query)).toEqual({ kind: 'atom', name, value, negated: false });

    const { tree } = read(query);

    expect(tree && clausesOf(tree).exportOnly).toEqual([name]);
  }
});

test('`iv` judges the three IVs added up', () => {
  // 15 + 14 + 15 is 44, which every spelling of "44 or more" takes and a span stopping short of it does not.
  const row = withIVs(15, 14, 15);

  expect(judged('iv', '44-', row)).toBe(true);
  expect(judged('iv', '44..', row)).toBe(true);
  expect(judged('iv', '37-44', row)).toBe(true);
  expect(judged('iv', '44', row)).toBe(true);
  expect(judged('iv', '45', row)).toBe(false);
  expect(judged('iv', '37-43', row)).toBe(false);
  expect(judged('iv', '-43', row)).toBe(false);

  // Nothing of zero is lost to a falsy check.
  expect(judged('iv', '0', withIVs(0, 0, 0))).toBe(true);
  expect(judged('iv', '1-', withIVs(0, 0, 0))).toBe(false);
});

test('`attack`, `defense` and `stamina` each judge their own IV alone', () => {
  // Each stat different, so an atom reading the wrong one fails.
  const row = withIVs(0, 14, 15);

  expect(judged('attack', '0..1', row)).toBe(true);
  expect(judged('attack', '0', row)).toBe(true);
  expect(judged('attack', '1-', row)).toBe(false);

  expect(judged('defense', '14', row)).toBe(true);
  expect(judged('defense', '15', row)).toBe(false);
  expect(judged('defense', '..13', row)).toBe(false);

  expect(judged('stamina', '15', row)).toBe(true);
  expect(judged('stamina', '..14', row)).toBe(false);
});

test('a PvP search reads, judges through the tree and lists each IV atom it holds', () => {
  const judge = judging({ rows: ROWS, data: DATA, now: new Date(2026, 11, 1, 12).getTime() });
  const { tree, error } = read('attack(0..1)&defense(14-)&stamina(14-)');

  if (tree === null) {
    throw new Error(`refused: ${error}`);
  }

  expect(judge(tree, withIVs(1, 15, 14))).toBe('yes');
  expect(judge(tree, withIVs(2, 15, 14))).toBe('no');
  expect(judge(tree, withIVs(0, 13, 15))).toBe('no');
  expect(clausesOf(tree)).toMatchObject({
    clauses: ['attack(0..1)', 'defense(14-)', 'stamina(14-)'],
    error: null,
    exportOnly: ['attack', 'defense', 'stamina'],
  });
});

test('an IV value past what the stat can hold is refused with the range it has', () => {
  expect(refusedFor('iv(46)')).toBe('An IV total runs from 0 to 45, so `46` is out of range');
  expect(refusedFor('iv(40-50)')).toBe('An IV total runs from 0 to 45, so `40-50` is out of range');
  expect(refusedFor('attack(16-)')).toBe('One IV runs from 0 to 15, so `16-` is out of range');
  expect(refusedFor('defense(..16)')).toBe('One IV runs from 0 to 15, so `..16` is out of range');
  expect(refusedFor('stamina(20)')).toBe('One IV runs from 0 to 15, so `20` is out of range');
});

test('an IV value that is no number range is refused as one', () => {
  expect(refusedFor('iv(high)')).toBe('`high` is not a number or a range of them, such as `40-45` or `40..`');
  expect(refusedFor('attack(1-0)')).toBe('`1-0` runs backwards. Try `0-1`');
  expect(refusedFor('iv(44,45)')).toBe('`iv(…)` takes one value. Try `iv(44),iv(45)`');
});

test('the game’s own IV bars are untouched by the IV atoms', () => {
  // `4attack` is a word that ends in `attack`, not `attack(`, so it is still the appraisal-bar range it always was.
  expect(onlyLeaf('4attack')).toMatchObject({ kind: 'range', id: 'ivattack' });
  expect(onlyLeaf('3-defense')).toMatchObject({ kind: 'range', id: 'ivdefense' });
});

test('an IV atom round-trips through a shared-link fragment', () => {
  // Both of a number range's separators, `-` and `..`, are ones a link has to carry through unchanged.
  const tree = group('all', [
    { kind: 'atom', name: 'iv', value: '44-', negated: false },
    { kind: 'atom', name: 'attack', value: '0..1', negated: true },
  ]);

  expect(fromFragment(toFragment({ ...emptyState(), tree })).tree).toEqual(tree);
});

/** A plain row caught at a moment of the reader's own clock, so a span's edges fall where the reader's calendar does. */
const caughtAt = (moment: Date): Row => ({ ...byForm('CharmanderNormal'), caught: moment.getTime() });

/** Local midnight at the start of a day. */
const startOf = (year: number, month = 1, date = 1) => new Date(year, month - 1, date);

/** The last millisecond of a day before the next one's midnight. */
const endOf = (year: number, month: number, date: number) => new Date(year, month - 1, date, 23, 59, 59, 999);

test('`caught(…)` reads every spelling of a date range as one pill holding the value as typed', () => {
  for (const value of ['2024', '2024-06', '2024-06-15', '2024-06..2024-08', '2024-06-15..', '..2019']) {
    expect(onlyLeaf(`caught(${value})`)).toEqual({ kind: 'atom', name: 'caught', value, negated: false });
  }
});

test('`caught(…)` holds a catch from the first moment of its span to the last, where the reader is', () => {
  /*
   * Each span with the moments just inside its ends and just outside them. They are built on the local clock, as the
   * reader's calendar is, so the edges hold in whatever zone the suite runs: the last millisecond of 2024 is in
   * `caught(2024)` wherever the reader is, and the first of 2025 is not.
   */
  const spans: [value: string, inside: Date[], outside: Date[]][] = [
    ['2024', [startOf(2024), endOf(2024, 12, 31)], [endOf(2023, 12, 31), startOf(2025)]],
    ['2024-06', [startOf(2024, 6), endOf(2024, 6, 30)], [endOf(2024, 5, 31), startOf(2024, 7)]],
    ['2024-06-15', [startOf(2024, 6, 15), endOf(2024, 6, 15)], [endOf(2024, 6, 14), startOf(2024, 6, 16)]],
    [
      '2024-06..2024-08',
      [startOf(2024, 6), startOf(2024, 7, 15), endOf(2024, 8, 31)],
      [endOf(2024, 5, 31), startOf(2024, 9)],
    ],
    ['2024-06-15..', [startOf(2024, 6, 15), startOf(2030)], [endOf(2024, 6, 14)]],
    ['..2019', [startOf(2016, 7, 6), endOf(2019, 12, 31)], [startOf(2020)]],
  ];

  for (const [value, inside, outside] of spans) {
    const answers = (moments: Date[]) => moments.map((moment) => judged('caught', value, caughtAt(moment)));

    expect({ value, inside: answers(inside), outside: answers(outside) }).toEqual({
      value,
      inside: inside.map(() => true),
      outside: outside.map(() => false),
    });
  }
});

test('a row with no catch date is unsure of `caught(…)`, and of `!caught(…)` as well', () => {
  // `!` turns a yes into a no and back, but a row that cannot say whether it was caught in 2024 cannot say it was not.
  const judge = judging({ rows: ROWS, data: DATA, now: new Date(2026, 11, 1, 12).getTime() });
  const undated = { ...byForm('CharmanderNormal'), caught: null };

  for (const query of ['caught(2024)', '!caught(2024)', 'caught(2024-06-15..)', '!caught(..2019)']) {
    const { tree } = read(query);

    expect({ query, verdict: tree && judge(tree, undated) }).toEqual({ query, verdict: 'unsure' });
  }
});

test('`caught(…)` refuses a value that is not a date range as the query is read', () => {
  // The date range's own refusals, reaching the box rather than judging every row unsure. A relative `30d` is one:
  // the game's own `age` searches that, and the box takes `age0-30` as it is.
  expect(refusedFor('caught(2024-06-01-2024-06-30)')).toBe(
    'A date range takes `..` between its dates, as in `2024-06-01..2024-06-30`',
  );
  expect(refusedFor('caught(30d)')).toMatch(/^`30d` is not a date or a range of them/);
  expect(refusedFor('caught(2024-02-30)')).toBe('`2024-02-30` is not a date');
  expect(refusedFor('caught(2024-08..2024-06)')).toBe('`2024-08..2024-06` runs backwards. Try `2024-06..2024-08`');
  expect(refusedFor('caught(2024,2025)')).toBe('`caught(…)` takes one value. Try `caught(2024),caught(2025)`');
});

test('`caught(…)` turns Copy off and comes back through a link and the box as typed', () => {
  const { tree } = read('caught(2024-06..2024-08)&!caught(2024-07)');

  if (!tree) {
    throw new Error('read returned null');
  }

  const { clauses, exportOnly } = clausesOf(tree);

  expect(clauses).toEqual(['caught(2024-06..2024-08)', '!caught(2024-07)']);
  expect(exportOnly).toEqual(['caught']);
  expect(fromFragment(toFragment({ ...emptyState(), tree })).tree).toEqual(tree);
});

test('`clausesOf` carries atoms into the clauses and names them in `exportOnly`', () => {
  /*
   * The atom belongs in the composed string so the top input shows what the reader arranged, but the string is not
   * sendable to the phone — `exportOnly` names each atom once so the page disables the Copy affordance while leaving
   * Save on. `error` stays null: an export-only search is not a broken one.
   */
  const tree: Node = group('all', [
    { kind: 'atom', name: 'costume', value: 'gofest 2026', negated: false },
    { kind: 'atom', name: 'form', value: 'alola', negated: true },
    { kind: 'atom', name: 'costume', value: 'holiday', negated: false },
    { kind: 'term', id: 'shiny', negated: false },
  ]);

  const { clauses, error, exportOnly } = clausesOf(tree);

  expect(error).toBeNull();
  expect(clauses).toEqual(['costume(gofest 2026)', '!form(alola)', 'costume(holiday)', 'shiny']);
  expect(exportOnly).toEqual(['costume', 'form']);
});

test('`clausesOf` composes clauses as before and reports no exportOnly when no atom is present', () => {
  // Regression guard: adding atom detection must not change the normal path or flag anything export-only.
  const tree: Node = group('all', [
    { kind: 'term', id: 'shiny', negated: false },
    { kind: 'term', id: 'lucky', negated: false },
  ]);

  const { clauses, error, exportOnly } = clausesOf(tree);

  expect(error).toBeNull();
  expect(clauses).toEqual(['shiny', 'lucky']);
  expect(exportOnly).toEqual([]);
});

test('`isAtomName` is case-insensitive and only accepts registered names', () => {
  expect(isAtomName('costume')).toBe(true);
  expect(isAtomName('COSTUME')).toBe(true);
  expect(isAtomName('form')).toBe(true);
  expect(isAtomName('Nickname')).toBe(true);
  expect(isAtomName('species')).toBe(true);
  expect(isAtomName('shiny')).toBe(false);
  expect(isAtomName('')).toBe(false);
});

test('`atomsIn` walks a tree and returns every atom leaf in order', () => {
  const a: Leaf = { kind: 'atom', name: 'costume', value: 'one', negated: false };
  const b: Leaf = { kind: 'atom', name: 'form', value: 'two', negated: true };
  const tree: Node = group('all', [a, { kind: 'term', id: 'shiny', negated: false }, group('any', [b])]);

  expect(atomsIn(tree)).toEqual([a, b]);
});

test('an atom round-trips through a shared-link fragment', () => {
  /*
   * A costume search a reader copies as a link has to come back as the same atom at the other end — otherwise the
   * clipboard button, the fragment encoder and the parser all know the atom but the link does not, and a shared
   * search silently drops its one export-only clause. The `.` is the one the token's name ends at, and the `_` and `!`
   * the ones the stream itself reads, so a value holding each is the one worth sending through.
   */
  const tree = group('all', [
    { kind: 'atom', name: 'costume', value: 'Gofest 2026', negated: false },
    { kind: 'atom', name: 'form', value: 'a.b_c', negated: true },
  ]);
  const state = { ...emptyState(), tree };

  expect(fromFragment(toFragment(state)).tree).toEqual(tree);
});

test('a fragment holding a value its atom refuses drops that pill', () => {
  // A hand-written link is read by the same rule as the box, so it cannot hold a pill the box would have refused.
  const fragment = toFragment({
    ...emptyState(),
    tree: group('all', [
      { kind: 'atom', name: 'costume', value: 'a,b', negated: false },
      { kind: 'atom', name: 'form', value: 'alola', negated: false },
    ]),
  });

  expect(fromFragment(fragment).tree).toEqual(
    group('all', [{ kind: 'atom', name: 'form', value: 'alola', negated: false }]),
  );
});

test('the whole-tree `judge` does not short-circuit atom pills to `yes`', () => {
  /*
   * Regression against a bug where `tree.ts::text` returned null for atoms: `judge()`'s own fast path reads a null-
   * text leaf as "asks nothing" and answers `yes` for every row, so `costume(gofest 2026)` would have matched every
   * Pokémon in the export. The fix is that an atom's text is `name(value)` — non-null — so `judge()` descends into
   * the leaf and reaches the registered judge function.
   */
  const judge = judging({ rows: ROWS, data: DATA, now: new Date(2026, 11, 1, 12).getTime() });
  const tree = group('all', [{ kind: 'atom', name: 'costume', value: 'gofest 2026', negated: false }]);

  expect(judge(tree, byForm('PikachuGofest2026CapRed'))).toBe('yes');
  expect(judge(tree, byForm('CharmanderNormal'))).toBe('no');
});

test('an atom pill has non-null text so `spread` and `size` carry it', () => {
  // Second half of the same regression: `spread()` and `size()` both read a null text as "nothing to write" and
  // drop the pill, so `cards.ts` laying out a typed query with brackets would lose the atom from the cards.
  const atom: Leaf = { kind: 'atom', name: 'costume', value: 'Gofest 2026', negated: false };

  expect(leafText(atom)).toBe('costume(Gofest 2026)');

  // A typed query that needs to be spread into cards (brackets around an atom) still carries the atom to a pill.
  const { tree } = read('(costume(Gofest 2026) & shiny) , lucky');

  if (!tree) {
    throw new Error('read returned null');
  }

  // The atom shows up somewhere in the laid-out cards — walked here to tolerate however `asCards` arranges them.
  expect(atomsIn(cardsOf(tree))).toContainEqual(atom);
});

test('a fragment with an unknown atom name drops that pill', () => {
  // A link that rotted past a renamed atom restores what still means something, as the term/range readers do.
  const fragment = toFragment({
    ...emptyState(),
    tree: group('all', [{ kind: 'atom', name: 'costume', value: 'x', negated: false }]),
  });

  // Hand-mangle the atom's name so the registry no longer recognises it. The `_` separates tokens in a fragment.
  const mangled = fragment.replace(/costume/, 'notanatom');
  const round = fromFragment(mangled);

  // The tree's single atom is dropped, leaving an empty `all`.
  expect(round.tree).toEqual(group('all', []));
});
