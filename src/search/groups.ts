/**
 * The matches gathered into results groups, one card apiece: every Pokémon that agrees on each of the fields picked in
 * the Group list lands in the same group, so grouping by species, costume and form counts how many of each variant a
 * search found. Each field takes exactly one value of a Pokémon, which is what keeps any Pokémon from landing in two
 * groups.
 *
 * **A group's label says what its Pokémon have in common, and its ordinary values say nothing.** No costume, the
 * ordinary form, not shiny, an average size, neither shadow nor purified, no Max, not lucky and no background leave
 * no word, so a plain Pikachu reads `Pikachu` beside `Pikachu · Party Hat`. Only a label that would be empty that way
 * names them, as `No costume` does when the costume is the one field picked. A value the export cannot settle is a
 * group of its own rather than a guess: a costume numbered past the vended `costumes` table, which could be any the
 * species has had, is grouped under all of them and reads them out as one choice, or as `Unknown costume` where they
 * are too many. A form the game data does not know is an `Unknown form` and, as it may be a costume or a regional form,
 * an `Unknown costume` and in an `Unknown region` too. Where the game gives a costume and a background one name, the
 * background's group says it is one.
 */

import type { Row } from '../tools/inventory/snapshot.mts';
import { maybeCostumed, wornTitles } from '../pokemon/costumes.js';
import { formTitle, formWords } from '../pokemon/forms.js';
import { regionIn, UNIDENTIFIED } from '../pokemon/generations.js';
import { titleise } from '../pokemon/names.js';
import { regionOf } from '../pokemon/regions.js';
import { starsOf, yearOf } from './judge.js';
import { compare, sorted, withForm } from './results.js';
import type { GroupField, SortKey } from './view.js';

/** A word of a group's label: what it shows, and what a screen reader is told where the mark is not a word. */
export interface Word {
  text: string;
  spoken: string;
}

/**
 * What one field says of a Pokémon: the key it is grouped by, and the word its group's label shows, or null for the
 * ordinary value, whose name, `plain`, is said only where the label would otherwise be empty.
 */
interface Value {
  key: string;
  word: Word | null;
  plain?: Word;
}

const said = (text: string, spoken = text): Word => ({ text, spoken });

/** A value the export cannot settle, grouped apart from every value it can. */
const unknown = (field: string): Value => ({ key: '?', word: said(`Unknown ${field}`) });

/** The ordinary value, named `plain` where nothing else in the label is. */
const ordinary = (plain: string): Value => ({ key: '', word: null, plain: said(plain) });

/** A yes or no, where yes is `word` and no is the ordinary value. */
const flag = (yes: boolean, word: string, plain: string): Value =>
  yes ? { key: '1', word: said(word) } : ordinary(plain);

/** The costumes a Pokémon could be wearing, read as one choice: `Party Hat or Holiday Hat`. */
const EITHER = new Intl.ListFormat('en-AU', { type: 'disjunction' });

/** The most costumes read out as one choice. Pikachu has had over thirty, too many for a card or a heading to name. */
const FEW = 4;

const VALUES: Record<GroupField, (row: Row) => Value> = {
  // Named `Pikachu family` so a card of Pichu, Pikachu and Raichu does not read as Pikachu alone.
  family: (row) =>
    row.family === null ? unknown('family') : { key: row.family.name, word: said(`${row.family.name} family`) },

  species: (row) => (row.species === null ? unknown('species') : { key: row.species, word: said(row.species) }),

  /*
   * A species or a form the game data does not know has no name to read, as `atoms.ts`'s `form(…)` says. Grouped by
   * title, as the game master's `S` is both an Unown's letter and the Apex form of Lugia, and by its words, as Unown's
   * `?` is the key of a value the export cannot settle.
   */
  form: (row) => {
    if (row.species === null || row.unknownForm) {
      return unknown('form');
    }

    if (row.form === null) {
      return ordinary('Normal form');
    }

    const words = formWords(row.species, row.form);

    return { key: words, word: said(formTitle(row.species, row.form), words) };
  },

  /*
   * The region a regional form is named for, or else the one its species is from. So Hisuian Decidueye is in Hisui
   * alone, where searches for `alola` and `hisui` both find it. Meltan and Melmetal are in none, as no region's search
   * finds them.
   */
  region: ({ dex, form, unknownForm }) => {
    const region = dex === null || unknownForm ? null : (regionOf(form) ?? regionIn(dex));

    switch (region) {
      case null:
        return unknown('region');
      case UNIDENTIFIED.region:
        return ordinary('No region');
      default:
        return { key: region.toLowerCase(), word: said(titleise(region)) };
    }
  },

  /*
   * Null is a costume the game data has no name for, the empty list none worn unless the form is unknown, and more than
   * one name a costume the export numbered past the vended `costumes` table: every costume the species could be
   * wearing, which is a group of its own, apart from each one it might be, so a count never claims a Pokémon it is not
   * sure of. Grouped by title, as the game master calls one costume `Halloween 2026` on Pikachu and `Halloween 2026 01`
   * on Zubat, and two of Pikachu's `Gofest 2022`.
   */
  costume: (row) => {
    if (row.costume === null || maybeCostumed(row)) {
      return unknown('costume');
    }

    if (row.costume.length === 0) {
      return ordinary('No costume');
    }

    const titles = wornTitles(row).toSorted((one, two) => one.localeCompare(two));

    return {
      key: titles.join('\n'),
      word: titles.length > FEW ? unknown('costume').word : said(EITHER.format(titles)),
    };
  },

  shiny: (row) => flag(row.shiny, 'Shiny', 'Not shiny'),

  gender: (row) => {
    switch (row.gender) {
      case 'male':
        return { key: 'male', word: said('♂', 'Male') };
      case 'female':
        return { key: 'female', word: said('♀', 'Female') };

      // Eternatus, which no gender search finds, has no gender mark either, as Unown has none.
      case 'genderunknown':
      case 'none':
        return ordinary('Genderless');
      default:
        return unknown('gender');
    }
  },

  size: (row) => {
    switch (row.size) {
      case 'average':
        return ordinary('Average size');
      case null:
        return unknown('size');
      default:
        return { key: row.size, word: said(row.size) };
    }
  },

  alignment: (row) =>
    row.shadow
      ? { key: 'shadow', word: said('Shadow') }
      : row.purified
        ? { key: 'purified', word: said('Purified') }
        : ordinary('Not shadow or purified'),

  max: (row) => {
    switch (row.max) {
      case 'dynamax':
        return { key: 'dynamax', word: said('Dynamax') };
      case 'gigantamax':
        return { key: 'gigantamax', word: said('Gigantamax') };
      default:
        return ordinary('Not Dynamax or Gigantamax');
    }
  },

  lucky: (row) => flag(row.lucky, 'Lucky', 'Not lucky'),

  stars: (row) => {
    const stars = starsOf(row);

    return { key: String(stars), word: said(`${stars} ★`, stars === 1 ? '1 star' : `${stars} stars`) };
  },

  // The search's year, which is UTC's, so each group holds what a search for its year finds.
  year: (row) => {
    const year = String(yearOf(row));

    return { key: year, word: said(year) };
  },

  /*
   * By which background it shows, each its own group under its name, which the game data gives one card alone, so a
   * box of GO Fest backgrounds counts each year's apart. A card the game data has no name for falls back to its kind,
   * in the words the Background pills use, and null is a card too new for the game data to say even that.
   */
  background: (row) => {
    if (row.background === 'none') {
      return ordinary('No background');
    }

    if (row.backgroundName !== null) {
      return { key: `#${row.backgroundName}`, word: said(row.backgroundName) };
    }

    switch (row.background) {
      case 'location':
        return { key: 'location', word: said('Location background') };
      case 'special':
        return { key: 'special', word: said('Event background') };
      default:
        return unknown('background');
    }
  },

  country: (row) => (row.country === null ? unknown('country') : { key: row.country, word: said(row.country) }),
};

/** One results group: the key every one of its Pokémon has, the Pokémon in the sort's order, and what its card says. */
export interface ResultsGroup {
  key: string;
  rows: [Row, ...Row[]];
  label: Word[];

  /** The Pokémon that puts the group in its place: the first of `rows`, except where Name orders those by nickname. */
  leader: Row;
}

/** The key `row` is grouped under. */
const keyOf = (row: Row, fields: readonly GroupField[]) => fields.map((field) => VALUES[field](row).key).join('\u0000');

/**
 * What the group `row` stands for is called. With the species picked, its form is worked into the name as the card
 * does it, `Alolan Raichu` rather than `Raichu · Alola`; without it, the form is a word like the rest, as one the game
 * data does not know is either way, having no name to work in.
 */
export function labelOf(row: Row, fields: readonly GroupField[]): Word[] {
  const values = fields.map((field) => [field, VALUES[field](row)] as const);
  const words: Word[] = [];

  for (const [field, { word }] of values) {
    if (field === 'form' && fields.includes('species') && !row.unknownForm) {
      continue;
    }

    // The species says which family it is in, so the family adds no word beside it.
    if (field === 'family' && fields.includes('species')) {
      continue;
    }

    if (field === 'species' && row.species !== null) {
      const form = fields.includes('form') && !row.unknownForm ? row.form : null;

      words.push(said(withForm(row.species, form), withForm(row.species, form, formWords)));
    } else if (word !== null) {
      words.push(word);
    }
  }

  return words.length > 0 ? words : values.flatMap(([, { plain }]) => (plain === undefined ? [] : [plain]));
}

/**
 * What Name reads of a group: every word of its label, or with the species picked the species alone, which keeps Alolan
 * Marowak under `M`, as it is on its own, and leaves the variants of a species to what comes after it.
 */
const nameOf = ({ rows: [row], label }: ResultsGroup, fields: readonly GroupField[]) =>
  (fields.includes('species') ? labelOf(row, ['species']) : label).map(({ spoken }) => spoken).join(' · ');

/** Puts two names from A to Z. A number in one counts as one, so Spinda's `Pattern 2` is before its `Pattern 10`. */
const fromAToZ = (one: string, two: string) => one.localeCompare(two, undefined, { numeric: true });

/**
 * The fields that order the groups the sort leaves level, as Pokédex leaves the 28 letters of Unown, the first first.
 * Shiny is not among them, as it would part a shiny from the ordinary one of its look, and nor is the year, which goes
 * newest first as the groups do anyway.
 */
const VARIANTS: readonly GroupField[] = ['form', 'costume', 'background', 'region', 'stars', 'country'];

/**
 * Puts two groups in order by what each of `VARIANTS` that is in `fields` says on their cards, in turn: the ordinary
 * value, which says nothing, first and then from A to Z, or from no stars to four.
 */
function compareVariants(fields: readonly GroupField[]) {
  const picked = VARIANTS.filter((field) => fields.includes(field));
  const wordOf = ({ rows: [row] }: ResultsGroup, field: GroupField) => VALUES[field](row).word?.text ?? '';

  return (one: ResultsGroup, two: ResultsGroup) =>
    picked.reduce((order, field) => order || fromAToZ(wordOf(one, field), wordOf(two, field)), 0);
}

/**
 * The comparison `key` makes of two groups: Count by how many each holds, Name by what each is called, any other by the
 * Pokémon each stands for.
 */
function compareGroups(key: SortKey, fields: readonly GroupField[]): (one: ResultsGroup, two: ResultsGroup) => number {
  if (key.by === 'count') {
    return key.reversed
      ? (one, two) => one.rows.length - two.rows.length
      : (one, two) => two.rows.length - one.rows.length;
  }

  if (key.by === 'name') {
    const names = (one: ResultsGroup, two: ResultsGroup) => fromAToZ(nameOf(one, fields), nameOf(two, fields));

    return key.reversed ? (one, two) => names(two, one) : names;
  }

  const rows = compare(key);

  return (one, two) => rows(one.leader, two.leader);
}

/**
 * `groups` with the word background after the name of each one's background where another group is called the same: the
 * game has a costume and a background both called GO Wild Area 2026. The background is the last word of a label, but
 * for a country's, which is there for every Pokémon grouped by it.
 */
function toldApart(groups: readonly ResultsGroup[], fields: readonly GroupField[]): ResultsGroup[] {
  const last = fields.includes('country') ? -2 : -1;
  const called = ({ label }: ResultsGroup) => label.map(({ text }) => text).join('\n');
  const once = new Set<string>();
  const again = new Set<string>();

  for (const group of groups) {
    (once.has(called(group)) ? again : once).add(called(group));
  }

  return groups.map((group) => {
    const { backgroundName } = group.rows[0];

    return backgroundName !== null && again.has(called(group))
      ? { ...group, label: group.label.with(last, said(`${backgroundName} background`)) }
      : group;
  });
}

/**
 * `rows` in groups by `fields`, in the order `sort` puts them. A group stands where its first Pokémon would under that
 * order, so Pokédex puts them in dex order and Recent puts the newest catch's group first; Name goes by what each group
 * is called, never by a nickname; Count puts the biggest group first, in its place among the keys, so Pokédex then
 * Count puts each species' most common variant first. Groups the sort leaves level go by form, costume, background,
 * region, stars and country, the ordinary one first and then from A to Z, whichever way the sort runs, and after that
 * newest catch first. Inside a group the Pokémon keep the order, by nickname under Name, and Count leaves them to the
 * keys after it.
 */
export function groupsOf(
  rows: readonly Row[],
  fields: readonly GroupField[],
  sort: readonly SortKey[],
): ResultsGroup[] {
  const byKey = new Map<string, [Row, ...Row[]]>();

  // Which Pokémon a group stands for is settled without Name, as no card shows the nickname Name would settle it by.
  const unnamed = sort.filter(({ by }) => by !== 'name');

  for (const row of sorted(rows, unnamed)) {
    const key = keyOf(row, fields);
    const members = byKey.get(key);

    if (members === undefined) {
      byKey.set(key, [row]);
    } else {
      members.push(row);
    }
  }

  const labelled = [...byKey].map(([key, members]) => {
    const [leader] = members;

    return { key, rows: members, label: labelOf(leader, fields), leader };
  });
  const groups = fields.includes('background') ? toldApart(labelled, fields) : labelled;

  // Compared key by key so Count and Name take their places among them. A pair all of it leaves level keeps the order
  // the groups were met in, which is the order without either.
  const orders = [...sort.map((key) => compareGroups(key, fields)), compareVariants(fields)];

  return groups
    .toSorted((one, two) => orders.reduce((order, by) => order || by(one, two), 0))
    .map((group) => ({ ...group, rows: sorted(group.rows, sort) as ResultsGroup['rows'] }));
}

/**
 * Whether a group's card draws a Pokémon, which it does of one species and of a family. Any other group can hold
 * species that have nothing to do with each other, and drawing its first would show a Pokémon the rest of the group is
 * not.
 */
export const hasPicture = ({ rows: [first, ...rest] }: ResultsGroup, fields: readonly GroupField[]) =>
  (fields.includes('family') && first.family !== null) || rest.every(({ dex }) => dex === first.dex);

/** The fields a card shows by a status mark: a badge, the gold ring of a lucky one or a background's art. */
const MARKED: readonly GroupField[] = ['shiny', 'alignment', 'max', 'lucky', 'background'];

/**
 * The fields a group's card is drawn by: those picked, and those whose status mark is the same on every Pokémon found,
 * as in a search for shinies or for shadows. By all of them rather than group by group, or one that happens to hold
 * only shinies would be drawn shiny in any search.
 */
export const drawnBy = (found: readonly Row[], fields: readonly GroupField[]): readonly GroupField[] => [
  ...fields,
  ...MARKED.filter((field) => found.every((row) => VALUES[field](row).key === VALUES[field](found[0] ?? row).key)),
];

/**
 * The Pokémon a family's card is drawn as, always one that it holds: its first of the species the family is named
 * after, or where it has none of that one, of the species it has that comes first in the Pokédex.
 */
const kinOf = (rows: ResultsGroup['rows']) =>
  rows.find(({ dex, family }) => dex === family?.dex) ??
  rows.reduce((low, row) => ((row.dex ?? Infinity) < (low.dex ?? Infinity) ? row : low));

/**
 * The Pokémon a group's card is drawn as: its first, or a family's `kinOf`, with what the fields it is drawn by do not
 * share taken off, so the picture shows what the group has in common. A group of Pikachu not drawn by shiny is in its
 * ordinary colours even when a shiny one sorts first, one not grouped by costume wears none, and one not grouped by
 * gender is drawn as the male where the female looks different. One grouped by gender keeps a form that is the gender,
 * as the female's of Frillish is, since the whole group has it, and one grouped by region keeps a regional form. One in
 * a costume keeps the form wearing it, since some costumes are only drawn on a form, as Ponyta's of 2021 is on the
 * Galarian one. So Pumpkaboo of several sizes are drawn in the first's.
 */
export function sampleOf({ rows }: ResultsGroup, fields: readonly GroupField[]): Row {
  const has = (field: GroupField) => fields.includes(field);
  const first = has('family') ? kinOf(rows) : rows[0];
  const dressed = has('costume') && first.costume?.length === 1;
  const gendered = has('gender') && first.form?.toLowerCase() === first.gender;
  const regional = has('region') && regionOf(first.form) !== null;

  return {
    ...first,
    form: has('form') || dressed || gendered || regional ? first.form : null,
    costume: has('costume') ? first.costume : [],
    shiny: has('shiny') && first.shiny,
    gender: has('gender') ? first.gender : null,
    lucky: has('lucky') && first.lucky,
    shadow: has('alignment') && first.shadow,
    purified: has('alignment') && first.purified,
    max: has('max') ? first.max : null,
    background: has('background') ? first.background : 'none',
    backgroundName: has('background') ? first.backgroundName : null,
    backgroundImage: has('background') ? first.backgroundImage : null,
    backgroundEffect: has('background') ? first.backgroundEffect : null,
  };
}
