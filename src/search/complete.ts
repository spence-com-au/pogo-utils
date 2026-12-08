/**
 * What the Search box offers while a reader types in it: the word at the caret, the rows that could take its place,
 * what taking one does to the text, and the tint each word of the query wears. Kept out of the page for the reason
 * `species.js` is: what a row writes is the part worth checking without a DOM around it.
 *
 * The rows are the whole catalogue — every term in `terms.js`, every range by its phrase, every atom in `atoms.js` as
 * an empty call, every named level by its own word and the move slots — with the species list behind them. A word not
 * yet started is offered the lot, which is how a reader who does not know what to type finds out what there is.
 */

import { ATOMS } from './atoms.js';
import { PUNCTUATION, words } from './parse.js';
import { suggestions, written as speciesTerm } from './species.js';
import { GROUPS, RANGES, wanted } from './terms.js';
import { spanned } from './tree.js';

/** One row the box offers. */
export interface Completion {
  /** What takes the place of the word at the caret. */
  writes: string;

  /** What the row is called. */
  label: string;

  /** What the row is one of, which heads the run of rows it sits in. */
  kind: string;

  /** What is worth knowing about the row, said under the list while it is the one the keyboard is on. */
  help?: string;

  /**
   * Where in `writes` the caret lands where that is not its end: in front of an IV's phrase, the span going first, and
   * between an atom's brackets, where its value goes.
   */
  caret?: number;
}

/** A row and the other words it answers to, which `wanted` reads and the page has no use for. */
interface Entry {
  row: Completion;
  aliases?: readonly string[];
}

const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const RANGE_HELP = 'Add a number or a span, such as `10-20`, `10-` or `-20`.';

/**
 * The bars an IV is searched by. Said on the three ranges a phrase follows rather than leads, which `terms.js` says are
 * the IVs and nothing else.
 */
const IV_HELP =
  "IVs count in the appraisal's bars: `0` is an IV of 0, `1` is 1–5, `2` is 6–10, `3` is 11–14 and `4` is 15.";

/**
 * The move slots the game numbers, and what each of them is. A bare `@` asks about every slot at once, which the
 * Moves and Move type terms already write, so these are for a move in one slot.
 *
 * Slot 4 is the extra charged move a Mega can hold, and it is the one that takes a move *name* and nothing else: the
 * community phrase list has `@4{criteria}` not working with a type, with `special` or with `weather`. Said in the help
 * rather than by withholding the row, the slot working perfectly well for the move names it is mostly wanted for.
 *
 * Left out of the help for its length: a move starting with `count`, `dynamax` or `gigantamax` cannot be searched at
 * all, the game reading it as that filter.
 */
const SLOTS: readonly (readonly [string, string])[] = [
  ['1', 'Fast move'],
  ['2', 'First charged move'],
  ['3', 'Second charged move'],
  ['4', 'Mega extra move'],
];

const SLOT_HELP =
  'Follow it with a move or a type: `@3crunch`. The game completes move names, so `@hydro` finds Hydro Pump. A ' +
  'type wins over a move of the same name, so search `@psychi` for Psychic. `@4` takes only move names.';

/**
 * The rows a word not yet started is offered, in the catalogue's own order: the terms by group, then the ranges, the
 * atoms, the named levels and the slots.
 *
 * A range whose phrase is empty has no row, there being nothing for it to write: that is the dex, whose spans a reader
 * types as the numbers they are and whose common ones the Generation terms already are.
 *
 * The atoms are headed apart as local-only, since the game's search cannot take them and a typed `cost` offers
 * `costume()` beside the `costume` term it can.
 */
const CATALOGUE: readonly Entry[] = [
  ...GROUPS.flatMap((group) =>
    group.terms.map(({ term, label, aliases }) => ({
      row: { writes: term, label, kind: group.label, help: group.help },
      aliases,
    })),
  ),
  ...RANGES.filter((range) => spanned(range, '') !== '').map((range) => ({
    row: {
      writes: spanned(range, ''),
      label: range.label,
      kind: 'Ranges',
      help: range.suffix === undefined ? RANGE_HELP : `${RANGE_HELP} ${IV_HELP}`,
      caret: range.prefix.length,
    },
  })),
  ...[...ATOMS.values()].map(({ name, label, help }) => ({
    row: { writes: `${name}()`, label, kind: 'Local only', help, caret: name.length + 1 },
  })),
  ...RANGES.flatMap((range) =>
    (range.levels ?? []).map((name, level) => ({
      row: { writes: spanned(range, `${level}`), label: capitalised(name), kind: range.label },
    })),
  ),
  ...SLOTS.map(([slot, label]) => ({ row: { writes: `@${slot}`, label, kind: 'Move slots', help: SLOT_HELP } })),
];

/**
 * Whether a word of the row starts with what was typed, in anything it answers to. These rows come first, so `dra`
 * offers all four Dragon terms ahead of a label carrying the letters inside a word, and `raid` offers Remote Raid. A
 * word starts after a space or an operator's mark, so the `<` of `<dragon` does not hide the word behind it, and the
 * text whole is tried too, for a reader who typed the mark.
 */
const leads = ({ row, aliases }: Entry, sought: string) =>
  [row.writes, row.label, ...(aliases ?? [])].some((text) => {
    const folded = text.toLowerCase();

    return folded.startsWith(sought) || folded.split(/[\s<>@+#]+/).some((word) => word.startsWith(sought));
  });

/**
 * The rows a word is offered: every catalogue row for a word not yet started, and otherwise the rows matching it.
 *
 * Catalogue rows leading with the word come first, then the species, then the rest of the catalogue: a reader typing
 * `dra` is more likely after the Dragon type than a label holding those letters in the middle, and as likely after
 * Dratini as either. The species list has its own floor of two letters and its own limit, both `species.js`'s to keep.
 */
export function completions(typed: string): Completion[] {
  const sought = typed.trim().toLowerCase();

  if (sought === '') {
    return CATALOGUE.map(({ row }) => row);
  }

  const matched = CATALOGUE.filter(({ row, aliases }) =>
    wanted(sought, { label: row.label, term: row.writes, aliases }),
  );

  const species = suggestions(sought).map((offer) => {
    const writes = speciesTerm(offer);

    return offer.family
      ? { writes, label: `${offer.name} (family)`, kind: 'Pokémon', help: `\`${writes}\` also matches its evolutions.` }
      : { writes, label: offer.name, kind: 'Pokémon' };
  });

  return [
    ...matched.filter((entry) => leads(entry, sought)).map(({ row }) => row),
    ...species,
    ...matched.filter((entry) => !leads(entry, sought)).map(({ row }) => row),
  ];
}

/** Whether a character ends a word, which is any of the game's punctuation and nothing else. */
const breaks = (character: string | undefined) => character !== undefined && Object.hasOwn(PUNCTUATION, character);

const space = (character: string | undefined) => character !== undefined && /\s/.test(character);

/** The word the caret is in, and the part of it in front of the caret. */
export interface Word {
  start: number;
  end: number;
  typed: string;
}

/**
 * The call the caret is in, if any. Found through `words`, as the tints find it, so the two cannot disagree about where
 * one ends.
 */
const callAt = (text: string, caret: number) =>
  words(text).find(({ start, end, leaf }) => leaf.kind === 'atom' && start < caret && caret <= end);

/**
 * Whether the caret is between the brackets of a call with nothing in them yet, which is where taking an atom's row
 * leaves it. The page's read on a pause waits while this holds, or it would say the call needs a value before the
 * reader has had a chance to type one; leaving the box reads it all the same.
 *
 * Only between the brackets: a caret on the name or past the `)` has moved on from the value, and an `iv()` typed whole
 * and left that way is read on the pause as it always was.
 */
export function awaiting(text: string, caret: number) {
  const call = callAt(text, caret);
  const leaf = call?.leaf;

  if (call === undefined || leaf?.kind !== 'atom' || leaf.value !== '') {
    return false;
  }

  // A call with nothing in it holds only spaces after its `(`, so it is closed exactly where it ends in a `)`.
  const inside = call.end - (text[call.end - 1] === ')' ? 1 : 0);

  return caret > call.start + leaf.name.length && caret <= inside;
}

/**
 * The word the caret is in: the run of text between two pieces of punctuation, without the spaces either side of it.
 * The caret is never left outside it, so a caret in the spaces after `&` is at the start of an empty word, and a caret
 * after `dra ` is in a word running up to it.
 *
 * `typed` is only what is in front of the caret, which is what a reader has typed so far; taking a row replaces the
 * whole word, so a caret put back into the middle of `dragon` swaps all of it.
 *
 * **A caret inside an atom is in no word.** `parse.js` reads `costume(go` whole, the `(` and any comma in it being the
 * call's rather than the query's, so cutting at them here would offer `dragon` for `go` and write `costume(dragon`.
 */
export function wordAt(text: string, caret: number): Word | null {
  if (callAt(text, caret) !== undefined) {
    return null;
  }

  let start = caret;
  let end = caret;

  while (start > 0 && !breaks(text[start - 1])) {
    start -= 1;
  }

  while (end < text.length && !breaks(text[end])) {
    end += 1;
  }

  while (start < caret && space(text[start])) {
    start += 1;
  }

  while (end > caret && space(text[end - 1])) {
    end -= 1;
  }

  return { start, end, typed: text.slice(start, caret) };
}

/** The text with a row taken in place of a word, and where the caret goes after it. */
export const taken = (text: string, word: Word, completion: Completion) => ({
  text: text.slice(0, word.start) + completion.writes + text.slice(word.end),
  caret: word.start + (completion.caret ?? completion.writes.length),
});

/** The characters that join two parts of a query, `&` and `,` and the others the game reads as they do. */
const JOINERS = Object.keys(PUNCTUATION).filter((key) => PUNCTUATION[key] === 'all' || PUNCTUATION[key] === 'any');

/**
 * The text without the joiner a reader left at its end on the way to another word, which says nothing yet: `shiny &`
 * is the query `shiny` half way to being a longer one, rather than a mistake to refuse.
 */
export function finished(text: string) {
  let end = text.length;

  while (end > 0 && (JOINERS.includes(text[end - 1] ?? '') || space(text[end - 1]))) {
    end -= 1;
  }

  return text.slice(0, end);
}

/** The text ready for one more clause: an `&` after what is there, or nothing to type after where nothing is. */
export function joined(text: string) {
  const done = finished(text);

  return done === '' ? '' : `${done} & `;
}

/** Every term's group hue by its id, which is what tints a term the way its chip used to be tinted. */
const HUES: ReadonlyMap<string, number> = new Map(
  GROUPS.flatMap((group) => group.terms.map((term) => [term.id, group.hue] as const)),
);

/**
 * The tint each word of a query wears: where it is, the kind of pill it reads as, and its group's hue where it is a
 * term. A range takes the hue the page gives a value the reader has set, and a name or an atom the page's own grey,
 * which are the stylesheet's to say.
 */
export const tints = (text: string) =>
  words(text).map(({ start, end, leaf }) => ({
    start,
    end,
    kind: leaf.kind,
    hue: leaf.kind === 'term' ? HUES.get(leaf.id) : undefined,
  }));
