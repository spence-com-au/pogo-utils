/**
 * A typed search read back into an arrangement.
 *
 * This is the inverse of `clauses.js`, and the reason it exists is that the inverse is the easy direction: a reader can
 * write the search they mean with brackets in it, and the page can put the pills where the brackets say and let the
 * composer write out something the game will take. `(pikachu&shiny),(pumpkaboo&xxl)` arrives as two groups inside an
 * `any` and leaves as the four clauses the game needs.
 *
 * What it is *not* is a second composer. Nothing here writes a string; it writes a tree, the layout draws it, and the
 * one composer takes it from there. So a typed query is an import rather than another way to ask the same question —
 * the pills land in the layout and can be edited afterwards like any others.
 *
 * **The operators are the game's own, and both sources agree on them.** Niantic's list groups `|` with `&` as an AND,
 * and the community phrase list says it outright: "`&` or `|` — AND combination", "`,` or `;` or `:` — OR combination".
 * `pkgosearch.com` reads `|` as an OR, but two lists against one converter are enough to accept it as an AND.
 *
 * A negation is carried down rather than kept as a node, which is De Morgan's law applied while reading: a negated
 * `all` is an `any` of negated parts. That is not a convenience but the whole of why this fits — `tree.js` keeps
 * negation on the pills and has no negated group, so a tree whose only negations are on its leaves is the only kind
 * the layout can draw.
 */

import { said } from '../errors.js';
import { ATOMS, isAtomName } from './atoms.js';
import { bounded, IDS_BY_TERM, RANGES, RANGES_BY_ID, SHORTCUTS, SITE_WORDS, SPAN, type Range } from './terms.js';
import { group, isGroup, NESTING, type Junction, type Leaf, type Node } from './tree.js';

/** A punctuation character's role: the operators, the negation and the grouping brackets. Term and atom are what the
 *  rest of the input tokenises into between the punctuation.
 */
type Punctuation = Junction | 'not' | 'open' | 'close';

/** The punctuation, and what each piece of it is. Everything else is part of a term. */
export const PUNCTUATION: Record<string, Punctuation> = {
  '&': 'all',
  '|': 'all',
  ',': 'any',
  ';': 'any',
  ':': 'any',
  '!': 'not',
  '(': 'open',
  ')': 'close',
};

/**
 * One piece of a typed query, and where it sits in the text: `start` and `end` count UTF-16 units, as a caret does, so
 * the box can tint the very characters a token came from. An atom whose `(` is never closed is still a token, running
 * to the end of the text, and it is the parser that refuses it — so a box half way through typing one still has every
 * other word to tint. A term `reads` as what was typed, or as the game writes it where only the box reads what was.
 */
type Token = { start: number; end: number } & (
  | { kind: Punctuation; text: string }
  | { kind: 'term'; text: string; reads: string }
  | { kind: 'atom'; text: string; name: string; value: string; closed: boolean }
);

/** What a typed query came to, for the page to put in the layout or to complain about. */
export interface Read {
  tree: Node | null;
  error: string | null;
}

/**
 * The span inside a range's own phrase, or null where the text is not that range's at all. The phrase is in front of
 * the numbers for every range but the three IVs, which carry it behind, so `cp3000-` and `3-defense` are one shape read
 * from either end.
 *
 * The phrase is matched folded, the game being case-insensitive, while the span is cut out of the text as it was typed:
 * digits read the same either way, and a word that matches no range falls through to a name that keeps its capitals.
 */
function inside(text: string, range: Range): string | null {
  const folded = text.toLowerCase();
  const suffix = range.suffix ?? '';

  if (!folded.startsWith(range.prefix) || !folded.endsWith(suffix)) {
    return null;
  }

  return text.slice(range.prefix.length, text.length - suffix.length);
}

/**
 * The pill a word becomes.
 *
 * A catalogue term is tried first, so `shiny` arrives as the Status pill rather than as a name that happens to read the
 * same — which matters because the pill carries its category's colour. It beats the ranges and the shortcuts too, which
 * is where the three overlap: `1-151` is both the Gen 1 term and a dex span, and `dynamax` both a Mega and Max term and
 * the shortcut for `dynamax1-`. Each pair asks the same thing, and in each the term is the pill worth drawing — it says
 * *Gen 1*, and it is the shorter of the two.
 *
 * Anything left is a name, which is what the game does with it: a word it does not know is matched against the names
 * and nicknames in storage.
 */
function pill(text: string, negated: boolean): Leaf {
  const term = IDS_BY_TERM.get(text.toLowerCase());

  if (term !== undefined) {
    return { kind: 'term', id: term, negated };
  }

  /*
   * A shortcut phrase is the span it stands for, which is the game's own reading of it and so the one this has to
   * take: `terms.js` lists the four and says why none is written back out. The two that are terms were matched above,
   * leaving `mega` and `count` — and a bound this repository wrote still goes through `bounded`, a pill out of any of
   * the readers having to be one the other readers could have made.
   */
  const shortcut = SHORTCUTS.find((one) => one.phrase === text.toLowerCase());
  const stands = shortcut ? RANGES_BY_ID.get(shortcut.range) : undefined;

  if (shortcut && stands) {
    return { kind: 'range', id: stands.id, from: bounded(shortcut.from, stands), to: null, negated };
  }

  for (const range of RANGES) {
    const tail = inside(text, range);
    const [, low, dash, high] = (tail === null ? null : SPAN.exec(tail)) ?? [];

    /*
     * A match with neither bound is not a span: `cp` alone, and the `-` the dex range sees in any text holding one.
     * It is also the whole of why the table needs no ordering where one prefix starts another — `countcandy248-` has
     * `candy248-` for its `count` tail, which is no number, so the range it really names is the one that takes it.
     */
    if (low === undefined && high === undefined) {
      continue;
    }

    /*
     * Which ends the dash leaves open. One stays open rather than being filled from the range, which is what lets the
     * writer put the same string back: a `cp3000-` read as `cp3000-5000` would come out spelled the other way. Without
     * a dash there is no open end at all — a bare `{phrase}{N}` is the one value, which is both bounds at once — but on
     * a range that reads it as a ceiling, as distance does, it is the span open below: `distance1000` is
     * `distance-1000`.
     *
     * A nought on the right of the dash opens the top too, that being the one irregularity the phrase list records:
     * "If `{M}` is 0, the search is treated as `{phrase}{N}-` instead". Read as the bound it looks like, `cp3000-0`
     * came back as the *complementary* half of the range — the swap below saw 3000 above 0 and turned the span round
     * into `cp0-3000` — so a reader pasting the game's own spelling got the Pokémon it does not match. `tree.js`
     * refuses to write that string; this is the same rule on the half that reads one.
     *
     * Only where there is an `{N}` for the rule to leave behind. A bare `-0` has none, so it stays the `{phrase}-{N}`
     * it looks like, which `tree.js` then writes as the single value nothing sits below.
     */
    const opened = dash !== undefined && (high === undefined || (low !== undefined && Number(high) === 0));
    const ceiling = dash === undefined && range.bareIsCeiling === true;

    /*
     * Bounded on the way in, so a typed span is a pill the number boxes could have made. A digit run of 22 or more is
     * a float `String` writes in exponential form, and `1e+21` went into the search box as the term it is not.
     *
     * A top that is not opened is the bound after the dash, or the bare `{N}` where there is no dash.
     */
    const from = low === undefined || ceiling ? null : bounded(Number(low), range);
    const to = opened ? null : bounded(Number(high ?? low), range);
    const turned = from !== null && to !== null && from > to;

    return { kind: 'range', id: range.id, from: turned ? to : from, to: turned ? from : to, negated };
  }

  return { kind: 'name', text, negated };
}

/** What was typed, with one of the site's own words at its end as the game's: `4defense` for `4defence`. */
export const inGameWords = (typed: string) =>
  typed.replace(/[a-z]+$/i, (word) => SITE_WORDS.get(word.toLowerCase()) ?? word);

/**
 * What was typed as a number search is written in the game, `cp1500-2000` for `cp 1500 – 2000`: a `-` for a longer
 * dash, and no space round it or between a number and its word. A space between two numbers stays, since without it the
 * two would be another number.
 */
const closedUp = (typed: string) =>
  typed.replace(/\s*[-–—]\s*/g, '-').replace(/([a-z])\s+(?=\d)|(\d)\s+(?=[a-z])/gi, '$1$2');

/**
 * The atom pill a `name(value)` reads as, or the refusal the reader is owed when the value does not fit. An unknown
 * name reaches here only through a tokeniser that treats the identifier as an atom, which it only does for registered
 * names, so a missing registry entry is an internal inconsistency rather than a reader's error — still worth saying
 * rather than throwing a bare TypeError.
 */
function atomPill(name: string, typed: string, negated: boolean): Leaf {
  const atom = ATOMS.get(name);

  if (!atom) {
    throw new Error(`\`${name}\` is not a known function`);
  }

  return { kind: 'atom', name: atom.name, value: atom.value(typed), negated };
}

/** Whether an atom can hold a value, which its `value` throws on where it cannot. */
function takes(atom: string, value: string) {
  try {
    ATOMS.get(atom)?.value(value);

    return true;
  } catch {
    return false;
  }
}

/**
 * How to write a span typed in brackets after a range's phrase, as an IV's is: `cp1500-2500` for `cp(1500-2500)`. Null
 * where the word is no such phrase or the bracket holds no span. The Attack and Defence IVs are atoms by the names the
 * game has for them, but the HP IV is `stamina(…)`, so `hp(15)` is told of that too.
 */
function unbracketed(word: string, value: Token | undefined): string | null {
  const phrase = word.toLowerCase();
  const span = value?.kind === 'term' ? value.reads : '';

  if (!RANGES.some(({ prefix }) => prefix === phrase) || !SPAN.test(span) || !/\d/.test(span)) {
    return null;
  }

  return `\`${word}${span}\`${phrase === 'hp' && takes('stamina', span) ? `, or \`stamina(${span})\` for the HP IV` : ''}`;
}

/**
 * The query in pieces. A term is whatever sits between two bits of punctuation, trimmed — and kept in the reader's own
 * case, since the game is case-insensitive and a nickname they typed with capitals should read back as theirs.
 *
 * **One exception is `name(value)`, where `name` is a registered atom** (`atoms.ts`). `(` keeps its grouping meaning
 * everywhere else, but a registered name touching `(` with no space between it and the paren consumes the balanced
 * tail as the atom's value and emits one `atom` token. A space between the name and the paren falls through to the
 * ordinary rule, so `costume (x)` is still the costume term AND the bracketed group `x`.
 *
 * Iterated by codepoint via `[...text]` so an astral character inside an atom's value (or inside a nickname past
 * it) is one step rather than two, matching how the rest of the parser reads a `for...of` string.
 *
 * With `inBox` the site's own words (`SITE_WORDS`) are read as the game's where that makes them a term, a range or an
 * atom, and a term or a range can have the spaces and the long dash `closedUp` leaves out. Any other text is a name,
 * which keeps the reader's own spelling. A search from the game keeps its spaces, as no source says that the game reads
 * `cp 1500` as a CP.
 */
function tokenise(text: string, inBox: boolean): Token[] {
  const understood = inBox ? inGameWords : (typed: string) => typed;
  const found: Token[] = [];
  const chars = [...text];
  let word = '';

  /** Where `word` begins, and where the character being read begins, both as `Token` counts them. */
  let wordAt = 0;
  let offset = 0;

  /** Where the word being read starts once the spaces in front of it are left out, which is where its token does. */
  const trimmedAt = () => wordAt + word.length - word.trimStart().length;

  const end = () => {
    const term = word.trim();
    const start = trimmedAt();

    word = '';

    if (term) {
      const game = inBox ? closedUp(understood(term)) : term;
      const reads = pill(game, false).kind === 'name' ? term : game;

      found.push({ kind: 'term', text: term, reads, start, end: start + term.length });
    }
  };

  for (let at = 0; at < chars.length;) {
    const character = chars[at];

    if (character === undefined) {
      break;
    }

    /*
     * A registered atom name immediately touching `(` is an atom. Nothing can intervene — a space
     * between name and paren leaves the word with trailing whitespace, which `word === word.trimEnd()` refuses, so
     * the name falls through as a term and the `(` opens a group.
     */
    if (character === '(' && word.length > 0 && word === word.trimEnd() && isAtomName(understood(word.trim()))) {
      const name = understood(word.trim()).toLowerCase();
      const start = trimmedAt();

      word = '';
      at += 1;
      offset += 1;

      // Consume up to the matching `)`. Nested parens inside the value are tolerated — no name the atoms look for
      // carries them, but the rule costs nothing and reads cleanly where a future atom's value needs them.
      let depth = 1;
      let value = '';

      while (at < chars.length && depth > 0) {
        const nested = chars[at];

        if (nested === undefined) {
          break;
        }

        if (nested === '(') {
          depth += 1;
          value += nested;
        } else if (nested === ')') {
          depth -= 1;

          if (depth > 0) {
            value += nested;
          }
        } else {
          value += nested;
        }

        at += 1;
        offset += nested.length;
      }

      found.push({ kind: 'atom', text: `${name}(${value})`, name, value, closed: depth === 0, start, end: offset });
      continue;
    }

    const kind = PUNCTUATION[character];

    if (kind) {
      end();
      found.push({ kind, text: character, start: offset, end: offset + 1 });
    } else {
      if (word === '') {
        wordAt = offset;
      }

      word += character;
    }

    at += 1;
    offset += character.length;
  }

  end();

  return found;
}

/** A junction of these parts, each part joined the same way laid into it rather than kept as a group of its own. */
const joined = (junction: Junction, parts: readonly Node[]) =>
  group(
    junction,
    parts.flatMap((part) => (isGroup(part) && part.junction === junction ? part.parts : [part])),
  );

/**
 * The tree the tokens describe, read with a comma binding tighter than an ampersand — which is the game's own rule,
 * its phrase list resolving the ambiguity "by always considering `,`s nested inside `&`s".
 *
 * A junction is only built where there are two parts to join, so nothing downstream reads a group of one. A bracket
 * joined the way the junction around it is goes into that junction, `a & (b & c)` being `a & b & c` and `!(a, (b, c))`
 * being `!a & !b & !c`: it says nothing the junction does not, and `layout.ts` tidies it away in the box all the same.
 */
function parse(all: readonly Token[], inBox: boolean): Node {
  let at = 0;

  const next = () => all[at];

  function conjunction(negated: boolean, depth: number): Node {
    const first = disjunction(negated, depth);
    const parts = [first];

    while (next()?.kind === 'all') {
      at += 1;
      parts.push(disjunction(negated, depth));
    }

    return parts.length === 1 ? first : joined(negated ? 'any' : 'all', parts);
  }

  function disjunction(negated: boolean, depth: number): Node {
    const first = literal(negated, depth);
    const parts = [first];

    while (next()?.kind === 'any') {
      at += 1;
      parts.push(literal(negated, depth));
    }

    return parts.length === 1 ? first : joined(negated ? 'all' : 'any', parts);
  }

  function literal(negated: boolean, depth: number): Node {
    const token = next();

    if (!token) {
      throw new Error('Something is missing at the end of this search');
    }

    // A guard for the stack rather than the limit itself, which `read` measures on the tree: `((shiny))` is two
    // brackets and no group, and one bracket can hold two groups, an `all` of `any`s.
    if (depth > NESTING) {
      throw new Error(TOO_DEEP);
    }

    at += 1;

    if (token.kind === 'not') {
      return literal(!negated, depth + 1);
    }

    if (token.kind === 'open') {
      const bracketed = conjunction(negated, depth + 1);

      if (next()?.kind !== 'close') {
        throw new Error('A `(` is never closed');
      }

      at += 1;

      return bracketed;
    }

    if (token.kind === 'atom') {
      if (!token.closed) {
        throw new Error(`\`${token.name}(\` is never closed`);
      }

      return atomPill(token.name, token.value, negated);
    }

    if (token.kind !== 'term') {
      throw new Error(`\`${token.text}\` needs a term in front of it`);
    }

    /*
     * A word touching `(` is an atom the reader meant to write, and the tokeniser only reads it as one when the
     * name is registered — so this is a name that is not. The grammar would otherwise refuse it as a missing operator
     * in front of the `(`, which is true but answers a question the reader never asked. A space before the `(` is
     * still the ordinary group, and its missing operator still said as one.
     *
     * A term is split only at punctuation, so it can hold spaces, and only its last word touches the `(`. Where that
     * word is a registered name, as in `shiny costume(pikachu)`, the atom is fine and what is missing is the operator
     * in front of it.
     *
     * A range's phrase with a span in the brackets is told how to write the two. So it is with a space between them
     * where the phrase is no search by itself: `cp (1500)` can only be a CP, where `dynamax (1-151)` may be missing its
     * operator.
     */
    const after = next();

    if (after?.kind === 'open') {
      const name = token.text.split(/\s+/).at(-1) ?? token.text;
      const touching = after.start === token.end;
      const meant = touching || pill(name, false).kind === 'name' ? unbracketed(name, all[at + 1]) : null;

      if (meant !== null) {
        throw new Error(`\`${name}\` takes no brackets. Try ${meant}`);
      }

      if (touching) {
        throw new Error(
          isAtomName(inBox ? inGameWords(name) : name)
            ? `An \`&\` or a \`,\` is missing in front of \`${name}\``
            : `There is no function called \`${name}\``,
        );
      }
    }

    return pill(token.reads, negated);
  }

  const node = conjunction(false, 0);
  const over = next();

  /*
   * Whatever is left is something the grammar had nowhere to put, and it is not always a stray bracket. Every
   * parenthesis in `(shiny,lucky)(fire,water)` is paired: what is missing is the operator between the two groups, and
   * a reader who expected one group beside another to mean AND — as several search syntaxes do — is owed that rather
   * than a complaint about a `)` that was perfectly fine.
   */
  if (over) {
    throw new Error(
      over.kind === 'close'
        ? 'A `)` has no `(` to close'
        : `An \`&\` or a \`,\` is missing in front of \`${over.text}\``,
    );
  }

  return node;
}

const TOO_DEEP = `That nests more than ${NESTING} deep — there is no search in there to read`;

/**
 * How many groups deep a tree goes, the root among them, which is the measure the link reader in `query.ts` drops a
 * group past. The box holds a query to the same, so every query it takes survives a link whole.
 */
const levels = (node: Node): number =>
  isGroup(node) ? 1 + node.parts.reduce((most, part) => Math.max(most, levels(part)), 0) : 0;

/**
 * The arrangement a typed query describes, or why it describes none.
 *
 * An empty box is neither: there is nothing to put in the layout and nothing wrong with that, so both come back null
 * and the page does nothing.
 *
 * The root is a group whatever arrives, the layout having to have something to be the parts of — a query that is one
 * term is wrapped in the `all` that an arrangement of one pill would have been.
 *
 * `inBox` is for what a reader types in the Search box, which can be in the site's own words. A search from anywhere
 * else is read as the game reads it.
 */
export function read(text: string, inBox = false): Read {
  if (text.trim() === '') {
    return { tree: null, error: null };
  }

  try {
    const node = parse(tokenise(text, inBox), inBox);
    const tree = node.kind === 'group' ? node : group('all', [node]);

    if (levels(tree) > NESTING) {
      throw new Error(TOO_DEEP);
    }

    return { tree, error: null };
  } catch (cause) {
    return { tree: null, error: said(cause) };
  }
}

/**
 * Each word of a typed query, where it sits in the text and the pill it reads as, which is what the box tints while a
 * reader types. It reads the text however far it has got: a word is tinted by what it would be if the query around it
 * were finished, `(pika` and `shiny&` both still having a word to show.
 *
 * An atom's value is taken as typed rather than read as its kind, which is the parser's refusal to make and not the
 * tint's. Whether it has its `)` yet is said beside it, which is where the box's completions find a value's end.
 */
export const words = (text: string): { start: number; end: number; leaf: Leaf; closed?: boolean }[] =>
  tokenise(text, true).flatMap((token) => {
    if (token.kind === 'term') {
      return [{ start: token.start, end: token.end, leaf: pill(token.reads, false) }];
    }

    if (token.kind === 'atom') {
      const leaf: Leaf = { kind: 'atom', name: token.name, value: token.value.trim(), negated: false };

      return [{ start: token.start, end: token.end, leaf, closed: token.closed }];
    }

    return [];
  });
