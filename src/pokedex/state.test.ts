import { expect, test } from 'vitest';

import { ENTRIES, GENERATION_NUMBERS, isLeftOut, type Entry } from './entries.js';
import { formsOf, otherTiles, tilesOf } from './entry-tiles.js';
import {
  availabilityOf,
  completed,
  counted,
  emptyState,
  fromFragment,
  markableIn,
  matches,
  MODES,
  registered,
  matchesQuery,
  toFragment,
  TOGGLES,
  type Mode,
  type State,
} from './state.js';
import type { Types } from './types.js';
import { DATA } from '../testing/game-master.mts';
import { marksOf } from '../testing/marks.js';

const state = (over: Partial<State>): State => ({ ...emptyState(), ...over });
const admitted = (over: Partial<State>, marks = marksOf(), types: Types = {}) =>
  ENTRIES.filter((entry) => matches(entry, state(over), marks, types));

/** The entry a case is about, which has to be there for the case to be about anything. */
const entryAt = (dex: number): Entry => {
  const entry = ENTRIES.find((e) => e.dex === dex);

  if (!entry) {
    throw new Error(`the dex has no #${dex}`);
  }

  return entry;
};

/**
 * Node's, which `tsconfig.json` leaves out of the types of the browser project that checks this file, though the file
 * only ever runs under Node. Declared in this module rather than globally, so nothing the page ships can reach for it.
 */
declare const process: {
  threadCpuUsage(previous?: { user: number; system: number }): { user: number; system: number };
};

test('an empty state writes no fragment and admits the whole dex', () => {
  expect(toFragment(emptyState())).toBe('');
  expect(admitted({})).toHaveLength(ENTRIES.length);
});

/**
 * The round trip is the contract, since the fragment is the only place the state lives: a link a reader shares has to
 * reopen the view they were looking at. Every field is set, because a field the fragment drops would round-trip fine on
 * a state that happened to leave it at its default.
 */
test('a state survives being written to a fragment and read back', () => {
  const original = state({
    mode: 'xxs',
    q: 'pika',
    generation: 9,
    availability: 'out',
    flags: new Set(['shiny', 'legendary', 'hunt-xxs']),
    open: entryAt(150).dex,
  });

  expect(toFragment(original)).toBe('m=xxs&q=pika&g=9&a=out&f=shiny.legendary.hunt-xxs&n=150');
  expect(fromFragment(toFragment(original))).toEqual(original);
});

test('the toggles are written in the order the page lists them, whichever was pressed first', () => {
  const pressed = state({ flags: new Set(['hunt-xxs', 'legendary', 'shiny']) });

  expect(toFragment(pressed)).toBe('f=shiny.legendary.hunt-xxs');
  expect(toFragment(fromFragment('f=legendary.hunt-xxs.shiny'))).toBe(toFragment(pressed));
});

test('a link can open the PGSharp filters sheet, though not over a species', () => {
  const original = state({ generation: 1, pgsharp: true });

  expect(toFragment(original)).toBe('g=1&s=pgsharp');
  expect(fromFragment(toFragment(original))).toEqual(original);
  expect(fromFragment('n=25&s=pgsharp')).toEqual(state({ open: 25 }));
  expect(fromFragment('s=regions')).toEqual(emptyState());
});

/**
 * A query is a value, not a fragment fragment: `&` and `=` in it have to come back as themselves rather than as another
 * parameter. `URLSearchParams` is what makes that so, and a join written by hand is what would not.
 */
test('a query carrying the fragment’s own punctuation round-trips', () => {
  const original = state({ q: 'mr. mime&a=in' });

  expect(toFragment(original)).toBe('q=mr.+mime%26a%3Din');
  expect(fromFragment(toFragment(original))).toEqual(original);
});

/**
 * A fragment is a reader's URL, so every field is checked rather than taken: an unknown generation, availability, flag
 * id or dex number lands on the default instead of filtering by something no control can reach to undo. The flags case
 * keeps the two real ids beside the two bad ones, so it says the bad ones were dropped rather than that the whole field
 * was.
 */
test('a hand-edited fragment can only produce a state the controls could have', () => {
  const read = fromFragment('m=nundo&q=pika&g=99&a=sideways&f=shiny.nonsense.hunt-xxs.legendary-ish&n=99999');

  expect(read).toEqual(
    state({ q: 'pika', generation: null, availability: '', flags: new Set(['shiny', 'hunt-xxs']), open: null }),
  );
});

/** An empty `f` is no flags rather than one flag named the empty string, which no toggle answers to. */
test('an empty flag list reads as no flags', () => {
  expect(fromFragment('f=').flags).toEqual(new Set());
  expect(TOGGLES.has('')).toBe(false);
});

/** A query is trimmed on the way out, so trailing space a reader typed is not something their link carries. */
test('toFragment trims the query and omits it when that leaves nothing', () => {
  expect(toFragment(state({ q: '  pika  ' }))).toBe('q=pika');
  expect(toFragment(state({ q: '   ' }))).toBe('');
});

/**
 * Both the fragment and the `<select>` are read through `availabilityOf`, so neither a reader's URL nor markup the
 * script does not own can set it to a fourth thing.
 */
test.for([
  { given: 'in', reads: 'in' },
  { given: 'out', reads: 'out' },
  { given: '', reads: '' },
  { given: null, reads: '' },
  { given: 'IN', reads: '' },
  { given: 'released', reads: '' },
])('availabilityOf($given) is $reads', ({ given, reads }) => {
  expect(availabilityOf(given)).toBe(reads);
});

/**
 * A number is a dex number and only a dex number, because a reader typing one has a species in mind. `25`, `#25` and
 * `#0025` are the same species; `2` is Ivysaur and not every number with a 2 in it, which is what tells this apart from
 * the name search below.
 */
test('a number means that dex number, however it was typed', () => {
  const pikachu = entryAt(25);
  expect(pikachu.name).toBe('Pikachu');

  for (const typed of ['25', '#25', '#0025', ' 25 ']) {
    expect(admitted({ q: typed })).toEqual([pikachu]);
  }

  expect(admitted({ q: '2' })).toEqual([entryAt(2)]);
  expect(matchesQuery(pikachu, '2', {})).toBe(false);
});

/** A number past the end of the dex names nothing, rather than falling back to matching it as text. */
test('a dex number nothing carries admits nothing', () => {
  const past = Math.max(...ENTRIES.map((entry) => entry.dex)) + 1;
  expect(admitted({ q: String(past) })).toEqual([]);
});

/**
 * Anything that is not a number is part of a name, folded the way the search page folds it. Flabébé is the case the
 * fold is for — a reader with an ASCII keyboard types `flabebe` — and it is checked against the accented spelling the
 * dex actually carries so that a dex that had dropped the accent would fail here rather than pass for nothing.
 */
test('a name is matched folded, so an ASCII spelling finds an accented one', () => {
  const flabebe = entryAt(669);

  expect(flabebe.name).toBe('Flabébé');
  expect(admitted({ q: 'flabebe' })).toEqual([flabebe]);
  expect(admitted({ q: 'FLABÉBÉ' })).toEqual([flabebe]);
});

/**
 * A fragment of a name matches anywhere in it rather than only at the front, which is what the page's own help text
 * says. Charmander begins with `char` and Pecharunt carries it in the middle, so the pair is what tells the two
 * readings apart — the same distinction `search/optimise.ts` counts.
 */
test('a name fragment matches anywhere in the name', () => {
  const names = admitted({ q: 'char' }).map((entry) => entry.name);

  expect(names).toContain('Charmander');
  expect(names).toContain('Pecharunt');
});

/** The page lists a species' forms and regional variants in its entry, so any of their names finds the species. */
test('the name of a form or a regional variant finds its species', () => {
  const found = (q: string) => admitted({ q }).map((entry) => entry.name);
  const inRegion = (region: string) =>
    ENTRIES.filter(({ variants }) => variants.some((variant) => variant.region === region)).map(({ name }) => name);

  expect(found('alolan vulpix')).toEqual(['Vulpix']);
  expect(found('unown a')).toEqual(['Unown']);

  for (const region of ['Alolan', 'Galarian', 'Hisuian', 'Paldean']) {
    expect(found(region)).toEqual(inRegion(region));
  }

  // Vulpix and Alolan Vulpix are two names, and no one name holds the end of the first and the start of the second.
  expect(found('vulpix alolan')).toEqual([]);
});

/** Beside the names it is in, as Dragonair's is not all a reader typing `dragon` means. */
test('the whole name of a type finds the species of that type', () => {
  const types = {
    6: [['Fire', 'Flying']],
    37: [['Fire'], ['Ice']],
    147: [['Dragon']],
    148: [['Dragon']],
    149: [['Dragon', 'Flying']],
  };

  const found = (q: string) => admitted({ q, generation: 1 }, marksOf(), types).map((entry) => entry.name);

  expect(found('dragon')).toEqual(['Dratini', 'Dragonair', 'Dragonite']);
  expect(found(' FLYING ')).toEqual(['Charizard', 'Dragonite']);

  // Ice is Vulpix's for its Alolan form, which its entry shows as well.
  expect([found('fire'), found('ice')]).toEqual([['Charizard', 'Vulpix'], ['Vulpix']]);

  // Part of a type's name is part of a name still.
  expect(found('drago')).toEqual(['Dragonair', 'Dragonite']);
  expect(found('dragon flying')).toEqual([]);

  // The types are a table of their own, which may not have come.
  expect(admitted({ q: 'dragon', generation: 1 }).map((entry) => entry.name)).toEqual(['Dragonair', 'Dragonite']);
});

/** Symbols alone fold to nothing, which every name holds, so they find the names that show them and no others. */
test('a search made only of symbols finds the names that show them', () => {
  const found = (q: string) => admitted({ q }).map((entry) => entry.name);
  const shows = ({ name, variants }: Entry, symbol: string) =>
    [name, ...variants.map((variant) => variant.name)].some((one) => one.includes(symbol));

  expect(['!!!', '×', '#'].map(found)).toEqual([[], [], []]);
  expect(found('♀')).toEqual(['Nidoran♀']);
  expect(found('!')).toEqual(['Unown']);
  expect(found('-')).toContain('Ho-Oh');
  expect(admitted({ q: '-' }).every((entry) => shows(entry, '-'))).toBe(true);
});

test('a name typed with its sign finds the species that has it alone', () => {
  const found = (q: string) => admitted({ q }).map((entry) => entry.name);

  expect(['nidoran♀', 'Nidoran ♀', 'doran♀'].map(found)).toEqual([['Nidoran♀'], ['Nidoran♀'], ['Nidoran♀']]);
  expect(found('nidoran♂')).toEqual(['Nidoran♂']);
  expect(found('nidoran')).toEqual(['Nidoran♀', 'Nidoran♂']);
});

/**
 * A query comes out of the fragment of a link someone shared, and is tested against every entry on every render, so a
 * long one has to cost its length rather than its square. A long run of zeros ending in something other than a digit is
 * the shape that backtracks when the leading zeros and the digits after them can trade characters, and leading zeros
 * before a real number still have to read as that number. The budget is generous for linear work and orders of
 * magnitude short of what the quadratic version took over the whole dex. It is spent in the thread's CPU time rather
 * than on the wall clock, which also counts every moment the thread waited for a core the rest of a busy machine held.
 */
test('a long run of zeros costs its length, not its square', () => {
  const zeros = '0'.repeat(5_000);
  const started = process.threadCpuUsage();

  expect(admitted({ q: `${zeros}x` })).toEqual([]);
  expect(admitted({ q: `#${zeros}25` })).toEqual([entryAt(25)]);

  const { user, system } = process.threadCpuUsage(started);
  const milliseconds = (user + system) / 1_000;

  expect(milliseconds).toBeLessThan(1_000);
});

test('an empty query admits everything', () => {
  expect(matchesQuery(entryAt(25), '   ', {})).toBe(true);
});

/**
 * The generation control narrows to one generation's span, and the spans partition the dex — so the admitted counts
 * across every generation add up to the whole of it with nothing counted twice. Derived rather than transcribed, since
 * a span is `generations.ts`'s to say.
 */
test('the generations partition the dex between them', () => {
  const counts = GENERATION_NUMBERS.map((generation) => admitted({ generation }).length);
  const dated = ENTRIES.filter((entry) => entry.generation !== null);

  expect(counts.reduce((a, b) => a + b, 0)).toBe(dated.length);
  expect(admitted({ generation: 1 })).toHaveLength(151);
});

/** Released and unreleased are the two halves of the dex, so the one control covers it with neither overlap nor gap. */
test('the availability control splits the dex in two', () => {
  const inGame = admitted({ availability: 'in' });
  const outOfGame = admitted({ availability: 'out' });

  expect(inGame.length + outOfGame.length).toBe(ENTRIES.length);
  expect(inGame.every((entry) => entry.released)).toBe(true);
  expect(outOfGame.some((entry) => entry.released)).toBe(false);
});

/**
 * Two flags narrow to what both are true of rather than to either. The figures are a relationship rather than a count,
 * because membership of these lists is a data change that lands on `master` on its own — what has to hold is that the
 * intersection is inside both and smaller than both, which is the whole of the claim and is what a flag ORed instead of
 * ANDed would break.
 */
test('two flags narrow to what both hold of', () => {
  const shiny = admitted({ flags: new Set(['shiny']) });
  const legendary = admitted({ flags: new Set(['legendary']) });
  const both = admitted({ flags: new Set(['shiny', 'legendary']) });

  expect(both.length).toBeGreaterThan(0);
  expect(both.length).toBeLessThan(Math.min(shiny.length, legendary.length));
  expect(both.every((entry) => entry.shiny && entry.categories.includes('legendary'))).toBe(true);
});

/** Read off the Pokédex marks, so one takes the species off the toggle of its own hunt and no other. */
test('a missing toggle admits what the hunt can register and the reader has not marked', () => {
  const marks = marksOf({ xxs: ['25'] });
  const missing = (id: string) => admitted({ flags: new Set([`hunt-${id}`]) }, marks);

  const listed = ENTRIES.filter((entry) => entry.released && (entry.spawns || !isLeftOut(entry, 'xxl')));

  expect(missing('xxs')).toEqual(listed.filter(({ dex }) => dex !== 25));
  expect(missing('xxl')).toEqual(listed);
});

test('a species the game leaves out of a hunt is counted there once it is registered, and not missing before', () => {
  const mew = entryAt(151);
  const marks = marksOf({ xxl: ['151'] });

  expect([counted(mew, 'xxl', marksOf()), counted(mew, 'xxl', marks)]).toEqual([false, true]);
  expect([counted(mew, 'pokemon', marksOf()), counted(mew, 'shiny', marksOf())]).toEqual([true, true]);

  // So a search for it alone has nothing missing to find, and is finished only once there is one registered.
  const search = state({ q: '151', flags: new Set(['hunt-xxl']) });

  expect(matches(mew, search, marksOf(), {})).toBe(false);
  expect(completed(search, marksOf(), {})).toBeNull();
  expect(completed(search, marks, {})).not.toBeNull();
});

/** A species with one form's shiny marked is still missing the other's, as the filters built from it go on watching. */
test('a species is missing its shiny while any form of it is', () => {
  const missing = (keys: string[]) =>
    admitted({ q: 'Slowpoke', flags: new Set(['hunt-shiny']) }, marksOf({ shiny: keys })).length;

  expect(missing(['79'])).toBe(1);
  expect(missing(['79', '79/Galarian'])).toBe(0);
});

/**
 * The controls compose, so a state that sets several admits what all of them hold of. Each is checked against the
 * entries rather than against a count, since what the combination means is the conjunction and not a figure.
 */
test('the controls compose', () => {
  const admits = admitted({ generation: 1, availability: 'in', flags: new Set(['legendary']) });

  expect(admits.length).toBeGreaterThan(0);
  expect(admits.every((e) => e.generation === 1 && e.released && e.categories.includes('legendary'))).toBe(true);
  expect(admits.map((entry) => entry.dex)).not.toContain(entryAt(25).dex);
});

/**
 * The three toggles that are not categories, each asking something of the entry that a category does not: whether any
 * released part of it has a shiny, whether any spawns in the wild, and whether it has forms at all. Checked against the
 * entries rather than a count, for the reason the flag combination above is.
 */
test.for([
  { flag: 'shiny', holds: (entry: Entry) => entry.shiny },
  { flag: 'wild', holds: (entry: Entry) => entry.spawns },
  { flag: 'forms', holds: (entry: Entry) => entry.variants.length > 0 },
])('the $flag toggle admits exactly the entries it holds of', ({ flag, holds }) => {
  const admits = admitted({ flags: new Set([flag]) });

  // Both directions, since a toggle admitting nothing and one admitting everything both satisfy "every entry holds".
  expect(admits.length).toBeGreaterThan(0);
  expect(admits.length).toBeLessThan(ENTRIES.length);
  expect(admits).toEqual(ENTRIES.filter(holds));
});

test('the modes are the tabs of the game’s Pokédex, in its order, each with a link of its own', () => {
  expect(MODES.map(({ label }) => label)).toEqual([
    'Pokémon',
    'Shiny',
    'Lucky',
    'XXL',
    'XXS',
    'G-Max',
    'Mega',
    'Shadow',
    'Purified',
    '100%',
  ]);

  for (const { id } of MODES) {
    expect(fromFragment(toFragment(state({ mode: id }))).mode, id).toBe(id);
  }
});

/** So that no tab has something to mark that the entry does not, and no tile of an entry is left out of its tab. */
test('a mode has to register what the entries have tiles for, and each mark of those fills its tile there', () => {
  const others = otherTiles(DATA, {});

  for (const { id } of MODES.filter((mode) => mode.id !== 'pokemon')) {
    let found = 0;

    for (const entry of ENTRIES) {
      const inEntry = formsOf(entry, DATA, {})
        .flatMap((form) => tilesOf({ entry, form, gender: null, data: DATA, marks: marksOf() }))
        .filter(({ icon }) => icon === id)
        .flatMap(({ mark }) => mark ?? []);

      expect(
        markableIn(entry, id, others).map(({ mark }) => mark),
        `${id} ${entry.name}`,
      ).toEqual(inEntry);

      for (const { list, key } of inEntry) {
        found += 1;
        expect(registered(entry, id, marksOf({ [list]: [key] })), `${id} ${key}`).toBe(true);
      }
    }

    expect(found, id).toBeGreaterThan(0);
  }
});

test('a mode no feed filter looks for counts what can be registered there, and a mark whatever can be', () => {
  const others = otherTiles(DATA, {});
  const counts = (dex: number, tiles: string[] = []) =>
    (['lucky', 'gigantamax', 'mega', 'shadow'] as const).filter((id) =>
      counted(entryAt(dex), id, marksOf({ tiles }), others),
    );

  expect(counts(6)).toEqual(['lucky', 'gigantamax', 'mega', 'shadow']);

  // Mew, which the game never trades, and which has none of the rest.
  expect(counts(151)).toEqual([]);
  expect(counts(151, ['151/lucky'])).toEqual(['lucky']);

  // A Mega is drawn as itself on its tab, and a Lucky one as any other.
  const drawnAs = (id: Mode) => markableIn(entryAt(3), id, others).map(({ picture }) => picture);

  expect(drawnAs('mega')).toEqual([expect.stringMatching(/pm3\.fMEGA\.icon\.png$/)]);
  expect(drawnAs('lucky')).toEqual([null]);
});

/** The plain dex fills whatever is in the game, and any other mode only what is marked in it. */
test('a mode fills the tiles of what is marked in it', () => {
  const pikachu = entryAt(25);
  const filled = (entry: Entry, marks = marksOf()) =>
    MODES.filter(({ id }) => registered(entry, id, marks)).map(({ id }) => id);

  expect(filled(pikachu)).toEqual(['pokemon']);
  expect(filled(pikachu, marksOf({ xxl: ['25'], perfect: ['133'] }))).toEqual(['pokemon', 'xxl']);

  // One form is enough, as it is in the game.
  expect(filled(entryAt(79), marksOf({ shiny: ['79/Galarian'] }))).toEqual(['pokemon', 'shiny']);
  expect(filled(entryAt(6), marksOf({ tiles: ['6/mega-3', '6/purified'] }))).toEqual(['pokemon', 'mega', 'purified']);

  // Not yet in the game is empty in every mode, whatever a site backup edited by hand says is marked.
  const unreleased = ENTRIES.find((entry) => !entry.released);

  expect(unreleased).toBeDefined();
  expect(
    unreleased && filled(unreleased, marksOf({ xxl: [String(unreleased.dex)], tiles: [`${unreleased.dex}/lucky`] })),
  ).toEqual([]);
});
