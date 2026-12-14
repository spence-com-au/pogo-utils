/**
 * Function atoms: pills written `name(value)` that ask something in-game search mostly cannot. Each entry is a
 * function the parser recognises by name and local search answers against the export. Where the game has a
 * term meaning exactly the same as an atom's value, `NATIVE` below says so and `clauses.ts` writes that term, so
 * `attack(15)` is copied as `4attack`, and an atom the game can always spell says how with `native`, so `tag(keep)` is
 * copied as `#keep`. Any other atom is local-only: `clauses.ts` names it and the page disables Copy,
 * though its text still sits in the top input so the reader can see what their arrangement means.
 *
 * Parsing a typed `costume(gofest 2026)` is a context-sensitive rule: `(` keeps its grouping meaning everywhere else,
 * and `name(` is an atom only where the name is one of these entries. That is the whole of what lets `(pikachu&shiny)`
 * go on grouping while `costume(gofest)` becomes an atom.
 *
 * **An atom holds one value.** `,`, `&`, `|`, `!`, `;` and `:` mean the same inside brackets as outside them or nothing
 * at all, so they are refused inside an atom and the outside form suggested: `costume(a),costume(b)` says what
 * `costume(a,b)` might have meant without a second meaning for a comma. Of the game master's form, costume and species
 * names only Type: Null holds one, and a text value folds punctuation away, so `species(type null)` finds it. A
 * nickname holding one can only be found by the words either side of it, as in the game.
 *
 * **Quotes ask for the whole name.** An atom that looks a name up takes its value in quotes as an exact match:
 * `form(a)` is every form with an `a` in it and `form("A")` Unown's A alone. Folding still applies, so case, accents
 * and punctuation are no part of it. The quotes stay on the pill's value, which is what the pill writes back, and
 * only count where they wrap the whole of it, so a nickname with a `"` inside it is still found by `nickname(…)`, and
 * one opened and never closed is refused as a value still being typed. No
 * game term asks for a whole name, so an exact atom is always local-only, `tag("keep")` included.
 */

import { ENTRIES } from '../pokedex/entries.js';
import { claimants } from '../pokedex/owned.js';
import { fold } from '../pokemon/names.js';
import { eventTitle } from './events.js';
import { type Row } from '../tools/inventory/snapshot.mts';
import {
  among,
  dateRange,
  holds,
  LEVEL_SPAN,
  levelRange,
  numberRangeUpTo,
  prefix,
  same,
  starts,
  text,
  type Kind,
  type Stretch,
} from './kinds.js';
import { type RangeId } from './terms.js';
import { type AtomLeaf, isGroup, type Leaf, type Node } from './tree.js';

/** True or false where the export settles the atom, null where the row cannot answer. */
export type Answer = boolean | null;

/** One registered function atom. */
export interface Atom {
  /** The function name as it is typed, lowercased. */
  name: string;

  /** What the atom's row in the Search box's list is called. */
  label: string;

  /** What goes between the brackets, which the Search box says under the atom's row. */
  help: string;

  /** What the atom finds, in a sentence, which the Search page's help dialog says beside its name. */
  description: string;

  /**
   * An atom as a reader would type it, shown under the description. Where the game can take any of the atom's values,
   * through `native` or `NATIVE`, it is one of those, so the dialog can show what Copy writes for it as well:
   * `atoms.test.ts` holds both.
   */
  example: string;

  /** The value between the brackets as the pill keeps it, trimmed, or a throw saying why it cannot be read. */
  value: (typed: string) => string;

  /** What the atom answers of one row, given a value `value` accepted. */
  judge: (value: string, row: Row) => Answer;

  /** Whether the atom takes its value in quotes, as an exact match of a whole name. */
  exact: boolean;

  /** True for an atom that takes nothing between its brackets, which the help dialog writes as `name()`. */
  bare?: boolean;

  /**
   * The stretch of numbers a value takes in, for an atom whose value is a span the game has terms for: `attack(11-14)`
   * is the IVs 11 up to 15, and `attack(11-)` the IVs from 11 with no end. `clauses.ts` matches it against the
   * stretches of `NATIVE`'s values.
   */
  stretch?: (value: string) => Stretch;

  /**
   * The name the game reads as this atom, for one whose every value but an exact one has one: `tag(keep)` is `#keep`,
   * and `tag("keep")` is null. `clauses.ts` writes that in its place, as it writes `NATIVE`'s terms for the atoms with
   * only some values the game can take, and `judge.ts` judges the atom as that name rather than by `judge`, so Copy and
   * the cards always agree.
   */
  native?: (value: string) => string | null;
}

/**
 * Whether a Pokémon carries a tag starting with `typed`. The game completes a tag's name, as the community phrase
 * list's `#{tag}` row notes, so `#keep` finds a tag called `Keepers`. `judge.ts` reads `#keep` by this too, which keeps
 * `tag(keep)` and the `#keep` Copy writes for it finding the same Pokémon.
 */
export const tagged = (typed: string, row: Row): boolean => row.tags.some((tag) => starts(tag, typed));

/**
 * What an atom's value holds between its quotes, for one written as an exact match, or null for one that is not. The
 * quotes have to wrap the whole value, so `"` alone or one with no closing quote is not one; `atom` refuses those.
 */
export function quoted(value: string): string | null {
  const trimmed = value.trim();

  return trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed.slice(1, -1) : null;
}

/** An atom's value without the quotes an exact match wraps it in, which is the name it asks for either way. */
export const unquoted = (value: string): string => quoted(value) ?? value;

/** The punctuation that would mean something outside an atom, and so is refused inside one. */
const OUTSIDE = /([,&|!;:])/u;

/** What an atom says of itself, as against what its kind and judge do. */
type About = Pick<Atom, 'name' | 'label' | 'description' | 'example'>;

/**
 * What an atom that can be left empty asks with no value, and the help that says so in place of its kind's. Empty
 * quotes ask the opposite: `nickname("")` is the Pokémon with no nickname, as `!nickname()` is.
 */
interface Empty {
  help: string;
  judge: (row: Row) => Answer;
}

/** What else an atom takes: no value, and a quoted value, which `exact` judges given what the kind reads of it. */
interface Extra<T> {
  empty?: Empty;
  exact?: (value: T, row: Row) => Answer;
}

/**
 * An atom whose value is read as `kind` reads it. The kind runs on every row judged as well as on the way in, which
 * keeps the tree holding nothing but the text the reader typed; a fold or a date is cheap beside the walk it sits in.
 *
 * An empty atom is refused unless `empty` says what it asks, and then it is kept as the empty value, which no kind
 * reads: a text value has to hold a letter or a digit, so an empty one cannot be mistaken for a needle.
 *
 * A quoted value is refused unless `exact` says what it asks, and is read by the kind without its quotes. It is kept
 * with them, so the pill still writes `"A"` and `judge` can tell it from `A`.
 */
function atom<T>(
  about: About,
  kind: Kind<T>,
  judge: (value: T, row: Row) => Answer,
  { empty, exact }: Extra<T> = {},
): Atom {
  const { name } = about;
  const { stretch } = kind;

  return {
    ...about,
    help: empty?.help ?? kind.help,
    exact: exact !== undefined,
    value: (typed) => {
      const value = typed.trim();
      const inner = quoted(value);

      // Only a quote opened and never closed again is refused, as a value still being typed: `"Ace" Pika` is a
      // nickname, quotes and all.
      if (value.startsWith('"') && !value.slice(1).includes('"')) {
        throw new Error(`Close the quotes in \`${name}(…)\``);
      }

      if (inner !== null && exact === undefined) {
        throw new Error(`\`${name}(…)\` takes no quotes`);
      }

      const body = (inner ?? value).trim();

      if (body === '' && empty) {
        return value;
      }

      if (body === '') {
        throw new Error(`\`${name}(…)\` needs a value between its brackets`);
      }

      if (OUTSIDE.test(body)) {
        // The reader's own pieces, each in an atom of its own, with the punctuation between them where it means that.
        const wrap = (piece: string) => (inner === null ? piece : `"${piece}"`);
        const outside = body
          .split(OUTSIDE)
          .map((piece) => (OUTSIDE.test(piece) ? piece : piece.trim() && `${name}(${wrap(piece.trim())})`))
          .join('');

        throw new Error(`\`${name}(…)\` takes one value. Try \`${outside}\``);
      }

      kind(body);

      return value;
    },
    judge: (value, row) => {
      const inner = quoted(value);

      if (inner === null) {
        return value === '' && empty ? empty.judge(row) : judge(kind(value), row);
      }

      if (inner.trim() === '') {
        const any = empty?.judge(row) ?? null;

        return any === null ? null : !any;
      }

      return exact?.(kind(inner.trim()), row) ?? null;
    },
    stretch: stretch && ((value) => stretch(kind(value))),
  };
}

/** A kind for an atom that takes no value: whatever is typed between its brackets is refused. */
const nothing = (name: string): Kind<never> =>
  Object.assign(
    (): never => {
      throw new Error(`\`${name}()\` takes nothing between its brackets`);
    },
    { help: 'Leave the brackets empty.' },
  );

/** Each species' Pokédex entry by its dex number. */
const ENTRY_BY_DEX = new Map(ENTRIES.map((entry) => [entry.dex, entry]));

/**
 * Whether the Pokédex marks a row's species, or its form where it has one, Regional. The export names the game
 * master's form, which `claimants` matches to the Pokédex's variants as the Pokédex page does: Flabébé's `Blue` is its
 * Blue Flower, which is Regional, and its `Orange` the Orange Flower, which is not. A form no variant claims could be
 * the species or any variant, and one two claim either, so it settles only where they all agree, as Paldean Tauros's
 * breeds do. A species the Pokédex lacks cannot say.
 */
function regionalOf({ dex, form }: Row): Answer {
  const entry = dex === null ? undefined : ENTRY_BY_DEX.get(dex);

  if (entry === undefined) {
    return null;
  }

  const declaredAsForms = entry.species.variants.some(({ region }) => region === null);

  // The ordinary form of a species whose only variants are regional variants, as Marowak's are, is the species itself.
  if (form === null && !declaredAsForms) {
    return entry.species.regional;
  }

  // Unclaimed, it could be the species or any variant: a species with no variants at all, as Scatterbug's patterns are
  // filed, is then the species.
  const claimed = claimants(entry, form).map(({ pokemon }) => pokemon);
  const could = claimed.length > 0 ? claimed : [entry.species, ...entry.variants.map(({ pokemon }) => pokemon)];
  const answers = new Set(could.map(({ regional }) => regional));

  return answers.size === 1 ? answers.has(true) : null;
}

/** The most one IV can be. */
const MOST_IV = 15;

const IV = numberRangeUpTo(MOST_IV, 'One IV');

const REGISTRY: readonly Atom[] = [
  /*
   * Anywhere in the species' English name and nowhere else: not its form, costume, dex number or family, which have
   * terms of their own, nor its nickname. A species the game master could not resolve has no name to look in.
   */
  atom(
    {
      name: 'species',
      label: 'Species (contains)',
      description: 'Part of a species name, anywhere in it. Nicknames are left out.',
      example: 'species(saur)',
    },
    text,
    (needle, row) => among(needle, row.species === null ? null : [row.species]),
    { exact: (needle, row) => among(needle, row.species === null ? null : [row.species], true) },
  ),

  /*
   * The whole evolutionary family of a species, which is the game's `+{name}` spelt as an atom: `family(pikachu)` is
   * `+pikachu`, finding Pichu, Pikachu and Raichu, and `family(raichu)` the same three. The game reads the start of a
   * name, so `family(char)` is every family with a species starting `char`, as `+char` is. The family lives in the game
   * master, which `judge.ts` holds, so the atom is judged as the `+` Copy writes for it. `family("pikachu")` is the
   * family of the species named Pikachu and no other, which no `+` spells, so `judge.ts` reads that from the game
   * master itself.
   */
  {
    ...atom(
      {
        name: 'family',
        label: 'Family',
        description: 'A species and everything it evolves from or into, by the start of any of their names.',
        example: 'family(pikachu)',
      },
      prefix,
      () => null,
      { exact: () => null },
    ),
    native: (value) => (quoted(value) === null ? `+${value.toLowerCase()}` : null),
  },

  /*
   * The form that is not a costume: Alola, Origin, an Unown's letter. An ordinary form has no name and so is no, while
   * a species the game master could not resolve has no form to look at either way.
   */
  atom(
    {
      name: 'form',
      label: 'Form (specific)',
      description: 'A form such as Alola or Origin, by part of its name.',
      example: 'form(alola)',
    },
    text,
    (needle, row) => among(needle, row.species === null ? null : row.form === null ? [] : [row.form]),
    { exact: (needle, row) => among(needle, row.species === null ? null : row.form === null ? [] : [row.form], true) },
  ),

  /*
   * The costume names on the row, including the costume forms such as Bulbasaur's `Fall 2019`, which the export files
   * under `costume` too. Several names are a costume the export numbered past the vended `costumes` table, and null one
   * the game master has no name for at all.
   */
  atom(
    {
      name: 'costume',
      label: 'Costume (specific)',
      description: 'A costume, by part of its name.',
      example: 'costume(holiday)',
    },
    text,
    (needle, row) => among(needle, row.costume),
    { exact: (needle, row) => among(needle, row.costume, true) },
  ),

  /*
   * Anywhere in the nickname, where the game's bare word matches the start of a nickname or a species alike, so a word
   * kept in the middle of one — `Great PvP` — can be found. The export always carries the field, the schema refusing
   * one without it, and keeps it empty for a Pokémon never given a nickname, which is no.
   *
   * An empty atom is any nickname at all, so `!nickname()` is the Pokémon never given one, which in-game search has
   * no term for and no needle could spell.
   */
  atom(
    {
      name: 'nickname',
      label: 'Nickname (contains)',
      description:
        'Part of a nickname, anywhere in it. Leave the brackets empty for any nickname, so `!nickname()` finds Pokémon with none.',
      example: 'nickname(pvp)',
    },
    text,
    (needle, row) => among(needle, row.nickname === null ? [] : [row.nickname]),
    {
      empty: {
        help: 'Type part of a name between the brackets, or leave them empty for any nickname. `!nickname()` finds Pokémon with none.',
        judge: (row) => (row.nickname ?? '') !== '',
      },
      exact: (needle, row) => among(needle, row.nickname === null ? [] : [row.nickname], true),
    },
  ),

  /*
   * A tag the reader gave the Pokémon, which is the game's `#{tag}` spelt as an atom: `tag(keep)` is `#keep`, judged by
   * the same `tagged` and copied as it. The export names every tag on every Pokémon, so this always answers.
   */
  {
    ...atom(
      {
        name: 'tag',
        label: 'Tag (specific)',
        description: 'A tag you gave it, by the start of its name.',
        example: 'tag(keep)',
      },
      prefix,
      (needle, row) => tagged(needle, row),
      { exact: (typed, row) => row.tags.some((tag) => same(tag, typed)) },
    ),
    native: (value) => (quoted(value) === null ? `#${value}` : null),
  },

  /*
   * A Regional: one the wild turns up only in its own part of the world, as the Pokédex marks it, such as Heracross or
   * a Blue Flower Flabébé. The game has no term for it, so it is local-only. It takes no value, the Pokédex not saying
   * which part of the world, so `regional()` is every Regional and `!regional()` the rest.
   */
  {
    ...atom(
      {
        name: 'regional',
        label: 'Regional',
        description: 'A Pokémon found in the wild in only one part of the world, such as Heracross.',
        example: 'regional()',
      },
      nothing('regional'),
      () => null,
      { empty: { help: 'Leave the brackets empty. `!regional()` finds the rest.', judge: regionalOf } },
    ),
    bare: true,
  },

  /*
   * The level, in halves, which in-game search has no term for: the one `levelOf` in `snapshot.mts` reads off the
   * whole CP multiplier. That takes in a Best Buddy's boost while it is out as the buddy, since the export adds the
   * boost to `additionalCpMultiplier` and keeps the level without it in `preBoostedAdditionalCpMultiplier`: a Best
   * Buddy at 40 reads as 41 here, and one at 50 as the 51 `LEVEL_SPAN` runs to.
   *
   * So Copy does not write `candyxl` for `level(40.5-)`, as the game's `candyxl` reads the level without the boost. On
   * the user's account on 10 December 2026, with a Best Buddy Dialga at 40 out as the buddy, the game's `candyxl` found
   * 82 Pokémon and `level(40.5-)` 83. The 82 were the same Pokémon, among them strong catches at 41 to 45 never powered
   * up and three at 40.5. The 83rd was the Dialga, which the game left out, though its `cp` found the Dialga by the
   * boosted CP. `judge.ts` reads `candyxl` off the row's `unboostedLevel` instead, as the game does.
   */
  atom(
    {
      name: 'level',
      label: 'Level',
      description: `The level, from ${LEVEL_SPAN.from} to ${LEVEL_SPAN.to}, halves included.`,
      example: 'level(40-)',
    },
    levelRange,
    (span, { level }) => holds(span, level),
  ),

  /*
   * The IVs as numbers, where in-game search only has appraisal bars (`4attack`) and stars (`3*`): the three added
   * up, and each on its own for a PvP search such as `attack(0)`. The export carries every IV of every Pokémon, so
   * these always answer. `stamina` rather than `hp`, which the game already reads as the HP range.
   */
  atom(
    {
      name: 'iv',
      label: 'IV total',
      description: `The three IVs added up, from 0 to ${3 * MOST_IV}.`,
      example: 'iv(37-45)',
    },
    numberRangeUpTo(3 * MOST_IV, 'An IV total'),
    (span, { iv }) => holds(span, iv.attack + iv.defense + iv.stamina),
  ),
  atom(
    {
      name: 'attack',
      label: 'Attack IV (exact)',
      description: `The Attack IV, from 0 to ${MOST_IV}.`,
      example: 'attack(0)',
    },
    IV,
    (span, row) => holds(span, row.iv.attack),
  ),
  atom(
    {
      name: 'defense',
      label: 'Defence IV (exact)',
      description: `The Defence IV, from 0 to ${MOST_IV}.`,
      example: 'defense(15)',
    },
    IV,
    (span, row) => holds(span, row.iv.defense),
  ),
  atom(
    {
      name: 'stamina',
      label: 'HP IV (exact)',
      description: `The HP IV, from 0 to ${MOST_IV}.`,
      example: 'stamina(15)',
    },
    IV,
    (span, row) => holds(span, row.iv.stamina),
  ),

  /*
   * When it was caught, against a span of the reader's own calendar: `caught(2024)` runs from midnight on New Year's
   * Day to the last moment of New Year's Eve where the reader is. The export dates every Pokémon, so this always
   * answers.
   *
   * The game has no term for any of it, so Copy is off: the game's `year` is the year in UTC, as `judge.ts` says, where
   * this is the year on the reader's own calendar.
   */
  atom(
    {
      name: 'caught',
      label: 'Catch date',
      description: 'When you caught it: a year, a month or a day. Put `..` between two dates for a span.',
      example: 'caught(2024)',
    },
    dateRange,
    ({ from, before }, row) => (from === null || row.caught >= from) && (before === null || row.caught < before),
  ),

  /*
   * An event it was caught during, by the game's own key for it, which `originEvents` lists: `gofest2026`,
   * `community_day_snivy_event_name`. The game's English strings name only the older events, so the keys are what is
   * matched, with the spaces and underscores folded out of both sides, the keys running words together where a reader
   * would not: `gofest 2026` finds `gofest2026_tag`, and `community day` every Community Day. Each key is a badge the
   * Pokémon carries, so any one of them is enough, and a Pokémon caught at none is no. In quotes it wants the whole key
   * or the whole event title the Search box offers for it, so `"Safari City 2026 Munich"` finds
   * `safari_city_2026_munich_title`, and `"GO Fest 2026"` both `gofest2026` and `gofest2026_tag`, offered as one.
   */
  atom(
    {
      name: 'event',
      label: 'Catch event',
      description: 'An event it was caught during, by part of the name your export gives it.',
      example: 'event(community day)',
    },
    text,
    (needle, row) => {
      const squashed = needle.replaceAll(' ', '');

      return row.events.some((key) => fold(key).includes(squashed));
    },
    { exact: (needle, row) => row.events.some((key) => same(key, needle) || same(eventTitle(key), needle)) },
  ),

  /*
   * The ball it was caught in, by its name as `BALLS` in `snapshot.mts` gives it: `ball(master)`, `ball(safari)`. A
   * Pokémon the export records no ball for is no, and one in a ball newer than that table cannot say.
   */
  atom(
    {
      name: 'ball',
      label: 'Catch ball',
      description: 'The ball it was caught in, by part of its name.',
      example: 'ball(master)',
    },
    text,
    (needle, { ball }) => (ball === null ? null : among(needle, ball === 'none' ? [] : [ball])),
    { exact: (needle, { ball }) => (ball === null ? null : among(needle, ball === 'none' ? [] : [ball], true)) },
  ),

  /*
   * The background it shows, by the name `backgroundNames` in the game master gives it: `background(barcelona)`,
   * `background(season 19)`. The game's `background` and `locationbackground` say only which kind a background is, so
   * this is local-only. A Pokémon with no background is no, and one whose card is too new for the game master to know
   * at all cannot say.
   */
  atom(
    {
      name: 'background',
      label: 'Background (specific)',
      description: 'A background, by part of its name.',
      example: 'background(barcelona)',
    },
    text,
    (needle, { background, backgroundName }) => {
      if (backgroundName === null) {
        return background === null ? null : false;
      }

      return among(needle, [backgroundName]);
    },
  ),

  /*
   * One of the filters in the Filters panel, by its name, which `filters.ts` puts the filter's search in place of
   * before a search is written out or judged: Copy writes what the filter holds, and the cards are what that finds. So
   * the judge here answers only a reference nothing could be found for, which cannot say.
   */
  atom(
    {
      name: 'filter',
      label: 'Filter',
      description:
        'One of the filters in the Filters panel, by its name. Copy writes its search in its place, and saving the filter again changes every search that names it.',
      example: 'filter(Nundo)',
    },
    text,
    () => null,
    { exact: () => null },
  ),
];

/** Every atom by its name, for the parser, the judge and `clausesOf`'s `localOnly` listing. */
export const ATOMS: ReadonlyMap<string, Atom> = new Map(REGISTRY.map((one) => [one.name, one]));

/** One value of an atom, and the game's own pill that finds exactly the same Pokémon. */
export interface Native {
  /** The atom's name. */
  atom: string;

  /** Its value, as typed between the brackets. */
  value: string;

  /** The pill the game reads, never negated. */
  pill: Leaf;
}

/** A range pill holding the one value. */
const only = (id: RangeId, value: number): Leaf => ({ kind: 'range', id, from: value, to: value, negated: false });

/**
 * One IV against the appraisal bar it fills, which the game searches as `{N}attack`, `{N}defense` and `{N}hp`. The bar
 * is empty at 0, has a segment for each 5 points after that, and is full only at 15, as `barOf` in `judge.ts` draws it.
 */
const bars = (name: string, id: RangeId): Native[] =>
  (
    [
      ['0', 0],
      ['1-5', 1],
      ['6-10', 2],
      ['11-14', 3],
      ['15', 4],
    ] as const
  ).map(([value, bar]) => ({ atom: name, value, pill: only(id, bar) }));

/**
 * Every value of an atom that the game has a term for, beside that term. Each atom's rows run on from one another in
 * order and take in every value the atom can hold, and `clauses.ts` writes an atom whose value starts where one row
 * does and ends where one row does as the rows between: `attack(11-15)` is `3-4attack`, and `iv(37-45)` is `3*,4*`. A
 * value that starts or ends anywhere else, such as `attack(14)` or `iv(44-)`, has no term and stays local-only.
 *
 * Only exact matches are here, so Copy never finds more or fewer Pokémon than the page shows. A looser term, such as
 * `costume` for `costume(gofest)`, would find more where the atom is wanted and fewer where it is ruled out, and this
 * page's output ends up in a mass transfer.
 */
export const NATIVE: readonly Native[] = [
  ...bars('attack', 'ivattack'),
  ...bars('defense', 'ivdefense'),
  ...bars('stamina', 'ivhp'),

  // The IV total against the appraisal's stars, as `starsOf` in `judge.ts` counts them.
  { atom: 'iv', value: '0-22', pill: { kind: 'term', id: 'star0', negated: false } },
  { atom: 'iv', value: '23-29', pill: { kind: 'term', id: 'star1', negated: false } },
  { atom: 'iv', value: '30-36', pill: { kind: 'term', id: 'star2', negated: false } },
  { atom: 'iv', value: '37-44', pill: { kind: 'term', id: 'star3', negated: false } },
  { atom: 'iv', value: '45', pill: { kind: 'term', id: 'star4', negated: false } },
];

/**
 * Whether a typed word names a registered atom. The parser consults this on `name(`: true turns it into an atom, false
 * lets `(` keep its grouping meaning. Case-insensitive, since the game and the rest of the catalogue are.
 */
export const isAtomName = (name: string): boolean => ATOMS.has(name.toLowerCase());

/**
 * Every atom pill in the tree, in the order a walk visits them. `clausesOf` names each of these the game has no term
 * for once in its `localOnly` field, which the page reads to disable Copy while leaving the composed string and Save
 * alone.
 */
export function atomsIn(node: Node): AtomLeaf[] {
  if (!isGroup(node)) {
    return node.kind === 'atom' ? [node] : [];
  }

  return node.parts.flatMap(atomsIn);
}
