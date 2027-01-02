/**
 * Function atoms: `costume(…)`, `form(…)`, `nickname(…)`, `species(…)`, `family(…)`, the IVs, `level(…)`, `caught(…)`,
 * `country(…)`, `event(…)`, `ball(…)`, `background(…)` and whatever `atoms.ts` grows to carry. The three things worth
 * pinning are that the parser reads the atom exactly where it is meant to (and leaves `(` grouping everywhere else),
 * that the judge answers the row against the registered judge function, and that `clauses.js` lists the atom in its
 * `localOnly` field so the page knows to disable Copy — three ends of the same wire, which is why they sit in one file
 * rather than threaded through three.
 */

import { expect, onTestFinished, test, vi } from 'vitest';

import { byForm, JUDGE, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { treeOf } from '../testing/search.js';
import { testEveryZone } from '../testing/zones.js';
import { clausesOf, copiesAs, current, layoutOf } from '../testing/with-built-ins.js';
import type { Row } from '../inventory/snapshot.mts';
import { atomsIn, ATOMS, isAtomName, NATIVE } from './atoms.js';
import { emptyState, fromFragment, toFragment } from './link.js';
import { read } from './parse.js';
import { FILTER } from './references.js';
import { arranged, group, isGroup, leafText, type Leaf, type Node } from './tree.js';

/** What the named atom answers of one row for a value as typed. */
function judged(name: string, value: string, row: Row) {
  const atom = ATOMS.get(name);

  if (!atom) {
    throw new Error(`\`${name}\` is not registered`);
  }

  return atom.judge(value, row);
}

/** The one pill a single-atom query reads as, so each assertion names only the leaf it is about. */
function onlyLeaf(query: string): Leaf {
  const tree = treeOf(query);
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

test.for([...ATOMS.values()])(
  '`$name(…)` says what it finds, with an example calling it',
  ({ name, description, example }) => {
    // The help dialog lists every atom this way, so one without either would show a gap there.
    expect(description).toMatch(/^[A-Z].*\.$/u);
    expect(onlyLeaf(example)).toMatchObject({ kind: 'atom', name, negated: false });
  },
);

test.for([...ATOMS.values()])(
  '`$name(…)`’s example copies exactly where some of its values do',
  ({ name, example, native }) => {
    // So the dialog can show what Copy writes beside the example, wherever there is anything to show. A `filter(…)`
    // copies as the search it names, which for the example's built-in is one the game can take.
    expect(copiesAs(example) !== null).toBe(
      native !== undefined || NATIVE.some((row) => row.atom === name) || name === FILTER,
    );
  },
);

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
   * `costume (pikachu)` with a space is no atom: the atom check refuses a trailing-whitespace word. The
   * token stays `costume` the term and `(pikachu)` is an ordinary group — which, since the grammar has no implicit
   * AND, reaches the parser as a missing-operator refusal. What this pins is that the atom path did not fire: the
   * refusal is the grammar's, not one about the atom's value.
   */
  const refusal = refusedFor('costume (pikachu)');

  expect(refusal).toMatch(/missing in front of `\(`/);
  expect(refusal).not.toMatch(/costume\(/);
});

test('an unknown name touching `(` is refused as no such function, not as a missing operator', () => {
  expect(refusedFor('foo()')).toBe('There is no function called `foo`');
  expect(refusedFor('shiny&!bar(x)')).toBe('There is no function called `bar`');

  // Inside a group too, where the grammar alone would have said the group's `(` is never closed.
  expect(refusedFor('(shiny,foo(x))')).toBe('There is no function called `foo`');

  // A term can hold spaces, and only its last word is the atom's name — which, where it is a known one, is fine.
  expect(refusedFor('shiny foo(x)')).toBe('There is no function called `foo`');
  expect(refusedFor('shiny costume(pikachu)')).toBe('An `&` or a `,` is missing in front of `costume`');

  // A space before the `(` is still a group with no operator in front of it.
  expect(refusedFor('foo (x)')).toMatch(/missing in front of `\(`/);
});

test('a range with its span in brackets is refused with the way to write it', () => {
  expect(refusedFor('cp(1500-2500)')).toBe('`cp` takes no brackets. Try `cp1500-2500`');
  expect(refusedFor('shiny & !CP(1500-)')).toBe('`CP` takes no brackets. Try `CP1500-`');
  expect(refusedFor('mega(2)')).toBe('`mega` takes no brackets. Try `mega2`');

  // `attack(15)` is the Attack IV, so `hp(15)` may well be meant for the HP one, which goes no higher than 15.
  expect(refusedFor('hp(15)')).toBe('`hp` takes no brackets. Try `hp15`, or `stamina(15)` for the HP IV');
  expect(refusedFor('hp(100-)')).toBe('`hp` takes no brackets. Try `hp100-`');

  // With a space the bracket is still the number's, but after a word that is a search by itself it may be a group.
  expect(refusedFor('cp (1500)')).toBe('`cp` takes no brackets. Try `cp1500`');
  expect(refusedFor('dynamax (1-151)')).toMatch(/missing in front of `\(`/);

  // Nothing in the brackets that the range could be written with.
  expect(refusedFor('cp()')).toBe('There is no function called `cp`');
  expect(refusedFor('cp(shiny)')).toBe('There is no function called `cp`');
});

test('an explicit operator between the name and `(` keeps `(` as a grouping bracket', () => {
  // The companion case: with an operator between them, `costume` is the term and `(pikachu)` is a group — a
  // reader who wants both can combine them that way without triggering the atom rule.
  expect(read('costume & (pikachu)')).toEqual({
    tree: group('all', [
      { kind: 'term', id: 'costume', negated: false },
      { kind: 'name', text: 'pikachu', negated: false },
    ]),
    error: null,
  });
});

test('an unregistered name does not trigger the atom rule', () => {
  /*
   * A name that happens to be the catalogue's `shiny` term still reaches the ordinary tokenisation because `shiny` is
   * not a registered atom. `shiny & (lucky)` is the term `shiny` AND a group holding `lucky`, both of them kept by
   * the grammar untouched where no atom lives.
   */
  expect(read('shiny & (lucky)')).toEqual({
    tree: group('all', [
      { kind: 'term', id: 'shiny', negated: false },
      { kind: 'term', id: 'lucky', negated: false },
    ]),
    error: null,
  });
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
  // Brackets are written as spaces, so these alone would be a substring of every name, which is no search at all.
  expect(refusedFor('costume(())')).toBe('`()` has nothing to look for');
});

test('an unclosed `(` is a parse error named after the atom', () => {
  expect(refusedFor('costume(gofest 2026')).toMatch(/costume\(.*never closed/);
});

test('brackets inside a value nest, so only the one matching the atom’s own closes it', () => {
  expect(onlyLeaf('nickname(Great (PvP))')).toMatchObject({ name: 'nickname', value: 'Great (PvP)' });

  // One `(` more than `)` leaves the atom open, however many closers sit inside the value.
  expect(refusedFor('nickname(a(b)')).toMatch(/nickname\(.*never closed/);
});

test('the value is kept as typed, trimmed at its ends', () => {
  // The spaces inside are part of the value, so the pill writes back what was typed; the ones at its ends are not.
  expect(onlyLeaf('costume(  Gofest  2026 )')).toMatchObject({ value: 'Gofest  2026' });
});

test('an atom takes one value, and the refusal spells out the outside form', () => {
  /*
   * Every one of the game's operators means the same inside an atom's brackets as outside them or nothing at all, so
   * none is read there. The refusal rewrites the reader's own pieces each into an atom of its own with the operator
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

test('what the refusal of a second value says to try can be typed', () => {
  for (const [typed, suggested] of [
    // A sign at the end, or with no name on one side of it.
    ['tag("Trade!")', 'tag("Trade")'],
    ['nickname(ace!)', 'nickname(ace)'],
    ['costume(a,)', 'costume(a)'],
    ['tag(PvP:)', 'tag(PvP)'],
    ['tag(, a!!, & !b!)', 'tag(a)&!tag(b)'],

    // A `!` inside a name, which only a name in quotes is compared without.
    ['tag("Hey! You")', 'tag("Hey You")'],
    ['tag(Hey! You)', 'tag(Hey)'],

    // One in front of a name means _not_, unless the quotes round the whole value have it in them too.
    ['tag("!Trade")', 'tag("Trade")'],
    ['tag("a, !b")', 'tag("a"),tag("b")'],
    ['tag(!"Trade")', '!tag("Trade")'],

    // Quotes round each name rather than round them all.
    ['tag("a","b!")', 'tag("a"),tag("b")'],
    ['tag(a,"b!")', 'tag(a),tag("b")'],

    // A bracket stays with its pair, and goes where a sign parts the two.
    ['costume(a (b) c, d)', 'costume(a (b) c),costume(d)'],
    ['costume(a (b, c))', 'costume(a b),costume(c)'],
  ] as const) {
    const atom = typed.slice(0, typed.indexOf('('));

    expect(refusedFor(typed)).toBe(`\`${atom}(…)\` takes one value. Try \`${suggested}\``);
    expect(read(suggested).error, suggested).toBeNull();
  }

  const tagged = { ...byForm('PikachuNormal'), tags: ['Hey! You'] };

  expect(judged('tag', '"Hey You"', tagged)).toBe(true);
  expect(judged('tag', 'Hey', tagged)).toBe(true);

  expect(judged('tag', '"Trade"', { ...tagged, tags: ['!Trade'] })).toBe(true);

  // Signs alone leave nothing to suggest.
  expect(refusedFor('tag("!!!")')).toBe('`!!!` has nothing to look for');
  expect(refusedFor('costume(,)')).toBe('`,` has nothing to look for');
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
   * `localOnly` rather than through the arrangement itself.
   */
  expect(read('costume(gofest 2026) & shiny,form(alola)')).toEqual({
    tree: group('all', [
      { kind: 'atom', name: 'costume', value: 'gofest 2026', negated: false },
      group('any', [
        { kind: 'term', id: 'shiny', negated: false },
        { kind: 'atom', name: 'form', value: 'alola', negated: false },
      ]),
    ]),
    error: null,
  });
});

test('every string the page writes out of atom pills, it reads back into the same string', () => {
  // The round trip `parse.test.ts` sweeps for the game's own pills, held to the atoms as well: an atom is written as
  // the value it was typed with, so the box can always take back what the layout put in it.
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
  expect(read('(pikachu&shiny),(pumpkaboo&xxl)')).toEqual({
    tree: group('any', [
      group('all', [
        { kind: 'name', text: 'pikachu', negated: false },
        { kind: 'term', id: 'shiny', negated: false },
      ]),
      group('all', [
        { kind: 'name', text: 'pumpkaboo', negated: false },
        { kind: 'term', id: 'xxl', negated: false },
      ]),
    ]),
    error: null,
  });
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

test('a costume is found by its title and by the game master’s name for it, quoted or not', () => {
  const wearing = (...costume: string[]): Row => ({ ...byForm('PikachuNormal'), costume });
  const clone = wearing('Copy 2019');
  const espeon = wearing('Gofest 2024 Sscarf');
  const champion = wearing('Wcs 2026');

  for (const value of ['clone', 'copy 2019', '"Clone"', '"Copy 2019"']) {
    expect(judged('costume', value, clone), value).toBe(true);
    expect(judged('costume', value, espeon), value).toBe(false);
  }

  // Its name in whole words holds the event, which the title does not.
  for (const value of [
    'day scarf',
    'go fest',
    'gofest',
    'sscarf',
    '"Day Scarf"',
    '"GO Fest 2024 Sscarf"',
    '"Gofest 2024 Sscarf"',
  ]) {
    expect(judged('costume', value, espeon), value).toBe(true);
    expect(judged('costume', value, champion), value).toBe(false);
  }

  for (const value of ['world championships', 'wcs', '"World Championships 2026"', '"Wcs 2026"']) {
    expect(judged('costume', value, champion), value).toBe(true);
    expect(judged('costume', value, clone), value).toBe(false);
  }

  // One name is a costume of its own on each species, found by its title there and by the name they share.
  const [gengar, sableye, slowpoke] = [
    ['Gengar', 'Costume 2020'],
    ['Sableye', 'Costume 2020'],
    ['Slowpoke', 'Pi'],
  ].map(([species = '', name = '']): Row => ({ ...wearing(name), species })) as [Row, Row, Row];

  for (const [value, ...found] of [
    ['litwick hat', sableye],
    ['"Halloween 2020"', gengar],
    ['costume 2020', gengar, sableye],
    ['"Costume 2020"', gengar, sableye],
    ['pi', slowpoke],
    ['hat', sableye, slowpoke],
    ['"Hat"', slowpoke],
  ] as const) {
    expect(
      [gengar, sableye, slowpoke].filter((row) => judged('costume', value, row)),
      value,
    ).toEqual(found);
  }

  // An Armored Mewtwo's is only `A` in the game master, which is a form of Unown's and no costume there.
  for (const value of ['armored', 'a', '"Armored"', '"A"']) {
    expect(judged('costume', value, { ...wearing('A'), dex: 150, species: 'Mewtwo' }), value).toBe(true);
    expect(judged('costume', value, { ...byForm('UnownR'), form: 'A' }), value).toBe(false);
  }

  // Part of a title is no whole name, and a costume that could be either of two is unsure by both of its names.
  expect(judged('costume', '"GO Fest"', espeon)).toBe(false);
  expect(judged('costume', 'clone', wearing('Copy 2019', 'Holiday 2016'))).toBe(null);
  expect(judged('costume', 'copy', wearing('Copy 2019', 'Holiday 2016'))).toBe(null);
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

test.for([
  ['Alola', 'alola', 'alolan'],
  ['Galarian', 'galar', 'galarian'],
  ['Hisuian', 'hisui', 'hisuian'],
  ['Paldea', 'paldea', 'paldean'],
])('a form the game master names `%s` is found by `%s` and by `%s`', ([form = '', ...words]) => {
  const regional = { ...byForm('MarowakAlola'), form };
  const other = { ...regional, form: form === 'Alola' ? 'Paldea' : 'Alola' };

  for (const value of words.flatMap((word) => [word, `"${word}"`])) {
    const found = [regional, other, byForm('CharmanderNormal')].map((row) => judged('form', value, row));

    expect({ value, found }).toEqual({ value, found: [true, false, false] });
  }
});

test('a regional form with more to its name is found by its region said either way', () => {
  const aqua = { ...byForm('MarowakAlola'), species: 'Tauros', form: 'Paldea Aqua' };

  expect(judged('form', 'paldean', aqua)).toBe(true);
  expect(judged('form', 'paldean aqua', aqua)).toBe(true);
  expect(judged('form', '"paldea aqua"', aqua)).toBe(true);
  expect(judged('form', '"paldean aqua"', aqua)).toBe(true);
  expect(judged('form', '"paldean"', aqua)).toBe(false);
});

test('a form the game master names by a code is found by that name and by its title, whole or in part', () => {
  const formed = (species: string, form: string) => ({ ...byForm('MarowakAlola'), species, form });

  const zacian = formed('Zacian', 'Hero');
  const palafin = formed('Palafin', 'Hero');

  // A search saved before the titles were shown is written with the game master's name.
  for (const value of ['hero', '"hero"', 'Hero']) {
    expect([value, judged('form', value, zacian), judged('form', value, palafin)]).toEqual([value, true, true]);
  }

  for (const value of ['hero of many battles', '"Hero of Many Battles"', 'many']) {
    expect([value, judged('form', value, zacian), judged('form', value, palafin)]).toEqual([value, true, false]);
  }

  const found = (value: string, species: string, form: string) => judged('form', value, formed(species, form));

  expect([found('two-segment', 'Dudunsparce', 'Two'), found('two', 'Dudunsparce', 'Two')]).toEqual([true, true]);

  // Basculin's title has the hyphen that the game master's name leaves out.
  for (const value of ['red striped', '"red striped"', 'red-striped', '"red-striped"', 'striped']) {
    expect([value, found(value, 'Basculin', 'Red Striped')]).toEqual([value, true]);
  }

  expect([found('50%', 'Zygarde', 'Fifty Percent'), found('fifty percent', 'Zygarde', 'Fifty Percent')]).toEqual([
    true,
    true,
  ]);
  expect([found('"50%"', 'Zygarde', 'Fifty Percent'), found('"50%"', 'Zygarde', 'Complete Fifty Percent')]).toEqual([
    true,
    false,
  ]);
  expect([found('apex', 'Lugia', 'S'), found('"s"', 'Lugia', 'S'), found('apex', 'Raikou', 'S')]).toEqual([
    true,
    true,
    false,
  ]);
  expect([found('question mark', 'Unown', 'Question Mark'), found('?', 'Unown', 'Question Mark')]).toEqual([
    true,
    true,
  ]);
  expect([found('exclamation', 'Unown', 'Exclamation Point'), found('?', 'Unown', 'Exclamation Point')]).toEqual([
    true,
    false,
  ]);
});

test('a form is found by its name on the Pokédex page as well, typed from its start', () => {
  const formed = (dex: number, species: string, form: string | null) => ({ ...byForm('UnownR'), dex, species, form });

  const rows = {
    burmy: formed(412, 'Burmy', 'Plant'),
    dialga: formed(483, 'Dialga', 'Origin'),
    ordinaryDialga: formed(483, 'Dialga', null),
    deoxys: formed(386, 'Deoxys', null),
    flabebe: formed(669, 'Flabébé', 'Blue'),
    toxtricity: formed(849, 'Toxtricity', 'Low Key'),
    oricorio: formed(741, 'Oricorio', 'Pompom'),
    tauros: formed(128, 'Tauros', 'Paldea Aqua'),
    unown: byForm('UnownR'),
  };

  const found = (value: string) =>
    Object.entries(rows).flatMap(([name, row]) => (judged('form', value, row) === true ? [name] : []));

  expect(found('plant cloak')).toEqual(['burmy']);
  expect(found('plant cl')).toEqual(['burmy']);
  expect(found('"Plant Cloak"')).toEqual(['burmy']);
  expect(found('"plant cl"')).toEqual([]);
  expect(found('sandy cloak')).toEqual([]);
  expect(found('origin forme')).toEqual(['dialga']);
  expect(found('altered forme')).toEqual(['ordinaryDialga']);
  expect(found('normal')).toEqual(['deoxys']);
  expect(found('"normal"')).toEqual(['deoxys']);
  expect(found('blue flower')).toEqual(['flabebe']);
  expect(found('low key form')).toEqual(['toxtricity']);
  expect(found('pom-pom style')).toEqual(['oricorio']);
  expect(found('pom pom style')).toEqual(['oricorio']);
  expect(found('aqua breed')).toEqual(['tauros']);

  // The last word that many names share and the start of an ordinary form's find no more than they would without them.
  expect(found('r')).toEqual(['dialga', 'unown']);
  expect(found('f')).toEqual([]);
  expect(found('n')).toEqual(['burmy', 'dialga', 'tauros']);
  expect(found('form')).toEqual([]);
});

test('an ordinary form the Pokédex page has no name for is no to every form, and an unresolved species is unsure', () => {
  // It has no name of its own, so nothing is in it; a Pokémon the game master could not resolve has no form the export
  // can say either way about.
  expect(judged('form', 'alola', byForm('CharmanderNormal'))).toBe(false);
  expect(judged('form', 'alola', { ...byForm('MarowakAlola'), species: null, form: null })).toBe(null);
  expect(judged('form', '"alolan"', { ...byForm('MarowakAlola'), species: null, form: null })).toBe(null);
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

  // Signs alone are looked for as typed, so they find the nickname holding them and not every nickname.
  const starred = { ...nicknamed, nickname: 'Great ☆☆' };

  expect(judged('nickname', '☆☆', starred)).toBe(true);
  expect(judged('nickname', '☆☆', nicknamed)).toBe(false);
  expect(judged('nickname', '"☆☆"', starred)).toBe(false);
  expect(judged('nickname', '"☆☆"', { ...nicknamed, nickname: '☆☆' })).toBe(true);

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

  // Type: Null is the one species holding a colon, which an atom refuses; folded away, the words either side find it.
  const typeNull = { ...byForm('CharmanderNormal'), species: 'Type: Null' };

  expect(judged('species', 'type null', typeNull)).toBe(true);
  expect(refusedFor('species(type: null)')).toBe('`species(…)` takes one value. Try `species(type):species(null)`');

  // A hyphen can be typed as a space, in quotes or not, as it can in the name typed on its own.
  const porygonZ = { ...typeNull, species: 'Porygon-Z' };

  for (const value of ['porygon-z', 'porygon z', 'porygonz', '"porygon z"']) {
    expect([value, judged('species', value, porygonZ), judged('species', value, typeNull)]).toEqual([
      value,
      true,
      false,
    ]);
  }

  expect(judged('species', 'chu', { ...byForm('PikachuNormal'), species: null, form: null })).toBe(null);
});

test('a nickname and a species are searched apart, where a bare word finds both', () => {
  // The fixture's Deoxys is nicknamed Sparky: the bare word finds it either way, each atom only by its own name.
  const deoxys = byForm('DeoxysAttack');

  const asked = (query: string) => {
    const tree = treeOf(query);

    return JUDGE(tree, deoxys);
  };

  expect(deoxys.nickname).toBe('Sparky');
  expect([asked('spark'), asked('deox')]).toEqual(['yes', 'yes']);
  expect([asked('nickname(ark)'), asked('species(ark)')]).toEqual(['yes', 'no']);
  expect([asked('nickname(oxy)'), asked('species(oxy)')]).toEqual(['no', 'yes']);
});

test('an empty `nickname()` is any nickname, so `!nickname()` finds the Pokémon never given one', () => {
  expect(onlyLeaf('nickname()')).toEqual({ kind: 'atom', name: 'nickname', value: '', negated: false });
  expect(onlyLeaf('!Nickname(  )')).toEqual({ kind: 'atom', name: 'nickname', value: '', negated: true });

  // The fixture's one nicknamed Pokémon is its Deoxys, Sparky.
  const found = (query: string) => {
    const asked = treeOf(query);

    return ROWS.filter((row) => JUDGE(asked, row) === 'yes');
  };

  expect(found('nickname()').map((row) => row.nickname)).toEqual(['Sparky']);
  expect(found('!nickname()')).toEqual(ROWS.filter((row) => row.nickname === null));
  expect(found('!nickname()')).toHaveLength(ROWS.length - 1);

  // An export that writes no nickname as an empty one rather than none is no nickname either.
  expect(judged('nickname', '', { ...byForm('DragoniteNormal'), nickname: '' })).toBe(false);

  // The game has no term for it, so Copy is off, and a link carries the empty atom through.
  const tree = treeOf('!nickname()&shiny');

  expect(clausesOf(tree)).toMatchObject({ clauses: ['!nickname()', 'shiny'], error: null, localOnly: ['nickname()'] });
  expect(fromFragment(toFragment({ ...emptyState(), tree })).tree).toEqual(tree);

  // The other text atoms still want a value: an empty `costume()` would be every costume, and `costume` is that term.
  expect(refusedFor('costume()')).toBe('`costume(…)` needs a value between its brackets');
});

test('`tag(…)` reads as an atom of its own', () => {
  expect(onlyLeaf('tag(Keepers)')).toEqual({ kind: 'atom', name: 'tag', value: 'Keepers', negated: false });
  expect(onlyLeaf('!TAG( pvp great )')).toEqual({ kind: 'atom', name: 'tag', value: 'pvp great', negated: true });
});

test('the tag judge completes a tag’s name as the game’s `#` does, and an untagged Pokémon is no', () => {
  // The fixture's Pikachu carries the export's `Keepers` tag, read through `pokemonTagIds` into the row.
  const pikachu = byForm('PikachuNormal');

  expect(pikachu.tags).toEqual(['Keepers']);
  expect(judged('tag', 'keepers', pikachu)).toBe(true);
  expect(judged('tag', 'KEEP', pikachu)).toBe(true);
  expect(judged('tag', 'eepers', pikachu)).toBe(false);
  expect(judged('tag', 'keepers 2', pikachu)).toBe(false);

  // Any one of several tags is enough, each compared as written, as the game compares them (`startsAsWritten`).
  const pvp = { ...pikachu, tags: ['Keepers', 'PvP Great', '★Best'] };

  expect(judged('tag', 'pvp g', pvp)).toBe(true);
  expect(judged('tag', '★best', pvp)).toBe(true);
  expect(judged('tag', 'best', pvp)).toBe(false);
  expect(judged('tag', 'kéep', pvp)).toBe(false);
  expect(judged('tag', 'pvpg', pvp)).toBe(false);
  expect(judged('tag', 'great', pvp)).toBe(false);

  // In quotes too, but for the punctuation that the brackets cannot hold.
  expect(judged('tag', '"best"', pvp)).toBe(false);
  expect(judged('tag', '"pvp great"', pvp)).toBe(true);
  expect(judged('tag', '"pvp great"', { ...pikachu, tags: ['PvP:Great'] })).toBe(true);

  // Not the nickname, which has an atom of its own.
  expect(judged('tag', 'keepers', { ...byForm('CharmanderNormal'), nickname: 'Keepers' })).toBe(false);

  // A Pokémon with no tag is no, and so is one the game master could not resolve: its tags are still in the export.
  expect(byForm('CharmanderNormal').tags).toEqual([]);
  expect(judged('tag', 'keepers', byForm('CharmanderNormal'))).toBe(false);
  expect(judged('tag', 'keepers', { ...pikachu, species: null, form: null })).toBe(true);
});

test('`tag(…)` finds what `#` finds, and Copy writes it as `#`', () => {
  const rows = [...ROWS, { ...byForm('CharmanderNormal'), tags: ['Remote Trade', 'PvP Great'] }];

  /** The rows a query finds, by where each sits, so two queries' answers can be compared whole. */
  const found = (query: string) => {
    const tree = treeOf(query);

    return rows.map((row) => JUDGE(tree, row));
  };

  for (const [typed, game] of [
    ['tag(keepers)', '#keepers'],
    ['tag(keep)', '#keep'],
    ['tag(Trade)', '#Trade'],
    ['tag(remote trade)', '#remote trade'],
    ['tag(pvp great)', '#pvp great'],
    ['!tag(keep)', '!#keep'],
    ['shiny & tag(keep),tag(trade)', 'shiny & #keep,#trade'],
  ] as const) {
    const { tree } = read(typed);
    const written = tree && clausesOf(tree);

    expect({ typed, clauses: written?.clauses.join(' & '), localOnly: written?.localOnly }).toEqual({
      typed,
      clauses: game,
      localOnly: [],
    });
    expect({ typed, found: found(typed) }).toEqual({ typed, found: found(game) });
  }

  // The fixture's two tags, each on the one Pokémon carrying it.
  const tagged = (query: string) => {
    const tree = treeOf(query);

    return ROWS.filter((row) => JUDGE(tree, row) === 'yes').map((row) => row.raw.formName);
  };

  expect(tagged('tag(keep)')).toEqual(['PikachuNormal']);
  expect(tagged('tag(trade)')).toEqual(['MarowakAlola']);
});

test('`family(…)` finds what `+` finds, and Copy writes it as `+`', () => {
  /** The rows a query finds, by where each sits, so two queries' answers can be compared whole. */
  const found = (query: string) => {
    const tree = treeOf(query);

    return ROWS.map((row) => JUDGE(tree, row));
  };

  for (const [typed, game] of [
    ['family(pikachu)', '+pikachu'],
    ['family(Raichu)', '+raichu'],
    ['family(pika)', '+pika'],
    ['family(char)', '+char'],
    ['!family(pikachu)', '!+pikachu'],
    ['shiny & family(pikachu),family(marowak)', 'shiny & +pikachu,+marowak'],
  ] as const) {
    const { tree } = read(typed);
    const written = tree && clausesOf(tree);

    expect({ typed, clauses: written?.clauses.join(' & '), localOnly: written?.localOnly }).toEqual({
      typed,
      clauses: game,
      localOnly: [],
    });
    expect({ typed, found: found(typed) }).toEqual({ typed, found: found(game) });
  }

  // Any species of the family finds the whole of it, Pikachu among the fixture's Pokémon either way.
  const family = (query: string) => {
    const tree = treeOf(query);

    return ROWS.filter((row) => JUDGE(tree, row) === 'yes').map((row) => row.raw.formName);
  };

  expect(family('family(pikachu)')).toContain('PikachuNormal');
  expect(family('family(raichu)')).toEqual(family('family(pikachu)'));
  expect(family('family(pichu)')).toEqual(family('family(pikachu)'));
  expect(family('family(pikachu)')).not.toContain('CharmanderNormal');
});

/** Every form the game master has of the species in a family with `species`, as rows. */
const kinOf = (species: string): Row[] => {
  const families = new Set(DATA.forms.filter((form) => form.species === species).map(({ family }) => family));

  return DATA.forms
    .filter(({ family }) => families.has(family))
    .map((form) => ({
      ...byForm('PikachuNormal'),
      dex: form.dex,
      species: form.species,
      form: form.costume ? null : form.form,
      costume: form.costume && form.form !== null ? [form.form] : [],
    }));
};

test('`family(…)` leaves out a form that is no part of the evolution named, where `+` finds it', () => {
  const found = (query: string, species: string) => {
    const tree = treeOf(query);
    const rows = kinOf(species).filter((row) => row.costume?.length === 0 && JUDGE(tree, row) === 'yes');

    return rows.map((row) => [row.form, row.species].filter(Boolean).join(' ')).sort();
  };

  // Only the Galarian Mr. Mime becomes Mr. Rime, and only Kanto's comes from Mime Jr.
  expect(found('+mr. rime', 'Mr. Rime')).toEqual(['Galarian Mr. Mime', 'Mime Jr.', 'Mr. Mime', 'Mr. Rime']);
  expect(found('family(Mr. Rime)', 'Mr. Rime')).toEqual(['Galarian Mr. Mime', 'Mr. Rime']);
  expect(found('family("Mr. Rime")', 'Mr. Rime')).toEqual(['Galarian Mr. Mime', 'Mr. Rime']);
  expect(found('!family(Mr. Rime)', 'Mr. Rime')).toEqual(['Mime Jr.', 'Mr. Mime']);
  expect(found('family(mime jr.)', 'Mr. Rime')).toEqual(['Mime Jr.', 'Mr. Mime']);

  // Mr. Mime is in both lines, whichever form it is in.
  expect(found('family(mr. mime)', 'Mr. Rime')).toEqual(found('+mr. mime', 'Mr. Rime'));

  // Alolan and Kanto's Meowth both become Persian, and Galarian Zigzagoon Obstagoon by way of Galarian Linoone.
  expect(found('family(persian)', 'Persian')).toEqual(['Alola Meowth', 'Alola Persian', 'Meowth', 'Persian']);
  expect(found('family(obstagoon)', 'Obstagoon')).toEqual(['Galarian Linoone', 'Galarian Zigzagoon', 'Obstagoon']);

  // A Pokémon in a costume is found like any other, even in one the game never lets evolve.
  const costumed = (query: string, species: string) =>
    kinOf(species).filter((row) => row.costume?.length !== 0 && JUDGE(treeOf(query), row) === 'yes');

  expect(costumed('family(raichu)', 'Raichu')).toEqual(costumed('+raichu', 'Raichu'));
  expect(costumed('family(raichu)', 'Raichu')).not.toEqual([]);
});

test('`family(…)` folds the names of the split families once, and not again for every Pokémon', () => {
  for (const query of ['family(pikachu)', 'family(mr. rime)']) {
    const tree = treeOf(query);
    const every = () => ROWS.map((row) => JUDGE(tree, row));
    const answers = every();
    const folding = vi.spyOn(String.prototype, 'normalize');

    onTestFinished(() => folding.mockRestore());
    expect(every()).toEqual(answers);
    expect(folding, query).not.toHaveBeenCalled();
    folding.mockRestore();
  }
});

test('Copy writes `family(…)` as `+` exactly where the two find the same Pokémon, whatever the species', () => {
  const narrower = [...new Set(DATA.forms.map(({ species }) => species))]
    .filter((species) => read(`family(${species})`).tree !== null)
    .filter((species) => {
      const rows = kinOf(species);
      const [atom, game] = [`family(${species})`, `+${species.toLowerCase()}`];
      const [kept, all] = [atom, game].map((query) => rows.filter((row) => JUDGE(treeOf(query), row) === 'yes'));
      const same = kept?.length === all?.length;

      expect(kept).toEqual(all?.filter((row) => kept?.includes(row)));
      expect({ species, copies: copiesAs(atom) }).toEqual({ species, copies: same ? game : null });

      return !same;
    });

  expect(narrower).toContain('Mr. Rime');
  expect(narrower).not.toContain('Mr. Mime');

  // The start of a name finds the whole family where it names a species in every line, as `mr` does with Mr. Mime.
  expect(copiesAs('family(mr)')).toBe('+mr');
  expect(copiesAs('family(mr. r)')).toBeNull();
});

test('`tag(…)` copies as `#`, and the box and a link keep the atom as typed', () => {
  const tree = group('all', [
    { kind: 'term', id: 'shiny', negated: false },
    { kind: 'atom', name: 'tag', value: 'Keepers', negated: true },
  ]);
  const state = { ...emptyState(), tree };

  expect(current(state)).toMatchObject({ query: 'shiny & !#Keepers', localOnly: [] });
  expect(arranged(tree)).toBe('shiny & !tag(Keepers)');
  expect(fromFragment(toFragment(state)).tree).toEqual(tree);
});

test('a tag value is refused only where the atom cannot hold it, and an emoji is a tag’s start as typed', () => {
  expect(read('tag(!!)').error).toMatch(/nothing to look for/);
  expect(read('tag( )').error).toMatch(/needs a value/);

  // The game's `#🔥` finds a tag starting with the emoji.
  const fiery = { ...byForm('PikachuNormal'), tags: ['🔥 Keep'] };

  expect(judged('tag', '🔥', fiery)).toBe(true);
  expect(judged('tag', '💧', fiery)).toBe(false);

  const { tree } = read('tag(🔥)');

  expect(tree && clausesOf(tree).clauses).toEqual(['#🔥']);
});

/** The plain Charmander with its IVs set, so each IV atom is judged against numbers the test names. */
const withIVs = (attack: number, defense: number, stamina: number): Row => ({
  ...byForm('CharmanderNormal'),
  iv: { attack, defense, stamina },
});

test('the IV atoms read a number range in each spelling, and turn Copy off where the game has no term for it', () => {
  // `iv(37-44)` is the game's `3*` and `stamina(15)` its `4hp`, so those two copy; the rest are named as local-only.
  for (const [query, name, value, local] of [
    ['iv(44-)', 'iv', '44-', ['iv(44-)']],
    ['iv(44..)', 'iv', '44..', ['iv(44..)']],
    ['iv(37-44)', 'iv', '37-44', []],
    ['attack(0..1)', 'attack', '0..1', ['attack(0..1)']],
    ['Defense(-1)', 'defense', '-1', ['defense(-1)']],
    ['stamina(15)', 'stamina', '15', []],
  ] as const) {
    expect(onlyLeaf(query)).toEqual({ kind: 'atom', name, value, negated: false });

    const { tree } = read(query);

    expect({ query, local: tree && clausesOf(tree).localOnly }).toEqual({ query, local });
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
  const tree = treeOf('attack(0..1)&defense(14-)&stamina(14-)');

  expect(JUDGE(tree, withIVs(1, 15, 14))).toBe('yes');
  expect(JUDGE(tree, withIVs(2, 15, 14))).toBe('no');
  expect(JUDGE(tree, withIVs(0, 13, 15))).toBe('no');
  expect(clausesOf(tree)).toMatchObject({
    clauses: ['attack(0..1)', 'defense(14-)', 'stamina(14-)'],
    error: null,
    localOnly: ['attack(0..1)', 'defense(14-)', 'stamina(14-)'],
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

/** The plain Charmander at the level given, so `level(…)` is judged against numbers the test names. */
const atLevel = (level: number): Row => ({ ...byForm('CharmanderNormal'), level });

test('`level(…)` reads a level or a span of them, halves included, as one pill holding the value as typed', () => {
  for (const value of ['40', '20.5', '40-', '40.5..', '-30', '30..35.5']) {
    expect(onlyLeaf(`level(${value})`)).toEqual({ kind: 'atom', name: 'level', value, negated: false });
  }

  expect(onlyLeaf('Level( 40- )')).toEqual({ kind: 'atom', name: 'level', value: '40-', negated: false });
});

test('`level(…)` holds a level between its ends, both included, and a half past an end is outside it', () => {
  expect(judged('level', '40', atLevel(40))).toBe(true);
  expect(judged('level', '40', atLevel(40.5))).toBe(false);
  expect(judged('level', '20.5', atLevel(20.5))).toBe(true);
  expect(judged('level', '30-35', atLevel(30))).toBe(true);
  expect(judged('level', '30-35', atLevel(35))).toBe(true);
  expect(judged('level', '30-35', atLevel(35.5))).toBe(false);
  expect(judged('level', '30-35', atLevel(29.5))).toBe(false);
  expect(judged('level', '40.5-', atLevel(50))).toBe(true);
  expect(judged('level', '40.5-', atLevel(40))).toBe(false);
  expect(judged('level', '..1.5', atLevel(1))).toBe(true);
});

test('`level(…)` judges the fixture’s level as the export works it out', () => {
  // The fixture's Dragonite is at 20 on its `cpMultiplier` alone and at 50 with `additionalCpMultiplier` added.
  const dragonite = ROWS.find((row) => row.species === 'Dragonite');

  if (!dragonite) {
    throw new Error('the fixture has no Dragonite');
  }

  expect(dragonite.level).toBe(50);
  expect(judged('level', '50', dragonite)).toBe(true);
  expect(judged('level', '40.5-', dragonite)).toBe(true);
  expect(judged('level', '-40', dragonite)).toBe(false);
});

test('`level(…)` refuses a level the game has not got as the query is read', () => {
  expect(refusedFor('level(0)')).toBe('A level runs from 1 to 51, so `0` is out of range');
  expect(refusedFor('level(52)')).toBe('A level runs from 1 to 51, so `52` is out of range');
  expect(refusedFor('level(20.3)')).toBe('`20.3` is not a level or a range of them, such as `20.5` or `40-`');
  expect(refusedFor('level(40-30)')).toBe('`40-30` runs backwards. Try `30-40`');
  expect(refusedFor('level(40,50)')).toBe('`level(…)` takes one value. Try `level(40),level(50)`');
});

test('`level(…)` turns Copy off and comes back through a link and the box as typed', () => {
  // A half level puts a `.` in the value, after the one a link ends the atom's name at.
  const tree = treeOf('shiny&level(20.5..30)&!level(25)');

  const { clauses, localOnly } = clausesOf(tree);

  expect(clauses).toEqual(['shiny', 'level(20.5..30)', '!level(25)']);
  expect(localOnly).toEqual(['level(20.5..30)', 'level(25)']);
  expect(fromFragment(toFragment({ ...emptyState(), tree })).tree).toEqual(tree);
  expect(read(clauses.join('&')).tree).toEqual(tree);

  // Not `candyxl`, which leaves out a Best Buddy at 40 that this reads at 41 while it is out.
  expect(clausesOf(treeOf('level(40.5-)')).localOnly).toEqual(['level(40.5-)']);
});

/**
 * A plain row caught at a moment of the reader's own clock, so a span's edges fall where the reader's calendar does.
 */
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

testEveryZone('`caught(…)` holds a catch from the first moment of its span to the last, where the reader is', () => {
  /*
   * Each span with the moments just inside its ends and just outside them. They are built on the local clock, as the
   * reader's calendar is, so the edges hold in each zone the sweep runs: the last millisecond of 2024 is in
   * `caught(2024)` wherever the reader is, and the first of 2025 is not. New York's clocks go back on 1 November 2026
   * and Sydney's forward on 4 October, so those days are 25 and 23 hours long there and still end at midnight.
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
    ['2026-11-01', [startOf(2026, 11, 1), endOf(2026, 11, 1)], [endOf(2026, 10, 31), startOf(2026, 11, 2)]],
    ['2026-10-04', [startOf(2026, 10, 4), endOf(2026, 10, 4)], [endOf(2026, 10, 3), startOf(2026, 10, 5)]],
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
  const tree = treeOf('caught(2024-06..2024-08)&!caught(2024-07)');

  const { clauses, localOnly } = clausesOf(tree);

  expect(clauses).toEqual(['caught(2024-06..2024-08)', '!caught(2024-07)']);
  expect(localOnly).toEqual(['caught(2024-06..2024-08)', 'caught(2024-07)']);
  expect(fromFragment(toFragment({ ...emptyState(), tree })).tree).toEqual(tree);
});

/** The plain Charmander caught in the country given. */
const caughtIn = (country: string | null): Row => ({ ...byForm('CharmanderNormal'), country });

test('`country(…)` finds the start of a country’s name, or of a later word in it', () => {
  const finds = (typed: string, ...countries: string[]) =>
    countries.filter((country) => judged('country', typed, caughtIn(country)));

  expect(finds('jap', 'Japan', 'Jamaica')).toEqual(['Japan']);
  expect(finds('KOREA', 'South Korea', 'North Korea', 'Japan')).toEqual(['South Korea', 'North Korea']);
  expect(finds('reunion', 'Réunion')).toEqual(['Réunion']);

  // An everyday short name finds its own country alone, and not one it only starts, as `uk` does Ukraine.
  const short = ['United Kingdom', 'Ukraine', 'United States', 'Australia', 'Russia', 'United Arab Emirates'];

  expect(finds('uk', ...short)).toEqual(['United Kingdom']);
  expect(finds('us', ...short)).toEqual(['United States']);
  expect(finds('USA', ...short)).toEqual(['United States']);
  expect(finds('uae', ...short)).toEqual(['United Arab Emirates']);
  expect(finds('united', ...short)).toEqual(['United Kingdom', 'United States', 'United Arab Emirates']);
});

test('`country(…)` in quotes is the whole name', () => {
  const found = (query: string, ...countries: string[]) =>
    countries.filter((country) => JUDGE(treeOf(query), caughtIn(country)) === 'yes');

  expect(found('country(guinea)', 'Guinea', 'Guinea-Bissau', 'Papua New Guinea')).toHaveLength(3);
  expect(found('country("guinea")', 'Guinea', 'Guinea-Bissau', 'Papua New Guinea')).toEqual(['Guinea']);
  expect(found('country("uk")', 'United Kingdom', 'Ukraine')).toEqual(['United Kingdom']);
});

test('`country(…)` answers every Pokémon in the export yes or no, one with no place among them', () => {
  const answers = (query: string) => ROWS.map((row) => [row.raw.formName, JUDGE(treeOf(query), row)]);
  const found = (query: string) => answers(query).flatMap(([form, answer]) => (answer === 'yes' ? [form] : []));

  // The fixture's Venusaur hatched from an Egg picked up in London.
  expect(found('country(uk)')).toEqual(['VenusaurNormal']);
  expect(found('country(united)')).toEqual(['VenusaurNormal', 'SinisteaAHalloween202601']);
  expect(found('!country(united)')).toHaveLength(ROWS.length - 2);
  expect(answers('country(united)').filter(([, answer]) => answer === 'unsure')).toEqual([]);
  expect(JUDGE(treeOf('country(null)'), caughtIn(null))).toBe('no');
});

test('`country(…)` refuses a value it cannot look for as the query is read', () => {
  expect(refusedFor('country()')).toBe('`country(…)` needs a value between its brackets');
  expect(refusedFor('country(japan,spain)')).toBe('`country(…)` takes one value. Try `country(japan),country(spain)`');
});

test('`country(…)` turns Copy off and comes back through a link and the box as typed', () => {
  const tree = treeOf('shiny&country(uk)&!country("south korea")');

  const { clauses, localOnly } = clausesOf(tree);

  expect(clauses).toEqual(['shiny', 'country(uk)', '!country("south korea")']);
  expect(localOnly).toEqual(['country(uk)', 'country("south korea")']);
  expect(fromFragment(toFragment({ ...emptyState(), tree })).tree).toEqual(tree);
  expect(read(clauses.join('&')).tree).toEqual(tree);
});

/** The plain Charmander caught during the events given, by the keys the export names them by. */
const atEvents = (...events: string[]): Row => ({ ...byForm('CharmanderNormal'), events });

test('`event(…)` reads as one pill holding the value as typed', () => {
  expect(onlyLeaf('event(gofest 2026)')).toEqual({ kind: 'atom', name: 'event', value: 'gofest 2026', negated: false });
  expect(onlyLeaf('!Event( community_day )')).toEqual({
    kind: 'atom',
    name: 'event',
    value: 'community_day',
    negated: true,
  });
});

test('`event(…)` finds a key with its spaces and underscores folded out of both', () => {
  // The fixture's Pikachu was caught during GO Fest 2026, and its Sinistea on a Community Day.
  const pikachu = byForm('PikachuNormal');
  const sinistea = byForm('SinisteaAHalloween202601');

  expect(pikachu.events).toEqual(['gofest2026']);
  expect(judged('event', 'gofest 2026', pikachu)).toBe(true);
  expect(judged('event', 'gofest2026', pikachu)).toBe(true);
  expect(judged('event', 'GO Fest', pikachu)).toBe(true);
  expect(judged('event', 'community day', pikachu)).toBe(false);

  expect(sinistea.events).toEqual(['community_day_snivy_event_name']);
  expect(judged('event', 'community day', sinistea)).toBe(true);
  expect(judged('event', 'community_day', sinistea)).toBe(true);
  expect(judged('event', 'snivy', sinistea)).toBe(true);
  expect(judged('event', 'gofest', sinistea)).toBe(false);
});

test('`event(…)` takes any one of several events, and a Pokémon caught at none is no', () => {
  const both = atEvents('gofest2026_tag', 'safari_city_2026_munich_title');

  expect(judged('event', 'gofest 2026', both)).toBe(true);
  expect(judged('event', 'munich', both)).toBe(true);
  expect(judged('event', 'brisbane', both)).toBe(false);

  // A Pokémon with no event is no, whether the export lists none or leaves the field out, as it does on the Unown.
  expect(judged('event', 'gofest', atEvents())).toBe(false);
  expect(judged('event', 'gofest', byForm('UnownR'))).toBe(false);

  // Signs alone find only a key holding them.
  expect(judged('event', '_', both)).toBe(true);
  expect(judged('event', '☆', both)).toBe(false);
});

test('`event(…)` answers every Pokémon in the export yes or no', () => {
  const answers = (query: string) => {
    const tree = treeOf(query);

    return ROWS.map((row) => [row.raw.formName, JUDGE(tree, row)]);
  };

  const found = (query: string) => answers(query).flatMap(([form, answer]) => (answer === 'yes' ? [form] : []));

  expect(found('event(gofest 2026)')).toEqual(['PikachuNormal']);
  expect(found('event(2026)')).toEqual(['PikachuNormal', 'PikachuGofest2026CapRed']);
  expect(found('!event(2026)')).toHaveLength(ROWS.length - 2);
  expect(answers('event(2026)').filter(([, answer]) => answer === 'unsure')).toEqual([]);
});

test('`event(…)` refuses a value it cannot look for as the query is read', () => {
  expect(refusedFor('event()')).toBe('`event(…)` needs a value between its brackets');
  expect(refusedFor('event(gofest,safari)')).toBe('`event(…)` takes one value. Try `event(gofest),event(safari)`');
});

test('`event(…)` turns Copy off and comes back through a link and the box as typed', () => {
  const tree = treeOf('shiny&event(gofest 2026)&!event(community_day)');

  const { clauses, localOnly } = clausesOf(tree);

  expect(clauses).toEqual(['shiny', 'event(gofest 2026)', '!event(community_day)']);
  expect(localOnly).toEqual(['event(gofest 2026)', 'event(community_day)']);
  expect(fromFragment(toFragment({ ...emptyState(), tree })).tree).toEqual(tree);
  expect(read(clauses.join('&')).tree).toEqual(tree);
});

/** The plain Charmander caught in the ball given. */
const inBall = (ball: Row['ball']): Row => ({ ...byForm('CharmanderNormal'), ball });

test('`ball(…)` reads as one pill holding the value as typed', () => {
  expect(onlyLeaf('ball(master)')).toEqual({ kind: 'atom', name: 'ball', value: 'master', negated: false });
  expect(onlyLeaf('!Ball( Poké Ball )')).toEqual({ kind: 'atom', name: 'ball', value: 'Poké Ball', negated: true });
});

test('`ball(…)` finds part of the ball’s name, folded as the other names are', () => {
  // The fixture's Unown was caught in a Master Ball, and its Dragonite in the GO Safari Ball a Max Battle gives.
  expect(judged('ball', 'master', byForm('UnownR'))).toBe(true);
  expect(judged('ball', 'MASTER BALL', byForm('UnownR'))).toBe(true);
  expect(judged('ball', 'ultra', byForm('UnownR'))).toBe(false);
  expect(judged('ball', 'safari', byForm('DragoniteNormal'))).toBe(true);
  expect(judged('ball', 'go safari', byForm('DragoniteNormal'))).toBe(true);
  expect(judged('ball', 'premier', byForm('DragoniteNormal'))).toBe(false);

  // `poke` and `poké` are the Poké Ball alone, no other ball's name holding the word.
  expect(judged('ball', 'poke', inBall('Poké Ball'))).toBe(true);
  expect(judged('ball', 'poké', inBall('Poké Ball'))).toBe(true);
  expect(judged('ball', 'poke', inBall('Premier Ball'))).toBe(false);
  expect(judged('ball', 'beast', inBall('Beast Ball'))).toBe(true);
});

test('`ball(…)` is no where the export records no ball, and unsure only of a ball newer than its names', () => {
  expect(judged('ball', 'poke', inBall('none'))).toBe(false);
  expect(judged('ball', 'none', inBall('none'))).toBe(false);
  expect(judged('ball', 'poke', inBall(null))).toBe(null);
});

test('`ball(…)` answers every Pokémon in the export yes or no', () => {
  const answers = (query: string) => {
    const tree = treeOf(query);

    return ROWS.map((row) => [row.raw.formName, JUDGE(tree, row)]);
  };

  const found = (query: string) => answers(query).flatMap(([form, answer]) => (answer === 'yes' ? [form] : []));

  expect(found('ball(master)')).toEqual(['UnownR']);
  expect(found('ball(safari)')).toEqual(['PikachuGofest2026CapRed', 'DragoniteNormal']);
  expect(found('!ball(premier)')).toHaveLength(ROWS.length - 3);
  expect(answers('ball(ball)').filter(([, answer]) => answer !== 'yes')).toEqual([]);
});

test('`ball(…)` refuses a value it cannot look for as the query is read', () => {
  expect(refusedFor('ball()')).toBe('`ball(…)` needs a value between its brackets');
  expect(refusedFor('ball(great,ultra)')).toBe('`ball(…)` takes one value. Try `ball(great),ball(ultra)`');
});

test('`ball(…)` turns Copy off and comes back through a link and the box as typed', () => {
  const tree = treeOf('shiny&ball(master)&!ball(poké ball)');

  const { clauses, localOnly } = clausesOf(tree);

  expect(clauses).toEqual(['shiny', 'ball(master)', '!ball(poké ball)']);
  expect(localOnly).toEqual(['ball(master)', 'ball(poké ball)']);
  expect(fromFragment(toFragment({ ...emptyState(), tree })).tree).toEqual(tree);
  expect(read(clauses.join('&')).tree).toEqual(tree);
});

/** The plain Charmander showing the background given, of the kind given. */
const onBackground = (background: Row['background'], backgroundName: string | null): Row => ({
  ...byForm('CharmanderNormal'),
  background,
  backgroundName,
});

test('`background(…)` finds part of the background’s name, folded as the other names are', () => {
  // The fixture's Alolan Marowak shows the Barcelona City Safari's background, and its Dragonite Season 19's.
  expect(judged('background', 'barcelona', byForm('MarowakAlola'))).toBe(true);
  expect(judged('background', 'CITY SAFARI', byForm('MarowakAlola'))).toBe(true);
  expect(judged('background', 'season', byForm('MarowakAlola'))).toBe(false);
  expect(judged('background', 'season 19', byForm('DragoniteNormal'))).toBe(true);

  // A name the game master made unique keeps its number, which is found with or without the `#`.
  expect(judged('background', '2025 #110', onBackground('special', 'Season 18 2025 (#110)'))).toBe(true);
  expect(judged('background', '2025 110', onBackground('special', 'Season 18 2025 (#110)'))).toBe(true);
  expect(judged('background', '2025 #110', onBackground('special', 'Season 18 2025'))).toBe(false);
});

test('`background("…")` finds the background of that whole name, and none whose name only holds it', () => {
  const worlds = onBackground('location', 'World Championships 2026');
  const sanFrancisco = onBackground('location', 'San Francisco World Championships 2026');

  expect(judged('background', 'world championships 2026', worlds)).toBe(true);
  expect(judged('background', 'world championships 2026', sanFrancisco)).toBe(true);
  expect(judged('background', '"world championships 2026"', worlds)).toBe(true);
  expect(judged('background', '"world championships 2026"', sanFrancisco)).toBe(false);
  expect(judged('background', '"world championships"', worlds)).toBe(false);

  // The Search box writes a name made unique without its brackets, and in quotes that is still the whole name.
  expect(judged('background', '"Season 18 2025 #110"', onBackground('special', 'Season 18 2025 (#110)'))).toBe(true);
  expect(judged('background', '"Season 18 2025"', onBackground('special', 'Season 18 2025 (#110)'))).toBe(false);
});

test('`background(…)` is no without a background, and unsure only of a card too new to name, in quotes or not', () => {
  for (const value of ['season', '"season"']) {
    expect(judged('background', value, onBackground('none', null))).toBe(false);
    expect(judged('background', value, onBackground(null, null))).toBe(null);
  }
});

test('`background(…)` answers every Pokémon in the export yes or no', () => {
  const found = (query: string) => {
    const tree = treeOf(query);

    return ROWS.flatMap((row) => (JUDGE(tree, row) === 'yes' ? [row.raw.formName] : []));
  };

  expect(found('background(barcelona)')).toEqual(['MarowakAlola']);
  expect(found('background(20)')).toEqual(['MarowakAlola', 'DragoniteNormal']);
  expect(found('!background(20)')).toHaveLength(ROWS.length - 2);
});

test('`background(…)` turns Copy off and comes back through a link and the box as typed', () => {
  const tree = treeOf('locationbackground&background(city safari)&!background(barcelona)');

  const { clauses, localOnly } = clausesOf(tree);

  expect(clauses).toEqual(['locationbackground', 'background(city safari)', '!background(barcelona)']);
  expect(localOnly).toEqual(['background(city safari)', 'background(barcelona)']);
  expect(refusedFor('background()')).toBe('`background(…)` needs a value between its brackets');
  expect(fromFragment(toFragment({ ...emptyState(), tree })).tree).toEqual(tree);
  expect(read(clauses.join('&')).tree).toEqual(tree);
});

test('`clausesOf` carries atoms into the clauses and names them in `localOnly`', () => {
  /*
   * The atom stays in the composed string, but the string is not sendable to the phone — `localOnly` names each atom
   * once, without its negation, so the page disables the Copy affordance while leaving Save on. `error` stays null: a
   * local-only search is not a broken one.
   */
  const tree: Node = group('all', [
    { kind: 'atom', name: 'costume', value: 'gofest 2026', negated: false },
    { kind: 'atom', name: 'form', value: 'alola', negated: true },
    { kind: 'atom', name: 'costume', value: 'holiday', negated: false },
    { kind: 'term', id: 'shiny', negated: false },
    group('any', [
      { kind: 'atom', name: 'form', value: 'alola', negated: false },
      { kind: 'term', id: 'lucky', negated: false },
    ]),
  ]);

  const { clauses, error, localOnly } = clausesOf(tree);

  expect(error).toBeNull();
  expect(clauses).toEqual(['costume(gofest 2026)', '!form(alola)', 'costume(holiday)', 'shiny', 'form(alola),lucky']);
  expect(localOnly).toEqual(['costume(gofest 2026)', 'form(alola)', 'costume(holiday)']);
});

test('`clausesOf` reports no localOnly when no atom is present', () => {
  // With no atom in the tree, each pill of an `all` is a clause of its own and nothing is flagged local-only.
  const tree: Node = group('all', [
    { kind: 'term', id: 'shiny', negated: false },
    { kind: 'term', id: 'lucky', negated: false },
  ]);

  const { clauses, error, localOnly } = clausesOf(tree);

  expect(error).toBeNull();
  expect(clauses).toEqual(['shiny', 'lucky']);
  expect(localOnly).toEqual([]);
});

test('`isAtomName` is case-insensitive and only accepts registered names', () => {
  expect(isAtomName('costume')).toBe(true);
  expect(isAtomName('COSTUME')).toBe(true);
  expect(isAtomName('form')).toBe(true);
  expect(isAtomName('Nickname')).toBe(true);
  expect(isAtomName('species')).toBe(true);
  expect(isAtomName('Tag')).toBe(true);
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
   * clipboard button, the fragment encoder and the parser all know the atom but the link does not, and a shared search
   * silently drops its one local-only clause. The `.` is the one the token's name ends at, and the `_` and `!` the ones
   * the stream itself reads, so a value holding each is the one worth sending through.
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
   * `judge()`'s own fast path reads a null-text leaf as "asks nothing" and answers `yes` for every row, so an atom
   * whose `tree.ts::text` were null would make `costume(gofest 2026)` match every Pokémon in the export. An atom's text
   * is `name(value)`, non-null, so `judge()` descends into the leaf and reaches the registered judge function.
   */
  const tree = group('all', [{ kind: 'atom', name: 'costume', value: 'gofest 2026', negated: false }]);

  expect(JUDGE(tree, byForm('PikachuGofest2026CapRed'))).toBe('yes');
  expect(JUDGE(tree, byForm('CharmanderNormal'))).toBe('no');
});

test('an atom pill has non-null text so `spread` and `size` carry it', () => {
  // `spread()` and `size()` both read a null text as "nothing to write" and drop the pill, so an atom whose text were
  // null would vanish from the layout of a typed query with brackets.
  const atom: Leaf = { kind: 'atom', name: 'costume', value: 'Gofest 2026', negated: false };

  expect(leafText(atom)).toBe('costume(Gofest 2026)');

  // A typed query that needs to be spread into the layout (brackets around an atom) still carries the atom to a pill.
  const tree = treeOf('(costume(Gofest 2026) & shiny) , lucky');

  // The atom shows up somewhere in the layout — walked here to tolerate however `asLayout` arranges them.
  expect(atomsIn(layoutOf(tree))).toContainEqual(atom);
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

/*
 * The game's own terms an atom is written as where one means the same (#1312). `NATIVE` is the table, and each of its
 * rows is held to the claim it makes: against every Pokémon the export can describe on that one field, the atom and the
 * term answer alike, ruled out as well as asked for. The sweeps after it hold `clausesOf` to the same claim for every
 * value it writes natively, through the string the page would copy and the reader that takes it back.
 */

/**
 * Every Pokémon that matters to an atom's field, as rows: each IV from 0 to 15 for a stat, and each of the 4096 sets of
 * IVs for the total.
 */
function sweep(atom: string): Row[] {
  const ivs = Array.from({ length: 16 }, (_, iv) => iv);

  switch (atom) {
    case 'attack':
      return ivs.map((iv) => withIVs(iv, 7, 12));
    case 'defense':
      return ivs.map((iv) => withIVs(7, iv, 12));
    case 'stamina':
      return ivs.map((iv) => withIVs(7, 12, iv));
    case 'iv':
      return ivs.flatMap((attack) => ivs.flatMap((defense) => ivs.map((stamina) => withIVs(attack, defense, stamina))));
    default:
      throw new Error(`nothing to sweep for \`${atom}\``);
  }
}

/** The verdicts a node gives over rows, for comparing two of them at once. */
const verdicts = (node: Node, rows: readonly Row[]) => rows.map((row) => JUDGE(node, row));

/** What `clausesOf` writes for a typed query, and which of its atoms it left local-only. */
function copied(query: string) {
  const { clauses, localOnly } = clausesOf(treeOf(query));

  return { game: clauses.join('&'), localOnly };
}

test.for(NATIVE.map((row) => ({ ...row, game: leafText(row.pill) })))(
  '`$atom($value)` and `$game` judge every Pokémon alike',
  ({ atom, value, pill }) => {
    const rows = sweep(atom);

    for (const negated of [false, true]) {
      const leaf: Leaf = { kind: 'atom', name: atom, value, negated };
      const term: Leaf = { ...pill, negated };

      expect({ negated, verdicts: verdicts(leaf, rows) }).toEqual({ negated, verdicts: verdicts(term, rows) });
    }

    // And the atom is written as the term, which is what the agreement above is for.
    expect(copied(`${atom}(${value})`)).toEqual({ game: leafText(pill), localOnly: [] });
  },
);

test('each atom’s rows of `NATIVE` run on from one another, as one kind of pill', () => {
  // `nativeOf` joins neighbouring rows into a span, so a gap or an overlap between two would write a span that is
  // not the value asked for.
  for (const [name, atom] of ATOMS) {
    const rows = NATIVE.filter((row) => row.atom === name);
    const stretch = atom.stretch;

    if (rows.length === 0) {
      continue;
    }

    if (stretch === undefined) {
      throw new Error(`\`${name}\` has rows in \`NATIVE\` and no stretch to match them by`);
    }

    const edges = rows.map((row) => stretch(row.value));

    expect({ name, gaps: edges.slice(1).filter((edge, at) => edge.from !== edges[at]?.before) }).toEqual({
      name,
      gaps: [],
    });
    expect({ name, kinds: new Set(rows.map((row) => row.pill.kind)).size }).toEqual({ name, kinds: 1 });
  }
});

test('an atom whose value starts and ends where the game’s terms do is written as them', () => {
  for (const [query, game] of [
    // One IV, against the bars: a span of them, open where the atom is, and a negation the game ignores on a bar
    // written as the bars left over.
    ['attack(15)', '4attack'],
    ['attack(11-15)', '3-4attack'],
    ['attack(11-)', '3-attack'],
    ['attack(..5)', '-1attack'],
    ['defense(0)', '0defense'],
    ['stamina(6..10)', '2hp'],
    ['!attack(15)', '0-3attack'],
    ['!attack(6-10)', '0-1attack,3-4attack'],
    ['!stamina(0)', '1-4hp'],
    ['!defense(11-)', '0-2defense'],

    // The total, against the stars, which the game has no span of.
    ['iv(45)', '4*'],
    ['iv(37-)', '3*,4*'],
    ['iv(..22)', '0*'],
    ['iv(23-36)', '1*,2*'],
    ['!iv(45)', '!4*'],
    ['!iv(37-)', '0*,1*,2*'],

    // Beside everything else, in the clause it was arranged in.
    ['shiny & iv(45),lucky & !attack(15)', 'shiny&4*,lucky&0-3attack'],
  ] as const) {
    expect({ query, ...copied(query) }).toEqual({ query, game, localOnly: [] });
  }
});

test('an atom the game has no term for stays as typed and turns Copy off', () => {
  for (const query of [
    // Ends that fall inside a bar or a star.
    'attack(14)',
    'attack(0..1)',
    'iv(44-)',

    // Every Pokémon, or none: the game has no term for none, and `judge.ts` answers a span over the whole range without
    // reading the row.
    'attack(0-15)',
    '!attack(..15)',
    'iv(0..)',

    // A catch date, even a whole year, since the game's `year` is the year in UTC rather than where the reader is.
    'caught(2024)',
    'caught(2019..2021)',
    '!caught(2020..)',

    // And the text atoms, which no term matches exactly.
    'costume(gofest)',
    'form(alola)',
    'nickname(pvp)',
    'species(chu)',
  ]) {
    const atom = query.replace(/^!/, '');

    expect({ query, ...copied(query) }).toEqual({ query, game: query, localOnly: [atom] });
  }
});

/**
 * Every value of an atom made of `numbers`, as each spelling of a span the kinds read, so a sweep reaches open ends as
 * well as closed ones.
 */
function valuesOf(numbers: readonly number[]): string[] {
  return numbers.flatMap((low, at) => [
    `${low}`,
    `${low}..`,
    `..${low}`,
    ...numbers.slice(at + 1).map((high) => `${low}..${high}`),
  ]);
}

test('every value an atom is written natively as finds what the atom finds, through the string Copy hands over', () => {
  /*
   * The table's rows are checked above one at a time. This is the writer: every span of every atom `NATIVE` reaches,
   * either polarity, and wherever it comes out as the game's terms, the page reading that string back judges every
   * Pokémon as the atom did. That it writes as many as it should is the count at the end.
   */
  const ivs = Array.from({ length: 16 }, (_, iv) => iv);
  const totals = Array.from({ length: 46 }, (_, total) => total);
  let written = 0;

  for (const [atom, values] of [
    ['attack', valuesOf(ivs)],
    ['defense', valuesOf(ivs)],
    ['stamina', valuesOf(ivs)],
    ['iv', valuesOf(totals)],
  ] as const) {
    // One set of IVs per total for `iv`, the stars reading nothing else, which keeps 2000-odd spans quick to judge.
    const rows =
      atom === 'iv'
        ? totals.map((total) =>
            withIVs(Math.min(total, 15), Math.min(Math.max(total - 15, 0), 15), Math.max(total - 30, 0)),
          )
        : sweep(atom);

    for (const value of values) {
      for (const query of [`${atom}(${value})`, `!${atom}(${value})`]) {
        const { game, localOnly } = copied(query);

        if (localOnly.length === 0) {
          // And with Compact on, which reads the terms the atom was written as and can fold them further.
          const compact = current({ tree: treeOf(query), optimise: true }).query;
          const asked = verdicts(treeOf(query), rows);

          expect({ query, game, verdicts: verdicts(treeOf(game), rows) }).toEqual({ query, game, verdicts: asked });
          expect({ query, compact, verdicts: verdicts(treeOf(compact), rows) }).toEqual({
            query,
            compact,
            verdicts: asked,
          });
          written += 1;
        }
      }
    }
  }

  /*
   * Worked out by hand, and the same for either polarity. Of five bars or five stars, the closed spans that are not
   * all five are 14 and the open ones 8, missing the two open spans of all five: 22 for each stat and for the total.
   */
  expect(written).toBe(2 * 22 * 4);
});

test('Copy is on where every atom has a term, and the box seeds from the atoms as typed', () => {
  // The string a reader copies is the game's; the one they go back to edit is their own, so reading it again keeps
  // `iv(45)` an atom rather than swapping it for a `4*` pill.
  const tree = treeOf('iv(45) & !attack(15) & tag(keep)');
  const shown = current({ tree, optimise: false });

  expect(shown).toMatchObject({
    query: '4* & 0-3attack & #keep',
    unshortened: 'iv(45) & !attack(15) & tag(keep)',
    localOnly: [],
  });
  expect(treeOf(shown.unshortened)).toEqual(tree);

  // One atom without a term is enough to turn Copy off, and only that one is named.
  expect(current({ tree: treeOf('iv(45) & attack(14)'), optimise: false })).toMatchObject({
    query: '4* & attack(14)',
    localOnly: ['attack(14)'],
  });
});

test('Compact shortens the terms an atom is written as, as it would the same terms typed', () => {
  // Four stars of five OR'd are the fifth ruled out, the stars being exclusive and exhaustive. The box still seeds
  // from the atom.
  expect(current({ tree: treeOf('iv(..44)'), optimise: true })).toMatchObject({
    query: '!4*',
    unshortened: 'iv(..44)',
    localOnly: [],
  });

  // The stars go in flat beside a star the reader typed, so the five are folded together.
  expect(current({ tree: treeOf('iv(..36),3*'), optimise: true })).toMatchObject({ query: '!4*' });

  // Beside a star asked for, a star ruled out says nothing.
  expect(current({ tree: treeOf('4* & !iv(..22)'), optimise: true })).toMatchObject({ query: '4*' });

  // Two stars left out would want an `all` of their own, so three stars stay three stars.
  expect(current({ tree: treeOf('iv(..36)'), optimise: true })).toMatchObject({ query: '0*,1*,2*' });
});

test('an atom written natively is tidied with the terms beside it', () => {
  // `iv(45)` beside the `4*` it is written as is one alternative, and beside a `!4*` a clause asking nothing.
  expect(copied('iv(45),4*&shiny')).toEqual({ game: '4*&shiny', localOnly: [] });
  expect(copied('iv(45),!4*&shiny')).toEqual({ game: 'shiny', localOnly: [] });

  // A clause the native one now covers goes, as one written that way would have.
  expect(copied('iv(45)&4*,lucky')).toEqual({ game: '4*', localOnly: [] });
});

test('a value in quotes asks for the whole name, folded as ever', () => {
  const pikachu = byForm('PikachuGofest2026CapRed');

  // The whole costume, in any case, finds it, and part of it no longer does.
  expect(judged('costume', '"gofest 2026 cap red"', pikachu)).toBe(true);
  expect(judged('costume', '"GOFEST 2026 CAP RED"', pikachu)).toBe(true);
  expect(judged('costume', '"Gofest 2026"', pikachu)).toBe(false);
  expect(judged('costume', 'Gofest 2026', pikachu)).toBe(true);

  // So do the species, the form, the ball and the nickname.
  expect(judged('species', '"pikachu"', pikachu)).toBe(true);
  expect(judged('species', '"pika"', pikachu)).toBe(false);
  expect(judged('form', '"alola"', byForm('MarowakAlola'))).toBe(true);
  expect(judged('form', '"a"', byForm('MarowakAlola'))).toBe(false);
  expect(judged('form', 'a', byForm('MarowakAlola'))).toBe(true);

  const sparky: Row = { ...pikachu, nickname: 'Sparky Jr', ball: 'Great Ball' };

  expect(judged('nickname', '"sparky jr"', sparky)).toBe(true);
  expect(judged('nickname', '"sparky"', sparky)).toBe(false);
  expect(judged('ball', '"great ball"', sparky)).toBe(true);
  expect(judged('ball', '"great"', sparky)).toBe(false);

  // Several candidates answer by all, none or some, as the part of a name does.
  const multi = { ...pikachu, costume: ['Anniversary', 'One Year Anniversary'] };

  expect(judged('costume', 'anniversary', multi)).toBe(true);
  expect(judged('costume', '"anniversary"', multi)).toBe(null);
  expect(judged('costume', '"halloween"', multi)).toBe(false);
});

test('an exact tag or event wants the whole of it, where the plain atom takes a start or a part', () => {
  const pikachu = { ...byForm('PikachuNormal'), tags: ['Keepers', 'PvP:Great'], events: ['gofest2026_tag'] };

  expect(judged('tag', 'keep', pikachu)).toBe(true);
  expect(judged('tag', '"keep"', pikachu)).toBe(false);
  expect(judged('tag', '"KEEPERS"', pikachu)).toBe(true);
  expect(judged('tag', '"pvp great"', pikachu)).toBe(true);

  expect(judged('event', 'gofest 2026', pikachu)).toBe(true);
  expect(judged('event', '"gofest2026_tag"', pikachu)).toBe(true);
  expect(judged('event', '"gofest 2026 tag"', pikachu)).toBe(true);

  // In quotes an event's title is a whole name too, the title of `gofest2026_tag` being `GO Fest 2026`.
  expect(judged('event', '"GO Fest 2026"', pikachu)).toBe(true);
  expect(judged('event', '"gofest2026"', pikachu)).toBe(true);
  expect(judged('event', '"GO Fest"', pikachu)).toBe(false);

  const munich = { ...pikachu, events: ['safari_city_2026_munich_title'] };

  expect(judged('event', '"Safari City 2026 Munich"', munich)).toBe(true);
  expect(judged('event', '"Safari City 2026"', munich)).toBe(false);
});

test('curly quotes ask for the whole name as straight ones do', () => {
  const alola = byForm('MarowakAlola');

  expect(judged('form', '“alola”', alola)).toBe(true);
  expect(judged('form', '“a”', alola)).toBe(false);
  expect(judged('form', '“a"', alola)).toBe(false);
  expect(refusedFor('form(“A)')).toBe('Close the quotes in `form(…)`');
  expect(refusedFor('level(“40”)')).toBe('`level(…)` takes no quotes');

  // Inside a value they are characters of it, which Copy writes to the game as they are.
  expect(judged('nickname', '“Ace” Pika', { ...alola, nickname: 'My “Ace” Pika' })).toBe(true);
  expect(clausesOf(treeOf('tag(“Ace” Pika)'))).toMatchObject({ clauses: ['#“Ace” Pika'], localOnly: [] });
});

test('an exact tag or family has no game term, so Copy is off for it alone', () => {
  for (const atom of ['tag("keep")', 'tag(“keep”)', 'family("pikachu")']) {
    expect(clausesOf(treeOf(atom))).toMatchObject({ localOnly: [atom] });
    expect(copiesAs(atom)).toBeNull();
  }

  expect(clausesOf(treeOf('tag(keep)'))).toMatchObject({ clauses: ['#keep'], localOnly: [] });
});

test('an exact family is the family of the species with that whole name', () => {
  const family = (query: string) => {
    const tree = treeOf(query);

    return ROWS.filter((row) => JUDGE(tree, row) === 'yes').map((row) => row.raw.formName);
  };

  expect(family('family("pikachu")')).toEqual(family('family(pikachu)'));
  expect(family('family("Raichu")')).toEqual(family('family(pikachu)'));

  // `+char` is every family with a species starting `char`, and no species is called Char.
  expect(family('family(char)')).toContain('CharmanderNormal');
  expect(ROWS.map((row) => JUDGE(treeOf('family("char")'), row))).not.toContain('yes');
});

test('empty quotes in `nickname("")` find the Pokémon with none, as `!nickname()` does', () => {
  const asked = (query: string) => {
    const tree = treeOf(query);

    return ROWS.map((row) => JUDGE(tree, row));
  };

  expect(asked('nickname("")')).toEqual(asked('!nickname()'));
  expect(asked('!nickname("")')).toEqual(asked('nickname()'));
  expect(refusedFor('costume("")')).toBe('`costume(…)` needs a value between its brackets');
});

test('quotes count only where they wrap the whole value, and an open one is refused', () => {
  expect(refusedFor('costume("A')).toBe('`costume(` is never closed');
  expect(refusedFor('costume("A)')).toBe('Close the quotes in `costume(…)`');
  expect(refusedFor('costume(")')).toBe('Close the quotes in `costume(…)`');
  expect(refusedFor('level("40")')).toBe('`level(…)` takes no quotes');
  expect(refusedFor('costume("a,b")')).toBe('`costume(…)` takes one value. Try `costume("a"),costume("b")`');

  // A `"` inside a value, or at its end alone, is one of its characters, so a nickname holding one is still found.
  const quoting = { ...byForm('PikachuNormal'), nickname: 'my "pvp" one' };

  expect(onlyLeaf('nickname(my "pvp")')).toMatchObject({ value: 'my "pvp"' });
  expect(judged('nickname', 'my "pvp"', quoting)).toBe(true);
  expect(onlyLeaf('nickname(pvp")')).toMatchObject({ value: 'pvp"' });

  // So is one opening the value that another closes before its end: a nickname such as `"Ace" Pika`.
  const ace = { ...byForm('PikachuNormal'), nickname: '"Ace" Pika' };

  expect(onlyLeaf('nickname("pvp" one)')).toMatchObject({ value: '"pvp" one' });
  expect(judged('nickname', '"Ace" Pika', ace)).toBe(true);
  expect(judged('nickname', '"ace"', ace)).toBe(false);
});

test('an exact name is compared without its spaces, so one the box writes with a space for punctuation is found', () => {
  const bob = { ...byForm('PikachuNormal'), nickname: 'Bob&Al' };

  expect(judged('nickname', '"Bob Al"', bob)).toBe(true);
  expect(judged('nickname', '"Bob"', bob)).toBe(false);
});

test('a quoted value is kept with its quotes, and reads back through a link', () => {
  const tree = treeOf('form("A") & !costume( "Holiday 2016" )');

  expect(leafText(onlyLeaf('form("A")'))).toBe('form("A")');
  expect(arranged(tree)).toBe('form("A") & !costume("Holiday 2016")');
  expect(fromFragment(toFragment({ ...emptyState(), tree })).tree).toEqual(tree);
});
