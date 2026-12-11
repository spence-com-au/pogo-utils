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
 * every Pokémon wanted. A Pokémon no clause can rule out is one the export cannot tell from a wanted one, and then
 * there is no stand-in.
 *
 * Spans are written only as the game reads them plainly: never negated, as the game ignores a negation on an IV bar,
 * and never of a buddy or Mega level, which the export cannot settle. A span reaching past every Pokémon held is left
 * open at that end, which is shorter, except a dex number's, which reads better as the species it is.
 */

import { type Row } from '../tools/inventory/snapshot.mts';
import { CLAUSES } from './clauses.js';
import { type Verdict } from './judge.js';
import { writeable } from './species.js';
import { CATEGORIES, RANGES, type Range } from './terms.js';
import { group, leafText, whole, type Leaf, type Node } from './tree.js';

/** The judge, and the one number a range reads of a Pokémon where the export settles it, as `judging` returns them. */
export interface Judge {
  (node: Node, row: Row): Verdict;
  exactly: (id: string, row: Row) => number | null;
}

/** The ranges a span is built from: every one the export settles, but for the Mega level, which it only narrows. */
const SPANS = RANGES.filter((range) => range.leftToGame === undefined && range.id !== 'megalevel');

/** One alternative, with what it answers of each Pokémon, by its place in the rows. */
interface Literal {
  leaf: Leaf;
  text: string;
  truth: readonly boolean[];

  /** How plainly it says what a Pokémon is, from 0 for its species: `TIERS` gives the rest. */
  tier: number;
}

/** What one range reads of each Pokémon, by its place in the rows. */
interface Read {
  range: Range;
  values: readonly (number | null)[];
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
 */
const SPECIES_TIER = 0;
const DRAWN = new Set(['status', 'rarity', 'rocket', 'form', 'size', 'gender', 'background']);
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
      : leaf.kind === 'term' && DRAWN.has(CATEGORY_OF.get(leaf.id) ?? '')
        ? DRAWN_TIER
        : OTHER_TIER;

/** Each term's category, by the term's id, for the ones the export settles. */
const CATEGORY_OF = new Map(
  CATEGORIES.flatMap(({ id, terms }) =>
    terms.filter((term) => term.leftToGame === undefined).map((term) => [term.id, id] as const),
  ),
);

const isAge = (one: Literal) => one.leaf.kind === 'range' && one.leaf.id === 'age';

/**
 * The best of `candidates` by `scores`, each settling a tie in the one before, then the shorter, then one that is no
 * `age`, which a day gone by moves soonest. Null where none scores above nought on the first.
 */
function best(candidates: readonly Literal[], ...scores: ((one: Literal) => number)[]): Literal | null {
  const rank = (one: Literal) => [...scores.map((score) => score(one)), -one.text.length, isAge(one) ? 0 : 1];
  let top: Literal | null = null;
  let topRank: number[] = [];

  for (const one of candidates) {
    const ranked = rank(one);

    if ((ranked[0] ?? 0) <= 0) {
      continue;
    }

    const place = ranked.findIndex((score, at) => score !== topRank[at]);

    if (top === null || (place >= 0 && (ranked[place] ?? 0) > (topRank[place] ?? 0))) {
      top = one;
      topRank = ranked;
    }
  }

  return top;
}

/**
 * The search the game reads as finding exactly `wanted` among `rows`, or null where there is nothing to stand in for —
 * no Pokémon, or all of them — or where the export cannot tell one of the rest from one wanted.
 */
export function standIn(rows: readonly Row[], wanted: readonly Row[], judge: Judge): StandIn | null {
  const chosen = new Set(wanted);
  const inside = rows.map((row) => chosen.has(row));
  const want = rows.flatMap((_, at) => (inside[at] ? [at] : []));

  if (want.length === 0 || want.length === rows.length) {
    return null;
  }

  const cache = new Map<string, Literal | null>();

  /*
   * A pill as a literal, or null where the export leaves any Pokémon unsure of it or it answers every one the same. A
   * pill ruled out is judged as the pill turned round, the judge only ever swapping `yes` and `no` on one, which halves
   * the judging: the terms over every Pokémon are most of the time this takes.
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

      return plain && { leaf, text, truth: plain.truth.map((one) => !one), tier };
    }

    const verdicts = rows.map((row) => judge(leaf, row));
    const truth = verdicts.map((verdict) => verdict === 'yes');

    return !verdicts.includes('unsure') && truth.includes(true) && truth.includes(false)
      ? { leaf, text, truth, tier }
      : null;
  }

  const tags = new Set(rows.flatMap((row) => row.tags.map((tag) => tag.toLowerCase())).filter(writeable));

  const pills: Leaf[] = [
    ...[...CATEGORY_OF.keys()].flatMap((id) => [false, true].map((negated): Leaf => ({ kind: 'term', id, negated }))),
    ...[...tags].flatMap((tag) => [false, true].map((negated): Leaf => ({ kind: 'name', text: `#${tag}`, negated }))),
  ];

  // The terms and tags no further down than `tier`, judged only once a stand-in is looked for that far down, since
  // most are found among the species and what the game draws.
  const pool = (tier: number) =>
    pills
      .filter((leaf) => tierOf(leaf) <= tier)
      .map(literal)
      .filter((one) => one !== null);

  const reads: Read[] = SPANS.map((range) => ({ range, values: rows.map((row) => judge.exactly(range.id, row)) }));

  // The span of what a range reads of the Pokémon at `among`, open at an end no Pokémon lies past, or null where one of
  // them holds no value.
  const span = ({ range, values }: Read, among: readonly number[]): Literal | null => {
    const held = among.map((at) => values[at] ?? null);

    if (held.length === 0 || held.includes(null)) {
      return null;
    }

    const low = Math.min(...(held as number[]));
    const high = Math.max(...(held as number[]));

    // A value past what the range can be typed as, such as the dex number the export gives a species the game data
    // lacks, is one a span cannot reach: the game clamps the number typed.
    if (low < (range.min ?? 0) || high > range.max) {
      return null;
    }

    const open = range.id !== 'dex';
    const below = open && !values.some((value) => value !== null && value < low);
    const above = open && !values.some((value) => value !== null && value > high);

    // Open at both ends is every Pokémon holding a value, which `{N}-` from the lowest says.
    return literal({
      kind: 'range',
      id: range.id,
      from: below && !above ? null : low,
      to: above ? null : high,
      negated: false,
    });
  };

  const ruledOut = (clause: readonly Literal[], at: number) => clause.every(({ truth }) => !truth[at]);

  // Alternatives no further down than `tier` true of every Pokémon wanted, which can each be a clause of their own.
  const everywhere = (tier: number) =>
    [
      ...pool(tier).filter(({ truth }) => want.every((at) => truth[at])),
      ...reads.map((read) => span(read, want)).filter((one) => one !== null),
    ].filter((one) => one.tier <= tier);

  // The alternatives no further down than `tier` false of the Pokémon at `at`, among which a clause ruling it out is
  // found.
  const against = (at: number, tier: number) =>
    [
      ...pool(tier),
      ...reads.flatMap((read) => {
        const value = read.values[at] ?? null;

        if (value === null) {
          return [span(read, want)];
        }

        const lower = want.filter((one) => (read.values[one] ?? value) < value);
        const higher = want.filter((one) => (read.values[one] ?? value) > value);

        return [span(read, lower), span(read, higher)];
      }),
    ].filter((one): one is Literal => one !== null && one.tier <= tier && !one.truth[at]);

  /*
   * The clauses ruling out every Pokémon not wanted out of alternatives no further down than `tier`, or null where they
   * cannot. A clause of one alternative true of them all first, while one rules anything out, the one ruling out most
   * and the plainest of those first. Then, for each Pokémon left, the fewest alternatives each false of it that are
   * together true of every Pokémon wanted.
   */
  function build(tier: number): Literal[][] | null {
    const left = new Set(rows.flatMap((_, at) => (inside[at] ? [] : [at])));
    const clauses: Literal[][] = [];
    const kills = (one: Literal) => [...left].filter((at) => !one.truth[at]).length;

    const take = (clause: Literal[]) => {
      clauses.push(clause);

      for (const at of left) {
        if (ruledOut(clause, at)) {
          left.delete(at);
        }
      }
    };

    for (let upTo = SPECIES_TIER; upTo <= tier; upTo++) {
      const among = everywhere(upTo);

      for (let one = best(among, kills); one !== null; one = best(among, kills)) {
        take([one]);
      }
    }

    for (const first of left) {
      // Past as many clauses as the page lets any search spread to, this gives up rather than lock the tab up.
      if (clauses.length >= CLAUSES) {
        return null;
      }

      const candidates = against(first, tier);
      const uncovered = new Set(want);
      const clause: Literal[] = [];
      const covers = (one: Literal) => [...uncovered].filter((at) => one.truth[at]).length;
      const plain = (one: Literal) => (covers(one) > 0 ? 1 + MOVING_TIER - one.tier : 0);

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
    const species = (clause: readonly Literal[]) => clause.every((one) => one.tier === SPECIES_TIER);

    for (let place = clauses.length - 1; place >= 0; place--) {
      const others = clauses.filter((_, at) => at !== place);

      if (
        (!species(clauses[place] ?? []) || others.some(species)) &&
        rows.every((_, at) => inside[at] || others.some((clause) => ruledOut(clause, at)))
      ) {
        clauses.splice(place, 1);
      }
    }

    return clauses;
  }

  let built: Literal[][] | null = null;

  for (let tier = SPECIES_TIER; tier <= MOVING_TIER && built === null; tier++) {
    built = build(tier);
  }

  if (built === null) {
    return null;
  }

  const tree = group(
    'all',
    built.map((clause) => {
      const [only] = clause;

      return clause.length === 1 && only !== undefined
        ? only.leaf
        : group(
            'any',
            clause.map(({ leaf }) => leaf),
          );
    }),
  );

  // The judge has the last word, so what is copied finds what the cards show.
  if (rows.some((row, at) => (judge(tree, row) === 'yes') !== inside[at])) {
    return null;
  }

  return { tree, query: built.map((clause) => clause.map(({ text }) => text).join(',')).join('&') };
}
