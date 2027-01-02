/**
 * The kinds of value an atom's brackets hold, each read as the query is, so a malformed value is refused while the
 * reader is still typing it rather than judged unsure against every row afterwards.
 *
 * Each kind is a reader that takes the value as typed, trimmed, and returns what an atom's judge works from, or throws
 * the refusal the box shows. The value itself stays on the pill as typed: that is what the pill writes back, so the
 * round trip never depends on a reader being able to spell its own result.
 */

import { MAX_LEVEL } from '../core/game-master.mts';
import { formTitle } from '../pokemon/forms.js';
import { fold, otherSign } from '../pokemon/names.js';
import { spellingsOf } from '../pokemon/regions.js';
import { formShown } from '../pokemon/variants.js';
import { remembered } from '../remembered.js';

/** Numbers from `from` up to but not including `before`, a null end open: whole numbers 11 to 15 are 11 up to 16. */
export interface Stretch {
  from: number | null;
  before: number | null;
}

/**
 * A kind's reader, and what to type for it, which the Search box says under the row of each atom reading it.
 *
 * A kind whose values are spans the game has terms for also says what stretch of numbers each takes in, which is what
 * `clauses.ts` matches against the game's own spans to write an atom as one.
 */
export type Kind<T> = ((value: string) => T) & { help: string; stretch?: (read: T) => Stretch };

/** A span of numbers, both ends included: whole ones for an IV, halves as well for a level. A null end is open. */
export interface Span {
  from: number | null;
  to: number | null;
}

/** A span of time in milliseconds since 1970, from `from` up to but not including `before`. A null end is open. */
export interface Period {
  from: number | null;
  before: number | null;
}

/**
 * What a reader typed, as a refusal quotes it: Markdown's code, which `ticked` draws. Text with backticks of its own
 * goes between more of them than it has in a row, with a space inside each end, as `` a`b `` is written.
 */
export function asCode(typed: string): string {
  const longest = Math.max(0, ...(typed.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);

  return longest === 0 ? `${fence}${typed}${fence}` : `${fence} ${typed} ${fence}`;
}

/**
 * What parts one word from the next: a space, or the punctuation the query itself is read by, which the Search box
 * writes as a space. `PUNCTUATION` in `parse.ts` lists it, but that file reaches this one through `atoms.ts`.
 */
const BETWEEN_WORDS = /[\s&|,;:!()]+/u;

/**
 * Text folded for matching: lower case and without accents, as `fold` does it, but word by word, so the spaces between
 * words are kept. `gofest 2026` finds `Gofest 2026 Cap Red` and `gofest2026` does not, a space being one more thing a
 * reader can mean.
 */
export const folded = (typed: string) => typed.split(BETWEEN_WORDS).map(fold).filter(Boolean).join(' ');

/**
 * What a needle is looked for in: a name folded, and folded again with its hyphens as spaces, since `Ho-Oh` is typed
 * `ho oh` as readily as `hooh`.
 */
export const readings = remembered((name): readonly string[] => [name, name.replaceAll('-', ' ')].map(folded));

/**
 * A name as an atom's value can hold it, with the game's punctuation turned to spaces, which a name the export holds
 * can carry — a nickname can be anything — and an atom refuses or would end at. A text value is matched with its
 * punctuation and case folded away anyway, so `pvp: great` and `PvP Great` find the same Pokémon, which leaves the
 * name's own capitals to keep: `ball(Premier Ball)` reads as the export spells it. A quote at either end is left off
 * too, which matching folds away anyway, so `"Ace"` is not read as exact, and `"Ace` and `"Ace"` are one name.
 */
export const atomValue = (name: string) => unwrapped(name.split(BETWEEN_WORDS));

/** The words of a name one space apart, without a quote at either end. */
const unwrapped = (parts: readonly string[]) =>
  parts
    .filter(Boolean)
    .join(' ')
    .replace(/^["“”]+|["“”]+$/gu, '')
    .trim();

/** What two names an atom would write alike share. */
export const sameValue = (name: string) => atomValue(name).toLowerCase();

/**
 * What two names share that the Search box offers as one, which is all but their case, their spacing and a quote at
 * either end. Punctuation counts, as it is all that tells a tag called `Trade!` from `Trade`, though an atom would
 * write the two alike.
 */
export const oneName = (name: string) => unwrapped(name.split(/\s+/u)).toLowerCase();

/** What `text` reads a value as, empty where there is nothing to look for. */
const needleOf = remembered((value) => folded(value) || sameValue(value));

/**
 * A text value, as the needle it is matched by. One the fold leaves nothing of, such as `☆☆`, is kept as typed, for
 * `among` to look for it so. One of brackets alone would still match every name, so it is refused.
 */
export function text(value: string): string {
  const needle = needleOf(value);

  if (needle === '') {
    throw new Error(`\`${value}\` has nothing to look for`);
  }

  return needle;
}

text.help = 'Type part of a name between the brackets.';

/**
 * A text value matched against the start of a name, as the game's `#keep` finds a tag called `Keepers`. Handed on as
 * typed, since a family's name is folded by `starts` and a tag's is compared as written.
 */
export function prefix(value: string): string {
  return value;
}

prefix.help = 'Type a name, or the start of one, between the brackets.';

/**
 * Whether a nickname or a tag starts with what was typed, in any case but otherwise as written, which is how the game
 * compares one. In the game on 2026-12-29 (#2575), `keep` found a Pokémon nicknamed `Keep` and not one nicknamed
 * `★Keep`, which `★keep` found alone and `!keep` left in. Accents and spaces count as signs do: `jose` did not find the
 * nickname `José`, nor `#maybe` the tag `★Maybe`, nor `#mytag` the tag `My Tag`.
 */
export const startsAsWritten = (name: string, typed: string) => name.toLowerCase().startsWith(typed.toLowerCase());

/**
 * Whether a name the game gives, such as a species' or a move's, starts with what was typed, folded as the Search
 * page's suggestions fold a name, so `mrmime` finds Mr. Mime. A sign typed is still the name's own, as `nidoran♀` finds
 * one Nidoran. Text the fold leaves nothing of, such as `ミミ`, is compared as typed instead: folded to nothing, it would
 * be the start of every name.
 */
export function starts(name: string, typed: string) {
  const asked = fold(typed);
  const [one, other] = asked === '' ? [name.toLowerCase(), typed.toLowerCase()] : [fold(name), asked];

  return one.startsWith(other) && !otherSign(name, typed);
}

/**
 * Whether a name, or what follows a space or a sign in it, starts with what was typed, so `mime` finds Mr. Mime beside
 * Mime Jr., `oh` finds Ho-Oh and `korea` both Koreas. The community phrase list says that the game finds a species so,
 * under "Mid-name Search", but neither a nickname nor a family by its `+`.
 */
export const startsWord = (name: string, typed: string) =>
  !otherSign(name, typed) &&
  name.split(/[^\p{Letter}\p{Number}]+/u).some((_, at, parts) => starts(parts.slice(at).join(' '), typed));

/**
 * The everyday names of a country that start no word of the one `country.mts` gives it, folded, and that name. Three
 * start a word of another country's: `uk` of Ukraine, `us` of US Virgin Islands and US Minor Outlying Islands, and
 * `america` of American Samoa. Those are left to a letter more, as `ukr`, `us v` and `american` find them.
 */
const EVERYDAY: ReadonlyMap<string, string> = new Map([
  ['uk', 'United Kingdom'],
  ['us', 'United States'],
  ['usa', 'United States'],
  ['america', 'United States'],
  ['uae', 'United Arab Emirates'],
  ['turkey', 'Türkiye'],
]);

/**
 * A country's name, or the start of a word in it, as typed. An everyday name is read as the country's own and nothing
 * else, so `uk` is the United Kingdom alone, and Ukraine not found by it.
 */
export function countryName(value: string): string {
  return EVERYDAY.get(fold(value)) ?? value;
}

countryName.help = prefix.help;

/**
 * Whether a name is what was typed, all of it, folded as `starts` folds both: an exact `family("mew")` finds Mew's
 * family and not Mewtwo's.
 */
export function same(name: string, typed: string) {
  const asked = fold(typed);

  return asked === '' ? name.toLowerCase() === typed.toLowerCase() : fold(name) === asked && !otherSign(name, typed);
}

/** Whether the fold leaves nothing of a needle. */
const signsAlone = remembered((needle) => fold(needle) === '');

/**
 * Whether a needle is in the names a row could have, or with `exact` is the whole of one. A row names several where
 * the export does not settle which one it is, so this is yes when every one holds the needle, no when none does and
 * unsure when only some do. No names at all is no, and null is a row that cannot say. A name with more than one
 * spelling is the list of them, and holds the needle when any of them does.
 *
 * A needle of nothing but signs, such as `☆☆`, is looked for in a name as an atom would write it: folded, the needle
 * would be part of every name.
 */
export function among(
  needle: string,
  names: readonly (string | readonly string[])[] | null,
  exact = false,
): boolean | null {
  if (names === null) {
    return null;
  }

  const signs = signsAlone(needle);

  const holding = (name: string) => {
    if (signs) {
      return exact ? sameValue(name) === needle : sameValue(name).includes(needle);
    }

    // A whole name is compared as `same` compares one, without its spaces: the Search box writes `Bob&Al` as `Bob Al`.
    return exact ? same(name, needle) : readings(name).some((one) => one.includes(needle));
  };

  const hits = names.filter((name) => [name].flat().some(holding)).length;

  return hits === 0 ? false : hits === names.length ? true : null;
}

/** Part of a species' name, kept as typed, for `inSpecies` to read the sign in it. */
export function speciesName(value: string): string {
  text(value);

  return value;
}

speciesName.help = text.help;

/**
 * Whether a species' name has what was typed in it, or with `exact` is all of it, and has no other sign: `nidoran♀` is
 * in one Nidoran's name and `nidoran` in both. Null where the species is not known.
 */
export const inSpecies = (typed: string, species: string | null, exact = false) =>
  species === null ? null : !otherSign(species, typed) && among(text(typed), [species], exact);

/**
 * Whether a needle starts `shown`, a form's name on the Pokédex page, with its first word whole. Many names there share
 * a last word, so `form(r)` would otherwise find every `Form`, and an ordinary form can have one, so `form(n)` would
 * find each `Normal`.
 */
export const startsShown = (shown: string, needle: string) =>
  readings(shown).some((name) => name.startsWith(needle) && needle.startsWith(name.split(' ')[0] ?? ''));

/**
 * Whether a needle is in a form's name, or with `exact` is the whole of it, in any of the form's spellings or its form
 * title. The game master's own name goes on finding it for a search saved before the titles were shown.
 *
 * Its name on the Pokédex page finds it too, as `Plant Cloak` does Burmy's `Plant`, but only as `startsShown` reads it.
 */
export function inForm(
  needle: string,
  { dex, species, form }: { dex: number | null; species: string | null; form: string | null },
  exact = false,
): boolean | null {
  if (dex === null || species === null) {
    return null;
  }

  const names = form === null ? [] : [[formTitle(species, form), ...spellingsOf(form)]];
  const shown = formShown(dex, form) ?? '';

  return among(needle, names, exact) || (exact ? same(shown, needle) : startsShown(shown, needle));
}

/**
 * `N`, `N-M`, `N-` and `-M` are the game's own spelling of a span, and `N..M`, `N..` and `..M` the one the dates have
 * to use. Both are taken, so a reader need not remember which atom takes which. `number` is the pattern one end is.
 */
const spanned = (number: string) => new RegExp(String.raw`^(${number})?(?:(-|\.\.)(${number})?)?$`, 'u');

/** Whole numbers, as an IV is. */
const NUMBERS = spanned(String.raw`\d+`);

/**
 * A whole number or one and a half, as a level is. `20..30` still splits at `..`, a half being `.5` and nothing else.
 */
const LEVELS = spanned(String.raw`\d+(?:\.5)?`);

/**
 * A span written as `pattern` spells one, or a refusal naming `what` the value is not and an example of one that is. A
 * reversed one is refused rather than turned round, as the game's own spans are: those have to read whatever the game
 * reads, but an atom is this page's own, and a reader who wrote the ends the wrong way round has probably mistyped one
 * of them.
 */
function spanOf(pattern: RegExp, value: string, what: string): Span {
  const [, low, dash, high] = pattern.exec(value) ?? [];

  if (low === undefined && high === undefined) {
    throw new Error(`${asCode(value)} is not ${what}`);
  }

  const from = low === undefined ? null : Number(low);
  const to = dash === undefined ? from : high === undefined ? null : Number(high);

  if (from !== null && to !== null && from > to) {
    throw new Error(`\`${value}\` runs backwards. Try \`${to}${dash}${from}\``);
  }

  return { from, to };
}

/**
 * A number range whose ends go no higher than `most`, as one IV's 15 or a total's 45, which `what` names in the
 * refusal. An end past it asks after a number no Pokémon has, so it is refused rather than read as asking for nothing.
 * There is no floor to check, a number range having no way to spell one below 0: `-5` is up to 5.
 *
 * The examples it gives run to `most`, so that each is one it reads.
 */
export function numberRangeUpTo(most: number, what: string): Kind<Span> {
  const low = most - 5;
  const example = `\`${low}-${most}\``;

  const read = (value: string) => {
    const span = spanOf(NUMBERS, value, `a number or a range of them, such as ${example} or \`${low}..\``);

    if ((span.from ?? 0) > most || (span.to ?? 0) > most) {
      throw new Error(`${what} runs from 0 to ${most}, so \`${value}\` is out of range`);
    }

    return span;
  };

  return Object.assign(read, {
    help: `Type a number from 0 to ${most} between the brackets, or a span such as ${example}.`,

    stretch: ({ from, to }: Span): Stretch => ({ from, before: to === null ? null : to + 1 }),
  });
}

/** The lowest level and the highest, which is a Best Buddy's at `MAX_LEVEL`. */
export const LEVEL_SPAN = { from: 1, to: MAX_LEVEL } as const;

/**
 * A level, or a span of them, in the halves a power-up moves a Pokémon by: `20.5`, `40-` or `30..35.5`. An end outside
 * `LEVEL_SPAN` asks after a level no Pokémon has, and is refused as an IV past 15 is.
 */
export function levelRange(value: string): Span {
  const span = spanOf(LEVELS, value, 'a level or a range of them, such as `20.5` or `40-`');
  const { from, to } = LEVEL_SPAN;

  if ([span.from, span.to].some((end) => end !== null && (end < from || end > to))) {
    throw new Error(`A level runs from ${from} to ${to}, so \`${value}\` is out of range`);
  }

  return span;
}

levelRange.help = `Type a level from ${LEVEL_SPAN.from} to ${LEVEL_SPAN.to} between the brackets, such as \`20.5\`, or a span such as \`40-50\`.`;

/** Whether a number is in a span, both ends included. */
export const holds = (span: Span, number: number): boolean =>
  (span.from === null || number >= span.from) && (span.to === null || number <= span.to);

/** An ISO date at year, month or day precision. */
const DATE = String.raw`\d{4}(?:-\d{2}(?:-\d{2})?)?`;

/** A date, or `..` with a date on either side of it or both. */
const DATES = new RegExp(String.raw`^(${DATE})?(?:(\.\.)(${DATE})?)?$`, 'u');

/** Two dates with a `-` between them, which is the separator a number range takes and a date range cannot. */
const DASHED = new RegExp(`^(${DATE})-(${DATE})$`, 'u');

/**
 * The whole of the time one date names, in the reader's own time zone: `2024` is the year and `2024-06` the month. A
 * day that is not in its month is refused rather than rolled into the next, which is what the `Date` constructor would
 * do with `2024-02-30`, and so is a year below 100, which it would read as the 1900s.
 */
function period(date: string): [number, number] {
  const [year = 0, month, day] = date.split('-').map(Number);
  const start = new Date(year, (month ?? 1) - 1, day ?? 1);

  if (start.getFullYear() !== year || start.getMonth() !== (month ?? 1) - 1 || start.getDate() !== (day ?? 1)) {
    throw new Error(`\`${date}\` is not a date`);
  }

  // Made from the date and not from the start, which is 1 am where the clocks go forward at midnight that day.
  const end =
    month === undefined
      ? new Date(year + 1, 0)
      : day === undefined
        ? new Date(year, month)
        : new Date(year, month - 1, day + 1);

  return [start.getTime(), end.getTime()];
}

/**
 * A date range. Only `..` separates its ends, `-` being inside the dates themselves, and a partial date stands for its
 * whole span at both ends: `2024..2024-06` is from the first of January to the end of June.
 */
export function dateRange(value: string): Period {
  const match = DATES.exec(value);
  const [, first, dots, last] = match ?? [];

  if (first === undefined && last === undefined) {
    const [, from, to] = DASHED.exec(value) ?? [];

    throw new Error(
      from !== undefined && to !== undefined
        ? `A date range takes \`..\` between its dates, as in \`${from}..${to}\``
        : `${asCode(value)} is not a date or a range of them, such as \`2024-06\` or \`2024-06-01..2024-06-15\``,
    );
  }

  const start = first === undefined ? null : period(first);
  const end = dots === undefined ? start : last === undefined ? null : period(last);

  if (start !== null && end !== null && start[0] >= end[1]) {
    throw new Error(`\`${value}\` runs backwards. Try \`${last}..${first}\``);
  }

  return { from: start?.[0] ?? null, before: end?.[1] ?? null };
}

dateRange.help =
  'Type a date between the brackets, such as `2024`, `2024-06` or `2024-06-15`, or a span such as `2024-06..2024-08`.';
