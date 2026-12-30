/**
 * Function atoms: pills written `name(value)` that ask something in-game search mostly cannot. Each entry is a
 * function the parser recognises by name and local search answers against the export. Where the game has a
 * term meaning exactly the same as an atom's value, `NATIVE` below says so and `clauses.ts` writes that term, so
 * `attack(15)` is copied as `4attack`, and an atom the game has a name for says how with `native`, so `tag(keep)` is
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
 * and punctuation are no part of it, and `species("Nidoran♀")` finds both Nidoran, which `29` and `32` tell apart. Only
 * a tag is compared as written, as its plain value is: `tag("keep")` finds no `★Keep`. The quotes can be straight or
 * curly, as text pasted from a chat app or a document often has the curly kind. They stay on the pill's value, which is
 * what the pill writes back, and only count where they wrap the whole of it, so a nickname with a `"` inside it is
 * still found by `nickname(…)`, and one opened and never closed is refused as a value still being typed. No game term
 * asks for a whole name, so an exact atom is always local-only, `tag("keep")` included.
 */

import { type Variant } from '../core/game-master.mts';
import VENDED_LINES from '../pokemon/lines.json' with { type: 'json' };
import { contains } from '../pokemon/names.js';
import { regionOf } from '../pokemon/regions.js';
import { wornSpellings } from './costumes.js';
import { eventTitle } from './events.js';
import { type Row, type Team } from '../tools/inventory/snapshot.mts';
import {
  among,
  asCode,
  dateRange,
  holds,
  inForm,
  kilometreRange,
  LEVEL_SPAN,
  levelRange,
  numberRange,
  numberRangeUpTo,
  prefix,
  same,
  sameValue,
  starts,
  startsAsWritten,
  text,
  type Kind,
  type Stretch,
} from './kinds.js';
import { TIME_WORDS, type RangeId } from './terms.js';
import { type AtomLeaf, isGroup, type Leaf, type Node } from './tree.js';

/** True or false where the export settles the atom, null where the row cannot answer. */
export type Answer = boolean | null;

/** One registered function atom. */
export interface Atom {
  /** The function name as it is typed, lowercased. */
  name: string;

  /** What the atom's row in the Search box's list is called. */
  label: string;

  /** Other words a reader may type to find the atom, as a term's `aliases` in `terms.ts` are. */
  aliases?: readonly string[];

  /** What goes between the brackets, which the Search box says under the atom's row. */
  help: string;

  /** What the atom's row says in place of `help`, for one whose label alone does not tell it from another row. */
  rowHelp?: string;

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

  /**
   * The stretch of numbers a value takes in, for an atom whose value is a span the game has terms for: `attack(11-14)`
   * is the IVs 11 up to 15, and `attack(11-)` the IVs from 11 with no end. `clauses.ts` matches it against the
   * stretches of `NATIVE`'s values.
   */
  stretch?: (value: string) => Stretch;

  /**
   * The name the game reads as this atom, or null for a value it has none for: `tag(keep)` is `#keep`, and
   * `tag("keep")` and a `family(…)` finding less than its `+` are null. `clauses.ts` writes that in its place, as it
   * writes `NATIVE`'s terms, and `judge.ts` judges the atom as that name rather than by `judge`, so Copy and the cards
   * always agree.
   */
  native?: (value: string) => string | null;
}

/**
 * Whether a Pokémon carries a tag starting with `typed`. The game completes a tag's name, as the community phrase
 * list's `#{tag}` row notes, so `#keep` finds a tag called `Keepers`. `judge.ts` reads `#keep` by this too, which keeps
 * `tag(keep)` and the `#keep` Copy writes for it finding the same Pokémon.
 */
export const tagged = (typed: string, row: Row): boolean => row.tags.some((tag) => startsAsWritten(tag, typed));

/**
 * What an atom's value holds between its quotes, for one written as an exact match, or null for one that is not. The
 * quotes have to wrap the whole value, so `"` alone or one with no closing quote is not one; `atom` refuses those.
 */
export function quoted(value: string): string | null {
  return /^["“”](.*)["“”]$/su.exec(value.trim())?.[1] ?? null;
}

/** An atom's value without the quotes an exact match wraps it in, which is the name it asks for either way. */
export const unquoted = (value: string): string => quoted(value) ?? value;

/** The families a regional form splits, each as its lines, as `linesOf` in `core/game-master.mts` works them out. */
const LINES = VENDED_LINES as Variant[][][];

/** Every species in one of those families. */
const SPLIT: ReadonlySet<string> = new Set(LINES.flat(2).map(([species]) => species));

/** What `linesNamed` has answered, by the value, since a search asks it for every Pokémon and it folds every name. */
const NAMED = new Map<string, readonly Variant[][][]>();

/**
 * The lines of each split family holding a species that a `family(…)` value names: one whose name starts with the value
 * or, for a value in quotes, is the value.
 */
function linesNamed(value: string): readonly Variant[][][] {
  let named = NAMED.get(value);

  if (named === undefined) {
    const exact = quoted(value);
    const names = ([species]: Variant) => (exact === null ? starts(species, value) : same(species, exact));

    named = LINES.map((lines) => lines.filter((line) => line.some(names)));
    NAMED.set(value, named);
  }

  return named;
}

/**
 * Whether a Pokémon in the game's family for a `family(…)` value is also in a line the value names. It always is in a
 * family no regional form splits, but `family(mr. rime)` leaves out Kanto's Mr. Mime, which never becomes one.
 * `judge.ts` and `complete.ts` both read the game's family from the game master, then narrow it by this.
 */
export function inLine(value: string, { species, form }: { species: string; form: string | null }): boolean {
  const region = regionOf(form);

  return (
    !SPLIT.has(species) ||
    linesNamed(value)
      .flat(2)
      .some(([one, where]) => one === species && where === region)
  );
}

/**
 * Whether `family(…)` finds every Pokémon the game's `+` does. It does unless the value names a species in some lines
 * of a split family and not in others.
 */
const wholeFamilies = (value: string) =>
  linesNamed(value).every((named, at) => [0, LINES[at]?.length].includes(named.length));

/** The punctuation that would mean something outside an atom, and so is refused inside one. */
const OUTSIDE = /([,&|!;:])/u;

/** What an atom says of itself, as against what its kind and judge do. Its `help` is its kind's where it gives none. */
type About = Pick<Atom, 'name' | 'label' | 'description' | 'example'> &
  Partial<Pick<Atom, 'aliases' | 'help' | 'rowHelp'>>;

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
 * reads: a text value has to hold something to look for, so an empty one cannot be mistaken for a needle.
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
    help: about.help ?? empty?.help ?? kind.help,
    exact: exact !== undefined,
    value: (typed) => {
      const value = typed.trim();
      const inner = quoted(value);

      // Only a quote opened and never closed again is refused, as a value still being typed: `"Ace" Pika` is a
      // nickname, quotes and all.
      if (/^["“”][^"“”]*$/u.test(value)) {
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

        throw new Error(`\`${name}(…)\` takes one value. Try ${asCode(outside)}`);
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

/** The most one IV can be. */
export const MOST_IV = 15;

const IV = numberRangeUpTo(MOST_IV, 'One IV');

/** What the rows of the three IVs say, to tell each from the range of appraisal bars the game has for it. */
const IV_ROW_HELP = `The exact IV, from \`0\` to \`${MOST_IV}\`. Copy is off for most, as the game searches by bars.`;

/** The names `background(…)` looks in: the one a row shows, none without a background, and null where it cannot say. */
const backgroundsOf = ({ background, backgroundName }: Row) =>
  backgroundName === null ? (background === null ? null : []) : [backgroundName];

/** The three IVs added up, which the stars, the `iv(…)` atom and the IVs sort all go by. */
export const ivTotal = ({ iv }: Pick<Row, 'iv'>): number => iv.attack + iv.defense + iv.stamina;

/** A battle team as the site names it, by its league and the name it was given: `Great League · Bulky`. */
export const teamTitle = ({ league, name }: Team): string => (league === null ? name : `${league} · ${name}`);

/**
 * The names `team(…)` looks in: of every team a Pokémon is on, its title and the name it was given. They go to `among`
 * as the spellings of one name, since any of the teams is enough.
 */
const teamsOf = ({ teams }: Row) => [teams.flatMap((team) => [teamTitle(team), team.name])];

const REGISTRY: readonly Atom[] = [
  /*
   * Anywhere in the species' English name and nowhere else: not its form, costume, dex number or family, which have
   * terms of their own, nor its nickname. A species the game master could not resolve has no name to look in.
   */
  atom(
    {
      name: 'species',
      label: 'Species Name Contains',
      description: 'Part of a species name, anywhere in it. Nicknames are left out.',
      example: 'species(saur)',
    },
    text,
    (needle, row) => among(needle, row.species === null ? null : [row.species]),
    { exact: (needle, row) => among(needle, row.species === null ? null : [row.species], true) },
  ),

  /*
   * The whole evolutionary family of a species, which is mostly the game's `+{name}` spelt as an atom:
   * `family(pikachu)` is `+pikachu`, finding Pichu, Pikachu and Raichu, and `family(raichu)` the same three. The game
   * reads the start of a name, so `family(char)` is every family with a species starting `char`, as `+char` is. The
   * family lives in the game master, which `judge.ts` holds, so the atom is judged as the `+` Copy writes for it.
   *
   * They differ where a regional form evolves into a species no other form does. `+mr. rime` finds every Mr. Mime, but
   * `family(mr. rime)` finds only the Galarian ones, which no `+` spells, so Copy is off. No `+` spells
   * `family("pikachu")` either, the family of the species named Pikachu and no other. `judge.ts` reads both from the
   * game master itself.
   */
  {
    ...atom(
      {
        name: 'family',
        label: 'Evolution Family',
        description: 'A species and everything it evolves from or into, by the start of any of their names.',
        example: 'family(pikachu)',
      },
      prefix,
      () => null,
      { exact: () => null },
    ),
    native: (value) => (quoted(value) === null && wholeFamilies(value) ? `+${value.toLowerCase()}` : null),
  },

  /*
   * The form that is not a costume: Alola, Origin, an Unown's letter. A regional form is found by its region's noun or
   * adjective, `form(alola)` or `form(alolan)`, and one the game master has other words for by either, `form(hero)` or
   * `form(hero of many battles)`. One the Pokédex page has a longer name for is found by that as well, `form(plant)` or
   * `form(plant cloak)`. An ordinary form has a name only where that page gives it one, as in `Deoxys (Normal)`, and is
   * no to anything else, while a species or a form the game master could not resolve has no name to look in either way.
   */
  atom(
    {
      name: 'form',
      label: 'Form by Name',
      description: 'A form such as Alola or Origin, by part of its name.',
      example: 'form(alola)',
    },
    text,
    (needle, row) => (row.unknownForm ? null : inForm(needle, row)),
    { exact: (needle, row) => (row.unknownForm ? null : inForm(needle, row, true)) },
  ),

  /*
   * The costume names on the row, including the costume forms such as Bulbasaur's `Fall 2019`, which the export files
   * under `costume` too, each found by its costume title as well. Several names are a costume the export numbered past
   * the vended `costumes` table, and null one the game master has no name for at all, as a form it lacks may be.
   */
  atom(
    {
      name: 'costume',
      label: 'Costume by Name',
      description: 'A costume, by part of its name.',
      example: 'costume(holiday)',
    },
    text,
    (needle, row) => among(needle, wornSpellings(row)),
    { exact: (needle, row) => among(needle, wornSpellings(row), true) },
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
      label: 'Nickname Contains',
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
   *
   * In quotes a tag is compared as an atom would write it, `sameValue`, since the brackets cannot hold the punctuation
   * of one called `PvP:Great`.
   */
  {
    ...atom(
      {
        name: 'tag',
        label: 'Tag by Name',
        description: 'A tag you gave it, by the start of its name.',
        example: 'tag(keep)',
      },
      prefix,
      (needle, row) => tagged(needle, row),
      { exact: (typed, row) => row.tags.some((tag) => sameValue(tag) === sameValue(typed)) },
    ),
    native: (value) => (quoted(value) === null ? `#${value}` : null),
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
      label: 'IV Total',
      description: `The three IVs added up, from 0 to ${3 * MOST_IV}.`,
      example: 'iv(37-45)',
    },
    numberRangeUpTo(3 * MOST_IV, 'An IV total'),
    (span, row) => holds(span, ivTotal(row)),
  ),
  atom(
    {
      name: 'attack',
      label: 'Attack IV',
      rowHelp: IV_ROW_HELP,
      description: `The Attack IV, from 0 to ${MOST_IV}.`,
      example: 'attack(0)',
    },
    IV,
    (span, row) => holds(span, row.iv.attack),
  ),
  atom(
    {
      name: 'defense',
      label: 'Defence IV',
      rowHelp: IV_ROW_HELP,
      description: `The Defence IV, from 0 to ${MOST_IV}.`,
      example: 'defense(15)',
    },
    IV,
    (span, row) => holds(span, row.iv.defense),
  ),
  atom(
    {
      name: 'stamina',
      label: 'HP IV',
      rowHelp: IV_ROW_HELP,
      description: `The HP IV, from 0 to ${MOST_IV}.`,
      example: 'stamina(15)',
    },
    IV,
    (span, row) => holds(span, row.iv.stamina),
  ),

  /*
   * What the reader has put into it, which in-game search has no term for: a Pokémon worth keeping that was never made
   * a favourite or tagged. Each is a count off the export, and `rowOf` reads a missing one as 0, so all of them always
   * answer. `Mon` in `snapshot.mts` says what each one counts, and what is not known of it.
   */
  atom(
    {
      name: 'powerups',
      label: 'Power-ups',
      aliases: ['power up', 'powered up'],
      description:
        'How many times it has been powered up, half a level each time. Purifying counts as the power-ups to level 25.',
      example: 'powerups(20-)',
    },
    numberRange,
    (span, row) => holds(span, row.powerUps),
  ),
  atom(
    {
      name: 'walked',
      label: 'Walked as Buddy',
      aliases: ['distance walked', 'km walked'],
      description: 'How far it has walked as your buddy, in whole kilometres.',
      example: 'walked(100-)',
    },
    kilometreRange,
    (span, row) => holds(span, row.walkedKm),
  ),
  atom(
    {
      name: 'battles',
      label: 'Trainer Battles',
      aliases: ['pvp'],
      description: 'How many Trainer Battles it has been in. Training with a Team Leader does not count.',
      example: 'battles(50-)',
    },
    numberRange,
    (span, row) => holds(span, row.battles.total),
  ),

  /*
   * A battle team saved in the game, by part of its league or its name: `team(great)`, `team(bulky)`. In quotes it is
   * either the name alone or the title the Search box offers. It is not `party`, the game's word for one, since that is
   * the term for Party Play.
   *
   * An empty atom is any team at all, so `!team()` is the Pokémon on none.
   */
  atom(
    {
      name: 'team',
      label: 'Battle Team',
      aliases: ['battle party'],
      description:
        'A battle team you saved in the game, by part of its league or name. Leave the brackets empty for any team, so `!team()` finds Pokémon on none.',
      example: 'team(great)',
    },
    text,
    (needle, row) => among(needle, teamsOf(row)),
    {
      empty: {
        help: 'Type part of a league or a name between the brackets, or leave them empty for any team. `!team()` finds Pokémon on none.',
        judge: (row) => row.teams.length > 0,
      },
      exact: (needle, row) => among(needle, teamsOf(row), true),
    },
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
      label: 'Catch Date',
      aliases: TIME_WORDS,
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
      label: 'Catch Event',
      description: 'An event it was caught during, by part of the name your export gives it.',
      example: 'event(community day)',
    },
    text,
    (needle, row) => row.events.some((key) => contains(key, needle)),
    { exact: (needle, row) => row.events.some((key) => same(key, needle) || same(eventTitle(key), needle)) },
  ),

  /*
   * The ball it was caught in, by its name as `BALLS` in `snapshot.mts` gives it: `ball(master)`, `ball(safari)`. A
   * Pokémon the export records no ball for is no, and one in a ball newer than that table cannot say.
   */
  atom(
    {
      name: 'ball',
      label: 'Catch Ball',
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
      label: 'Background by Name',
      description: 'A background, by part of its name.',
      example: 'background(barcelona)',
    },
    text,
    (needle, row) => among(needle, backgroundsOf(row)),
    { exact: (needle, row) => among(needle, backgroundsOf(row), true) },
  ),

  /*
   * One of the filters in the Filters panel, by its name, which `filters.ts` puts the filter's search in place of
   * before a search is written out or judged: Copy writes what the filter holds, and the cards are what that finds. So
   * the judge here answers only a reference nothing could be found for, which cannot say.
   */
  atom(
    {
      name: 'filter',
      label: 'Search Filter',
      help: "Type a filter's whole name, or pick it from the list.",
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
