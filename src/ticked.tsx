/**
 * A sentence split on its backticks: prose at the even positions and the quoted characters at the odd ones, the string
 * having begun outside a pair.
 *
 * **An unpaired tick is prose rather than markup**, so the tail it opens is rejoined and left as text. A refusal from
 * `search/parse.js` quotes a token the reader typed, and a reader can type a tick — in a name, where the box splits on
 * commas and leaves everything else alone. Pairing from the left and giving up on the last one is what keeps that from
 * setting the rest of the refusal in `<code>`: `terms.test.js` holds the help table to pairs, and this holds the
 * strings that arrive from outside any table.
 */
export function spans(message: string): string[] {
  const parts = message.split('`');

  return parts.length % 2 === 0 ? [...parts.slice(0, -2), parts.slice(-2).join('`')] : parts;
}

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

const LIST = new Intl.ListFormat('en-AU', { type: 'conjunction' });

/** How many names a note on the Search page gives, as twenty would cover a phone's screen. */
const NAMED = 3;

/**
 * Names run together as the page's English reads them, `a`, `b` and `c`, each set in `<code>` here rather than by
 * `ticked`, which would pair a backtick in one with those round it. Those past the first few are counted, but for one
 * alone, whose name says more than `1 more` does.
 */
export function listed(names: readonly string[]) {
  const named = names.length > NAMED + 1 ? names.slice(0, NAMED) : names;
  const rest = names.length - named.length;

  const parts = LIST.formatToParts(rest > 0 ? [...named, `${rest} more`] : named);

  // The names come first, with a comma or an `and` after each.
  return parts.map(({ type, value }, index) =>
    type === 'element' && index < 2 * named.length ? <code key={index}>{value}</code> : value,
  );
}
