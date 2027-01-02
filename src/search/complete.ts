/**
 * What the Search box offers while a reader types in it: the word at the caret, the rows that could take its place,
 * what taking one does to the text, and the tint each word of the query wears. Kept out of the page for the reason
 * `species.js` is: what a row writes is the part worth checking without a DOM around it.
 *
 * **Three lists, by where the caret is.** A word not yet started is offered the catalogue's kinds — Status, Type,
 * Ranges and the rest — each a row that opens the rows of that kind, or that kind's one row where it has only one, as
 * Filters is `filter()`, which is how a reader who does not know what to type finds out what there is without reading
 * the whole catalogue to do it. A word begun is offered a short, flat list of what it could become, the kind of each
 * row said beside it rather than over a run of them: headings over a list that is a handful of rows long were most of
 * what there was to read. A kind is among them where the word starts one in its name, and opens its rows as well. And a
 * caret between an atom's brackets is offered values for it: the species for `species(…)` and `family(…)`, and the
 * costumes, forms, nicknames, tags, countries, events, balls and backgrounds of the reader's own export for the eight
 * atoms that look for those. Where the rest of the query has to hold as well, those come from the Pokémon it finds, so
 * `species(unown) & form(` is offered Unown's letters and no other form (`restOf`). With no export open, the costumes
 * and forms the game master has are offered in their place, narrowed the same way where it can say which a part of the
 * query rules out, and every ball and background (`possible`).
 *
 * The rows are the whole catalogue — every term in `terms.js`, every range by its phrase, every atom in `atoms.js` as
 * an empty atom, every named level by its own word and the move slots — with the species list and the filters, costumes
 * and forms by name behind them, or the open export's tags where the word starts with a `#`.
 */

import { ATOMS, inLine, isAtomName, NATIVE, quoted, type Answer } from './atoms.js';
import {
  among,
  atomValue,
  countryName,
  folded,
  inForm,
  inSpecies,
  oneName,
  readings,
  same,
  sameValue,
  starts,
  startsAsWritten,
  startsShown,
  startsWord,
  text as textNeedle,
} from './kinds.js';
import { eventTitle } from './events.js';
import { titleSpellings, wornSpellings, wornTitles } from '../pokemon/costumes.js';
import { formWords, otherNamesOf } from '../pokemon/forms.js';
import { capitalise, fold, foldKeepingSymbols, nearestFirst, otherSign } from '../pokemon/names.js';
import { spellingsOf } from '../pokemon/regions.js';
import { formShown } from '../pokemon/variants.js';
import { remembered } from '../remembered.js';
import { inGameWords, PUNCTUATION, read, spanOf, words, type Read } from './parse.js';
import { copiesAs } from './query.js';
import { FILTER, sameName } from './references.js';
import { SHORTEST, SPECIES_NAMES, suggestions, written as speciesTerm } from './species.js';
import {
  bounded,
  CATEGORIES,
  IDS_BY_TERM,
  RANGES,
  RANGES_BY_ID,
  SLOTS,
  wanted,
  type Category,
  type Range,
} from './terms.js';
import { isGroup, leafText, spanned, whole, type Leaf, type Node } from './tree.js';
import {
  GROUP_FIELDS,
  groupFieldOf,
  namesNoGroups,
  NO_GROUPS,
  plainValue,
  signRefused,
  SORTS,
  sortKeyOf,
  tailOf,
  VIEW_PART,
  viewWord,
  type View,
} from './view.js';
import type { Form, GameData } from '../core/game-master.mts';
import { BALLS, baseForm, type Row } from '../inventory/snapshot.mts';

/** One row the box offers. */
export interface Completion {
  /** What takes the place of the word at the caret. Nothing for a row that opens a list. */
  writes: string;

  /** What the row is called. */
  label: string;

  /** What the row is one of: what it is filed under in the list of kinds, and the heading over the rows it opens. */
  kind: string;

  /** What the right of the row says, where it says anything: its kind among rows of many kinds, a kind's first rows. */
  note?: string;

  /** What is worth knowing about the row, drawn where `helpOn` says. */
  help?: string;

  /**
   * Where the list draws `help`, so that it shows to a finger or a mouse as well: on the `row` itself, or, for help the
   * terms of a kind share, once for the `kind`, under its name while its list is open and otherwise on the first of its
   * rows (`helpAt`). Left out where the name says what the row means and the help only what to type after it: that is
   * said under the list while the keyboard is on the row (`footerHelp`), and again once the row is taken.
   */
  helpOn?: 'row' | 'kind';

  /**
   * Where in `writes` the caret lands where that is not its end: in front of an IV's phrase, the span going first,
   * between an atom's brackets, where its value goes, and past the `)` after a value.
   */
  caret?: number;

  /** A row that opens a list in place of writing anything: the kind whose rows it opens, or `''` for the kinds. */
  opens?: string;
}

/**
 * How many rows a word begun is offered. Enough for the four readings of a type and a few species behind them, few
 * enough to take in at a glance: a reader who has not found theirs types another letter rather than reading on.
 */
const LIMIT = 8;

/**
 * How many nicknames and species an atom's brackets are offered: typing on narrows both, and an export can hold
 * hundreds of nicknames and the dex holds a thousand species. The costumes, forms, tags, countries, events and balls
 * are offered all, the list being the only place a reader sees which of them their export holds, and the rarest, which
 * they are least able to recall, the ones a cap would cut. Beyond what the box has room for, the list scrolls.
 */
const MANY = 50;

/** A row, and what the page has no use for. */
interface Entry {
  row: Completion;

  /** The other words the row answers to, which `wanted` reads. */
  aliases?: readonly string[];

  /** What is said once the row is taken, where what it writes still wants a value. */
  wants?: string;
}

const RANGE_HELP = 'Add a number or a span.';

/**
 * The bars an IV is searched by. Said on the three ranges a phrase follows rather than leads, which `terms.js` says are
 * the IVs and nothing else.
 */
const IV_HELP =
  "IVs count in the appraisal's bars: `0` is an IV of 0, `1` is 1–5, `2` is 6–10, `3` is 11–14 and `4` is 15.";

/** What is said of `hp`, which HP and HP IV Bars both write: the side the number goes on tells the two apart. */
const HP_HELP = `A number after \`hp\` is the Pokémon's HP, as in \`hp100-\`. One in front is its HP IV. ${IV_HELP}`;

/**
 * What the rows for the move slots say, `SLOTS` naming each. A bare `@` asks about every slot at once, which the Moves
 * and Move type terms already write, so these are for a move in one slot.
 *
 * Slot 4 is the plus move a Mega holds, and it is the one that takes a move *name* and nothing else: in the
 * game `@4psychic`, `@4special` and `@4weather` find nothing on a Mega Mewtwo Y, whose Future Sight+ is a Psychic move
 * (#1483). Said in the help rather than by withholding the row, the slot working perfectly well for the move names it
 * is mostly wanted for. The help leaves out that the game drops a slot with nothing after it from the search, and
 * reads digits after one as a dex number, `@14` finding every Charmander (#1588): nobody types those meaning to.
 *
 * Left out of the help for its length: a move starting with `count`, `dynamax` or `gigantamax` cannot be searched at
 * all, the game reading it as that filter.
 */
const SLOT_HELP =
  'Follow it with a move or a type: `@3crunch`. A type wins over a move of the same name, so search `@psychi` for ' +
  'Psychic. After `@4`, a type finds nothing.';

/**
 * The category a range is filed under in place of Ranges, by the range's id: the Mega level and the Max ones with Mega
 * and Max, whose `dynamax` and `gigantamax` terms they share a word with. A range with named levels is filed with them
 * instead, so the `buddy` span sits with `buddy0` to `buddy5`. Each word is then offered under one kind, the one saying
 * most about it.
 */
const FILED: Readonly<Record<string, string>> = {
  megalevel: 'mega',
  dynamaxmoves: 'mega',
  gigantamaxmoves: 'mega',
  maxmove: 'mega',
  maxguard: 'mega',
  maxspirit: 'mega',
};

/** The kind the ranges are offered under, but for those filed with a category or their named levels. */
const RANGES_KIND = 'Ranges';

/** The kind `filter()` is offered under, being no search of its own. */
const FILTERS_KIND = 'Filters';

const categoryLabel = (id: string | undefined) => CATEGORIES.find((one) => one.id === id)?.label;

/**
 * A range whose phrase is empty has no row, there being nothing for it to write: that is the dex, whose spans a reader
 * types as the numbers they are and whose common ones the Generation terms already are.
 */
const RANGE_ROWS: readonly Entry[] = RANGES.filter((range) => spanned(range, '') !== '').map((range) => {
  const counted = range.suffix === undefined ? range.help : IV_HELP;
  const wants = counted === undefined ? RANGE_HELP : `${RANGE_HELP} ${counted}`;

  return {
    row: {
      writes: spanned(range, ''),
      label: range.label,
      kind: range.levels === undefined ? (categoryLabel(FILED[range.id]) ?? RANGES_KIND) : range.label,
      ...(range.help === undefined ? { help: wants } : { help: range.help, helpOn: 'row' }),
      caret: range.prefix.length,
    },
    aliases: range.aliases,
    wants,
  };
});

const LEVEL_ROWS: readonly Entry[] = RANGES.flatMap((range) =>
  (range.levels ?? []).map((name, level) => ({
    row: { writes: spanned(range, `${level}`), label: capitalise(name), kind: range.label },
  })),
);

/**
 * The row a span of a named level is offered by its names, which a reader typing numbers has no other way to read:
 * `buddy2-4` is Good Buddy to Ultra Buddy, and `buddy4` also offers `buddy4-`, Ultra Buddy or better, which is the
 * search that holds Best Buddy too. A level alone is already a row of its own, and a span over every level matches
 * every Pokémon, so neither has one here.
 *
 * The span is the parser's own reading of the word, so what is offered is what the search box would make of it: an
 * upside-down `buddy4-2` is Good Buddy to Ultra Buddy, `buddy2-0` is `buddy2-`, and `leafText` writes it back the way
 * every other pill is written. The leaf cannot tell `buddy4` from `buddy4-4`, so whether a dash was typed is read off
 * the text, a bare level being the one that also offers the levels above it.
 */
function namedSpans(sought: string): Completion[] {
  const each = words(sought);
  const leaf = each.length === 1 && each[0]?.start === 0 && each[0].end === sought.length ? each[0].leaf : undefined;
  const range = leaf?.kind === 'range' ? RANGES_BY_ID.get(leaf.id) : undefined;
  const levels = range?.levels ?? [];

  if (leaf?.kind !== 'range' || range === undefined || levels.length === 0 || whole(leaf)) {
    return [];
  }

  const name = (level: number) => capitalise(levels[level] ?? '');
  const top = levels.length - 1;
  const row = (writes: string | null, label: string): Completion[] =>
    writes === null ? [] : [{ writes, label, kind: range.label }];
  const { from, to } = leaf;

  if (to === null) {
    return from === null ? [] : row(leafText(leaf), from >= top ? name(top) : `${name(from)} or better`);
  }

  if (from === null || from === 0) {
    return to === 0 ? [] : row(leafText(leaf), `${name(to)} or lower`);
  }

  if (from !== to) {
    return row(leafText(leaf), `${name(from)} to ${name(to)}`);
  }

  // A single level is a row of its own; typed bare, it also offers itself and every level above.
  return sought.includes('-') || from >= top ? [] : row(spanned(range, `${from}-`), `${name(from)} or better`);
}

/** What the row for slot 4 says in place of `SLOT_HELP`, *Plus Move* saying little to a reader who has not met one. */
const PLUS_MOVE_HELP = 'The extra move some Pokémon have while Mega Evolved, such as Future Sight+.';

const SLOT_ROWS: readonly Entry[] = SLOTS.map(([slot, label]) => ({
  row: {
    writes: `@${slot}`,
    label,
    kind: 'Move slots',
    ...(slot === '4' ? { help: PLUS_MOVE_HELP, helpOn: 'row' } : { help: SLOT_HELP }),
  },
  wants: SLOT_HELP,
}));

/**
 * What each row that writes a phrase still wanting its value says about that value, by what it writes: the ranges and
 * the move slots. A phrase that reads as a search on its own is left out, as `mega` and `count` are: alone, `cp` or
 * `@1` reads as a nickname, which is never what a reader who took the row meant.
 */
const UNFINISHED: ReadonlyMap<string, string> = new Map([
  ...[...RANGE_ROWS, ...SLOT_ROWS]
    .filter(({ row }) => words(row.writes).every(({ leaf }) => leaf.kind === 'name'))
    .map(({ row, wants }) => [row.writes, wants ?? ''] as const),
  ['hp', HP_HELP],
]);

/**
 * Where each atom's row is filed: under the id of the category in `terms.js` it reads with, or a kind of its own. An
 * atom sits with what a reader looking for it would open, whether the game can take it or not: `family(…)` and
 * `species(…)` with Evolution, `costume(…)` beside the game's `costume` in Status, the IVs and the level with the
 * ranges the game has for the same numbers, and what the export says of a catch under Origin. `filter(…)` is no search
 * of its own, so it is a kind apart.
 */
const ATOM_KINDS: Readonly<Record<string, string>> = {
  species: 'evolution',
  family: 'evolution',
  form: 'form',
  costume: 'status',
  nickname: 'kept',
  tag: 'kept',
  level: RANGES_KIND,
  iv: RANGES_KIND,
  attack: RANGES_KIND,
  defense: RANGES_KIND,
  stamina: RANGES_KIND,
  caught: 'origin',
  country: 'origin',
  event: 'origin',
  ball: 'origin',
  background: 'background',
  filter: FILTERS_KIND,
};

/**
 * The kind an atom's row is filed under, `ATOM_KINDS` naming a category by its id or one of the two kinds that are no
 * category. Anything else throws, so a mistyped id is caught as the module loads rather than heading a kind of its own.
 */
const atomKind = (name: string): string => {
  const filed = ATOM_KINDS[name];
  const kind = filed === RANGES_KIND || filed === FILTERS_KIND ? filed : categoryLabel(filed);

  if (kind === undefined) {
    throw new Error(`Atom ${name} has no kind in ATOM_KINDS, or one no category has.`);
  }

  return kind;
};

const ATOM_ROWS: readonly Entry[] = [...ATOMS.values()].map(({ name, label, aliases, help, rowHelp }) => ({
  row: {
    writes: `${name}()`,
    label,
    kind: atomKind(name),
    ...(rowHelp === undefined ? { help } : { help: rowHelp, helpOn: 'row' }),
    caret: name.length + 1,
  },
  aliases,
}));

const termRows = (category: Category): Entry[] =>
  category.terms.map(({ term, label, aliases, help }) => ({
    row: {
      writes: term,
      label,
      kind: category.label,
      ...(help !== undefined
        ? { help, helpOn: 'row' }
        : category.help !== undefined && { help: category.help, helpOn: 'kind' }),
    },
    aliases,
  }));

/**
 * Every row the catalogue offers, in its own order: the terms by category, then the ranges, the atoms, the named levels
 * and the slots. A word begun is offered the rows that match it equally well in this order, so the game's own terms
 * go ahead: `bu` offers Bug before the buddy levels.
 */
const CATALOGUE: readonly Entry[] = [
  ...CATEGORIES.flatMap(termRows),
  ...RANGE_ROWS,
  ...ATOM_ROWS,
  ...LEVEL_ROWS,
  ...SLOT_ROWS,
];

/** The ranges filed under a category, which go after its terms. */
const filedUnder = (category: Category) => RANGE_ROWS.filter(({ row }) => row.kind === category.label);

/**
 * The rows that are no category's terms, by the category they follow in the list of kinds: a reader after a CP or an IV
 * is looking where the appraisal's stars are, and one after a move in one slot where the moves and their types are.
 */
const FOLLOWING: Readonly<Record<string, readonly Entry[]>> = {
  appraisal: [...RANGE_ROWS, ...LEVEL_ROWS].filter(({ row }) => !CATEGORIES.some((one) => one.label === row.kind)),
  movetype: SLOT_ROWS,
};

/**
 * The categories by id in the order the list of kinds offers them, which is not `terms.js`'s: what is searched for most
 * goes first, and what reads together sits together. Status and the three readings of a type lead, the type being what
 * a raid or a battle is searched for by. The stars and the numbers follow, then what a Pokémon can do — evolve, Mega
 * Evolve or Dynamax, and its moves with their types — then where it came from and what the reader did with it, and
 * last what it is born with: where from, gender and size.
 */
const ORDER = [
  'status',
  'type',
  'weakto',
  'strongagainst',
  'rarity',
  'rocket',
  'appraisal',
  'evolution',
  'mega',
  'moves',
  'movetype',
  'origin',
  'background',
  'kept',
  'form',
  'generation',
  'gender',
  'size',
];

/**
 * The categories in `ORDER`, and any it leaves out after them, so that a category added to `terms.js` is still
 * offered.
 */
const ORDERED: readonly Category[] = [
  ...ORDER.flatMap((id) => CATEGORIES.filter((category) => category.id === id)),
  ...CATEGORIES.filter((category) => !ORDER.includes(category.id)),
];

/**
 * The kinds in the order a word not yet started is offered them, each with the rows filed under it: each category, the
 * ranges filed with it, then the kinds that read with it. The atoms go last in whichever kind they are filed under,
 * after the game's own rows, and `filter()` last of all.
 */
const BY_KIND: ReadonlyMap<string, readonly Completion[]> = [
  ...ORDERED.flatMap((category) => [...termRows(category), ...filedUnder(category), ...(FOLLOWING[category.id] ?? [])]),
  ...ATOM_ROWS,
].reduce((kinds, { row }) => {
  kinds.set(row.kind, [...(kinds.get(row.kind) ?? []), row]);

  return kinds;
}, new Map<string, Completion[]>());

/** How many of a kind's rows its own row names before it trails off. */
const PREVIEW = 3;

/**
 * A row for each kind, which is what a word not yet started is offered: twenty-odd rows where the catalogue is nearly
 * two hundred. Each names its first few rows, a kind called *Mega and Max* saying little until it is seen to hold
 * Can Mega Evolve and Can Dynamax.
 *
 * A kind of one row is that row instead, as Filters is `filter()`: a row opening a list of one would be a step that
 * shows nothing the row itself could not.
 */
const KINDS: readonly Completion[] = [...BY_KIND].map(([kind, rows]) =>
  rows.length === 1 && rows[0] !== undefined
    ? rows[0]
    : {
        writes: '',
        label: kind,
        kind: '',
        note: `${rows
          .slice(0, PREVIEW)
          .map((row) => row.label)
          .join(', ')}${rows.length > PREVIEW ? '…' : ''}`,
        opens: kind,
      },
);

/** The kinds as a word is matched with them, by name. One of a single row is that row, which `CATALOGUE` has. */
const KIND_ENTRIES: readonly Entry[] = KINDS.filter(({ opens }) => opens !== undefined).map((row) => ({ row }));

/** The row heading a kind's own rows, which goes back to the kinds. */
const BACK: Completion = { writes: '', label: 'All terms', kind: '', opens: '' };

/**
 * The rows a kind's row opens, under the row back to the kinds, or the kinds themselves for `''`. Nothing beside a row
 * of one kind, the heading over them already saying what they are.
 */
export const browse = (kind: string): Completion[] => (kind === '' ? [...KINDS] : [BACK, ...(BY_KIND.get(kind) ?? [])]);

/** Whether the rows are those of one open kind, under the row back to the kinds. */
export const inKind = (offered: readonly Completion[]) => offered[0]?.opens === '';

/** What is said under the name of an open kind: the help its terms share. */
export const kindHelp = (offered: readonly Completion[]) =>
  inKind(offered) ? offered.find(({ helpOn }) => helpOn === 'kind')?.help : undefined;

/**
 * The row the list draws a row's help on: itself, or, for help its kind shares, the first in the list with the same, so
 * the four sizes that `x` offers say it once. -1 where no row draws it.
 */
export function helpAt(offered: readonly Completion[], index: number) {
  const row = offered[index];

  if (row?.helpOn === 'row') {
    return index;
  }

  return row?.helpOn === 'kind' && !inKind(offered) ? offered.findIndex(({ help }) => help === row.help) : -1;
}

/** What is said under the list for the row the keyboard is on: its help, where the list does not draw it already. */
export function footerHelp(offered: readonly Completion[], active: number) {
  const row = offered[active];

  return row?.helpOn === undefined ? row?.help : undefined;
}

/** The text an entry answers to: what it writes, its label and its aliases, folded to lower case. */
const texts = ({ row, aliases }: Entry) =>
  [row.writes, row.label, ...(aliases ?? [])].map((text) => text.toLowerCase());

/**
 * How near the front an entry goes for what was typed: 0 where it writes exactly that, 1 where it does but still wants
 * a value, or where a text it answers to starts with it and its label has it too, 2 where only a text does, 3 where the
 * first word of one does, 4 where a later word does and 5 where it is only somewhere inside. A word starts after a
 * space or an operator's mark, so the `<` of `<dragon` does not hide the word behind it. `count` then offers Quantity,
 * which writes it, no later than Country Caught, `mega` Can Mega Evolve no later than Mega Level, which wants a number,
 * `gen` Gen 1 ahead of Unknown, which writes `genderunknown`, `dra` all four Dragon terms ahead of any later word, and
 * `raid` Remote Raid ahead of a label carrying the letters inside a word.
 */
function rank(entry: Entry, sought: string) {
  if (entry.row.writes === sought) {
    return entry.wants === undefined ? 0 : 1;
  }

  const all = texts(entry);

  if (all.some((text) => text.startsWith(sought))) {
    return entry.row.label.toLowerCase().includes(sought.replace(/^[<>@+#]/, '')) ? 1 : 2;
  }

  const worded = all.map((text) => text.split(/[\s<>@+#]+/).filter((word) => word !== ''));

  if (worded.some(([first]) => first?.startsWith(sought))) {
    return 3;
  }

  return worded.flat().some((word) => word.startsWith(sought)) ? 4 : 5;
}

/**
 * The rows a word is offered: a row per kind for a word not yet started, and otherwise the best few of the rows
 * matching it, each saying beside it which kind it is.
 *
 * Catalogue rows whose first word starts with what was typed come first, then the species that do, so `dra` offers the
 * Dragon type and then Dratini, and `char` Charmander ahead of First Charged Move. The filters, costumes and forms that
 * start with it are next (`called`). The rows with it at the start of a later word follow, then the species, the rows
 * and the names with it inside a word. The species list has its own floor of two letters, both `species.js`'s to keep.
 *
 * A kind goes among the rows by the same measure, after those it ties with, but is not found inside a word. It has the
 * species' floor of two letters, or the four kinds `m` starts would take half the list.
 *
 * A word starting with one of the `MARKED` marks asks for no species and is offered none. After a `#` the tags take
 * their place, all but Remote Trade, which is a term with a row already.
 */
export function completions(typed: string, owned: Owned = {}): Completion[] {
  const sought = typed.trim().toLowerCase();

  if (sought === '') {
    return browse('');
  }

  const matched = [...CATALOGUE, ...(sought.length < SHORTEST ? [] : KIND_ENTRIES)]
    .filter(({ row, aliases }) => wanted(sought, { label: row.label, term: row.writes, aliases }))
    .map((entry) => ({ row: entry.row, rank: rank(entry, sought) }))
    .filter(({ row, rank: at }) => row.opens === undefined || at < 5)
    .sort((a, b) => a.rank - b.rank);

  const ranked = (from: number, to: number) =>
    matched.filter((one) => one.rank >= from && one.rank <= to).map(({ row }) => row);

  const tagRows = (sought.startsWith('#') ? nearestFirst(owned.tag ?? [], sought.slice(1)) : [])
    .map((name) => ({ writes: `#${tagStart(name)}`, label: name, kind: 'Tag', ...cutHelp(name) }))
    .filter(({ writes }) => writes !== '#' && !IDS_BY_TERM.has(writes.toLowerCase()));

  const species = (MARKED.test(sought) ? [] : suggestions(sought)).map((offer): Completion => {
    const writes = speciesTerm(offer);

    return offer.family
      ? {
          writes,
          label: `${offer.name} (family)`,
          kind: 'Pokémon',
          help: `\`${writes}\` also matches its evolutions.`,
          helpOn: 'row',
        }
      : { writes, label: offer.name, kind: 'Pokémon' };
  });

  const names = called(sought, owned);
  const leading = (leads: boolean) => names.filter((one) => one.leads === leads).map(({ row }) => row);

  const rows: Completion[] = [
    ...ranked(0, 3),
    ...namedSpans(sought),
    ...tagRows,
    ...species.filter(({ label }) => starts(label, sought)),
    ...leading(true),
    ...ranked(4, 4),
    ...species.filter(({ label }) => !starts(label, sought)),
    ...ranked(5, 5),
    ...leading(false),
  ];

  return rows.slice(0, LIMIT).map((row) => (row.opens === undefined ? { ...row, note: row.kind } : row));
}

/**
 * As much of a tag's name as a search can hold, up to any of the game's punctuation. The game compares a tag as it is
 * written and finds it by its start, so `#PvP` finds one called `PvP:Great` where `#PvP Great` finds nothing.
 */
function tagStart(name: string) {
  const end = name.split('').findIndex(breaks);

  return (end === -1 ? name : name.slice(0, end)).trimEnd();
}

/** What the row of a tag cut short by `tagStart` says, since it finds more than the tag it is labelled with. */
const cutHelp = (name: string) =>
  tagStart(name) === name.trimEnd() ? {} : { help: `Finds every tag that starts with \`${tagStart(name)}\`.` };

/** The atoms whose names a word typed on its own is offered, with the kind said beside each. */
const BY_NAME = [
  ['filter', 'Filter'],
  ['costume', 'Costume'],
  ['form', 'Form'],
] as const;

/**
 * Whether a word typed on its own may be one of those names. Not a single letter or a word with one of the game's marks
 * in front, which asks for something else, nor a number, which is a dex number rather than the year of a costume.
 */
const mayName = (typed: string) => typed.length >= SHORTEST && !/^[#@<>+]|^[\d\s-]+$/.test(typed);

/**
 * The filters, costumes and forms with what was typed in their name, each written as the atom that finds it, as
 * `filter(Tradeable)` for `tradeable`, and once where two are written alike. One `leads` where any of the names it is
 * offered by starts with what was typed, as `alolan` does one of Alola's.
 */
const called = (sought: string, owned: Owned): { row: Completion; leads: boolean }[] =>
  !mayName(sought)
    ? []
    : BY_NAME.flatMap(([atom, kind]) => {
        const spellings = spellingsFor(atom, sought, owned);

        return distinct(nearestFirst(offeredFor(atom, owned), sought, spellings)).map(({ name }) => ({
          row: { writes: `${atom}(${atomValue(name)})`, label: name, kind },
          leads: spellings(name).some((one) => starts(one, sought)),
        }));
      });

/**
 * The names an atom's value can be completed from, beyond the species the dex always has: the costumes, forms,
 * nicknames, tags, countries, events, balls and backgrounds in the reader's export, by the atom that looks for each,
 * the ones on the most Pokémon first, and the filters' names under `filter`, which the page adds as it has no export to
 * come from. Where the rest of the query narrows an atom, the species of the Pokémon it finds are under `species`, in
 * place of the dex.
 */
export interface Owned {
  readonly species?: readonly string[];
  readonly costume?: readonly string[];
  readonly form?: readonly string[];
  readonly nickname?: readonly string[];
  readonly tag?: readonly string[];
  readonly country?: readonly string[];
  readonly event?: readonly string[];
  readonly ball?: readonly string[];
  readonly background?: readonly string[];
  readonly filter?: readonly string[];

  /**
   * What the Pokédex page calls the forms each form title is of: `Plant Cloak` for `Plant`, and both `Blue Flower` and
   * `Blue Plumage` for `Blue`.
   */
  readonly shown?: ReadonlyMap<string, ReadonlySet<string>>;
}

/**
 * The names, each with how many times it was met. Two that `oneName` has as one are spelt the way the first was met. A
 * name an atom could hold nothing of, as `!!!`, is left out.
 */
function distinct(names: readonly string[]) {
  const counts = new Map<string, { name: string; count: number }>();

  for (const name of names) {
    const key = oneName(name);
    const seen = counts.get(key);

    if (seen !== undefined) {
      seen.count += 1;
    } else if (atomValue(name) !== '') {
      counts.set(key, { name, count: 1 });
    }
  }

  return [...counts.values()];
}

/** Alphabetical order, with a number in a name counted as one: Spinda's `Pattern 2` before its `Pattern 10`. */
const { compare: alphabetically } = new Intl.Collator(undefined, { numeric: true });

/** The names on the rows, the one on the most rows first. */
const tally = (names: readonly string[]) =>
  distinct(names)
    .sort((one, other) => other.count - one.count || alphabetically(one.name, other.name))
    .map(({ name }) => name);

/** The names in alphabetical order. */
const alphabetical = (names: readonly string[]) =>
  distinct(names)
    .map(({ name }) => name)
    .sort(alphabetically);

/** What the Pokédex page calls the forms these Pokémon have, by form title. */
function shownBy(forms: readonly Pick<Row, 'dex' | 'species' | 'form'>[]) {
  const shown = new Map<string, Set<string>>();

  for (const { dex, species, form } of forms) {
    const name = dex === null || form === null ? null : formShown(dex, form);

    if (name !== null && species !== null && form !== null) {
      const title = formWords(species, form);

      shown.set(title, (shown.get(title) ?? new Set()).add(name));
    }
  }

  return shown;
}

/** What an export holds for the atoms that look for a name. */
export const ownedBy = (rows: readonly Row[]): Owned => ({
  costume: tally(rows.flatMap(wornTitles)),
  form: tally(
    rows.flatMap(({ species, form }) => (species === null || form === null ? [] : [formWords(species, form)])),
  ),
  shown: shownBy(rows),
  nickname: tally(rows.flatMap((row) => (row.nickname ? [row.nickname] : []))),
  tag: tally(rows.flatMap((row) => row.tags)),
  country: tally(rows.flatMap((row) => (row.country === null ? [] : [row.country]))),

  // Each event by its event title, which finds it as its key does, and two keys titled alike are one name.
  event: tally(rows.flatMap((row) => row.events.map(eventTitle))),
  ball: tally(rows.flatMap((row) => (row.ball === null || row.ball === 'none' ? [] : [row.ball]))),
  background: tally(rows.flatMap((row) => (row.backgroundName === null ? [] : [row.backgroundName]))),
});

/**
 * One way the game has for a Pokémon to look: a species in one of its forms, wearing one costume or none. With no
 * export open, an atom's values come from the guises the game master has, as they come from the Pokémon the export
 * holds with one, and what is worn is given as a `Row` gives it.
 */
interface Guise extends Pick<Row, 'costume' | 'costumeEvolves' | 'unknownForm'> {
  dex: number;
  species: string;
  family: string;
  form: string | null;
}

/** The guises of each game master, worked out the first time an atom needs them. */
const GUISES = new WeakMap<GameData, readonly Guise[]>();

/**
 * Every guise the game master has: each form that is not a costume, bare, and each costume on the form a Pokémon
 * wearing it is read as having, which `baseForm` says as it says it for the export. A costume is a costume form of its
 * species or one its artwork names (`costumeIcons`), which names those of the forms again. One with an `evolves` is no
 * form's, whatever its name: Pikachu's flowers have the one its scarf, a form, has. In dex order, so the species come
 * out in it.
 */
function guisesOf(data: GameData): readonly Guise[] {
  const known = GUISES.get(data);

  if (known !== undefined) {
    return known;
  }

  const byDex = new Map<number, Form[]>();

  for (const form of data.forms) {
    byDex.set(form.dex, [...(byDex.get(form.dex) ?? []), form]);
  }

  const guises: Guise[] = [];

  // A costume on the form `baseForm` puts it on, given the costume form where it is one.
  const wearing = (forms: readonly Form[], name: string, costumeForm: Form | null, costumeEvolves: boolean | null) => {
    const base = baseForm(forms, costumeForm);

    if (base !== null) {
      guises.push({ ...base, costume: [name], costumeEvolves, unknownForm: false });
    }
  };

  for (const forms of byDex.values()) {
    for (const form of forms) {
      if (!form.costume) {
        guises.push({ ...form, costume: [], costumeEvolves: null, unknownForm: false });
      } else if (form.form !== null) {
        wearing(forms, form.form, form, null);
      }
    }
  }

  for (const { dex, name, form: worn, evolves } of data.costumeIcons) {
    const forms = byDex.get(dex) ?? [];

    if (evolves !== null || !forms.some((form) => form.costume && form.form === name)) {
      wearing(worn === undefined ? forms : forms.filter(({ form }) => form === worn), name, null, evolves);
    }
  }

  GUISES.set(data, guises);

  return guises;
}

/** The marks that make a name something other than a species: a tag, a move, or a type it is weak or strong against. */
const MARKED = /^[#@<>]/u;

/**
 * Which of the guises the rest of the query allows. The game master answers a part asking about a species, a form, a
 * costume, a family or a dex number, and leaves every other part unsure, which rules nothing out: `shiny` narrows
 * nothing, there being no Pokémon to say which are shiny. Parts are joined the way the judge joins them.
 *
 * A name is read as the species it finds (`startsWord`), there being no nicknames or tags to read it as:
 * `pikachu & costume(` is offered Pikachu's costumes. A name that finds no species, such as `pvp`, could only be a
 * nickname or a tag, and narrows nothing.
 */
function allowing(rest: Node, guises: readonly Guise[]) {
  const families = new Map<string, ReadonlySet<string>>();

  // The families of the species starting with `start`, none where no species does.
  const startingWith = (start: string) => {
    let found = families.get(start);

    if (found === undefined) {
      found = new Set(guises.filter(({ species }) => starts(species, start)).map(({ family }) => family));
      families.set(start, found);
    }

    return found;
  };

  // The species a word finds, none where it finds no species.
  const speciesFound = remembered(
    (name) => new Set(guises.flatMap(({ species }) => (startsWord(species, name) ? [species] : []))),
  );

  const familiesCalled = remembered(
    (name) => new Set(guises.flatMap(({ species, family }) => (same(species, name) ? [family] : []))),
  );

  // In the family of the species named `name`, all of it, as `family("pikachu")` asks.
  const familyNamed = (name: string, guise: Guise): Answer => {
    const found = familiesCalled(name);

    return found.size === 0 ? null : found.has(guise.family);
  };

  const byName = (name: string, guise: Guise): Answer => {
    if (name.startsWith('+')) {
      const found = startingWith(name.slice(1));

      return found.size === 0 ? null : found.has(guise.family);
    }

    if (MARKED.test(name) || IDS_BY_TERM.has(name.toLowerCase())) {
      return null;
    }

    const reached = speciesFound(name);

    return reached.size === 0 ? null : reached.has(guise.species);
  };

  const leaf = (node: Leaf, guise: Guise): Answer => {
    if (node.kind === 'name') {
      return byName(node.text.trim(), guise);
    }

    if (node.kind === 'range') {
      if (node.id !== 'dex') {
        return null;
      }

      // An end left open is open, and two ends the wrong way round are the span `tree.ts` swaps them into.
      const { from, to } = node;
      const ends = [from ?? -Infinity, to ?? Infinity];

      return whole(node) || (guise.dex >= Math.min(...ends) && guise.dex <= Math.max(...ends));
    }

    if (node.kind !== 'atom') {
      return null;
    }

    // As `atoms.ts` judges the same atoms of a row, a quoted value wanting the whole name.
    const exact = quoted(node.value);
    const needle = () => textNeedle(exact ?? node.value);

    switch (node.name) {
      case 'species':
        return inSpecies(exact ?? node.value, guise.species, exact !== null);
      case 'form':
        return inForm(needle(), guise, exact !== null);
      case 'costume':
        return among(needle(), wornSpellings(guise), exact !== null);

      case 'family': {
        const kin = exact === null ? byName(`+${node.value}`, guise) : familyNamed(exact, guise);

        return kin && inLine(node.value, guise);
      }

      default:
        return null;
    }
  };

  const allows = (node: Node, guise: Guise): Answer => {
    if (!isGroup(node)) {
      const answer = leaf(node, guise);

      return answer === null ? null : answer !== node.negated;
    }

    // One part settles the group where it is a no to an `all` or a yes to an `any`, and an empty group asks nothing.
    const settles = node.junction === 'any';
    const answers = node.parts.map((part) => allows(part, guise));

    if (answers.includes(settles)) {
      return settles;
    }

    return answers.includes(null) ? null : answers.length === 0 || !settles;
  };

  return (guise: Guise) => allows(rest, guise) !== false;
}

/**
 * What an atom's value is offered from while no export is open: the costumes and forms of the guises the rest of the
 * query allows, in alphabetical order, every ball, Poké Ball first, and every background the game master names, which
 * the rest of the query never narrows, as a guise has no background. Where the rest rules a species out, the species
 * it allows as well, in dex order, in place of the whole dex. Nothing for nicknames, tags, countries and events, which
 * only an export can name, nor for costumes, forms and backgrounds until the game master has loaded.
 */
export function possible(data: GameData | null, rest: Node | null = null): Owned {
  const every = data === null ? [] : guisesOf(data);
  const kept = rest === null ? every : every.filter(allowing(rest, every));
  const species = distinct(kept.map((guise) => guise.species)).map(({ name }) => name);

  return {
    costume: alphabetical(kept.flatMap(wornTitles)),
    form: alphabetical(kept.flatMap((guise) => (guise.form === null ? [] : [formWords(guise.species, guise.form)]))),
    shown: shownBy(kept),
    ball: distinct(Object.values(BALLS)).map(({ name }) => name),
    background: alphabetical(Object.values(data?.backgroundNames ?? {})),
    ...(species.length < distinct(every.map((guise) => guise.species)).length && { species }),
  };
}

/**
 * What an atom's value is offered from where the rest of the query narrows it to these Pokémon: what `ownedBy` reads
 * off them, and their species, which an atom is otherwise offered the whole dex of. `family(…)` goes on offering the
 * dex, since a family reaches past the Pokémon found: `+charmander` finds a Charizard.
 */
export const keptBy = (rows: readonly Row[]): Owned => ({
  ...ownedBy(rows),
  species: tally(rows.flatMap((row) => (row.species === null ? [] : [row.species]))),
});

/** The names an atom's value is offered from: the dex for a species or a family, but where the rest has narrowed it. */
const offeredFor = (atom: string, owned: Owned) =>
  atom === 'family' || (atom === 'species' && owned.species === undefined)
    ? SPECIES_NAMES
    : (owned[atom as Exclude<keyof Owned, 'shown'>] ?? []);

/** The atoms whose value is matched against the start of a name, as the game's `#` and `+` match one. */
const BY_START: ReadonlySet<string> = new Set(['family', 'tag']);

/**
 * What a value written as one of `names` finds among them, plain and in quotes, by which `values` settles whether the
 * name is offered in quotes too.
 *
 * `findsMore` is whether the plain value finds others, which is when the row it is taken from wants an exact one beside
 * it: `form(a)` finds every form with an `a` in it, where `form(halloween 2017)` finds the one costume and so needs no
 * `"Halloween 2017"` under it. Read as `atoms.ts` reads the value, which looks for an event with the spaces and
 * underscores folded out, here among the event titles offered for the keys.
 *
 * `findsAlone` is whether the value in quotes finds no other, without which an exact row would not find what it says.
 * An exact value is compared as `same` compares one, its signs, spaces and accents folded away, so `"Ace%"` finds
 * `~Ace%` as well, but for a species' sign. A tag is compared as written but for the punctuation the brackets cannot
 * hold, so `"Trade"` finds `Trade!` as well. A country finds itself alone, as no two share a name.
 *
 * Most species find no other, so `findsMore` walks all thousand of them for each row offered, on every key typed. The
 * names are therefore folded ahead of the checks, and `sameValue`, which is slower still, is asked only of a name the
 * value finds.
 */
function findingAmong(atom: string, names: readonly string[]) {
  if (atom === 'tag') {
    const alike = sharedBy(names.map((name) => ({ name, comparedAs: [sameValue(name)] })));

    return {
      findsMore: (name: string) =>
        names.some((other) => startsAsWritten(other, tagStart(name)) && sameValue(other) !== sameValue(name)),
      findsAlone: (name: string) => !alike.has(sameValue(name)),
    };
  }

  if (atom === 'country') {
    return {
      findsMore: (name: string) => names.some((other) => other !== name && startsWord(other, name)),
      findsAlone: () => true,
    };
  }

  const byStart = BY_START.has(atom);
  const folds = byStart || atom === 'event' ? fold : folded;
  const reads = folds === folded ? readings : (name: string) => [fold(name)];
  const spellings = (name: string) =>
    atom === 'form'
      ? [...spellingsOf(name), ...otherNamesOf(name)]
      : atom === 'costume'
        ? titleSpellings(name)
        : [name];
  const all = names.map((name) => ({ name, texts: spellings(name).flatMap(reads) }));

  // A species' sign is its own, as `same` and `inSpecies` have it.
  const ofSpecies = atom === 'species' || atom === 'family';
  const reduce = ofSpecies ? foldKeepingSymbols : fold;

  // A name of signs alone folds to nothing, and is compared as typed.
  const exactly = (text: string, name: string) => reduce(text) || sameValue(name);

  const shared = sharedBy(
    all.map((one) => ({
      name: one.name,
      comparedAs: (ofSpecies ? [one.name] : one.texts).map((text) => exactly(text, one.name)),
    })),
  );

  return {
    findsMore: (name: string) => {
      const asked = folds(name);
      const value = sameValue(name);

      const finds = (other: (typeof all)[number]) =>
        asked === ''
          ? among(value, [other.name]) === true
          : other.texts.some((text) => (byStart ? text.startsWith(asked) : text.includes(asked)));

      return all.some(
        (other) => finds(other) && sameValue(other.name) !== value && !(ofSpecies && otherSign(other.name, name)),
      );
    },

    findsAlone: (name: string) => !shared.has(exactly(name, name)),
  };
}

/** What two names or more have in common of all that each is compared as in quotes. */
function sharedBy(names: readonly { name: string; comparedAs: readonly string[] }[]): ReadonlySet<string> {
  const met = new Map<string, string>();
  const shared = new Set<string>();

  for (const { name, comparedAs } of names) {
    for (const text of comparedAs) {
      const other = met.get(text);

      if (other === undefined) {
        met.set(text, name);
      } else if (oneName(other) !== oneName(name)) {
        shared.add(text);
      }
    }
  }

  return shared;
}

/**
 * The names a form is offered by while `typed` is what there is of one, given its form title: its spellings and, once
 * `inForm` finds it by that, its name on the Pokédex page.
 */
const formNames =
  (typed: string, { shown }: Owned) =>
  (title: string) => [
    ...spellingsOf(title),
    ...[...(shown?.get(title) ?? [])].filter((name) => startsShown(name, folded(typed))),
  ];

/**
 * What each name of an atom is offered by while `typed` is what there is of one: itself, for most atoms. A country is
 * offered by nothing where the atom would not find it, as Australia is not found by `us`.
 */
function spellingsFor(atom: string, typed: string, owned: Owned): (name: string) => readonly string[] {
  switch (atom) {
    case 'form':
      return formNames(typed, owned);
    case 'costume':
      return titleSpellings;
    case 'country':
      return (name) => (startsWord(name, typed) ? [name] : []);
    default:
      return (name) => [name];
  }
}

/**
 * The rows the value of an atom is offered, each closing the atom where it is still open and leaving the caret past
 * its `)`, the value being finished once it is taken. A species is written in lower case, as a name typed on its own
 * is, and the rest as the export spells them. With nothing typed every name is offered, which is how a reader finds
 * which costumes or tags they have.
 *
 * Under a name its value would also find others by, the same name in quotes, which finds it alone: `A`, then
 * `Only "A"`. A reader who has typed the opening quote is offered only those. A name whose value finds another even in
 * quotes, as `Ace%` does `~Ace%`, is offered in none, and nor is any under `filter(…)`, which always wants the whole
 * name.
 */
function values(word: Word & { atom: string }, owned: Owned): Completion[] {
  const kind = ATOMS.get(word.atom)?.label ?? word.atom;
  const typed = word.typed.trim();
  const quoting = /^["“”]/u.test(typed);
  const sought = word.atom === 'country' ? countryName(atomValue(typed)) : atomValue(typed);
  const names = offeredFor(word.atom, owned);
  const wantsExact = ATOMS.get(word.atom)?.exact === true && word.atom !== 'filter';
  const { findsMore, findsAlone } = findingAmong(word.atom, names);
  const spellings = spellingsFor(word.atom, sought, owned);

  const row = (value: string, label: string, help?: string): Completion => ({
    writes: word.closed ? value : `${value})`,
    label,
    kind,
    caret: value.length + 1,
    ...(help !== undefined && { help }),
  });

  // Two that are one name are offered once, the first met, as `distinct` keeps them in what an export holds.
  const offered = new Set<string>();

  return nearestFirst(names, sought, spellings)
    .slice(0, ['nickname', 'species', 'family'].includes(word.atom) ? MANY : Infinity)
    .flatMap((name) => {
      const plain = atomValue(name);

      if (plain === '' || offered.has(oneName(name))) {
        return [];
      }

      offered.add(oneName(name));

      const tag = word.atom === 'tag';
      const lower = word.atom === 'family' || word.atom === 'species';
      const value = tag ? tagStart(name) : lower ? plain.toLowerCase() : plain;
      const exact = row(
        `"${plain}"`,
        `Only "${name}"`,
        BY_START.has(word.atom) ? `Only ${name}, not names starting with it.` : `Only ${name}, not names holding it.`,
      );

      // Ahead of `findsMore`, which walks every name.
      const promised = wantsExact && findsAlone(name);

      // The brackets cannot hold the start of a tag that opens with punctuation or a quote, leaving its whole name.
      if (quoting || value === '' || /^["“”]/u.test(value)) {
        return promised ? [exact] : [];
      }

      const named = row(value, name, tag ? cutHelp(name).help : undefined);

      return promised && findsMore(name) ? [named, exact] : [named];
    });
}

/**
 * The rows the word at the caret is offered: the values of an atom, the kinds for a word not yet started where the
 * reader asked for them, and otherwise what `completions` finds.
 */
export function offers(word: Word | null, owned: Owned, asked: boolean): Completion[] {
  if (word === null) {
    return [];
  }

  if (word.atom !== undefined) {
    return values({ ...word, atom: word.atom }, owned);
  }

  if (word.view === 'group' || word.view === 'sort') {
    return viewRows(word.view, word.typed, word.listed ?? [], word.descending === true);
  }

  if (word.typed.trim() === '' && !asked) {
    return [];
  }

  const sought = word.typed.trim().toLowerCase();
  const keywords = word.view === 'keyword' ? KEYWORD_ROWS.filter(({ writes }) => writes.startsWith(sought)) : [];

  return word.inKeyword ? keywords : [...keywords, ...completions(word.typed, owned)];
}

/**
 * The rows that start a part of a view tail, offered for a word right after a `|`. Each leaves the caret where the
 * fields or the sort keys go, and the list goes on to them.
 */
const KEYWORD_ROWS: readonly Completion[] = [
  {
    writes: 'group by ',
    label: 'Group by',
    kind: 'Results',
    note: 'Results',
    help: 'Group the results, as the Group list does: `| group by species, form`.',
    helpOn: 'row',
  },
  {
    writes: 'sort by ',
    label: 'Sort by',
    kind: 'Results',
    note: 'Results',
    help: 'Put the results in order, lowest first, or highest first with a `!`: `| sort by pokedex, !cp`.',
    helpOn: 'row',
  },
];

/**
 * What Count says on its row, as it orders nothing until the results are grouped. Which groups go first is left to the
 * end of the row, as it turns round with a `!`.
 */
const COUNT_HELP = 'Orders the groups by how many they hold, while the results are grouped.';

/** The row for `NO_GROUPS`, which a group part takes in place of fields. */
const NO_GROUPS_ROW: Completion = {
  writes: NO_GROUPS,
  label: 'Nothing',
  kind: 'Group by',
  help: 'No groups, where a filter in the search would group the results.',
  helpOn: 'row',
};

/**
 * The fields a group part can name or the orders a sort part can, those it names already left out, that start with
 * what was typed: its word or any word of its label, so `shad` finds Shadow or purified. An order notes the way it will
 * run, low to high, or high to low after a `!`, since bare `shiny` putting the shiny ones last is not what it reads as.
 * A group part naming no field yet is offered `NO_GROUPS` too, last.
 */
function viewRows(part: 'group' | 'sort', typed: string, listed: readonly string[], descending: boolean): Completion[] {
  const entries = (part === 'group' ? GROUP_FIELDS : SORTS).filter(({ id }) => !listed.includes(id));
  const kind = part === 'group' ? 'Group by' : 'Sort by';
  const nothing = part === 'group' && listed.length === 0 && starts(NO_GROUPS, typed) ? [NO_GROUPS_ROW] : [];

  return [
    ...entries
      .filter((entry) => [viewWord(entry), ...entry.label.split(/\s+/u)].some((one) => starts(one, typed)))
      .map((entry) => ({
        writes: viewWord(entry),
        label: entry.label,
        kind,
        ...('ways' in entry && { note: entry.ways[Number(descending === entry.rising)] }),
        ...(entry.id === 'count' && { help: COUNT_HELP, helpOn: 'row' as const }),
      })),
    ...nothing,
  ];
}

/** The phrase the word is, where it is one still wanting its number or its move: `cp`, `attack` or `@1`. */
const unfinished = (text: string, word: Word | null) =>
  word === null || word.atom !== undefined || word.view === 'group' || word.view === 'sort'
    ? undefined
    : UNFINISHED.get(inGameWords(text.slice(word.start, word.end)).toLowerCase());

/**
 * What the value the caret is at looks like, where no row is offered for it: between an atom's brackets, what a value
 * of an IV or a date looks like, or that a name is wanted, and on a range's phrase or a move slot, that a number or a
 * move goes with it. Said where the reader is about to type it, rather than in a paragraph under the box, so a reader
 * who took the CP row is told a number goes after it.
 */
export const hint = (text: string, word: Word | null) =>
  word?.atom === undefined ? unfinished(text, word) : ATOMS.get(word.atom)?.help;

/** Whether a character ends a word, which is any of the game's punctuation and nothing else. */
const breaks = (character: string | undefined) => character !== undefined && Object.hasOwn(PUNCTUATION, character);

const space = (character: string | undefined) => character !== undefined && /\s/.test(character);

/** The word the caret is in, and the part of it in front of the caret. */
export interface Word {
  start: number;
  end: number;
  typed: string;

  /** The atom whose value the word is, for a caret between an atom's brackets. */
  atom?: string;

  /** Whether that atom has its `)`, which a row then leaves where it is rather than writing. */
  closed?: boolean;

  /**
   * Where the word sits in a view tail: `keyword` right after a `|`, where a part could start, and `group` or `sort`
   * after a part's keyword, where a field or a sort key goes.
   */
  view?: 'keyword' | 'group' | 'sort';

  /** The fields a group part already names, or the orders a sort part does, which its rows leave out. */
  listed?: readonly string[];

  /** Whether a `!` is in front of the order a sort part is naming, which runs it from high to low. */
  descending?: boolean;

  /**
   * Whether the word is a part's keyword as written already, which runs only to the keyword's end and is offered only
   * the keywords: any other row would replace it as far as the word runs, fields and order and all.
   */
  inKeyword?: boolean;

  /** What goes in front of a row taken, for a word at the end of a search with a joiner `Waiting`. */
  joiner?: string;
}

/**
 * The joiner waiting at the end of a search for the next term: ` & ` after `shiny`, so a box opened on it or a `shiny`
 * taken from the list has no `&` after it until a second term goes in.
 */
export interface Waiting {
  /** Empty in a box that opened with no search, which wants nothing in front of its first term. */
  joiner: string;

  /** The search the joiner goes in after, and what is behind it: the view tail, where there is one. */
  front: string;
  rest: string;

  /**
   * Whether the search ends in a row taken, which is all of its term: a letter after a `#keep` taken starts another,
   * where one after a `#keep` typed could be the next of a longer tag.
   */
  taken?: boolean;
}

/**
 * The atom the caret is in, if any, which it is out of once behind the `)`. Found through `words`, as the tints find
 * it, so the two cannot disagree about where one ends.
 */
const atomAt = (text: string, caret: number) =>
  words(text).find(
    ({ start, end, leaf, closed }) => leaf.kind === 'atom' && start < caret && (closed ? caret < end : caret <= end),
  );

/**
 * Whether the caret is where a value is still to be typed: between the brackets of an atom with nothing in them yet,
 * which is where taking an atom's row leaves it, or on a range's phrase or a move slot with nothing after it, which is
 * where taking one of their rows does. The page's read on a pause waits while this holds, or it would say the atom
 * needs a value, or read `cp` as a nickname, before the reader has had a chance to type one.
 *
 * Only between the brackets: a caret on the name or past the `)` has moved on from the value, and an `iv()` typed whole
 * and left that way is read on the pause as it always was.
 */
export function awaiting(text: string, caret: number) {
  const word = wordAt(text, caret);

  // A field or a sort key half typed would otherwise be read as a name, and the view tail it belongs to as search.
  if (word?.view === 'group' || word?.view === 'sort') {
    const typed = text.slice(word.start, word.end);

    return word.view === 'group'
      ? groupFieldOf(typed) === undefined && !namesNoGroups(typed)
      : sortKeyOf(typed) === undefined;
  }

  // `wordAt` says where an atom's value runs, so the two cannot disagree about what is between its brackets.
  return word?.atom === undefined
    ? unfinished(text, word) !== undefined
    : text.slice(word.start, word.end).trim() === '';
}

/**
 * The word the caret is in: the run of text between two pieces of punctuation, without the spaces either side of it.
 * The caret is never left outside it, but between a `!` and the bracket or the atom it rules out (`endOf`), so a caret
 * in the spaces after `&` is at the start of an empty word, and a caret after `dra ` is in a word running up to it.
 *
 * `typed` is only what is in front of the caret, which is what a reader has typed so far; taking a row replaces the
 * whole word, so a caret put back into the middle of `dragon` swaps all of it.
 *
 * **A caret between an atom's brackets is in its value**, which runs from the `(` to the `)`. `parse.js` reads
 * `costume(go` whole, the `(` and any comma in it being the atom's rather than the query's, so cutting at them here
 * would offer `dragon` for `go` and write `costume(dragon`. A caret on the atom's name is in no word at all.
 *
 * An atom with no `)` yet runs to the end of the text, the clauses after it included, so there the value is only the
 * run up to the first piece of punctuation, without the spaces in front of it, and a caret past that is in no word.
 * Taking a row then closes the atom and keeps `& shiny` after `species(pi & shiny`, where swapping the atom's whole
 * reach would have dropped it.
 */
export function wordAt(text: string, caret: number): Word | null {
  const here = atomAt(text, caret);

  if (here !== undefined) {
    const { leaf, closed } = here;

    if (leaf.kind !== 'atom') {
      return null;
    }

    const from = here.start + leaf.name.length + 1;
    let to = closed ? here.end - 1 : from;

    if (!closed) {
      while (to < here.end && !breaks(text[to])) {
        to += 1;
      }

      if (caret > to) {
        return null;
      }

      while (to > caret && space(text[to - 1])) {
        to -= 1;
      }
    }

    return caret >= from ? { start: from, end: to, typed: text.slice(from, caret), atom: leaf.name, closed } : null;
  }

  let start = caret;

  while (start > 0 && !breaks(text[start - 1])) {
    start -= 1;
  }

  while (start < caret && space(text[start])) {
    start += 1;
  }

  const end = endOf(text, start, caret);

  return inTail(text, { start: Math.min(start, end), end, typed: text.slice(start, caret) }, caret);
}

/**
 * Where the word starting at `start` ends, for a caret inside it or in front of it. In front of a `!`, that takes in
 * the `!` and the word it rules out. In front of a bracket or an atom, with a `!` or without, it takes in nothing, and
 * the row taken goes in ahead of it (`joinerBehind`). A `!` in front of the caret there is the bracket's or the atom's,
 * so the empty word is in front of that.
 */
function endOf(text: string, start: number, caret: number) {
  const nots = start === caret ? /^[\s!]*!/.exec(text.slice(caret)) : null;
  let end = caret + (nots?.[0].length ?? 0);

  while (end < text.length && !breaks(text[end])) {
    end += 1;
  }

  if (start === caret && text[end] === '(') {
    return text.slice(0, caret).replace(/![\s!]*$/, '').length;
  }

  while (end > caret && space(text[end - 1])) {
    end -= 1;
  }

  return end;
}

/**
 * The box's text and caret once one character is typed, given the text before it and the text and caret after. An
 * atom's row writes both its brackets, so a character typed right in front of a `)` can step over it, as in an editor
 * that closes brackets by itself. Anything else stays as typed.
 *
 * A `)` only moves the caret past the one there where every bracket is closed already, as another would have no `(` to
 * close. With one still open it goes in, so `iv(40)` typed by hand inside `(shiny & )` leaves the group its own `)`.
 *
 * An `&` or a `,` goes in after an atom's `)`, as an atom refuses both in its value. With no value yet it stays between
 * the brackets, where the value is still to be typed. An atom refuses a `:` too, but it stays, as a reader typing
 * `species(Type: Null)` means it for the name.
 */
export function steppedOver(before: string, text: string, caret: number) {
  const at = caret - 1;
  const typed = text[at] ?? '';

  if (before[at] !== ')' || text !== before.slice(0, at) + typed + before.slice(at)) {
    return { text, caret };
  }

  // An atom never closed runs to the end of the text, so only the last word can be one.
  if (typed === ')' && unclosed(before) === 0 && words(before).at(-1)?.closed !== false) {
    return { text: before, caret };
  }

  const word = wordAt(before, at);

  if (
    (typed === '&' || typed === ',') &&
    word?.closed &&
    word.end === at &&
    before.slice(word.start, at).trim() !== ''
  ) {
    return { text: before.slice(0, caret) + typed + before.slice(caret), caret: caret + 1 };
  }

  return { text, caret };
}

/**
 * The word as a view tail reads it, where it is in one. The text after the `|` in front of it is a part being typed:
 * a word with nothing but spaces between it and the `|` could start one, and past a part's keyword it is a field or an
 * order, starting after the keyword rather than at the `|`. Read as typed rather than as `tailOf` reads a finished
 * tail, which `| group by spe` is not yet, but with the punctuation `tailOf` refuses refused here too.
 */
function inTail(text: string, word: Word, caret: number): Word {
  // `lastIndexOf` reads a start of -1 as 0, which would find a `|` the text starts with in front of a caret before it.
  const bar = caret === 0 ? -1 : text.lastIndexOf('|', caret - 1);

  // A `|` inside a bracket is never a tail's, `tailOf` reading one only off the end of the whole text.
  if (bar === -1 || unclosed(text.slice(0, bar)) > 0) {
    return word;
  }

  const next = text.indexOf('|', caret);
  const close = next === -1 ? text.length : next;
  const keyword = VIEW_PART.exec(text.slice(bar + 1, close));
  const from = bar + 1 + (keyword?.[0].length ?? 0);
  const part = keyword?.[1]?.toLowerCase();

  if (keyword === null || caret < from || (part !== 'group' && part !== 'sort')) {
    if (text.slice(bar + 1, word.start).trim() !== '') {
      return word;
    }

    // The word runs on past spaces, so in a keyword it would take the fields or the keys after it along with it.
    return keyword === null ? { ...word, view: 'keyword' } : { ...word, end: from, view: 'keyword', inKeyword: true };
  }

  if (!plainValue(part, text.slice(from, close))) {
    return word;
  }

  // The fields or orders on either side of the word, the word itself being what the reader is choosing again.
  const start = Math.max(word.start, from);
  const end = endOf(text, start, caret);
  const listed = [text.slice(from, start), text.slice(end, close)]
    .flatMap((side) => side.split(','))
    .map((one) => (part === 'group' ? groupFieldOf(one) : sortKeyOf(one)?.by))
    .filter((one) => one !== undefined);

  const descending = part === 'sort' && text.slice(from, start).split(',').at(-1)?.trim() === '!';

  return { start, end, typed: text.slice(start, caret), view: part, listed, descending };
}

/**
 * What goes behind a row taken in place of a word where a `!`, a bracket or an atom comes next, which it would run on
 * to: a comma where one is in front of the word, so that the row joins the same list, and an `&` anywhere else.
 */
function joinerBehind(text: string, { start, end, atom, inKeyword }: Word) {
  const next = text[beside(text, end, 1)];

  if (atom !== undefined || inKeyword === true || next === undefined || next === ')' || JOINERS.includes(next)) {
    return '';
  }

  const joiner = joinerBeside(/[^\s!](?=[\s!]*$)/.exec(text.slice(0, start))?.[0]);

  return space(text[end]) ? joiner : `${joiner} `;
}

/** A comma beside a comma, or what the game reads as one, and an `&` beside anything else. */
const joinerBeside = (character = '') => (PUNCTUATION[character] === 'any' ? ',' : ' &');

/**
 * The text with a row taken in place of a word, what was written there and from where, and where the caret goes after
 * the row. Behind a `)`, which the row would run on to, it is joined to the bracket or the atom that closes there: by a
 * comma where one comes next, so that it joins the same list, and by an `&` anywhere else, ahead of any `!` on it.
 */
export function taken(text: string, word: Word, completion: Completion) {
  const nots = /\)([\s!]*)$/.exec(text.slice(0, word.start))?.[1];
  const start = word.start - (nots?.length ?? 0);
  const next = text[beside(text, word.end, 1)];
  const joiner = nots === undefined ? (word.joiner ?? '') : `${joinerBeside(next)} ${nots.trim()}`;
  const written = joiner + completion.writes + joinerBehind(text, word);

  return {
    text: text.slice(0, start) + written + text.slice(word.end),
    start,
    written,
    caret: start + joiner.length + (completion.caret ?? completion.writes.length),
  };
}

/** The range a row taken is of, by what it writes and its label, as two ranges both write `hp`. */
const rangeTaken = (row: Completion) =>
  RANGE_ROWS.find((range) => range.row.writes === row.writes && range.row.label === row.label);

/**
 * What the number after a range's row looks like, for once the row is taken. `hint` says it of any phrase but one that
 * reads as a search without its number, as `count` and `mega` do.
 */
export const numberAfter = (row: Completion) => rangeTaken(row)?.wants;

/**
 * What waits once `row` was taken and left `text` with the caret at `caret`: an `&`, so that the next term typed is one
 * of its own, as it is after *Type to add*. Null in the middle of a search or in its view tail, and after a range's
 * row, as a number goes after it: `mega` takes one as `cp` does, though it reads as a search without.
 */
export function waitingAfter(text: string, caret: number, row: Completion): Waiting | null {
  const { start } = tailOf(text);

  if (caret > start || text.slice(caret, start).trim() !== '' || rangeTaken(row) !== undefined) {
    return null;
  }

  return { joiner: ' & ', front: text.slice(0, caret), rest: text.slice(caret).trimEnd(), taken: true };
}

/** The characters that join two parts of a query, `&` and `,` and the others the game reads as they do. */
const JOINERS = Object.keys(PUNCTUATION).filter((key) => PUNCTUATION[key] === 'all' || PUNCTUATION[key] === 'any');

/**
 * Whether the caret starts a new clause: nothing typed yet, with an `&` or a comma (or another joiner) in front of it,
 * spaces allowed between. Typing a joiner is how a reader says they want another term, so the page offers the kinds
 * there as it does in an empty box, where an empty word anywhere else waits for the reader to ask.
 */
export function startsClause(text: string, caret: number) {
  const word = wordAt(text, caret);

  if (word === null || word.atom !== undefined || word.typed.trim() !== '') {
    return false;
  }

  let at = caret;

  while (at > 0 && space(text[at - 1])) {
    at -= 1;
  }

  return JOINERS.includes(text[at - 1] ?? '');
}

/** Where the first character other than a space is, from `from` stepping by `step`. */
function beside(text: string, from: number, step: 1 | -1) {
  let at = from;

  while (space(text[at])) {
    at += step;
  }

  return at;
}

/** Where the joiner nearest `from` stepping by `step` is, past spaces only, or -1 where something else comes first. */
function joinerFrom(text: string, from: number, step: 1 | -1) {
  const at = beside(text, from, step);

  return JOINERS.includes(text[at] ?? '') ? at : -1;
}

/**
 * The text without what a reader left half way on the way to another word, which says nothing yet: the joiner at its
 * end, as `shiny &` is the query `shiny` half way to being a longer one rather than a mistake to refuse, and a range's
 * phrase or a move slot with no number or move after it, as a `cp` taken from the list and never given one would
 * otherwise be read as a nickname. Such a word goes with the joiner that ties it to the rest, the one in front unless
 * the one after binds it tighter, and its `!`.
 *
 * A view tail stays as it is, so `shiny & | sort by cp` is `shiny | sort by cp`. A search that finishing would end in
 * one stays as typed, as `shiny | sort by cp &` does, since `readBox` reads its last part as the name search it is.
 */
export function finished(text: string) {
  const { start } = tailOf(text);
  const { kept: done } = finishedSearch(text.slice(0, start));
  const search = tailOf(done).parts.length === 0 ? done : text.slice(0, start).trim();

  return [search, text.slice(start).trim()].filter((part) => part !== '').join(' ');
}

/**
 * What the Search box's text comes to: the search in front of the view tail, finished and read as the game's own
 * searches are, and what the tail says. The tail is found on the text as typed, since finishing can turn a part it
 * refused into one, as `| group by species & |` would be without its `&`. A text holding only a tail reads as no tree
 * and no error, as an empty one does. `leftOut` is each phrase and move slot that finishing took out, once each.
 *
 * `spelt` is what the page makes of the names typed (`speltOut`), one of which can be a filter's.
 */
export function readBox(text: string, spelt = (node: Node) => node): Read & { said: Partial<View>; leftOut: string[] } {
  const { start, said } = tailOf(text);
  const front = text.slice(0, start);
  const { kept, leftOut } = finishedSearch(front);
  const refused = signRefused(front);
  const { tree: typed, error } = refused === null ? read(kept, true) : { tree: null, error: refused };

  return { tree: typed === null ? null : spelt(typed), error, said, leftOut };
}

/** Each species' name as a row writes it, by its fold, and null where two fold alike, as both Nidoran do. */
const SPELLINGS = new Map<string, string | null>();

for (const name of SPECIES_NAMES) {
  SPELLINGS.set(fold(name), SPELLINGS.has(fold(name)) ? null : name.toLowerCase());
}

/** A species' name as the game spells it, or the text as it is where it is spelt so already or is no whole name. */
function asSpelt(text: string) {
  const name = SPELLINGS.get(fold(text)) ?? text;

  return name === text.toLowerCase() ? text : name;
}

/** Letters, digits and spaces alone, as `fold` drops any sign and would have `@ Fire`, `< Fire` and `"fire"` be one. */
const PLAIN = /^[\p{Letter}\p{Mark}\p{Number} ]+$/u;

/**
 * What each row that is a search by itself puts in the box, by its name folded: `#` for Tagged and `buddy5` for Best
 * Buddy. Those are the terms and the named levels, as a range or an atom taken still wants its value.
 */
const BY_ROW_NAME: ReadonlyMap<string, Leaf> = new Map(
  [...CATEGORIES.flatMap(termRows), ...LEVEL_ROWS]
    .filter(({ row }) => PLAIN.test(row.label))
    .flatMap(({ row }) => words(row.writes).map(({ leaf }) => [fold(row.label), leaf] as const)),
);

/** The filter of `named` whose whole name was typed, as `filter(…)` reads names, where no species goes by it too. */
function filterNamed(typed: string, named: readonly string[]): Leaf | undefined {
  const name = mayName(typed) ? named.find((filter) => sameName(filter, typed)) : undefined;

  return name === undefined || SPECIES_NAMES.some((species) => sameName(species, name))
    ? undefined
    : { kind: 'atom', name: FILTER, value: atomValue(name), negated: false };
}

/**
 * What the row whose whole name was typed puts in the box, where there is one: a term's or a level's before that of one
 * of the filters `named`.
 */
const rowNamed = (typed: string, named: readonly string[] = []) =>
  (PLAIN.test(typed) ? BY_ROW_NAME.get(fold(typed)) : undefined) ?? filterNamed(typed, named);

/** Whether a nickname in the export starts with a word or a tag is it, as the game finds those by it. */
export const isOwn = (typed: string, rows: readonly Pick<Row, 'nickname' | 'tags'>[]) =>
  rows.some(
    ({ nickname, tags }) =>
      (nickname !== null && startsAsWritten(nickname, typed)) ||
      tags.some((tag) => tag.toLowerCase() === typed.toLowerCase()),
  );

/**
 * A word that is the whole name of a row as the row itself, so typing `tagged` asks what taking Tagged does. One of the
 * reader's own nicknames or tags is left as the name it is.
 */
function asRow(leaf: Leaf, rows: readonly Row[], named: readonly string[] = []): Leaf {
  if (leaf.kind !== 'name') {
    return leaf;
  }

  const row = rowNamed(leaf.text, named);

  return row === undefined || isOwn(leaf.text, rows) ? leaf : { ...row, negated: leaf.negated };
}

/**
 * A typed search with each row typed by its name as that row (`asRow`), and each species' name spelt as the game spells
 * it: `mrmime`, `flabebe` and `+hooh` find the species on the page, which folds the names it compares, and Copy would
 * write a name the game does not know. A word stays as typed where it is one of the reader's own (`isOwn`).
 */
export function speltOut(node: Node, rows: readonly Row[], named: readonly string[] = []): Node {
  if (isGroup(node)) {
    return { ...node, parts: node.parts.map((part) => speltOut(part, rows, named)) };
  }

  // `family(…)` is copied as a `+` and its value.
  if (node.kind === 'atom' && node.name === 'family' && quoted(node.value) === null) {
    return { ...node, value: asSpelt(node.value) };
  }

  const leaf = asRow(node, rows, named);

  if (leaf.kind !== 'name' || MARKED.test(leaf.text)) {
    return leaf;
  }

  if (leaf.text.startsWith('+')) {
    return { ...leaf, text: `+${asSpelt(leaf.text.slice(1))}` };
  }

  return isOwn(leaf.text, rows) ? leaf : { ...leaf, text: asSpelt(leaf.text) };
}

/** Where the `!`s in front of `at` start, spaces allowed after each, or `at` where there are none. */
function notsBefore(text: string, at: number): number {
  const not = beside(text, at - 1, -1);

  return text[not] === '!' ? notsBefore(text, not) : at;
}

/** `finished` for the search alone, the text in front of any view tail, and what it took out. */
function finishedSearch(text: string) {
  const leftOut = new Set<string>();
  let kept = text;

  for (const { start, end } of words(text).reverse()) {
    // `buddy` is a whole search too, being the name of a level as well as the phrase each level is written with.
    if (unfinished(kept, { start, end, typed: '' }) === undefined || rowNamed(kept.slice(start, end)) !== undefined) {
      continue;
    }

    // With a bracket after it, as in `cp(1500-2500)`, it has its number, only not the way it is written. Dropped, it
    // would leave a dex number, where the parser says how to write it.
    if (kept[beside(kept, end, 1)] === '(') {
      continue;
    }

    leftOut.add(kept.slice(start, end).toLowerCase());

    let from = notsBefore(kept, start);
    let to = end;

    // Alone in brackets, it takes them with it, and their `!`s, as `()` on its own is a query the box refuses.
    for (
      let open = beside(kept, from - 1, -1), close = beside(kept, to, 1);
      kept[open] === '(' && kept[close] === ')';
    ) {
      from = notsBefore(kept, open);
      to = close + 1;
      open = beside(kept, from - 1, -1);
      close = beside(kept, to, 1);
    }

    const front = joinerFrom(kept, from - 1, -1);
    const back = joinerFrom(kept, to, 1);

    // A comma binds tighter than an `&`, so `shiny & cp, lucky` is `shiny & (cp, lucky)`: between the two, the comma
    // goes with the word and the `&` stays, or the rest would widen into `shiny, lucky`.
    const takesBack =
      back !== -1 &&
      (front === -1 || (PUNCTUATION[kept[back] ?? ''] === 'any' && PUNCTUATION[kept[front] ?? ''] === 'all'));
    const before = takesBack ? -1 : front;
    const after = takesBack ? back : -1;
    to = after === -1 ? to : after + 1;

    while (after !== -1 && space(kept[to])) {
      to += 1;
    }

    kept = kept.slice(0, before === -1 ? from : beside(kept, before - 1, -1) + 1) + kept.slice(to);
  }

  let last = kept.length;

  while (last > 0 && (JOINERS.includes(kept[last - 1] ?? '') || space(kept[last - 1]))) {
    last -= 1;
  }

  return { kept: kept.slice(0, last), leftOut: [...leftOut].reverse() };
}

/** Why `readBox` left out a range's phrase or a move slot, for the line under the box that says so. */
export function whyLeftOut(phrase: string) {
  const range = RANGES.find((one) => spanned(one, '') === inGameWords(phrase));
  const needs =
    range === undefined ? 'a move after it' : `a number, as in \`${spanned(range, `${bounded(100, range)}`)}\``;

  return `\`${phrase}\` needs ${needs}, so it was left out.`;
}

/**
 * What to type for a span that `range` has no such number for, and what that asks for: an IV as its own number rather
 * than its bar, the HP that `100hp` may be or the month that `year2026-12` is. Undefined where nothing asks for it, as
 * nothing does for `600hp`: `hp600` would be read as another number in its turn.
 */
function insteadOf(range: Range, span: string) {
  const iv = ATOMS.get(NATIVE.find(({ pill }) => pill.kind === 'range' && pill.id === range.id)?.atom ?? '');
  const month = span.replace(/-(?=\d$)/, '-0');

  return [
    ...(iv === undefined ? [] : [{ asks: `the ${iv.label} itself`, typed: `${iv.name}(${span})` }]),
    ...(range.id === 'ivhp' ? [{ asks: 'its HP', typed: `hp${span}` }] : []),
    ...(range.id === 'year' && /^\d+-\d+$/.test(month) ? [{ asks: 'one month', typed: `caught(${month})` }] : []),
  ].find(({ typed }) => read(typed).tree !== null && whyChanged(typed).length === 0);
}

/**
 * What the line under the box says of each span typed with a number its range does not go to, which `bounded` reads as
 * the nearest one it does: what the span was read as, and what to type for the number itself.
 */
export function whyChanged(text: string): string[] {
  const said = words(text.slice(0, tailOf(text).start)).map(({ start, end, leaf }) => {
    const range = leaf.kind === 'range' ? RANGES_BY_ID.get(leaf.id) : undefined;
    const typed = text.slice(start, end);
    const span = range && spanOf(inGameWords(typed), range);

    if (!range || !span) {
      return '';
    }

    const numbers = [span.low, span.opened ? undefined : span.high];

    if (numbers.every((one) => one === undefined || bounded(Number(one), range) === Number(one))) {
      return '';
    }

    // Only the three IVs have a suffix.
    const limits =
      range.suffix === undefined
        ? `The numbers for ${range.label} run from ${range.min ?? 0} to ${range.max} here`
        : 'IVs count in bars from 0 to 4';
    const instead = insteadOf(range, span.text);

    // What `insteadOf` answers is a function or a span, never a `filter(…)`, so there is no filter to hand over.
    const copied = instead && copiesAs(instead.typed, new Map());

    return [
      `${limits}, so \`${typed}\` was read as \`${leafText(leaf)}\`.`,
      instead && ` For ${instead.asks}, type \`${instead.typed}\``,
      instead && (copied === null ? ', which works on this page only.' : '.'),
    ].join('');
  });

  return [...new Set(said)].filter((one) => one !== '');
}

/**
 * The text ready for one more clause: an `&` after what is there, or nothing to type after where nothing is, or only a
 * space after a search `finished` kept with the joiner it ends in.
 */
export function joined(text: string) {
  const done = finished(text);

  if (done === '') {
    return '';
  }

  return JOINERS.includes(done.at(-1) ?? '') ? `${done} ` : `${done} & `;
}

/**
 * Whether the text ends in a finished pill or group: a term, a range with its number, an atom or a group with its `)`.
 * A name is finished only where it is a whole species or the whole name of a row, since any other could have its next
 * letter still to come, as `pika` does.
 */
function endsFinished(text: string, named: readonly string[]) {
  const last = words(text).at(-1);

  if (last === undefined || last.end < text.length) {
    return text.endsWith(')');
  }

  const { leaf, closed } = last;

  if (leaf.kind !== 'name') {
    return closed !== false;
  }

  const species = !MARKED.test(leaf.text) && SPECIES_NAMES.some((name) => fold(name) === fold(leaf.text));

  return species || rowNamed(leaf.text, named) !== undefined;
}

/** Whether a character typed after a clause goes on with it: any punctuation but `!` and `(`, which start another. */
const goesOn = (character: string) => breaks(character) && !['!', '('].includes(character);

/**
 * What goes in front of `added` where it is typed or pasted at the end of the search `front`: an `&` where it starts
 * another clause, making up the spaces around it that are not there already, and nothing where it goes on with the last
 * one. A digit right after a number or a `-` goes on with it, `cp1500-` being half way to `cp1500-2000`, and so does a
 * `(` right after an atom's name, as in `costume(holiday)`, but not where the last clause is `done`, as one from a row
 * taken is.
 *
 * Any other punctuation is the reader's own way to go on, so ` & pikachu` is left as they type it. Spaces alone could
 * have either after them, so they say nothing yet (`stillWaits`).
 */
export function joinerFor(front: string, added: string, done = false, named: readonly string[] = []) {
  const first = added.trimStart()[0];

  if (first === undefined || first === '-' || goesOn(first)) {
    return '';
  }

  const sameWord =
    (/[\d-]$/.test(front) && /^\d/.test(added)) ||
    (added.startsWith('(') && isAtomName(front.slice(words(front).at(-1)?.start)));

  if (!done && (!endsFinished(front.trimEnd(), named) || sameWord)) {
    return '';
  }

  return `${space(front.at(-1)) ? '' : ' '}&${space(added[0]) ? '' : ' '}`;
}

/**
 * What of a waiting joiner goes in at `caret`, in a box whose text it is waiting in: all of it right after the search,
 * all but the space it starts with after spaces, and nothing anywhere else.
 */
export function joinerAt(waiting: Waiting | null, text: string, caret: number) {
  if (waiting === null || caret < waiting.front.length || text.slice(waiting.front.length, caret).trim() !== '') {
    return '';
  }

  return caret === waiting.front.length ? waiting.joiner : waiting.joiner.trimStart();
}

/**
 * What goes in front of `added` where it starts another clause though the caret is past the view tail the box opened
 * with, where a press after the end of the text or End puts it. It then goes in at the end of the search instead, as
 * `| group by family` can only go on with another field or part. An `&` typed there is the waiting joiner's own, so it
 * takes only the space in front of it. Null where it stays at the caret: a `,` or a `|` goes on with the tail, as does
 * any mark that starts no clause.
 */
export function joinerPast(waiting: Waiting | null, text: string, caret: number, added: string) {
  const [first] = added.trimStart();

  if (
    waiting === null ||
    waiting.rest === '' ||
    caret < text.trimEnd().length ||
    first === undefined ||
    (first !== '&' && goesOn(first))
  ) {
    return null;
  }

  const joiner = first === '&' ? waiting.joiner.slice(0, 1) : waiting.joiner;

  return space(added[0]) ? joiner.trimEnd() : joiner;
}

/**
 * Whether a joiner is still waiting once an edit has left `text` in the box: where it only put spaces after the search
 * or the view tail, or was an undo back to the text it waited in. Reached any other way, that text is the end of the
 * search typed again, as the `w` of `mew` is on the way to `mewtwo`.
 */
export function stillWaits({ front, rest }: Waiting, text: string, undone: boolean) {
  const kept = rest === '' ? text : text.trimEnd();
  const spaces = kept.slice(front.length, kept.length - rest.length);

  return kept === front + spaces + rest && spaces.trim() === '' && (undone || spaces !== '' || kept !== text);
}

/** A name no key types, which stands in for the atom at the caret while the rest of the query is read around it. */
const HERE = '\u0000';

/** How many `(` outside an atom the text leaves open, which a query being typed from left to right often does. */
function unclosed(text: string) {
  const atoms = words(text).filter(({ leaf }) => leaf.kind === 'atom');
  let depth = 0;

  for (let at = 0; at < text.length; at++) {
    if (atoms.some(({ start, end }) => start <= at && at < end)) {
      continue;
    }

    depth = text[at] === '(' ? depth + 1 : text[at] === ')' ? Math.max(0, depth - 1) : depth;
  }

  return depth;
}

/** The parts the stand-in has to be found beside: those of every `all` it is in, or null where it is not in `node`. */
function around(node: Node): Node[] | null {
  if (!isGroup(node)) {
    return node.kind === 'name' && node.text === HERE ? [] : null;
  }

  for (const [at, part] of node.parts.entries()) {
    const inner = around(part);

    if (inner !== null) {
      return node.junction === 'all' ? [...node.parts.filter((_, other) => other !== at), ...inner] : inner;
    }
  }

  return null;
}

/**
 * What the rest of the query asks of the Pokémon an atom's value is to be found on, which the page judges the export by
 * to offer only the names on the Pokémon it finds: `species(unown) & form(` is offered Unown's letters. That is every
 * part joined to the atom by `&`, at every depth of brackets it sits in. A part joined to it by a comma narrows
 * nothing, as it adds Pokémon rather than ruling any out, so `species(unown), form(` is offered every form.
 *
 * Read as the box reads a pause, with whatever was left half way dropped and any bracket left open closed. Null where
 * nothing narrows the atom, or the rest does not read as a query yet.
 */
export function restOf(text: string, word: Word): Node | null {
  if (word.atom === undefined) {
    return null;
  }

  // The atom runs from its name, in front of the value, to its `)` where it has one.
  const start = word.start - word.atom.length - 1;
  const end = word.closed ? word.end + 1 : word.end;
  const standing = `${text.slice(0, start)}${HERE}${text.slice(end)}`;
  const { kept: rest } = finishedSearch(standing.slice(0, tailOf(standing).start));
  const { tree } = read(rest + ')'.repeat(unclosed(rest)), true);
  const parts = tree === null ? null : around(tree);

  if (parts === null || parts.length === 0) {
    return null;
  }

  return parts.length === 1 ? (parts[0] ?? null) : { kind: 'group', junction: 'all', parts };
}

/** Every term's category hue by its id, which is what tints a term. */
const HUES: ReadonlyMap<string, number> = new Map(
  CATEGORIES.flatMap((category) => category.terms.map((term) => [term.id, category.hue] as const)),
);

/**
 * The tint each word of a query wears: where it is, the kind of pill it reads as beside an export's `rows`, and its
 * category's hue where it is a term. A range takes the hue the page gives a value the reader has set, and a name or an
 * atom the page's own grey, which are the stylesheet's to say. A filter's name typed alone is given as a name, although
 * its pill is an atom, the two being tinted alike.
 */
export const tints = (text: string, rows: readonly Row[] = []) => [
  ...words(text.slice(0, tailOf(text).start)).map(({ start, end, leaf: typed }) => {
    const leaf = asRow(typed, rows);

    return { start, end, kind: leaf.kind, hue: leaf.kind === 'term' ? HUES.get(leaf.id) : undefined };
  }),
  ...tailOf(text).parts.map(({ start, end }) => ({ start, end, kind: 'view', hue: undefined })),
];

/**
 * The row the arrow keys land on, from the one now active and a step of one either way. `-1` is no row: what was typed.
 *
 * One slot more than there are rows, so arrowing off either end lands on what was typed rather than wrapping straight
 * past it: the reader can always get their own text back the way they came.
 */
export const stepped = (active: number, step: -1 | 1, rows: number) => ((active + step + rows + 2) % (rows + 1)) - 1;

/**
 * The row Tab lands on, from the one now active, or Shift+Tab with `back`. The rows sit in the tab order between the
 * box and whatever follows it: Tab goes from what was typed onto the first row and on down, and Shift+Tab back up to
 * what was typed. Past either end is `undefined`, where the focus leaves the box as Tab would take it with no list
 * open, so the list never holds a keyboard reader in.
 */
export function tabbed(active: number, back: boolean, rows: number): number | undefined {
  const next = active + (back ? -1 : 1);

  return next < -1 || next >= rows ? undefined : next;
}
