import { cutShort } from './cut-short.js';

/** Markdown's code: some backticks in a row, and the text from there to the next as many in a row. */
const CODE = /(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)/s;

/**
 * A sentence split on its code: prose at the even positions and the quoted characters at the odd ones, the string
 * having begun outside a pair. A space inside each end of the code is no part of it, being there to hold a backtick of
 * the text's own apart from those around it, as `asCode` puts one.
 *
 * **An unpaired tick is prose rather than markup**, so the rest of the sentence is left as text. `terms.test.js` holds
 * the help table to pairs, and this holds the strings that arrive from outside any table, such as an error in the phone
 * note.
 */
export const spans = (message: string): string[] =>
  message.split(CODE).flatMap((part, index) => {
    // Every third part from the second is the backticks in front of a piece of code.
    if (index % 3 === 1) {
      return [];
    }

    return index % 3 === 2 ? part.replace(/^ (.+) $/s, '$1') : part;
  });

/**
 * A sentence's backticked parts set in `<code>`, so that prose written in this repository's convention reads on screen
 * as code rather than showing its own punctuation: the Search page's refusals, category help and caveats, and the
 * phone note's errors, such as the `adb kill-server` a busy phone asks for.
 *
 * Empty prose is left out, since Preact writes an empty text over again whenever it draws the page, and a change in a
 * note already up can have a screen reader say it again.
 */
export const ticked = (message: string) =>
  spans(message).map((part, index) => (index % 2 === 0 ? part || null : <code key={index}>{part}</code>));

const LISTS = {
  and: new Intl.ListFormat('en-AU', { type: 'conjunction' }),
  or: new Intl.ListFormat('en-AU', { type: 'disjunction' }),
};

/** How many names a note on the Search page gives, as twenty would cover a phone's screen. */
const NAMED = 3;

/**
 * The most characters it gives of each, as a list pasted in with no commas between its names is read as one of
 * hundreds. Enough for a name of the reader's own, and about as many as a phone has room for on a line.
 */
const NAME_LENGTH = 40;

/**
 * Names run together as the page's English reads them, `a`, `b` and `c` or, by the `joint`, `a`, `b` or `c`. Each is
 * set in `<code>` here rather than by `ticked`, which would pair a backtick in one with those round it. Those past the
 * first few are counted, but for one alone, whose name says more than `1 more` does. A very long one is cut short.
 */
export function listed(names: readonly string[], joint: keyof typeof LISTS = 'and') {
  const named = names.length > NAMED + 1 ? names.slice(0, NAMED) : names;
  const rest = names.length - named.length;

  const parts = LISTS[joint].formatToParts(rest > 0 ? [...named, `${rest} more`] : named);

  // The names come first, with a comma or the joint after each.
  return parts.map(({ type, value }, index) =>
    type === 'element' && index < 2 * named.length ? <code key={index}>{cutShort(value, NAME_LENGTH)}</code> : value,
  );
}
