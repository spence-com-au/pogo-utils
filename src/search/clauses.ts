/**
 * The query tree, written out as the clauses the game reads.
 *
 * Pokémon GO's search box takes no brackets. What it takes is clauses separated by `&`, each a list of alternatives
 * separated by `,`, `:` or `;`, each alternative a term or a term behind a `!` — which is all Niantic's own list
 * documents, mentioning no grouping of any kind.
 *
 * That shape is conjunctive normal form, and every boolean expression has one. So the Search box can let a reader write
 * the search they actually mean, brackets and all, and this writes it back out as something the game's box will take:
 * two pills in an `any` inside an `all` beside two more comes out as four clauses, not one of which anybody would have
 * thought to write.
 *
 * **The precedence is the one assumption under all of this, and it is documented.** A clause list joined with `&`
 * only means what the layout says if a comma binds tighter than an ampersand — `fire,water&shiny` has to read as a
 * shiny that is Fire or Water. The community phrase list — `https://leidwesen.github.io/SearchPhrases/`, the same
 * reference the two negation bugs below are read off — says so in its storage table: "Ambiguity is resolved by always
 * considering `,`s nested inside `&`s", with `meowth,alola&vulpix,galar` as the example. Niantic's own list never
 * combines the two operators, so the community one is what settles it.
 *
 * That reference also notes that searches "do not take priority over each other". That note is about its *Pokédex*
 * table, a different box with its own phrase list, so it says nothing about the line above: a claim from a three-table
 * reference is worth nothing until you know which search it is a claim about.
 *
 * What the form costs is characters, an `any` multiplying where an `all` adds, which is its nature rather than a
 * shortcoming: `(a&b),(c&d)` really is four clauses in a language with no brackets.
 *
 * Nothing here pushes a negation anywhere, `tree.js` keeping negation on the pills: the tree arrives in negation
 * normal form and De Morgan is the reader's own doing. The one negation written here is a new pill, the species
 * `bySpecies` rules out.
 *
 * Two kinds of pill are written as something else, both by `inGameTerms`: an atom the game has a term for, written as
 * that term, and a ruled-out IV span, written as the spans left over because the game ignores the `!` on one.
 */

import { GENERATIONS } from '../pokemon/generations.js';
import { VARIANT_REGIONS } from '../pokemon/regions.js';
import { ATOMS, atomsIn, NATIVE, type Native } from './atoms.js';
import { expanded, FILTER, isNothing, references, unknown } from './references.js';
import { reachable } from './species.js';
import { RANGES_BY_ID, SHORTCUTS, type RangeId } from './terms.js';
import { type AtomLeaf, group, isGroup, leafText, leavesOf, whole, type Leaf, type Lookup, type Node } from './tree.js';

/**
 * As many clauses as the distribution is let reach. A query ORing a dozen pairs is 4096 clauses out of 24 pills, and
 * one ORing a dozen triples is 531441. The number bounds the whole tree rather than judging the length — a thousand
 * clauses is already a string no search box will show the end of, and the note under the box (`lengthNote`) is what
 * says so to the reader. This is here so that a pathological query comes back at all, rather than locking the tab up
 * building a megabyte nobody can use.
 *
 * `size` is what enforces it, and the *whole tree* is the point. A check inside the distribution can only bound the
 * node it sits in: guarding an `any`'s product left twenty `all`-joined groups of nine OR'd pairs — each inside the
 * cap — summing to 10,240 clauses and half a megabyte of query with nothing reported.
 *
 * Exported so the test can work out the smallest tree that reaches it rather than carrying a copy of the number.
 */
export const CLAUSES = 1000;

/**
 * As many pills as those clauses are let hold between them, a pill counting once for each clause it is repeated in.
 * Clauses alone are not the length: `(a&b),(c&d),mew,mewtwo` is four clauses that each repeat both names, and with
 * brackets of 31 and 32 beside 300 names it is 992 clauses and a string of over a megabyte.
 */
export const PILLS = 50_000;

/**
 * The four spellings of a level, as a pattern taken from the range's own bounds rather than transcribed from them. A
 * `[0-4]` written here beside a `max: 4` in `terms.js` is the copy of a bound that fails quietly: the raise from 3 to 4
 * for Super Max would have dropped every `mega4` string out of the note below if the pattern carried its own copy, with
 * nothing failing in a string this page says is worth a sentence because it ends up in a mass transfer.
 *
 * The levels are an alternation rather than a character class, so a ceiling that ever reaches double digits still means
 * the number it says where `[0-10]` would mean nought, one and nought. `bare` is the prefix on its own, which the
 * phrase list documents for `mega` — "`mega` is a shortcut of `mega0-`" — and documents for nothing else.
 *
 * The affix is whichever side of the span the range writes, which `spanned` in `tree.js` composes the same way round:
 * a prefix for a level, a suffix for an IV — `hp{N}` is the stat where `{N}hp` is the band. It is held to a bare word
 * of at least one letter, the alternative being a `.` or a `+` in one that over-matches silently rather than failing,
 * and one letter rather than none because `dex` carries neither: a pattern built without an affix would attach a
 * caveat to every negated dex pill, `!151` reported as a mishandled level search.
 *
 * `RangeId` on the parameter, not `string`: this runs while the module initialises and `query.js` imports it, so a
 * range renamed in `RANGE_TABLE` would otherwise compile and then throw on the way to a blank Search page.
 */
function spanOf(id: RangeId, bare: boolean) {
  const range = RANGES_BY_ID.get(id);

  if (!range) {
    throw new Error(`\`terms.js\` carries no ${id} range`);
  }

  if (!/^[a-z]+$/.test(`${range.prefix}${range.suffix ?? ''}`)) {
    throw new Error(`\`${id}\` carries no bare-word affix, so its span cannot be spliced into a pattern`);
  }

  const floor = range.min ?? 0;
  const digits = `(?:${Array.from({ length: range.max - floor + 1 }, (_, step) => floor + step).join('|')})`;
  const span = `(?:${digits}|${digits}-${digits}?|-${digits})`;

  return new RegExp(`^${range.prefix}${span}${bare ? '?' : ''}${range.suffix ?? ''}$`);
}

const IGNORES_NEGATION = 'the game ignores a negation on an IV term, so this asks for the Pokémon it means to rule out';

/** Every spelling of a Mega level. A Pokémon that cannot Mega Evolve is found neither by one nor by its opposite. */
const MEGA_LEVEL = spanOf('megalevel', true);

/**
 * The terms whose negation the game gets wrong, as the fullest community reference records them, each written to match
 * however its number was spelled — the game reads `4hp`, `3-defense` and `-1attack` alike, and takes a bare `mega` as
 * `mega0-`.
 *
 * The reference's capture has the game ignoring the negation on an IV term outright: `!1hp` is `1hp`, so the clause
 * asks for the Pokémon it was meant to rule out and looks entirely right doing it. A negated mega level answers only
 * with species that can Mega Evolve, rather than with everything else, and `judge.ts` answers it the same way.
 *
 * The buddy level is the third and the one that is not a quirk of the term itself: the same reference records that a
 * level search "will only return current buddy" where the game has failed to load, citing `https://redd.it/1hdfboq`.
 * That is a state rather than a spelling, so it reaches the positive form too — it is named here because the negative
 * is where it costs something, `!buddy5` ruling out the one Pokémon in hand instead of every Best Buddy.
 *
 * Which is a choice rather than an oversight, and the asymmetry is in what the reader can see. A positive `buddy2-`
 * under that state answers with the one Pokémon in hand, and a list of one where a reader expected their Good Buddies
 * is a result they can disbelieve. A negated one answers the other way: the transfer list it guards fills up with the
 * Pokémon it was supposed to hold back, and nothing about it looks wrong. `mishandling` reads the negated clauses for
 * that reason rather than for want of the other half.
 *
 * None of the three is this page's doing — the one negation made between here and the string is a species', in
 * `bySpecies`. They are named because this page's output ends up in a mass transfer, where a term that means its own
 * opposite is worth a sentence.
 *
 * A ruled-out IV span never reaches the game as one, `flipped` writing it as the spans left over. So the IV rows here
 * catch only a name pill spelling an IV term, which a link can carry where the box would have read a span.
 */
const MISHANDLED = [
  { pattern: spanOf('ivattack', false), note: IGNORES_NEGATION },
  { pattern: spanOf('ivdefense', false), note: IGNORES_NEGATION },
  { pattern: spanOf('ivhp', false), note: IGNORES_NEGATION },
  {
    pattern: MEGA_LEVEL,
    note: 'a negated mega level answers only with species that can Mega Evolve, rather than with everything else',
  },
  {
    pattern: spanOf('buddylevel', false),
    note:
      'until the game has fully loaded, this can leave buddies like these in the list, so check before you ' +
      'transfer',
  },
];

const REGIONS = Object.keys(VARIANT_REGIONS);

/** The regions of the generations before the first whose region has variants, Alola's, as a search names them. */
export const EARLY_REGIONS: readonly string[] = GENERATIONS.map(({ region }) => region.toLowerCase()).slice(
  0,
  GENERATIONS.findIndex(({ region }) => REGIONS.includes(region.toLowerCase())),
);

/**
 * The regions whose forms a term, as it is written, keeps out of a search whatever else in it finds them: every one
 * for an early region, and its own for a region with variants ruled out.
 *
 * The community phrase list has both halves, the early regions "permanently exclude regional forms" and "Regional forms
 * excluded by !Alola, !Galar, !Hisui, and !Paldea cannot be unexcluded". Checked in the game on 2027-01-02 (#3846),
 * over 509 regional forms, 193 of them Alolan: `!alola,alola` is short of every Pokémon by the 193 and `!johto,johto`
 * and `!kalos,kalos` by the 509. `!alola,vulpix` and `johto,vulpix` each leave out the 15 Alolan Vulpix that `vulpix`
 * finds, and so does `vulpix,johto`. An early region ruled out keeps none out: `!kanto,!johto` finds every Pokémon.
 */
export function excludedBy(term: string): readonly string[] {
  return EARLY_REGIONS.includes(term) ? REGIONS : REGIONS.filter((region) => term === `!${region}`);
}

/** One phrase worth a caveat, written as the reader will see it, and what the game does with it. */
export interface Mishandled {
  term: string;
  note: string;
}

/** What a query comes to, said in clauses the page can hand to the game. */
export interface Written {
  /** Each a comma-separated list of alternatives, for the page to join with `&`. */
  clauses: readonly string[];

  /** Why nothing came back, in words for the reader under the box rather than for a log. */
  error: string | null;

  /** The phrases the game gets wrong or that rule nothing out, each named once however many clauses it reached. */
  mishandled: readonly Mishandled[];

  /**
   * The atoms this query carries that the game has no term for, each written once without its negation, and
   * `!filter(Name)` for a filter that searches for nothing. Non-empty means the composed string is not sendable to
   * Pokémon GO's search box — the page still shows the clauses so the reader can see what their arrangement means, but
   * the Copy affordance is for the page to disable. Save stays enabled: a local-only search is still worth keeping and
   * reloading.
   */
  localOnly: readonly string[];

  /**
   * The names in `filter(…)` this browser holds no filter under, or whose filter comes back round to itself, each
   * written once as typed. Non-empty turns Copy off as `localOnly` does: the game would be sent a search missing a
   * part the reader asked for.
   */
  unknown: readonly string[];
}

/** `NATIVE`'s rows for each atom, in the order the table lists them. */
const NATIVE_BY_ATOM = new Map<string, Native[]>();

/** `NATIVE`'s rows for each range their pills search, in the order the table lists them: the IV bars, 0 to 4. */
const NATIVE_BY_RANGE = new Map<string, Native[]>();

for (const row of NATIVE) {
  NATIVE_BY_ATOM.set(row.atom, [...(NATIVE_BY_ATOM.get(row.atom) ?? []), row]);

  if (row.pill.kind === 'range') {
    NATIVE_BY_RANGE.set(row.pill.id, [...(NATIVE_BY_RANGE.get(row.pill.id) ?? []), row]);
  }
}

/** Whether the game gets a negation of this pill wrong, as `MISHANDLED` records, read off the pill without one. */
const misread = (leaf: Leaf) => MISHANDLED.some(({ pattern }) => pattern.test(written(leaf)));

/**
 * Rows `first` to `final` as pills: a range writes them as one span, open at an end `below` or `above` leaves open,
 * while terms are listed.
 */
function run(rows: readonly Native[], first: number, final: number, below = false, above = false): Leaf[] {
  const low = rows[first]?.pill;
  const high = rows[final]?.pill;

  return low?.kind === 'range' && high?.kind === 'range'
    ? [{ ...low, from: below ? null : low.from, to: above ? null : high.to }]
    : rows.slice(first, final + 1).map((row) => row.pill);
}

/**
 * The rows either side of rows `start` to `end`, as pills: what ruling those out leaves, written for where the game
 * gets the negation itself wrong. Empty where the run takes in every row, so a caller checks that first.
 */
const around = (rows: readonly Native[], start: number, end: number): Leaf[] => [
  ...(start > 0 ? run(rows, 0, start - 1) : []),
  ...(end < rows.length - 1 ? run(rows, end + 1, rows.length - 1) : []),
];

/**
 * An atom as the game's own pills, which are one clause's alternatives, or null where the game has nothing that finds
 * exactly the same Pokémon. `NATIVE` lists each value the game has a term for; a value written here starts where one of
 * those rows starts and ends where one ends, and comes out as the rows between: `attack(11-14)` is `3attack` and
 * `iv(37-)` is `3*,4*`. An atom's rows take in every value it can hold, so an end the atom leaves open is open in the
 * span too.
 *
 * **A negation goes on the pill where the game reads one**, as `!4*`. The game ignores it on an IV bar, so a negated IV
 * is written as the bars left over instead: `!attack(15)` is `0-3attack`.
 *
 * A value taking in every Pokémon, or none, stays as typed. So does one whose span takes in the range's every value,
 * which cannot change what a query matches: `judge.ts` answers it yes without reading the row.
 *
 * An atom the game has a name for is written as that name, which its `native` gives, negated where the atom is:
 * `!tag(keep)` is `!#keep`. One it has no name for, such as an exact `tag("keep")`, stays local-only.
 */
function nativeOf(leaf: AtomLeaf): Leaf[] | null {
  const atom = ATOMS.get(leaf.name);
  const rows = NATIVE_BY_ATOM.get(leaf.name);

  const spelt = atom?.native?.(leaf.value) ?? null;

  if (spelt !== null) {
    return [{ kind: 'name', text: spelt, negated: leaf.negated }];
  }

  if (atom?.stretch === undefined || rows === undefined) {
    return null;
  }

  const { stretch } = atom;
  const asked = stretch(leaf.value);
  const edges = rows.map((row) => stretch(row.value));
  const last = rows.length - 1;
  const start = asked.from === null ? 0 : edges.findIndex((edge) => edge.from === asked.from);
  const end = asked.before === null ? last : edges.findIndex((edge) => edge.before === asked.before);

  if (start < 0 || end < 0 || (start === 0 && end === last)) {
    return null;
  }

  // Open at an end the atom leaves open.
  const pills = run(rows, start, end, asked.from === null, asked.before === null);

  if (pills.some((pill) => whole(pill) || leafText(pill) === null)) {
    return null;
  }

  if (!leaf.negated) {
    return pills;
  }

  const [one] = pills;

  if (pills.length === 1 && one !== undefined && !misread(one)) {
    return [{ ...one, negated: true }];
  }

  // The shortcut above has already made sure the run leaves something.
  return around(rows, start, end);
}

/**
 * The tree with each atom `nativeOf` can write as the game's own pills, and each ruled-out IV span as the spans
 * `flipped` leaves over: one pill in its place, or an `any` of them, which goes in flat where it sat in an `any`
 * already. Every other part stays as it is.
 *
 * Rewritten on the tree rather than on the clauses so that Compact, which only ever reads the tree, sees these pills
 * as it sees typed ones: `iv(..44)` is `0*,1*,2*,3*`, which it folds into `!4*`. And the clauses come out the same in
 * number, an atom having been one alternative where its pills are now several.
 *
 * Each `filter(…)` is the filter's search first, as `references.ts` expands it, so the game is written what the filter
 * holds and Compact shortens that. Its search is multiplied into the rest as a bracketed group is.
 */
export const inGameTerms = (node: Node, filters: Lookup): Node => rewrite(expanded(node, filters));

/**
 * A ruled-out IV span as the bars left over, written as `nativeOf` writes a ruled-out IV atom, since the game ignores
 * the negation on the span itself (`MISHANDLED`): `!4attack` is `0-3attack` as `!attack(15)` is, and `!1-3defense` is
 * `0defense,4defense`. Two ends filled the wrong way round are the span the boxes swap them into.
 *
 * Null for every other pill, and for a span taking in every bar, which rules out every Pokémon and goes out as it came
 * in, caveat and all: there is no span the game reads as nothing.
 */
function flipped(leaf: Leaf): Leaf[] | null {
  const rows = leaf.kind === 'range' ? NATIVE_BY_RANGE.get(leaf.id) : undefined;

  if (leaf.kind !== 'range' || !leaf.negated || rows === undefined || !misread({ ...leaf, negated: false })) {
    return null;
  }

  const { from, to } = leaf;
  const last = rows.length - 1;
  const at = (bar: number) => rows.findIndex(({ pill }) => pill.kind === 'range' && pill.from === bar);
  const start = from == null ? 0 : at(Math.min(from, to ?? from));
  const end = to == null ? last : at(Math.max(to, from ?? to));

  return start < 0 || end < 0 || (start === 0 && end === last) ? null : around(rows, start, end);
}

function rewrite(node: Node): Node {
  if (!isGroup(node)) {
    const pills = (node.kind === 'atom' ? nativeOf(node) : flipped(node)) ?? [node];
    const [only] = pills;

    return pills.length === 1 && only !== undefined ? only : group('any', pills);
  }

  return {
    ...node,
    parts: node.parts.flatMap((part) => {
      const rewritten = rewrite(part);

      return node.junction === 'any' && !isGroup(part) && isGroup(rewritten) ? rewritten.parts : [rewritten];
    }),
  };
}

/**
 * A node said as one string, so two parts of a junction can be compared for asking the same thing. Structural rather
 * than canonical: the parts are not sorted, so `all(a, b)` and `all(b, a)` are two keys. Sorting them would only
 * recognise two differently-ordered subgroups as one shared part, which writes the same clauses one intermediate
 * clause later.
 *
 * The junction is in the key and has to be: without it `all(a, b)` and `any(a, b)` read as one shared part, and the
 * search narrows from `s and (a or b)` to `s and a and b`.
 *
 * A pill's text is quoted, which is what makes the whole key injective rather than merely unlikely to collide. A name
 * is whatever a reader typed and the game's own punctuation is all typeable, so a reserved first character is not
 * enough: `(` and `)` and the `|` this joins siblings with are as much the pill's alphabet as the key's. Quoting
 * escapes its own delimiter, so `all("a|=b")` and `all("a"|"b")` are two keys however the names are spelled — where
 * unquoted both read as `all(=a|=b)`, and the one pill was lifted out of a branch whose own `a&b` went with it.
 */
function key(node: Node): string {
  return isGroup(node) ? `${node.junction}(${node.parts.map(key).join('|')})` : JSON.stringify(leafText(node) ?? '');
}

/** What a part of a junction asks for, as keys: an `all`'s own parts, or the part itself where it is not one. */
const asks = (node: Node) => new Set((isGroup(node) && node.junction === 'all' ? node.parts : [node]).map(key));

/**
 * A pill every part of an `any` asks for, lifted out of it: `any(all(s, a), all(s, b))` is `all(s, any(a, b))` — the
 * same search said as a sum where it was said as a product.
 *
 * This decides whether a realistic arrangement can be written at all. *A shiny Fire, or a shiny Water, or a shiny
 * Grass* is a natural thing to place, one `any` holding an `all` per type, and it spreads to two to the power of
 * however many types are named: 64 clauses at six, past the cap at ten, where the answer is `shiny` and one clause of
 * types. Dropping those clauses afterwards cannot help, the cap being reached while they are built.
 *
 * Here rather than in `optimise.js` because it is not optional: that toggle is for reductions a reader might want
 * undone, where this changes only how much work the distribution is. `clauses.test.ts` holds it to the same clauses
 * either way, over a sweep of arrangements with something in common between their parts.
 *
 * A part asking for *nothing but* what is shared needs no case of its own — it is left an `all` of nothing, which the
 * arithmetic below reads as the search for everything, and an `any` holding everything is everything. The branch that
 * noticed was another no mutation could kill.
 *
 * An `all` held in an `all` is laid into it first, `a & (b & c)` being `a & b & c` and spreading to the same clauses in
 * the same order. Otherwise a pill every part shares is hidden from the lift by a bracket around it, and the tree
 * arrives here with such brackets two ways: a link can carry a redundant one, and `expanded` puts a filter's search,
 * an `all`, where the `filter(…)` beside another pill stood.
 */
function factored(node: Node): Node {
  if (!isGroup(node)) {
    return node;
  }

  const parts = node.parts.flatMap((part) => {
    const one = factored(part);

    return node.junction === 'all' && isGroup(one) && one.junction === 'all' ? one.parts : [one];
  });

  if (node.junction !== 'any' || parts.length < 2) {
    return { ...node, parts };
  }

  const sets = parts.map(asks);
  const [first] = sets;
  const shared = first === undefined ? [] : [...first].filter((text) => sets.every((one) => one.has(text)));

  if (shared.length === 0) {
    return { ...node, parts };
  }

  const within = (part: Node) => (isGroup(part) && part.junction === 'all' ? part.parts : [part]);
  const own = within(parts[0] ?? node);
  const lifted = own.filter((part) => shared.includes(key(part)));
  const left = parts.map((part) => within(part).filter((one) => !shared.includes(key(one))));

  // Each remainder is wrapped whatever its length: an `all` of one part spreads to exactly what that part does, and an
  // `all` of none is the search for everything, which is what a part asking only for the shared pills has become.
  const rest = factored(
    group(
      'any',
      left.map((one) => group('all', one)),
    ),
  );

  // The alternatives stand where the first unshared pill stood, rather than after everything lifted, so that a shared
  // pill arranged last is still written last — the order `clausesOf` promises. Every pill before that one was shared,
  // which is what makes the index into `own` an index into `lifted` as well.
  const unshared = own.findIndex((part) => !shared.includes(key(part)));
  const at = unshared < 0 ? lifted.length : unshared;

  return group('all', [...lifted.slice(0, at), rest, ...lifted.slice(at)]);
}

/** A run of dex numbers, inclusive at both ends: `25` is `[25, 25]`. */
type Span = [number, number];

const DEX = RANGES_BY_ID.get('dex');

/**
 * The species a required dex pill confines a Pokémon to, as a span with its open ends closed against the dex range's
 * own, or null where the pill is not one.
 */
function dexSpan(node: Node): Span | null {
  if (isGroup(node) || node.kind !== 'range' || node.id !== 'dex' || node.negated || !DEX) {
    return null;
  }

  if (node.from == null && node.to == null) {
    return null;
  }

  const from = node.from ?? DEX.min ?? 0;
  const to = node.to ?? DEX.max;

  return [Math.min(from, to), Math.max(from, to)];
}

/**
 * The species a required pill confines a Pokémon to, or null where it confines it to none. A dex pill confines it to
 * its span. A name is read as every species it could reach (`reachable`), and only where `loose`, since it matches
 * nicknames and tags as well: a Grimer nicknamed Pikachu answers to both `grimer` and `pikachu`.
 */
function reached(node: Node, loose: boolean): Span[] | null {
  const span = dexSpan(node);

  if (span || !loose || isGroup(node) || node.kind !== 'name' || node.negated) {
    return span && [span];
  }

  const species = reachable(node.text.trim());

  return species.length === 0 ? null : species.map((dex): Span => [dex, dex]);
}

/**
 * A part of an `any` split into the species pills it is confined to and the rest of what it asks, or null where it
 * names no species. The species are the first of its parts that `reached` reads, or an `any` of nothing else. An empty
 * `any`, which the optimiser leaves where a group asks nothing, names no species: read as one, it would confine its
 * part to none, and the part would drop out of the string.
 */
function confined(part: Node, loose: boolean) {
  const within = isGroup(part) && part.junction === 'all' ? part.parts : [part];
  const reads = (one: Node) => reached(one, loose) !== null;
  const at = within.findIndex((one) =>
    isGroup(one) ? one.junction === 'any' && one.parts.length > 0 && one.parts.every(reads) : reads(one),
  );
  const species = within[at];

  if (species === undefined) {
    return null;
  }

  const pills = (isGroup(species) ? species.parts : [species]).filter((pill) => !isGroup(pill));

  return { pills, spans: pills.flatMap((pill) => reached(pill, loose) ?? []), rest: within.toSpliced(at, 1) };
}

/**
 * One part's spans run together across every gap no other part's species sit in, so `88,89,109,110` beside nothing
 * between 90 and 108 is ruled out as the one span `!88-110`. Every species in such a gap is outside all the parts, so
 * the clause naming them all has ruled it out already and reaching over it asks nothing more.
 */
function runs(own: readonly Span[], others: readonly Span[]): Span[] {
  const joined: Span[] = [];

  for (const [from, to] of own.toSorted(([one], [two]) => one - two)) {
    const last = joined.at(-1);

    if (last && !others.some(([low, high]) => low <= to && high >= last[0])) {
      last[1] = Math.max(last[1], to);
    } else {
      joined.push([from, to]);
    }
  }

  return joined;
}

/**
 * An `any` whose parts each confine a Pokémon to species no other part names, written as one of those species and, for
 * each part, *not these species, or the rest of what this part asks*: `(25&a),(88&b)` is `25,88&!25,a&!88,b`.
 *
 * Exact for dex numbers, because a Pokémon is one species. One in a part's species is outside every other part's, so
 * of the clauses after the first only its own part's asks anything of it — and that asks the rest of what its part
 * did. One in no part's species fails the first clause, as it failed every part.
 *
 * Not exact for names, which is why only `loose` reads them, `fitted` asks for that only where the product would be
 * past the cap, and `readsAsSpecies` tells the page it did. A name matches nicknames and tags too, so the Grimer
 * holding Acid and nicknamed Pikachu that `(pikachu & @grass knot), (grimer & @1acid)` finds fails
 * `!pikachu,@grass knot`. It can only narrow: a Pokémon passing every clause answers to some part's name, and that
 * part's clause asks the rest of what it did. A name is ruled out on its own, `!grimer` and `!muk` each beside
 * `@1acid`, there being no span to join it into.
 *
 * Here beside `factored` for the same reason: it decides whether an arrangement can be written at all. Spread as a
 * product, the Legacy moves filter doubles the clauses with each move it names, which takes it past the cap.
 */
function bySpecies(node: Node, loose: boolean): Node {
  if (!isGroup(node)) {
    return node;
  }

  const parts = node.parts.map((part) => bySpecies(part, loose));

  if (node.junction !== 'any' || parts.length < 2) {
    return { ...node, parts };
  }

  const split = parts.map((part) => confined(part, loose));

  // An `any` of nothing but species is already one clause, and left as it is, it is still species to the `any` above.
  if (!split.every((part) => part !== null) || split.every(({ rest }) => rest.length === 0)) {
    return { ...node, parts };
  }

  const others = (at: number) => split.flatMap(({ spans }, index) => (index === at ? [] : spans));
  const overlapping = split.some(({ spans }, at) =>
    spans.some(([from, to]) => others(at).some(([low, high]) => low <= to && high >= from)),
  );

  if (overlapping) {
    return { ...node, parts };
  }

  const ruledOut = (pills: readonly Leaf[], at: number): Leaf[] => [
    ...runs(
      pills.map(dexSpan).filter((span) => span !== null),
      others(at),
    ).map(([from, to]): Leaf => ({ kind: 'range', id: 'dex', from, to, negated: true })),
    ...pills.filter((pill) => dexSpan(pill) === null).map((pill) => ({ ...pill, negated: true })),
  ];

  return group('all', [
    group(
      'any',
      split.flatMap(({ pills }) => pills),
    ),
    ...split.flatMap(({ pills, rest }, at) =>
      rest.length === 0 ? [] : ruledOut(pills, at).map((pill) => group('any', [pill, group('all', rest)])),
    ),
  ]);
}

/** How many clauses a tree is written as, and how many pills they hold between them. */
interface Size {
  clauses: number;
  pills: number;
}

/**
 * How many clauses `spread` builds at most and how many pills in them, which is the same arithmetic it performs and
 * none of the allocation: a pill is one clause of one pill, an `all` is the sum of its parts and an `any` is their
 * product, each clause of one part repeated for every clause of the others.
 *
 * Counted rather than measured as it is built, so the caps are a precondition `written` can check before anything is
 * allocated instead of a limit the distribution runs into part-way through. Every running total is clamped at one past
 * its cap, so nothing here can overflow however deep or wide the tree: past that point the exact figure is of no
 * interest to anyone, only that it is over.
 *
 * A pill with nothing to write is nought clauses, and drops out of an `all` that holds it. It zeroes the `any` that
 * does too, but only once `spread` reaches it, every part before it having been multiplied out by then — so in a
 * product it counts as one. Counted as nought it would wave through `Rcp..` beside twenty OR'd triples, 3^20 clauses
 * built only to be thrown away. An empty group is nought by the same arithmetic: the sum of no parts is nought, and the
 * product of none is one, so an empty `any` would be a clause of nothing at all, which is why it is read as the
 * unfinished group it is.
 */
function size(node: Node): Size {
  if (!isGroup(node)) {
    return leafText(node) === null ? { clauses: 0, pills: 0 } : { clauses: 1, pills: 1 };
  }

  if (node.parts.length === 0) {
    return { clauses: 0, pills: 0 };
  }

  const sum = node.junction === 'all';

  return node.parts.map(size).reduce(
    (total, { clauses, pills }) => {
      const ways = Math.max(clauses, 1);

      return {
        clauses: Math.min(sum ? total.clauses + clauses : total.clauses * ways, CLAUSES + 1),
        pills: Math.min(sum ? total.pills + pills : total.pills * ways + pills * total.clauses, PILLS + 1),
      };
    },
    { clauses: sum ? 0 : 1, pills: 0 },
  );
}

/** Whether a tree comes to more than can be written, in clauses or in the pills they hold. */
function tooLong(node: Node) {
  const { clauses, pills } = size(node);

  return clauses > CLAUSES || pills > PILLS;
}

/**
 * The tree as clauses, which is the distribution and the walk over it in one function. A pill is a clause of itself
 * and an `all` is its parts' clauses laid end to end. An `any` is the one product in here: a clause per way of taking
 * one clause from each part, since every clause written by any one part has to be satisfied for that part to be.
 *
 * A part that wrote no clauses makes its `any` write none either, the product of nothing being nothing — which is the
 * right answer, an unfinished pill beside two alternatives leaving a group that asks for nothing in particular.
 */
function spread(node: Node): Leaf[][] {
  if (!isGroup(node)) {
    return leafText(node) === null ? [] : [[node]];
  }

  // A group with nothing in it is one the reader has just made, and asks nothing until a pill lands in it. Left to the
  // arithmetic below an empty `any` would seed a clause offering no alternatives at all, which nothing can write.
  if (node.parts.length === 0) {
    return [];
  }

  if (node.junction === 'all') {
    return node.parts.flatMap(spread);
  }

  return node.parts
    .map(spread)
    .reduce<Leaf[][]>((left, right) => left.flatMap((one) => right.map((two) => [...one, ...two])), [[]]);
}

/** The pill as the game writes it, which is also the text two of them are compared by. Never null in a clause. */
const written = (leaf: Leaf) => leafText(leaf) ?? '';

/**
 * One clause's pills with nothing redundant left in them, or null where the clause has earned no place at all. A term
 * repeated in it is one alternative, and a term beside its own negation leaves the clause true of everything — every
 * Pokémon either is Fire or is not — so that clause goes rather than being written. Distribution produces both on its
 * own: an `any` of `all[a,b]` and `all[!a,c]` spreads to four clauses of which `a,!a` is one. A Mega level's pair
 * stays, `mega1-,!mega1-` finding only what can Mega Evolve (`MISHANDLED`).
 *
 * Pills rather than their text, so that what each surviving clause is made of is still known further down. Only the
 * last step writes anything.
 */
function clause(leaves: readonly Leaf[]): Leaf[] | null {
  const offered = new Set<string>();
  const unique: Leaf[] = [];

  for (const leaf of leaves) {
    const text = written(leaf);

    if (!offered.has(text)) {
      offered.add(text);
      unique.push(leaf);
    }
  }

  return [...offered].some((text) => offered.has(`!${text}`) && !MEGA_LEVEL.test(text)) ? null : unique;
}

/**
 * The clauses with the ones asking nothing of their own taken out. A clause holding every alternative another holds
 * asks no more than that other already does, so it adds nothing beside it: `shiny` AND `shiny,lucky` is `shiny`, and
 * two clauses offering the same alternatives are one clause. The earlier of an equal pair is the one kept, so the
 * string follows the order the pills were arranged in.
 *
 * Each clause's alternatives are written once, up front, rather than spread out of their set inside the comparison:
 * this is a pair of nested loops over as many clauses as the cap allows, so an array built per comparison is an
 * allocation per pair of clauses rather than one per clause.
 *
 * A length test ahead of the subset test would be the obvious thrift and is not here. Distribution gives every clause
 * out of one `any` node the same length, so on anything this receives the test would never fire — no mutation of it
 * could be made to fail, and runs over the 512-clause case put it inside the noise.
 */
function absorbed(all: readonly (readonly Leaf[])[]) {
  const clauses = all.map((leaves) => {
    const texts = leaves.map(written);

    return { leaves, texts, offered: new Set(texts) };
  });

  return clauses
    .filter((mine, index) =>
      clauses.every((other, at) => {
        if (at === index || !other.texts.every((text) => mine.offered.has(text))) {
          return true;
        }

        // An equal pair subsumes both ways round, so the tie is broken on which of the two was arranged first.
        return other.texts.length === mine.texts.length && index < at;
      }),
    )
    .map((mine) => mine.leaves);
}

/** The shortcut that swallows a name without its `!`, as `count` does `counter`, or undefined where none does. */
export function swallowing(name: string) {
  const folded = name.toLowerCase();
  const marked = folded.startsWith('@');
  const rest = marked ? folded.slice(1) : folded;

  // Behind an `@` the phrase is the span whatever follows it, including nothing. In front of a word it has to have
  // something to swallow, a phrase standing alone being the shortcut `parse.js` reads as the span it stands for.
  return SHORTCUTS.find((one) => one.finds && rest.startsWith(one.phrase) && (marked || rest !== one.phrase));
}

/**
 * The text a shortcut phrase swallows, each piece named once.
 *
 * The community phrase list calls these shortcuts "internally a range", and that is exactly what goes wrong with
 * them: `{search}{text}` collapses to `{search}`, and `@{search}` loses its `@`. So a nickname, a tag or a move name
 * that begins with one is searched as a span instead — `@counter` is `count2-`, which answers with everything you hold
 * two of and looks entirely deliberate doing it.
 *
 * **Only the text a reader wrote is read**, which is the whole of what this can catch: a term comes out of `terms.js`
 * and a span out of the writer, so `count10-` is the range search it looks like rather than a word being eaten. The
 * one phrase the list records as patched is left out of it by its own `finds`.
 *
 * A `#` is the way out and the list names it as one, the difficulty arising "for tags starting with a shortcut phrase
 * (when not using '#')" — so `#counter` is the tag, and `counter` is not. An `@` is the opposite: it is dropped
 * whatever follows it, so even an `@count` that swallows nothing is still read as the span.
 *
 * **A slot digit between the two is deliberately not named**, and the reason is where these notes stop. The list's
 * bullets are `{search}{text}` and `@{search}`, both of them the phrase against the start of a token; `@3counter`
 * puts a `3` in between and is a case the reference does not record, so there is no span to claim it comes to. These
 * notes are the phrases the game is *known* to get wrong, which is the contract the negations above are held to as
 * well, so a reading nothing records is not one of them.
 *
 * The span is spelled by the writer that composes one, rather than carried in the table beside the floor: a note
 * quoting a string nothing produces is a note that can go stale on its own.
 */
function swallowed(clauses: readonly (readonly Leaf[])[]): Mishandled[] {
  const supplied = new Set(
    clauses
      .flat()
      .filter((leaf) => leaf.kind === 'name')
      .map(written),
  );

  const named: Mishandled[] = [];

  for (const text of supplied) {
    /*
     * The negation comes off to find the phrase and goes back on to name it. `term` is the text as the reader will see
     * it in the string, which `Mishandled` says and `mishandling` below honours by putting the `!` back — a caveat
     * reported against `counter` beside a query reading `!counter` points at a string that is not there, and a negated
     * nickname is exactly the case where a swallowed phrase is hardest to spot.
     */
    const negated = text.startsWith('!');
    const folded = text.toLowerCase().replace(/^!/, '');
    const marked = folded.startsWith('@');
    const eaten = swallowing(folded);
    const span = eaten && leafText({ kind: 'range', id: eaten.range, from: eaten.from, to: null, negated });

    if (eaten && span) {
      const note =
        `the game reads this as \`${span}\`, so it ${negated ? 'leaves out' : 'finds'} ${eaten.finds}, ` +
        `not the ones with that ${marked ? 'move' : 'name'}`;

      named.push({ term: text, note });
    }
  }

  return named;
}

/**
 * The spans that take in their whole range, each named once: a `cp0-` beside a `shiny` in an `all` filters nothing,
 * and beside one in an `any` leaves the clause it is in ruling nothing out.
 *
 * Computed off the span's bounds by `whole` rather than looked up as a pattern, so it reaches a span however the reader
 * arrived at it. The number boxes accept one on purpose — a box records what it is given, and a reader typing `0` in
 * the lowest on the way to `3` in the highest passes through exactly the span this names — so the page says so instead.
 *
 * Only the positive form, which is the opposite of the reason `mishandling` reads only the negated one. A `!cp0-`
 * standing alone matches nothing, and the empty list that comes back says so on its own; a `cp0-` contributes nothing
 * to a list that still looks like an answer, so the reader believes the clause did some work.
 */
function inert(clauses: readonly (readonly Leaf[])[]): Mishandled[] {
  const spans = new Set(
    clauses
      .flat()
      .filter((leaf) => !leaf.negated && whole(leaf))
      .map(written),
  );

  return [...spans].map((term) => ({
    term,
    note: 'this takes in every value the range has, so it matches every Pokémon',
  }));
}

/** The negated terms the game gets wrong, each named once however many of the clauses it reached. */
function mishandling(clauses: readonly (readonly Leaf[])[]): Mishandled[] {
  const negated = new Set(
    clauses
      .flat()
      .filter((leaf) => leaf.negated)
      .map((leaf) => written(leaf).slice(1)),
  );

  return [...negated].flatMap((term) => {
    const found = MISHANDLED.find((entry) => entry.pattern.test(term));

    return found ? [{ term: `!${term}`, note: found.note }] : [];
  });
}

/**
 * The region terms that leave out forms the rest of their clause may find, each named once. An early region finds no
 * regional form, so `kanto,johto` loses none.
 */
function excluding(clauses: readonly (readonly Leaf[])[]): Mishandled[] {
  const terms = clauses.flatMap((leaves) => {
    const texts = leaves.map(written);
    const finders = texts.filter((text) => !EARLY_REGIONS.includes(text));

    return texts.filter((text) => excludedBy(text).length > 0 && finders.some((finder) => finder !== text));
  });

  return [...new Set(terms)].map((term) => {
    const variant = EARLY_REGIONS.includes(term) ? 'regional' : VARIANT_REGIONS[term.slice(1)];

    return { term, note: `the game leaves out every ${variant} variant here, even one that another word finds` };
  });
}

/**
 * The tree rewritten to be measured against the caps, the point of both rewrites being to bring it under them. Names
 * are read as species only where the exact writing is past one, the alternative then being no string at all, and
 * `loose` says so.
 */
function fitted(node: Node) {
  const tree = factored(node);
  const exact = bySpecies(tree, false);

  return tooLong(exact) ? { tree: bySpecies(tree, true), loose: true } : { tree: exact, loose: false };
}

/**
 * Whether a query fits a search box only by reading its names as species, which can miss a Pokémon one name matched by
 * its nickname or tag (`bySpecies`). The page says so under the box, being the one rewrite here that is not exact. A
 * `filter(…)` is judged by the search it holds, which is what the game is sent.
 */
export function readsAsSpecies(node: Node, filters: Lookup): boolean {
  const { tree, loose } = fitted(expanded(node, filters));

  return loose && !tooLong(tree);
}

/**
 * Whether a query can be written at all, inside `CLAUSES` and `PILLS` once rewritten: what `layout.js` lets into the
 * box. Measured on both trees `clausesOf` refuses over, the one the reader arranged and the one the game is sent. A
 * `filter(…)` is one pill in the first and the search it holds in the second, so a wide one can take only the second
 * past them.
 */
export const fits = (node: Node, filters: Lookup): boolean =>
  [node, inGameTerms(node, filters)].every((tree) => !tooLong(fitted(tree).tree));

/** The pills of each clause a query comes to, or null where it spreads past `CLAUSES` or `PILLS`. */
function spreadOut(node: Node): readonly (readonly Leaf[])[] | null {
  const { tree } = fitted(node);

  if (tooLong(tree)) {
    return null;
  }

  return absorbed(
    spread(tree)
      .map(clause)
      .filter((one) => one !== null),
  );
}

/**
 * The regions whose forms a search keeps out, by every term in it (`excludedBy`): each clause has to hold, so a form
 * one clause leaves out is out of the search. Read off the clauses the game is sent, since a term that changes nothing
 * is not in them: `vulpix & (vulpix, !alola)` is sent as `vulpix`, which finds an Alolan Vulpix.
 */
export function excludedFrom(tree: Node): readonly string[] {
  const excluded = (leaves: readonly Leaf[]) => [...new Set(leaves.map(written).flatMap(excludedBy))];
  const arranged = excluded(leavesOf(tree));

  return arranged.length === 0 ? arranged : excluded(spreadOut(rewrite(tree))?.flat() ?? leavesOf(tree));
}

/**
 * The clauses a query comes to, and whatever is worth saying about it. An empty layout is a query for everything rather
 * than a broken one, that being the state the page spends most of its life in.
 *
 * The clauses follow the order the pills were arranged in, nothing here being sorted: the arrangement is the reader's
 * own, and a string they can still recognise is a string they can check. A pill lifted out of an `any` is written
 * where the reader had it rather than at the front, which is as far as that carries — factoring changes which
 * intermediate clauses the absorption above sees, so two of them surviving a nested `any` can come out the other way
 * round than they would unfactored.
 *
 * Every note is read off the clauses that survived rather than off everything the distribution produced. A clause
 * dropped for asking nothing takes its pills with it, so a query can spread a `!1hp` and then write no clause holding
 * one — naming it would have named a term the string does not contain, which is the one thing the page says these
 * notes are for.
 */
export function clausesOf(node: Node, filters: Lookup): Written {
  /*
   * An atom the game has a term for is written as that term. Any other atom (`costume(…)`, `attack(14)`) is written as
   * its own text — `costume(gofest 2026)` becomes one clause of itself. Such a string is not sendable to Pokémon GO:
   * `localOnly` names each of those atoms once, and the page disables the Copy affordance while leaving Save alone — a
   * local-only search is still worth keeping.
   *
   * A `filter(…)` is written as what the filter holds. So the atoms counted are the ones it holds as well, and a
   * reference to a filter this browser does not hold is named in `unknown`, which turns Copy off as `localOnly` does.
   *
   * A filter that searches for nothing is one of those atoms where it is ruled out, `NOTHING`, which the reader never
   * typed, so the `filter(…)` that brought it in is what `localOnly` names.
   */
  const resolved = expanded(node, filters);
  const atoms = atomsIn(resolved).filter((leaf) => leaf.name !== FILTER);
  const local = atoms.filter((leaf) => nativeOf(leaf) === null);
  const ruledOut = references(node).filter((pill) => atomsIn(expanded(pill, filters)).some(isNothing));
  const named = (leaf: AtomLeaf) => (isNothing(leaf) && ruledOut.length > 0 ? ruledOut : [{ ...leaf, negated: false }]);
  const localOnly = [...new Set(local.flatMap(named).map(written))];
  const missing = unknown(resolved);

  // The game's clauses come from the tree with its terms written in, so a term that now repeats one beside it is
  // tidied as any would be: `iv(45)` next to a `4*` the reader typed is one alternative. The box keeps a ruled-out IV
  // span as the reader placed it, and the game is sent the spans left over.
  const game = fits(node, filters) ? spreadOut(rewrite(resolved)) : null;

  if (game === null) {
    return {
      clauses: [],
      error: 'This search is too long for the game. Use fewer brackets',
      mishandled: [],
      localOnly,
      unknown: missing,
    };
  }

  return {
    clauses: game.map((leaves) => leaves.map(written).join(',')),
    error: null,
    mishandled: [...mishandling(game), ...excluding(game), ...swallowed(game), ...inert(game)],
    localOnly,
    unknown: missing,
  };
}
