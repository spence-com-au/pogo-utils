/**
 * A typed query read back into an arrangement.
 *
 * Two things are worth proving and they pull in opposite directions. One is that what a reader types means what they
 * meant — checked against a truth table, since a parse that quietly reads `a&b,c` the other way round is a wrong
 * search rather than a broken one. The other is that the page can read its *own* output: a string this page wrote,
 * pasted back in, must lay out as pills that compose the same string, or the two halves disagree about the one
 * language they share.
 *
 * The second is a sweep rather than a handful of cases, because it is the kind of agreement that holds for the shapes
 * someone thought of.
 */

import { expect, test } from 'vitest';

import { all, any, assignments, holds, named, no, shape, treeOf, yes } from '../testing/search.js';
import { clausesOf } from './clauses.js';
import { read } from './parse.js';
import { emptyState, fromFragment, toFragment } from './query.js';
import { CATEGORIES, RANGES, SHORTCUTS, TERMS_BY_ID } from './terms.js';
import { group, isGroup, NESTING, type Node } from './tree.js';

/** What a typed query composes to, which is the whole point of typing one. */
const stringFor = (text: string) => clausesOf(treeOf(text)).clauses.join('&');

/** The one pill a single-term query reads as, the root always being a group whatever arrived. */
function onlyPill(text: string): Node | null {
  const tree = treeOf(text);

  return isGroup(tree) ? (tree.parts[0] ?? null) : tree;
}

/** Which range a query landed on, or null where it landed on a term or a name instead. */
function rangeFor(text: string): string | null {
  const pill = onlyPill(text);

  return pill !== null && !isGroup(pill) && pill.kind === 'range' ? pill.id : null;
}

/** The typed query and the arrangement it is meant to describe answer alike for every Pokémon either can tell apart. */
function means(text: string, meant: Node, terms: readonly string[]) {
  const tree = treeOf(text);

  for (const on of assignments(terms)) {
    expect({ text, on: [...on].sort(), holds: holds(tree, on) }).toEqual({
      text,
      on: [...on].sort(),
      holds: holds(meant, on),
    });
  }
}

test('the search the brackets describe is the search that lands in the layout', () => {
  // The one this is for: a shiny Pikachu or an XXL Pumpkaboo, which the game cannot be told in brackets.
  means(
    '(pikachu&shiny),(pumpkaboo&xxl)',
    any(all(named('pikachu'), yes('shiny')), all(named('pumpkaboo'), yes('xxl'))),
    ['pikachu', 'shiny', 'pumpkaboo', 'xxl'],
  );

  expect(stringFor('(pikachu&shiny),(pumpkaboo&xxl)')).toBe('pikachu,pumpkaboo&pikachu,xxl&shiny,pumpkaboo&shiny,xxl');
});

test('a comma binds tighter than an ampersand, which is the game’s own rule', () => {
  /*
   * The phrase list resolves it "by always considering `,`s nested inside `&`s". Reading it the other way round would
   * be a wrong search rather than a broken one, so this is the assertion that catches a parser written to the habits
   * of every other language instead.
   */
  means('shiny&fire,water', all(yes('shiny'), any(yes('fire'), yes('water'))), ['shiny', 'fire', 'water']);
  means('(shiny&fire),water', any(all(yes('shiny'), yes('fire')), yes('water')), ['shiny', 'fire', 'water']);

  expect(stringFor('shiny&fire,water')).toBe('shiny&fire,water');
});

test('every spelling of the two operators is read the way the game reads it', () => {
  // "`&` or `|` — AND combination", "`,` or `;` or `:` — OR combination".
  for (const text of ['shiny&lucky', 'shiny|lucky']) {
    expect(stringFor(text)).toBe('shiny&lucky');
  }

  for (const text of ['fire,water', 'fire;water', 'fire:water']) {
    expect(stringFor(text)).toBe('fire,water');
  }
});

test('a negation is pushed onto the pills, which is the only shape the layout can draw', () => {
  // `tree.js` has no negated group, so a negated bracket has to arrive as the other junction with its pills turned.
  expect(shape(treeOf('!(shiny,lucky)'))).toEqual({ all: ['!shiny', '!lucky'] });
  expect(shape(treeOf('!(shiny&lucky)'))).toEqual({ any: ['!shiny', '!lucky'] });
  expect(shape(treeOf('!!shiny'))).toEqual({ all: ['shiny'] });

  means('legendary&!(shiny,lucky)', all(yes('legendary'), all(no('shiny'), no('lucky'))), [
    'legendary',
    'shiny',
    'lucky',
  ]);
});

test('a bracket joined the way the junction around it is goes into that junction, as the box lays it out', () => {
  expect(shape(treeOf('shiny & (lucky & xxl)'))).toEqual({ all: ['shiny', 'lucky', 'xxl'] });
  expect(shape(treeOf('(shiny & lucky) & xxl'))).toEqual({ all: ['shiny', 'lucky', 'xxl'] });
  expect(shape(treeOf('shiny, (lucky, xxl)'))).toEqual({ any: ['shiny', 'lucky', 'xxl'] });

  // Negated, a bracket turns as the junction around it does, so the two still match.
  expect(shape(treeOf('!(shiny, (lucky, xxl))'))).toEqual({ all: ['!shiny', '!lucky', '!xxl'] });

  // A bracket joined the other way is a group of its own.
  expect(shape(treeOf('shiny & (lucky, xxl)'))).toEqual({ all: ['shiny', { any: ['lucky', 'xxl'] }] });
  expect(shape(treeOf('!(shiny, (lucky & xxl))'))).toEqual({ all: ['!shiny', { any: ['!lucky', '!xxl'] }] });
});

test('a word the catalogue knows arrives as its own pill rather than as a name', () => {
  // Which is what gives the pill its category's colour.
  expect(TERMS_BY_ID.get('shiny')?.term).toBe('shiny');
  expect(TERMS_BY_ID.get('star4')?.term).toBe('4*');

  const tree = treeOf('shiny&4*&pikachu');

  expect(isGroup(tree) && tree.parts.map((part) => (isGroup(part) ? 'group' : part.kind))).toEqual([
    'term',
    'term',
    'name',
  ]);

  // Case is the game's to ignore, so a term is matched either way — and a name keeps the case it was typed in.
  expect(shape(treeOf('SHINY&Pikachu'))).toEqual({ all: ['shiny', 'Pikachu'] });
});

test('the second spelling the game takes of a term arrives as that term, and is written as the term writes', () => {
  /*
   * The community phrase list's `favorite` row: "NOTE: 'favourite' also works in all languages." Niantic's FAQ 1486:
   * "Ultra Beasts: Enter ultra beasts or ultrabeast to see Ultra Beasts that you have caught." Read as names, each drew
   * a name pill where the reader meant the term, and the page judged it as a nickname.
   */
  const typed = ['favourite', '!favourite', 'ultra beasts', '!ultra beasts', 'Favourite', 'ULTRA BEASTS'];

  expect(Object.fromEntries(typed.map((text) => [text, onlyPill(text)]))).toEqual({
    'favourite': { kind: 'term', id: 'favorite', negated: false },
    '!favourite': { kind: 'term', id: 'favorite', negated: true },
    'ultra beasts': { kind: 'term', id: 'ultrabeast', negated: false },
    '!ultra beasts': { kind: 'term', id: 'ultrabeast', negated: true },
    'Favourite': { kind: 'term', id: 'favorite', negated: false },
    'ULTRA BEASTS': { kind: 'term', id: 'ultrabeast', negated: false },
  });

  // The term writes its own word whichever the reader typed, so the page's string is the one it wrote before.
  expect(Object.fromEntries(typed.map((text) => [text, stringFor(text)]))).toEqual({
    'favourite': 'favorite',
    '!favourite': '!favorite',
    'ultra beasts': 'ultrabeast',
    '!ultra beasts': '!ultrabeast',
    'Favourite': 'favorite',
    'ULTRA BEASTS': 'ultrabeast',
  });

  // Only the spellings the sources give: a word near one is still a name.
  expect(['ultra beast', 'favourites'].map(onlyPill)).toEqual([
    { kind: 'name', text: 'ultra beast', negated: false },
    { kind: 'name', text: 'favourites', negated: false },
  ]);
});

test('the phrase list’s searches for a second charged move arrive as the term, which the pill names', () => {
  for (const text of ['!@3mov', '!@3move', '!@3move_name_0000', '!@3Mov']) {
    expect(onlyPill(text)).toEqual({ kind: 'term', id: 'secondmove', negated: true });
    expect(stringFor(text)).toBe('!@3move');
  }

  // Moonblast starts with this much, so it stays the start of a move's name.
  expect(onlyPill('@3mo')).toEqual({ kind: 'name', text: '@3mo', negated: false });
});

test('the Remote Trade tag arrives as its term with or without the `#`, and is written with it', () => {
  /*
   * Niantic's FAQ 5312 names the tag the game makes for Remote Trades, and the community phrase list reads a tag by its
   * bare name as well as behind a `#`. Read as names, both drew a name pill, and the bare one was judged as a nickname.
   */
  const typed = ['remote trade', '#remote trade', '!remote trade', '!#remote trade', 'Remote Trade', '#REMOTE TRADE'];

  expect(Object.fromEntries(typed.map((text) => [text, onlyPill(text)]))).toEqual({
    'remote trade': { kind: 'term', id: 'remotetrade', negated: false },
    '#remote trade': { kind: 'term', id: 'remotetrade', negated: false },
    '!remote trade': { kind: 'term', id: 'remotetrade', negated: true },
    '!#remote trade': { kind: 'term', id: 'remotetrade', negated: true },
    'Remote Trade': { kind: 'term', id: 'remotetrade', negated: false },
    '#REMOTE TRADE': { kind: 'term', id: 'remotetrade', negated: false },
  });

  expect(Object.fromEntries(typed.map((text) => [text, stringFor(text)]))).toEqual({
    'remote trade': '#remote trade',
    '#remote trade': '#remote trade',
    '!remote trade': '!#remote trade',
    '!#remote trade': '!#remote trade',
    'Remote Trade': '#remote trade',
    '#REMOTE TRADE': '#remote trade',
  });

  // `remotetrade` is the Friends list's phrase, which storage does not read, and `#remote` is a tag the reader is still
  // typing the name of: both stay the reader's own text.
  expect(['remotetrade', '#remote'].map(onlyPill)).toEqual([
    { kind: 'name', text: 'remotetrade', negated: false },
    { kind: 'name', text: '#remote', negated: false },
  ]);
});

test('a span arrives as the range pill it is', () => {
  const cp = RANGES.find((range) => range.id === 'cp');

  expect(cp?.prefix).toBe('cp');

  const tree = treeOf('cp1500-3000');

  expect(isGroup(tree) && tree.parts[0]).toEqual({ kind: 'range', id: 'cp', from: 1500, to: 3000, negated: false });
  expect(stringFor('cp1500-3000')).toBe('cp1500-3000');

  // One number is a span whose ends meet, which is how the game reads a bare `{phrase}{N}`.
  const one = treeOf('hp100');

  expect(isGroup(one) && one.parts[0]).toEqual({ kind: 'range', id: 'hp', from: 100, to: 100, negated: false });

  /*
   * An open end arrives as the empty box it is, rather than as the limit the table could have filled it with. That is
   * the reading the round trip below needs — a `cp3000-` read as `cp3000-5000` would compose back spelled the other
   * way — and it is also what the reader sees, the box staying empty for them to fill.
   *
   * The dash is what makes an end open, so a bare number is still both bounds: `hp100` above, not `hp100-`.
   */
  const pills = Object.fromEntries(
    ['cp3000-', 'cp-1500', '-151', 'cp3000-0', 'cp-0'].map((text) => {
      const parsed = treeOf(text);

      return [text, isGroup(parsed) ? parsed.parts[0] : null];
    }),
  );

  expect(pills).toEqual({
    'cp3000-': { kind: 'range', id: 'cp', from: 3000, to: null, negated: false },
    'cp-1500': { kind: 'range', id: 'cp', from: null, to: 1500, negated: false },

    // The dex's own prefix is empty, so a leading dash is the whole of what marks this one as a span at all.
    '-151': { kind: 'range', id: 'dex', from: null, to: 151, negated: false },

    /*
     * "If `{M}` is 0, the search is treated as `{phrase}{N}-` instead", so this is the open top above and not a bound
     * of nought. Read as the bound it looks like, it was the *complement* of what the game answers: the swap saw 3000
     * above 0 and turned the span round, so pasting the game's own spelling composed `cp0-3000` — every Pokémon the
     * search does not match, silently and with no caveat.
     */
    'cp3000-0': { kind: 'range', id: 'cp', from: 3000, to: null, negated: false },

    // And only where there is an `{N}` for the rule to leave behind, which a bare `-0` has not.
    'cp-0': { kind: 'range', id: 'cp', from: null, to: 0, negated: false },
  });

  // The whole of the point: the game's spelling and this page's own compose the same search.
  expect([stringFor('cp3000-0'), stringFor('cp3000-')]).toEqual(['cp3000-', 'cp3000-']);
});

test('a bare distance arrives as everything within it, which is how the game reads one', () => {
  // Niantic: "Type distance 1000 to find all your Pokémon caught within a 1,000 km radius", where `hp100` above is
  // the one value.
  expect(onlyPill('distance1000')).toEqual({ kind: 'range', id: 'distance', from: null, to: 1000, negated: false });
  expect(stringFor('distance1000')).toBe('distance-1000');

  // A dash means what it does on every other range.
  expect(onlyPill('distance1000-')).toEqual({ kind: 'range', id: 'distance', from: 1000, to: null, negated: false });
  expect(onlyPill('distance1000-1200')).toEqual({
    kind: 'range',
    id: 'distance',
    from: 1000,
    to: 1200,
    negated: false,
  });
});

test('an IV span carries its phrase behind the numbers, in each of the four shapes', () => {
  /*
   * The one range shape a prefix cannot write: `hp{N}` is the stat and `{N}hp` the IV, so the three IV ranges hold a
   * `suffix` and the writer wraps a span in both ends. All four shapes are here because the suffix reaches each of
   * them separately — a writer that wrapped only the closed span would have left `3-defense` spelled `3-` and the
   * phrase dropped, which composes a search for a CP.
   *
   * The spellings are the phrase list's own examples, `'-1attack', '4HP', '3-defense'`, which is the point of taking
   * them: these are the strings a reader pastes in from the reference.
   */
  const pills = Object.fromEntries(
    ['4hp', '0-4hp', '3-defense', '-1attack', '0attack'].map((text) => [text, onlyPill(text)]),
  );

  expect(pills).toEqual({
    '4hp': { kind: 'range', id: 'ivhp', from: 4, to: 4, negated: false },
    '0-4hp': { kind: 'range', id: 'ivhp', from: 0, to: 4, negated: false },
    '3-defense': { kind: 'range', id: 'ivdefense', from: 3, to: null, negated: false },
    '-1attack': { kind: 'range', id: 'ivattack', from: null, to: 1, negated: false },

    // No dash is no open end, so a bare number is both bounds — the bucket of nought rather than everything under it.
    '0attack': { kind: 'range', id: 'ivattack', from: 0, to: 0, negated: false },
  });

  // Case is the game's to ignore on the phrase as much as on a term, and each of these composes what it was typed as.
  for (const [typed, written] of [
    ['4HP', '4hp'],
    ['3-DEFENSE', '3-defense'],
  ] as const) {
    expect({ typed, written: stringFor(typed) }).toEqual({ typed, written });
  }

  // The stat keeps its own spelling beside the IV, which is the collision the two readings of `hp` would make.
  expect(onlyPill('hp200-')).toEqual({ kind: 'range', id: 'hp', from: 200, to: null, negated: false });

  // And a word that merely ends in a phrase is a name, the tail in front of it having to be a number.
  expect(shape(treeOf('php'))).toEqual({ all: ['php'] });
});

test('a phrase that begins another phrase still lands on the range it names', () => {
  /*
   * Three of the counts share a prefix, and `pill` needs no ordering to tell them apart: a tail that is not a number
   * is not a span, so `countcandy248-` offers `candy248-` to the `count` range and is turned down. Which is the whole
   * of what keeps the table in the order it reads best in.
   */
  const ids = Object.fromEntries(
    ['count10-', 'countcandy248-', 'countcandyxl296-', 'maxmove2', 'maxspirit1-', 'gigantamax2-'].map((text) => [
      text,
      rangeFor(text),
    ]),
  );

  expect(ids).toEqual({
    'count10-': 'count',
    'countcandy248-': 'countcandy',
    'countcandyxl296-': 'countcandyxl',
    'maxmove2': 'maxmove',
    'maxspirit1-': 'maxspirit',
    'gigantamax2-': 'gigantamaxmoves',
  });

  // Each of them composes back the string it was read from, which is what says the right range took it.
  for (const text of Object.keys(ids)) {
    expect({ text, written: stringFor(text) }).toEqual({ text, written: text });
  }
});

test('a shortcut phrase arrives as the span the game reads it as', () => {
  /*
   * The community phrase list has four phrases that are "internally a range", and reading one as the word it looks
   * like is how a pasted `count` becomes a nickname search. Two of the four are terms, whose own word is the shortcut,
   * so those arrive as the term, the shorter spelling of the two.
   *
   * This is the half that reads one. Nothing writes one back: `terms.js` says why, and the two strings below are what
   * that costs — the span spelled out, which is the spelling no later keystroke can swallow.
   */
  expect(SHORTCUTS.map((one) => one.phrase)).toEqual(['mega', 'count', 'dynamax', 'gigantamax']);

  expect(
    Object.fromEntries(['count', 'mega', 'dynamax', 'gigantamax'].map((text) => [text, shape(treeOf(text))])),
  ).toEqual({
    count: { all: ['count2-'] },
    mega: { all: ['mega0-'] },
    dynamax: { all: ['dynamax'] },
    gigantamax: { all: ['gigantamax'] },
  });

  // Case again, and a negation riding on the pill rather than on the phrase it was read from.
  expect(shape(treeOf('!COUNT'))).toEqual({ all: ['!count2-'] });
});

test('a buddy candy distance arrives as the `candykm` pill it is, in each of the four shapes', () => {
  /*
   * The community phrase list's own examples are `candykm1` and `candykm3-5`, with "Currently used km distances: 1, 3,
   * 5, 20" as the row. The four shapes are here for the reason the IVs' four were, that each reaches `pill` separately
   * — a reader pasting one gets the span it spelled, and the number boxes compose what they were handed.
   */
  const pills = Object.fromEntries(
    ['candykm5', 'candykm3-5', 'candykm3-', 'candykm-20'].map((text) => [text, onlyPill(text)]),
  );

  expect(pills).toEqual({
    'candykm5': { kind: 'range', id: 'candykm', from: 5, to: 5, negated: false },
    'candykm3-5': { kind: 'range', id: 'candykm', from: 3, to: 5, negated: false },
    'candykm3-': { kind: 'range', id: 'candykm', from: 3, to: null, negated: false },
    'candykm-20': { kind: 'range', id: 'candykm', from: null, to: 20, negated: false },
  });

  // Both halves of the round trip: each composes back the string it was read from.
  for (const text of Object.keys(pills)) {
    expect({ text, written: stringFor(text) }).toEqual({ text, written: text });
  }
});

test('a bare span that a generation term already spells arrives as that term', () => {
  // `1-151` is both the Gen 1 term and a dex span, and the two write the same string — so the pill that says *Gen 1*
  // is the better of the two to draw. Anything the table does not spell falls through to the dex range.
  const gen1 = CATEGORIES.find((one) => one.id === 'generation')?.terms[0];

  expect(gen1?.term).toBe('1-151');

  const asTerm = treeOf('1-151');

  expect(isGroup(asTerm) && asTerm.parts[0]).toEqual({ kind: 'term', id: gen1?.id, negated: false });

  const asRange = treeOf('1-100');

  expect(isGroup(asRange) && asRange.parts[0]).toEqual({ kind: 'range', id: 'dex', from: 1, to: 100, negated: false });
});

test('a typed span is bounded by the range, so it is a pill the number boxes could have made', () => {
  /*
   * The bounds reach the pill's number boxes and a link the page writes, so a pill outside the range's limits is one
   * the rest of the page cannot hold — and the value then moves under the reader, `cp999999` composing itself and its
   * own link reading back as `cp99999`. The last row is the sharp one: `Number` on a long enough digit run is a float,
   * and `1e+21` went into the search box as a term the game cannot read at all.
   */
  /*
   * The last row is the one where the clamp changes what is asked rather than only how it is spelled. A six-digit CP
   * belongs to nothing, so `cp999999` and `cp99999` are the same search; an IV of 9 is not a bucket the game has, where
   * `4hp` is every perfect one. That is what the clamp has always done to a range whose ceiling is a count of options
   * — `buddy9` is `buddy5` and `mega9` is `mega4` — and the reason it still wins is the one `bounded` gives: a pill the
   * boxes could not have made is one whose own link reads back as something else.
   */
  for (const [typed, written] of [
    ['cp999999', 'cp99999'],
    ['cp0-999999', 'cp0-99999'],
    ['2020', '1025'],
    ['year5', 'year2016'],
    ['1000000000000000000000', '1025'],
    ['9hp', '4hp'],
  ] as const) {
    expect({ typed, written: stringFor(typed), again: stringFor(stringFor(typed)) }).toEqual({
      typed,
      written,
      again: written,
    });
  }
});

test('a year of two digits is one of this century, as the game reads it', () => {
  for (const [typed, written] of [
    ['year24-', 'year2024-'],
    ['year20', 'year2020'],
    ['year20-2021', 'year2020-2021'],
    ['year2020-21', 'year2020-2021'],
    ['year-18', 'year-2018'],
    ['!year25', '!year2025'],

    // Before the game was out, as `year2005` is.
    ['year05', 'year2016'],
  ] as const) {
    expect({ typed, written: stringFor(typed) }).toEqual({ typed, written });
  }

  // Two digits are two digits in any other range.
  expect(stringFor('cp24-')).toBe('cp24-');
});

test('an age a launch-day Pokémon has reached reads back as itself', () => {
  // Counted from the day the game launched rather than written down, since the oldest catch goes on getting older.
  const days = Math.floor((Date.now() - Date.UTC(2016, 6, 6)) / 86_400_000);

  expect(stringFor(`age${days}-`)).toBe(`age${days}-`);
});

test('a CP a Pokémon in storage can reach reads back as itself', () => {
  // A perfect Crowned Zacian at level 50, from the game master's base stats: 5000 looks like a ceiling and is not one.
  expect(stringFor('cp5629-')).toBe('cp5629-');
});

test('a family shorthand and a tag stay the text the game reads', () => {
  expect(stringFor('+charmander&@special&#')).toBe('+charmander&@special&#');
  expect(stringFor('!#')).toBe('!#');
});

test('an empty box is nothing to put in the layout and nothing wrong', () => {
  for (const text of ['', '   ', '\n']) {
    expect(read(text)).toEqual({ tree: null, error: null });
  }
});

test('a query that does not parse is refused, and says which thing is wrong', () => {
  for (const text of ['(shiny', 'shiny)', 'shiny&', '&shiny', 'shiny,,lucky', '!', '()']) {
    const { tree, error } = read(text);

    expect({ text, tree, broken: error !== null }).toEqual({ text, tree: null, broken: true });
  }

  expect(read('(shiny').error).toContain('`(`');
  expect(read('shiny)').error).toContain('`)`');

  // Every parenthesis in this one is paired; what is missing is the operator between the two groups.
  expect(read('(shiny,lucky)(fire,water)').error).toContain('`&`');
  expect(read(`${'('.repeat(NESTING + 1)}shiny`).error).toContain(String(NESTING));
});

test('the box refuses a query nested deeper than a link can carry, and a link carries every one it takes', () => {
  /*
   * One bracket can hold two groups, an `any` inside an `all`, so the box counts the groups the query builds rather
   * than its brackets: `(…), nab & nac` is a bracket and two groups. A query any deeper would lose its inner part to
   * the link reader, which drops a group past `NESTING`.
   */
  const name = (at: number) =>
    `n${String.fromCharCode(97 + Math.floor(at / 26))}${String.fromCharCode(97 + (at % 26))}`;
  const nested = (brackets: number) =>
    Array.from({ length: brackets }, (_, at) => at).reduce(
      (inner, at) => `(${inner}), ${name(2 * at)} & ${name(2 * at + 1)}`,
      'shiny',
    );

  const levels = (node: Node): number =>
    isGroup(node) ? 1 + node.parts.reduce((most, part) => Math.max(most, levels(part)), 0) : 0;

  const fits = read(nested(NESTING / 2));

  expect(fits.tree && levels(fits.tree)).toBe(NESTING);
  expect(fits.tree && fromFragment(toFragment({ ...emptyState(), tree: fits.tree })).tree).toEqual(fits.tree);

  const over = read(`(${nested(NESTING / 2)}), nzz`);

  expect(over.tree).toBeNull();
  expect(over.error).toContain(String(NESTING));

  // Brackets that build no group cost nothing past the guard on the stack.
  expect(read(`${'('.repeat(NESTING)}shiny${')'.repeat(NESTING)}`).error).toBeNull();
});

/**
 * Every tree of up to `size` nodes over a few pills and both junctions, for the round trip below.
 *
 * One of the names carries punctuation, because a name is the one pill whose text a reader writes: the box splits on
 * commas and leaves the rest alone, so a dot and a space are as ordinary in one as a letter. What none of them carries
 * is the game's own punctuation, which is the boundary the test after the sweep draws.
 *
 * All four shapes of span are here, `terms.js` naming them. An open end is the shape where the two halves are most
 * easily made to disagree, since the `-` carrying it is the one character of the game's own span grammar that
 * `PUNCTUATION` deliberately leaves out — which is what lets `cp3000-` tokenise as a single term, and what leaves the
 * reader free to fill the bound back in. Do that and it comes back out spelled the other way round, which is the
 * disagreement a fixed point catches.
 *
 * One of them carries its phrase *behind* the span, which is the other way the two halves can part: the writer wraps
 * `3-` in `attack` and the reader has to unwrap it from the same end. An open end is again the shape to take, the one
 * where a dash is left for the reader to read the wrong thing out of.
 */
function* trees(size: number): Generator<Node> {
  if (size <= 1) {
    yield yes('shiny');
    yield no('lucky');
    yield named('pikachu');
    yield named('Mr. Mime');
    yield { kind: 'range', id: 'cp', from: 1500, to: 3000, negated: false };
    yield { kind: 'range', id: 'cp', from: 3000, to: null, negated: false };
    yield { kind: 'range', id: 'hp', from: null, to: 100, negated: false };
    yield { kind: 'range', id: 'hp', from: 100, to: 100, negated: false };
    yield { kind: 'range', id: 'ivattack', from: 3, to: null, negated: false };
    return;
  }

  for (const junction of ['all', 'any'] as const) {
    for (const one of trees(size - 1)) {
      for (const two of trees(1)) {
        yield group(junction, [one, two]);
      }
    }
  }
}

test('every string this page writes out of readable pills, it reads back into the same string', () => {
  /*
   * The agreement that matters: the composer and the reader share one language, so a reader who copies the page's own
   * output and pastes it back gets the search they had. It is also the honest test of the precedence — the composer
   * writes on the assumption a comma binds tighter, and the reader would have to make the same assumption to agree.
   *
   * *Readable* pills is the whole of the qualification, and the test below is what it means: these are the pills a
   * typed query can hand back, so the property is a fixed point rather than a promise about every tree a link can
   * hold.
   */
  let swept = 0;

  for (const tree of trees(4)) {
    const written = clausesOf(tree).clauses.join('&');

    if (written === '') {
      continue;
    }

    expect({ written, again: stringFor(written) }).toEqual({ written, again: written });
    swept += 1;
  }

  // Derived from the generator's shape rather than transcribed, and exact rather than a floor: a tree of four nodes is
  // either junction over a tree of three and a pill, and every pill here writes something, so `8 * pills⁴` is the whole
  // sweep. A generator that quietly stopped yielding would otherwise read as a pass.
  expect(swept).toBe(8 * [...trees(1)].length ** 4);
});

test('a name holding the page’s own punctuation is where the round trip stops, and it says so', () => {
  /*
   * The box reads `PUNCTUATION` between names, but a shared `#q=` fragment can put anything in one — including the
   * characters this page gives a meaning the game does not have. The game has no brackets at all, so `Mr. Mime (shiny)`
   * is a perfectly good name to send it and a string this reader cannot take back; `|` is the game's own second
   * spelling of `&`, so a name holding one comes back as the two pills it asks for.
   *
   * Which is why the sweep above is over the pills a typed query returns: none of them holds any of this, and the
   * property is false of the ones that do rather than merely untested. A refusal a reader can act on is the answer
   * here — the alternative is a quoting syntax the game would not read.
   */
  const trip = (text: string) => {
    const written = clausesOf(all(named(text))).clauses.join('&');
    const { tree, error } = read(written);

    return { written, again: tree === null ? error : clausesOf(tree).clauses.join('&') };
  };

  for (const text of ['Mr. Mime', 'Farfetch’d', "Farfetch'd", 'a=b', 'a*b', '4 star', '+charmander']) {
    expect(trip(text)).toEqual({ written: text, again: text });
  }

  expect(trip('Mr. Mime (shiny)').again).toContain('`&`');
  expect(trip('!!!').again).toContain('missing at the end');
  expect(trip('a|b')).toEqual({ written: 'a|b', again: 'a&b' });
  expect(trip('a;b')).toEqual({ written: 'a;b', again: 'a,b' });
});
