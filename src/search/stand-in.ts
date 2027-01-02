/**
 * A search the game can read that finds the same Pokémon as one it cannot, worked out from the export.
 *
 * `species(pikachu) & costume(k 2026 a 01)` has no spelling in the game, but over one reader's storage it is a set of
 * Pokémon, and that set nearly always has one: `25&costume&age3-9`, say, where no other costumed Pikachu was caught in
 * that week. So this looks for such a search among the game's own terms, tags and spans, keeping only those the export
 * settles for every Pokémon, and checks what it found against the judge before handing it back. It holds for the
 * export it was worked out from: a Pokémon caught, traded or tagged since, or a day gone by for an `age` span, can
 * change what it finds.
 *
 * **It is built in the game's own shape**, clauses joined with `&`, each a list of alternatives joined with `,`. A
 * clause has to be true of every Pokémon wanted, and it rules out each Pokémon it is false of. So the search is built a
 * clause at a time: one alternative true of all of them, while one rules anything out, the one ruling out most first;
 * then, for a Pokémon still not ruled out, the fewest alternatives that are each false of it and between them true of
 * every Pokémon wanted. Where no clause rules a Pokémon out, or it would take more than `CLAUSES` of them, there is no
 * stand-in, though a nickname or a move, which are not tried, might still tell it from a wanted one.
 *
 * Spans are written only as the game reads them plainly: never negated, as the game ignores a negation on an IV bar,
 * and never of a buddy or Mega level, which the export cannot settle. A span reaching past every Pokémon held is left
 * open at that end, which is shorter, except a dex number's, which reads better as the species it is.
 *
 * **A results group's keeps the reader's own search** where the game can read that, as `4&!shiny&!favorite` does for
 * the Charmander among what `!shiny & !favorite` finds, so that one caught, tagged or made a favourite since is held to
 * what the reader asked. Its own clauses are the one naming the species and those that tell the group from what else
 * the search finds.
 *
 * **It is worked out a step at a time.** Judging terms over thousands of Pokémon takes a while on a phone, so
 * `standInSteps` hands back how far it has got after each step, and the page draws a bar between them. A
 * term is judged over the Pokémon wanted first, and over the rest only where it could be part of the search: most
 * terms are true of some wanted Pokémon and false of others, which rules them out of a clause of their own.
 */

import { type Row } from '../inventory/snapshot.mts';
import { CLAUSES, excludedBy } from './clauses.js';
import { formedIn, type Verdict } from './judge.js';
import { read as parse } from './parse.js';
import { compose, copyable } from './query.js';
import { writeable } from './species.js';
import { CATEGORIES, RANGES, type Range } from './terms.js';
import { group, isGroup, leafText, whole, type Leaf, type Node } from './tree.js';

/**
 * The judge, and the lowest and highest a range could read of a Pokémon, null where it holds none, as `judging`
 * returns them.
 */
export interface Judge {
  (node: Node, row: Row): Verdict;
  reading: (id: string, row: Row) => readonly [number, number] | null;
}

/** The ranges a span is built from: every one the export settles, which is each range with no `leftToGame`. */
const SPANS = RANGES.filter((range) => range.leftToGame === undefined);

/** One alternative, with what it answers of each Pokémon, by its place in the rows: 1 for true and 0 for false. */
interface Literal {
  leaf: Leaf;
  text: string;
  truth: Uint8Array;

  /** How plainly it says what a Pokémon is, from 0 for its species: `TIERS` gives the rest. */
  tier: number;
}

/**
 * What one range reads of each Pokémon, by its place in the rows: the one number where the export settles it, the
 * lowest and highest it could be, as the judge judges a span by, and whether it holds none at all. Then the lowest and
 * highest of the settled numbers.
 */
interface Read {
  range: Range;
  values: readonly (number | null)[];
  lows: Float64Array;
  highs: Float64Array;
  none: Uint8Array;
  least: number;
  most: number;
}

/** A search the game reads, as a tree and as the string Copy writes. */
export interface StandIn {
  tree: Node;
  query: string;
}

/**
 * The order alternatives are reached for in, so a stand-in reads as what the reader asked: `25&costume` rather than
 * `1*`, which may well find the same Pokémon. The species comes first, then what the game draws on a Pokémon — a
 * costume, a shine, a shadow, its size or region — then every other term, tag and span, and last the spans that move
 * while a Pokémon sits in storage: CP and HP with a power-up, age with every day and the count with every catch. A
 * term ruled out sits a tier below the term, `!xxs` saying less of a Pokémon than `xxs` does.
 *
 * `defender` is filed under Status and still sits with every other term, since a Pokémon leaves its Gym the moment it
 * is knocked out or recalled.
 */
const SPECIES_TIER = 0;
const DRAWN = new Set(['status', 'rarity', 'rocket', 'form', 'size', 'gender', 'background']);
const UNDRAWN = new Set(['defender']);
const DRAWN_TIER = 1;
const OTHER_TIER = 2;
const MOVING = new Set(['cp', 'hp', 'age', 'count']);
const MOVING_TIER = 3;

const tierOf = (leaf: Leaf): number =>
  leaf.negated
    ? Math.min(tierOf({ ...leaf, negated: false }) + 1, MOVING_TIER)
    : leaf.kind === 'range'
      ? leaf.id === 'dex'
        ? SPECIES_TIER
        : MOVING.has(leaf.id)
          ? MOVING_TIER
          : OTHER_TIER
      : leaf.kind === 'term' && DRAWN.has(CATEGORY_OF.get(leaf.id) ?? '') && !UNDRAWN.has(leaf.id)
        ? DRAWN_TIER
        : OTHER_TIER;

/** Each term's category, by the term's id, for the ones the export settles. */
const CATEGORY_OF = new Map(
  CATEGORIES.flatMap(({ id, terms }) =>
    terms.filter((term) => term.leftToGame === undefined).map((term) => [term.id, id] as const),
  ),
);

/** Whether a search holds an `age` span, and so can find other Pokémon within the hour with no change in storage. */
export const goesByAge = (node: Node): boolean =>
  isGroup(node) ? node.parts.some(goesByAge) : node.kind === 'range' && node.id === 'age';

/** What a page says of a search that `goesByAge`. */
export const AGING_NOTE = 'It goes by how long ago each was caught, so use it now and copy it again later.';

/** Whether `holds` is true of any of the Pokémon at `places`. */
function some(places: Iterable<number>, holds: (at: number) => boolean): boolean {
  for (const at of places) {
    if (holds(at)) {
      return true;
    }
  }

  return false;
}

/** How many of the Pokémon at `places` `holds` is true of. */
function count(places: Iterable<number>, holds: (at: number) => boolean): number {
  let counted = 0;

  for (const at of places) {
    if (holds(at)) {
      counted++;
    }
  }

  return counted;
}

/**
 * The best of `candidates` by `scores`, each settling a tie in the one before, then the shorter, then one that is no
 * `age`, which a day gone by moves soonest. Null where none scores above nought on the first. A score is worked out
 * only where the ones before it tie, since each counts over many Pokémon.
 */
function best(candidates: readonly Literal[], ...scores: ((one: Literal) => number)[]): Literal | null {
  const ranks = [...scores, (one: Literal) => -one.text.length, (one: Literal) => (goesByAge(one.leaf) ? 0 : 1)];
  const score = (one: Literal, place: number) => ranks[place]?.(one) ?? 0;
  let top: Literal | null = null;
  let topRank: number[] = [];

  for (const one of candidates) {
    const ranked = [score(one, 0)];

    if ((ranked[0] ?? 0) <= 0) {
      continue;
    }

    if (top !== null) {
      let place = 0;

      for (; place < ranks.length; place++) {
        ranked[place] ??= score(one, place);
        topRank[place] ??= score(top, place);

        if (ranked[place] !== topRank[place]) {
          break;
        }
      }

      if (place === ranks.length || (ranked[place] ?? 0) < (topRank[place] ?? 0)) {
        continue;
      }
    }

    top = one;
    topRank = ranked;
  }

  return top;
}

/**
 * What a results group's stand-in keeps of the reader's own search: the clauses Copy sends the game for it and the tree
 * the game reads them as, or null where Copy is off for it. A clause with a term the game gets wrong is left out, but
 * for a buddy level, which it gets right once it has loaded, and without which a Best Buddy could be found, and a
 * region, which the judge reads as the game does.
 *
 * The page has put each filter's search in where `search` named it. Any name still there is one it has no filter under,
 * which Copy is off for, so there are no filters to hand over.
 */
function kept(search: Node): { clauses: string[]; tree: Node } | null {
  const written = compose({ tree: search, optimise: false }, new Map());

  if (!copyable(written)) {
    return null;
  }

  const wrong = new Set(
    written.mishandled
      .map(({ term }) => term)
      .filter((term) => !term.startsWith('!buddy') && excludedBy(term).length === 0),
  );

  const clauses = written.tight.split('&').filter((clause) => !clause.split(',').some((term) => wrong.has(term)));
  const { tree } = parse(clauses.join('&'));

  return tree && { clauses, tree };
}

/** How many Pokémon the search found is checked against between steps. */
const CHECKED = 256;

/** What a pill answered of one Pokémon, as `Verdicts` keeps it: not judged yet, `yes`, `no` or `unsure`. */
const UNJUDGED = 0;
const YES = 1;
const NO = 2;
const UNSURE = 3;

/** What one pill, never ruled out, has answered of each Pokémon so far, by its place in the rows. */
interface Verdicts {
  leaf: Leaf;
  answers: Uint8Array;
}

/**
 * What each pill, never ruled out, has answered so far of the Pokémon among some rows, by its text, and how many
 * answers that is in all. Kept between searches by the same judge among the same rows, each of which would ask most of
 * it again.
 */
export interface Asked {
  pills: Map<string, Verdicts>;
  answered: number;
}

/** `Asked` before anything is. */
export const nothingAsked = (): Asked => ({ pills: new Map(), answered: 0 });

/**
 * The search the game reads as finding exactly `wanted` among `rows`, or null where there is nothing to stand in for —
 * no Pokémon, or all of them — or where none is found among the terms, tags and spans tried.
 */
export function standIn(rows: readonly Row[], wanted: readonly Row[], judge: Judge, search?: Node): StandIn | null {
  const steps = standInSteps(rows, wanted, judge, search);

  for (;;) {
    const step = steps.next();

    if (step.done === true) {
      return step.value;
    }
  }
}

/** How long `bySlices` works before it hands the page its thread back: short of a frame. */
const SLICE = 12;

interface Slicing {
  onShare?: (share: number) => void;
  signal?: AbortSignal;
  slice?: number;
}

/**
 * What `steps` come to, worked out a slice of `slice` milliseconds at a time, the page free to draw and to answer a
 * press between slices: after each slice but the last, `onShare` is told how far it has got. Aborting `signal` stops it
 * between slices, and it rejects with the signal's reason.
 */
export async function bySlices<T>(
  steps: Generator<number, T, undefined>,
  { onShare, signal, slice = SLICE }: Slicing = {},
): Promise<T> {
  for (;;) {
    signal?.throwIfAborted();

    const until = performance.now() + slice;
    let step = steps.next();

    while (step.done !== true && performance.now() < until) {
      step = steps.next();
    }

    if (step.done === true) {
      return step.value;
    }

    onShare?.(step.value);
    await new Promise((resolve) => setTimeout(resolve));
  }
}

/** `standIn` worked out by slices. */
export const standInBySlices = (
  rows: readonly Row[],
  wanted: readonly Row[],
  judge: Judge,
  { search, ...slicing }: Slicing & { search?: Node } = {},
) => bySlices(standInSteps(rows, wanted, judge, search), slicing);

/**
 * `standIn`, a step at a time: each step hands back how far it has got, from 0 to 1, and the last the search. Most of
 * the time goes on judging terms, which the share counts against judging every term of every Pokémon; most searches
 * are found well short of that, and the share jumps on to the end. What an earlier search has `asked` is not judged
 * again, and the share starts from there.
 */
export function* standInSteps(
  rows: readonly Row[],
  wanted: readonly Row[],
  judge: Judge,
  search?: Node,
  asked = nothingAsked(),
): Generator<number, StandIn | null, undefined> {
  const chosen = new Set(wanted);
  const inside = rows.map((row) => chosen.has(row));
  const want = rows.flatMap((_, at) => (inside[at] ? [at] : []));

  if (want.length === 0 || want.length === rows.length) {
    return null;
  }

  const cache = new Map<string, Literal | null>();

  const verdictsOf = (leaf: Leaf, text: string): Verdicts => {
    let verdicts = asked.pills.get(text);

    if (verdicts === undefined) {
      verdicts = { leaf, answers: new Uint8Array(rows.length) };
      asked.pills.set(text, verdicts);
    }

    return verdicts;
  };

  const answerOf = ({ leaf, answers }: Verdicts, at: number): number => {
    if (answers[at] === UNJUDGED) {
      const verdict = judge(leaf, rows[at] as Row);

      answers[at] = verdict === 'yes' ? YES : verdict === 'no' ? NO : UNSURE;
      asked.answered++;
    }

    return answers[at] as number;
  };

  /*
   * A pill as a literal, or null where the export leaves any Pokémon unsure of it or it answers every one the same. A
   * pill ruled out is judged as the pill turned round, the judge swapping `yes` and `no` on each that gets here, which
   * halves the judging: the terms over every Pokémon are most of the time this takes.
   */
  const literal = (leaf: Leaf): Literal | null => {
    const text = leafText(leaf);

    if (text === null || whole(leaf)) {
      return null;
    }

    if (!cache.has(text)) {
      cache.set(text, judged(leaf, text));
    }

    return cache.get(text) ?? null;
  };

  function judged(leaf: Leaf, text: string): Literal | null {
    const tier = tierOf(leaf);

    if (leaf.negated) {
      const plain = literal({ ...leaf, negated: false });

      return plain && { leaf, text, truth: plain.truth.map((one) => (one === 1 ? 0 : 1)), tier };
    }

    const truth = new Uint8Array(rows.length);
    const read = leaf.kind === 'range' ? readOf.get(leaf.id) : undefined;

    // A span is judged as the judge judges one, against the lowest and highest the range could read of each Pokémon,
    // without asking it of every Pokémon: true where all of that lies inside, false where none of it does or there is
    // none, and unsure between.
    if (read !== undefined && leaf.kind === 'range') {
      const low = leaf.from ?? -Infinity;
      const high = leaf.to ?? Infinity;
      const { lows, highs, none } = read;

      for (let at = 0; at < rows.length; at++) {
        const least = lows[at] ?? -Infinity;
        const most = highs[at] ?? Infinity;

        if (none[at] === 1 || most < low || least > high) {
          continue;
        }

        if (least < low || most > high) {
          return null;
        }

        truth[at] = 1;
      }
    } else {
      const verdicts = verdictsOf(leaf, text);

      for (let at = 0; at < rows.length; at++) {
        const answer = answerOf(verdicts, at);

        if (answer === UNSURE) {
          return null;
        }

        truth[at] = answer === YES ? 1 : 0;
      }
    }

    return truth.includes(1) && truth.includes(0) ? { leaf, text, truth, tier } : null;
  }

  /*
   * Whether a pill could be a clause of its own, true of every Pokémon wanted, judged over them only as far as the
   * first it is not. Most pills are true of some and false of others, and are never judged over the rest.
   */
  const wantedAll = (leaf: Leaf): boolean => {
    const plain = leaf.negated ? { ...leaf, negated: false } : leaf;
    const text = leafText(plain);

    if (text === null || whole(plain)) {
      return false;
    }

    const verdicts = verdictsOf(plain, text);
    const needed = leaf.negated ? NO : YES;

    return want.every((at) => answerOf(verdicts, at) === needed);
  };

  const tags = new Set(rows.flatMap((row) => row.tags.map((tag) => tag.toLowerCase())).filter(writeable));

  const pills: Leaf[] = [
    ...[...CATEGORY_OF.keys()].flatMap((id) => [false, true].map((negated): Leaf => ({ kind: 'term', id, negated }))),
    ...[...tags].flatMap((tag) => [false, true].map((negated): Leaf => ({ kind: 'name', text: `#${tag}`, negated }))),
  ].filter((leaf) => {
    // A region that keeps the form of a Pokémon wanted out of the whole search is in none that finds it.
    const regions = excludedBy(leafText(leaf) ?? '');

    return regions.length === 0 || want.every((at) => formedIn(regions, rows[at] as Row) === false);
  });

  /*
   * How far the search has got, which only ever grows. Judging pills counts against every pill judged of every
   * Pokémon, the pills turned round costing nothing. Building clauses for the Pokémon left over takes it half the rest
   * of the way as they are ruled out, and checking the search the last of it.
   */
  const everything = (CATEGORY_OF.size + tags.size) * rows.length;
  let shown = 0;

  const share = (done = asked.answered / everything) => {
    shown = Math.max(shown, Math.min(done, 1));

    return shown;
  };

  const toward = (from: number, part: number, done: number) => share(from + (1 - from) * part * done);

  /*
   * Judges the pills no further down than `tier` that `need` holds of, a pill a step, so that what is built from them
   * after asks the judge nothing more of them.
   */
  function* judging(tier: number, need: (leaf: Leaf) => boolean): Generator<number, void, undefined> {
    for (const leaf of pills) {
      if (tierOf(leaf) <= tier && need(leaf)) {
        literal(leaf);
      }

      yield share();
    }
  }

  // The terms and tags no further down than `tier`, judged only once a stand-in is looked for that far down, since
  // most are found among the species and what the game draws.
  const pool = (tier: number) =>
    pills
      .filter((leaf) => tierOf(leaf) <= tier)
      .map(literal)
      .filter((one) => one !== null);

  const reads: Read[] = SPANS.map((range) => {
    const lows = new Float64Array(rows.length);
    const highs = new Float64Array(rows.length);
    const none = new Uint8Array(rows.length);
    const values: (number | null)[] = [];

    for (const [at, row] of rows.entries()) {
      const read = judge.reading(range.id, row);
      const [low, high] = read ?? [0, 0];

      lows[at] = low;
      highs[at] = high;
      none[at] = read === null ? 1 : 0;
      values.push(read !== null && low === high ? low : null);
    }

    const held = values.filter((value) => value !== null);

    return {
      range,
      values,
      lows,
      highs,
      none,
      least: held.reduce((low, value) => Math.min(low, value), Infinity),
      most: held.reduce((high, value) => Math.max(high, value), -Infinity),
    };
  });
  const readOf = new Map(reads.map((read) => [read.range.id, read]));

  // The span of what a range reads of the Pokémon at `among`, or null where one of them holds no value.
  const span = (read: Read, among: readonly number[]): Literal | null => {
    let low = Infinity;
    let high = -Infinity;

    for (const at of among) {
      const value = read.values[at] ?? null;

      if (value === null) {
        return null;
      }

      low = Math.min(low, value);
      high = Math.max(high, value);
    }

    return among.length === 0 ? null : between(read, low, high);
  };

  // The span from `low` to `high` of what a range reads, open at an end no Pokémon lies past.
  const between = ({ range, least, most }: Read, low: number, high: number): Literal | null => {
    // A value past what the range can be typed as, such as the dex number the export gives a species the game data
    // lacks, is one a span cannot reach: the game clamps the number typed.
    if (low < (range.min ?? 0) || high > range.max) {
      return null;
    }

    const open = range.id !== 'dex';
    const below = open && least >= low;
    const above = open && most <= high;

    // Open at both ends is every Pokémon holding a value, which `{N}-` from the lowest says.
    return literal({
      kind: 'range',
      id: range.id,
      from: below && !above ? null : low,
      to: above ? null : high,
      negated: false,
    });
  };

  // The span of every Pokémon wanted, for each range, which is asked again for every Pokémon a clause rules out.
  const wantedSpans = new Map(reads.map((read) => [read, span(read, want)]));
  const spanWanted = (read: Read) => wantedSpans.get(read) ?? null;

  const ruledOut = (clause: readonly Literal[], at: number) => clause.every(({ truth }) => !truth[at]);

  // Alternatives no further down than `tier` true of every Pokémon wanted, which can each be a clause of their own.
  const everywhere = (tier: number) =>
    [
      ...pills
        .filter((leaf) => tierOf(leaf) <= tier && wantedAll(leaf))
        .map(literal)
        .filter((one) => one !== null)
        .filter(({ truth }) => want.every((at) => truth[at])),
      ...reads.map(spanWanted).filter((one) => one !== null),
    ].filter((one) => one.tier <= tier);

  // The alternatives no further down than `tier` false of the Pokémon at `at`, among which a clause ruling it out is
  // found.
  const against = (at: number, tier: number) =>
    [
      ...pool(tier),
      ...reads.flatMap((read) => {
        const value = read.values[at] ?? null;

        if (value === null) {
          return [spanWanted(read)];
        }

        // The spans of the Pokémon wanted that read less than it and of those that read more, a Pokémon holding no
        // value in neither.
        const [lower, higher] = [
          { low: Infinity, high: -Infinity },
          { low: Infinity, high: -Infinity },
        ];

        for (const one of want) {
          const other = read.values[one] ?? value;
          const side = other < value ? lower : other > value ? higher : null;

          if (side !== null) {
            side.low = Math.min(side.low, other);
            side.high = Math.max(side.high, other);
          }
        }

        return [lower, higher].map(({ low, high }) => (low <= high ? between(read, low, high) : null));
      }),
    ].filter((one): one is Literal => one !== null && one.tier <= tier && !one.truth[at]);

  let own = search === undefined ? null : kept(search);

  // The Pokémon the reader's own search leaves out.
  const spared = new Set<number>();

  if (own !== null) {
    for (const [at, row] of rows.entries()) {
      const verdict = judge(own.tree, row);

      if (inside[at] && verdict !== 'yes') {
        // Too long to send as it is, a search can have its names read as species, which misses a nickname it found.
        own = null;
        spared.clear();
        break;
      }

      if (verdict === 'no') {
        spared.add(at);
      }

      if (at % CHECKED === CHECKED - 1) {
        yield share();
      }
    }
  }

  /*
   * The clauses ruling out every Pokémon not wanted out of alternatives no further down than `tier`, or null where they
   * cannot. A clause of one alternative true of them all first, while one rules anything out, the one ruling out most
   * and the plainest of those first. Then, for each Pokémon left, the fewest alternatives each false of it that are
   * together true of every Pokémon wanted. One the reader's own search leaves out is ruled out by that, once the
   * species has been named whatever it says.
   */
  function* build(tier: number): Generator<number, Literal[][] | null, undefined> {
    const left = new Set(rows.flatMap((_, at) => (inside[at] ? [] : [at])));
    const clauses: Literal[][] = [];
    const kills = (one: Literal) => count(left, (at) => !one.truth[at]);

    const take = (clause: Literal[]) => {
      clauses.push(clause);

      for (const at of left) {
        if (ruledOut(clause, at)) {
          left.delete(at);
        }
      }
    };

    for (let upTo = SPECIES_TIER; upTo <= tier; upTo++) {
      yield* judging(upTo, wantedAll);

      const among = everywhere(upTo);

      for (let one = best(among, kills); one !== null; one = best(among, kills)) {
        take([one]);
      }

      for (const at of spared) {
        left.delete(at);
      }
    }

    if (left.size > 0) {
      yield* judging(tier, () => true);
    }

    const [from, leftOver] = [share(), left.size];

    for (const first of left) {
      // Past as many clauses as the page lets any search spread to, this gives up rather than lock the tab up.
      if (clauses.length >= CLAUSES) {
        return null;
      }

      yield toward(from, 1 / 2, 1 - left.size / leftOver);

      const candidates = against(first, tier);
      const uncovered = new Set(want);
      const clause: Literal[] = [];
      const covers = (one: Literal) => count(uncovered, (at) => one.truth[at] === 1);
      const plain = (one: Literal) => (some(uncovered, (at) => one.truth[at] === 1) ? 1 + MOVING_TIER - one.tier : 0);

      while (uncovered.size > 0) {
        const one = best(candidates, plain, covers, kills);

        if (one === null) {
          return null;
        }

        clause.push(one);

        for (const at of uncovered) {
          if (one.truth[at]) {
            uncovered.delete(at);
          }
        }
      }

      take(clause);
    }

    // A clause whose every Pokémon is ruled out by the others as well asks nothing, so it goes, the latest first. The
    // last naming only species stays all the same, so `25&cp764` is not cut to a `cp764` a Pokémon caught next could
    // meet.
    //
    // Every Pokémon left to rule out is ruled out by one clause or more, so a clause asks nothing where each Pokémon it
    // rules out is ruled out by two: kept as a count for each Pokémon, which is quicker than asking the others of every
    // one.
    const species = (clause: readonly Literal[]) => clause.every((one) => one.tier === SPECIES_TIER);
    const ruling = new Uint32Array(rows.length);
    const rest = rows.flatMap((_, at) => (inside[at] || spared.has(at) ? [] : [at]));
    const outs = clauses.map((clause) => rest.filter((at) => ruledOut(clause, at)));

    for (const at of outs.flat()) {
      ruling[at] = (ruling[at] ?? 0) + 1;
    }

    for (let place = clauses.length - 1; place >= 0; place--) {
      const others = clauses.filter((_, at) => at !== place);
      const out = outs[place] ?? [];

      if ((!species(clauses[place] ?? []) || others.some(species)) && out.every((at) => (ruling[at] ?? 0) > 1)) {
        for (const at of out) {
          ruling[at] = (ruling[at] ?? 0) - 1;
        }

        clauses.splice(place, 1);
        outs.splice(place, 1);
      }
    }

    return clauses;
  }

  let built: Literal[][] | null = null;

  for (let tier = SPECIES_TIER; tier <= MOVING_TIER && built === null; tier++) {
    built = yield* build(tier);
  }

  if (built === null) {
    return null;
  }

  const tree = group('all', [
    ...built.map((clause) => {
      const [only] = clause;

      return clause.length === 1 && only !== undefined
        ? only.leaf
        : group(
            'any',
            clause.map(({ leaf }) => leaf),
          );
    }),
    ...(own === null ? [] : [own.tree]),
  ]);

  // The judge has the last word, so what is copied finds what the cards show. A long search takes a while to check,
  // so it is checked a few hundred Pokémon a step.
  const before = share();

  for (const [at, row] of rows.entries()) {
    if ((judge(tree, row) === 'yes') !== inside[at]) {
      return null;
    }

    if (at % CHECKED === CHECKED - 1) {
      yield toward(before, 1, at / rows.length);
    }
  }

  const copied = [...built.map((clause) => clause.map(({ text }) => text).join(',')), ...(own?.clauses ?? [])];

  return { tree, query: [...new Set(copied)].join('&') };
}
