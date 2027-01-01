/**
 * What the table has to be true of beyond what its types say.
 *
 * A category's `help` is prose in this repository's own convention and `pages/search.js` renders it through `ticked`,
 * which splits on the tick and sets the odd pieces in `<code>`. So a sentence that opens a pair and never closes it
 * leaves its tail code-set on the page — the reverse of a sentence that skips `ticked`, which prints its own ticks, as
 * `the game has no \`gen1\`` would. Balanced ticks are an invariant of this table, and an invariant nothing checks is
 * one the next sentence added here can break quietly.
 *
 * The other two are about names colliding, and both are the kind of fault that leaves the page working: a term and a
 * range sharing an id draws a term and a range that read each other's pill, and a shortcut naming no range writes no
 * span at all. Neither throws, and neither shows up anywhere but in the one search that quietly stopped meaning what it
 * said.
 *
 * `LEGACY_MOVES` is held to the game master the same way. A vend that teaches a listed species a new move can turn one
 * of its rows into a prefix of that move too, as Acid Spray did to `@acid` on Muk, and the search goes on running.
 */

import { expect, test } from 'vitest';

import { siteGameMaster } from '../testing/game-master.mts';
import { speciesNamed } from '../pokemon/pokedex.js';
import { VARIANT_REGIONS } from '../pokemon/regions.js';
import {
  bounded,
  CATEGORIES,
  IDS_BY_TERM,
  PILLS_BY_ID,
  isLegacyMove,
  LEGACY_MOVES,
  RANGES,
  RANGES_BY_ID,
  SHORTCUTS,
  TERMS_BY_ID,
  wanted,
} from './terms.js';

/**
 * The site's game master rather than the tests' copy in `testing/game-master.mts`: the legacy moves are checked
 * against what upstream says now, a move a re-vend adds that a legacy term also reaches being a term the Search page
 * has wrong.
 */
const DATA = siteGameMaster();

const ticks = (text: string) => [...text].filter((character) => character === '`').length;

test('every help sentence closes the backticks it opens', () => {
  const helped = [...CATEGORIES.flatMap((category) => [category, ...category.terms]), ...RANGES];
  const open = helped.filter(({ help = '' }) => ticks(help) % 2 === 1);

  // Whether any of them quotes at all is the other half: this would pass just as quietly over a table of plain prose.
  const quotes = (all: readonly { help?: string }[]) => all.some(({ help = '' }) => ticks(help) > 0);

  expect({
    open: open.map(({ id }) => id),
    categories: quotes(CATEGORIES),
    terms: quotes(CATEGORIES.flatMap(({ terms }) => terms)),
  }).toEqual({ open: [], categories: true, terms: true });
});

/**
 * A pill on the canvas is its label, with the category's name in front only where the category is `namedOnPill` — most
 * are not, and the four type categories share a hue, so neither position nor colour says which category a pill came
 * from. So a label that reads as a quantifier names nothing a reader can act on: `background` would draw as a pill
 * reading `Any`.
 */
test('no label leans on the heading above it to say what it is', () => {
  const bare = new Set(['all', 'any', 'both', 'either', 'neither', 'none']);
  const leans = (label: string) => bare.has(label.trim().toLowerCase());
  const labels = [...CATEGORIES.flatMap((category) => category.terms), ...RANGES].map((one) => one.label);

  // `caught` is the other half, as above: the filter would report an empty list just as quietly over no labels at all.
  expect({ leaning: labels.filter(leans), caught: leans('Any'), some: labels.length > 0 }).toEqual({
    leaning: [],
    caught: true,
    some: true,
  });
});

/** Two pills reading alike would be two searches a reader cannot tell apart on the canvas. */
test('no two terms’ pills read the same, and every term has one', () => {
  const pills = [...PILLS_BY_ID.values()];

  expect({ size: PILLS_BY_ID.size, duplicated: pills.length - new Set(pills).size }).toEqual({
    size: TERMS_BY_ID.size,
    duplicated: 0,
  });
});

test('no range is named the same as a term, and no two terms the same as each other', () => {
  /*
   * An `id` is what a catalogue entry is known by, so a term and a range sharing one are one name for two entries, and
   * a reader going by the `id` alone could not tell them apart. That is a live trap rather than a hypothetical:
   * `dynamax` is a term and `dynamax{N}` a span, so the range is `dynamaxmoves`.
   *
   * Terms against each other is the same fault one table over, `TERMS_BY_ID` being flat across every category: the four
   * categories that read a type hold eighteen words apiece and only the `id` prefix keeps `fire` from meaning four
   * things.
   */
  const terms = CATEGORIES.flatMap((category) => category.terms.map((term) => term.id));
  const shared = RANGES.filter((range) => terms.includes(range.id)).map((range) => range.id);

  /*
   * And no two ranges share one either, which `RANGES_BY_ID` makes a divergence rather than a duplicate: `parse.js`
   * walks `RANGES` in order and takes the first row of a repeated id, where every other reader goes through the map
   * and takes the last. A typed `hp300-` would be read against one row's bounds and written against another's.
   */
  expect({
    shared,
    duplicated: terms.length - new Set(terms).size,
    counted: TERMS_BY_ID.size,
    ranged: RANGES_BY_ID.size,
  }).toEqual({ shared: [], duplicated: 0, counted: terms.length, ranged: RANGES.length });
});

test('every word the game reads as a term is one term’s alone, and lower case', () => {
  /*
   * `IDS_BY_TERM` keys a term by its `term` and each of its `spellings`, and a `Map` keeps the last of a repeated key:
   * a spelling that is also another term's word would move that word onto this term without a sound. The reader folds
   * what was typed before looking it up, so a word with a capital in it would never be found at all.
   */
  const words = CATEGORIES.flatMap((category) => category.terms).flatMap((term) => [
    term.term,
    ...(term.spellings ?? []),
  ]);

  // Whether any term has a second spelling is the other half, as with the ticks above.
  expect({
    repeated: words.length - IDS_BY_TERM.size,
    capitals: words.filter((word) => word !== word.toLowerCase()),
    spelt: CATEGORIES.some((category) => category.terms.some((term) => (term.spellings ?? []).length > 0)),
  }).toEqual({ repeated: 0, capitals: [], spelt: true });
});

test('every shortcut stands for a span of a range that exists, within that range', () => {
  /*
   * A shortcut carries the floor rather than the string, so both of its readers derive the span through the writer
   * that composes one. That leaves the floor itself to check: a range this cannot find writes no pill in `parse.js`
   * and no span in the `clauses.js` caveat, and a floor outside the range's own limits is a pill `bounded` moves under
   * whoever made it — the one thing every builder of a span is held to.
   */
  const found = SHORTCUTS.map((one) => {
    const range = RANGES.find((entry) => entry.id === one.range);

    return {
      phrase: one.phrase,
      named: range !== undefined,
      inside: range !== undefined && bounded(one.from, range) === one.from,
    };
  });

  expect({ found, some: SHORTCUTS.length > 0 }).toEqual({
    found: SHORTCUTS.map((one) => ({ phrase: one.phrase, named: true, inside: true })),
    some: true,
  });
});

/**
 * A named range's names are indexed by the value they name, so the first has to be the range's floor and the last its
 * ceiling. A level the game gains, or a ceiling raised without a name for it, would otherwise draw a dropdown that
 * either stops short of what the span can hold or offers a value the game does not have.
 *
 * Over every range carrying names rather than over `buddylevel` by name, since the field is what the page reads. That
 * there is one at all is the other half, as with the ticks above: this would pass just as quietly over a table where
 * nothing is named, and every pill would be back to bare digits.
 */
test('a named range runs from its first name to its last', () => {
  const named = RANGES.filter((range) => range.levels);

  expect({
    spans: named.map((range) => ({ id: range.id, min: range.min ?? 0, max: range.max })),
    some: named.length > 0,
  }).toEqual({
    spans: named.map((range) => ({ id: range.id, min: 0, max: (range.levels ?? []).length - 1 })),
    some: true,
  });
});

test('every legacy move names a move and takes in no other its species learns', () => {
  const names = new Set(DATA.moves.map((move) => move.name.toLowerCase()));

  const faults = LEGACY_MOVES.flatMap(([pokemon, term]) => {
    // `@1` is the fast slot, `@2` and `@3` the two charged ones, and a bare `@` any of them.
    const [, slot, name] = /^@([123]?)(.+)$/.exec(term) ?? [];

    if (name === undefined || !names.has(name)) {
      return [`${term}: no such move`];
    }

    // The game completes a move's name, so the term reaches every move it starts, in the slot it names if any.
    const reached = new Set(
      DATA.forms
        .filter((form) => form.dex === pokemon.dex)
        .flatMap((form) => form.moves)
        .filter((move) => slot === '' || move.fast === (slot === '1'))
        .map((move) => move.name.toLowerCase())
        .filter((move) => move.startsWith(name) && move !== name),
    );

    return [...reached].map((move) => `${term} on #${pokemon.dex}: also ${move}`);
  });

  // The rows qualified by slot are the other half: without them this would pass just as quietly over `@acid`.
  expect({
    faults,
    qualified: LEGACY_MOVES.some(([, term]) => /^@[123]/.test(term)),
  }).toEqual({ faults: [], qualified: true });
});

/**
 * Someone looking for a regional form usually says the adjective — "Alolan Vulpix" rather than "Alola Vulpix". A Region
 * term is labelled by the region's own name, so the adjective lives in `aliases`: the typeahead reads it, and typing
 * `alolan` still finds the Alola term. Without it the Region category would fall out of the suggestions.
 */
test('typing a region-form adjective still finds its Region term', () => {
  const region = CATEGORIES.find((category) => category.id === 'form');
  const pairs: readonly (readonly [string, string])[] = [
    ['kantonian', 'kanto'],
    ['johtonian', 'johto'],
    ['hoennian', 'hoenn'],
    ['sinnohian', 'sinnoh'],
    ['unovan', 'unova'],
    ['kalosian', 'kalos'],
    ['alolan', 'alola'],
    ['galarian', 'galar'],
    ['hisuian', 'hisui'],
    ['paldean', 'paldea'],
  ];

  const found = pairs.map(([adjective, id]) => ({
    adjective,
    hit: (region?.terms ?? []).filter((term) => wanted(adjective, term)).map((term) => term.id),
    expected: id,
  }));

  expect({ filed: region !== undefined, found }).toEqual({
    filed: true,
    found: pairs.map(([adjective, id]) => ({ adjective, hit: [id], expected: id })),
  });
});

/**
 * A region the Pokédex gives variants to is one `regionOf` reads a form as, so a Region term that does not answer to it
 * leaves its forms judged by their home region with nothing failing.
 */
test('every region with variants has a Region term answering to its adjective', () => {
  const region = CATEGORIES.find((category) => category.id === 'form');
  const regions = Object.keys(VARIANT_REGIONS).map((id) => ({
    id,
    aliases: region?.terms.find((term) => term.id === id)?.aliases,
  }));

  expect(regions).toEqual(Object.entries(VARIANT_REGIONS).map(([id, adjective]) => ({ id, aliases: [adjective] })));
});

test('a legacy move is one LEGACY_MOVES names for the species, but for the storm a Therian Forme can still learn', () => {
  expect(isLegacyMove(speciesNamed('PIKACHU').dex, null, 'Grass Knot')).toBe(true);
  expect(isLegacyMove(speciesNamed('PIKACHU').dex, null, 'Thunderbolt')).toBe(false);

  // `@1acid` names the fast move, which the stripped name still has to match whole: Acid Spray is learnable now.
  expect(isLegacyMove(speciesNamed('GRIMER').dex, null, 'Acid')).toBe(true);
  expect(isLegacyMove(speciesNamed('GRIMER').dex, null, 'Acid Spray')).toBe(false);

  // Struggle is legacy on Beldum alone: Magikarp can still learn it.
  expect(isLegacyMove(speciesNamed('BELDUM').dex, null, 'Struggle')).toBe(true);
  expect(isLegacyMove(speciesNamed('BELDUM').dex, null, 'Iron Head')).toBe(false);
  expect(isLegacyMove(speciesNamed('MAGIKARP').dex, null, 'Struggle')).toBe(false);

  expect(isLegacyMove(speciesNamed('TORNADUS').dex, 'Incarnate', 'Bleakwind Storm')).toBe(true);
  expect(isLegacyMove(speciesNamed('TORNADUS').dex, 'Therian', 'Bleakwind Storm')).toBe(false);
  expect(isLegacyMove(null, null, 'Grass Knot')).toBe(false);

  // No TM teaches these either, but events bring them back.
  expect(isLegacyMove(speciesNamed('DIALGA').dex, 'Origin', 'Roar of Time')).toBe(false);
  expect(isLegacyMove(speciesNamed('PALKIA').dex, 'Origin', 'Spacial Rend')).toBe(false);
});
