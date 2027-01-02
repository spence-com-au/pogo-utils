/**
 * The prose convention `ticked` draws, as a claim about a string rather than a render. `help` in `search/terms.js` is
 * prose this repository authors, and `terms.test.js` holds it to balanced ticks; a refusal from `search/parse.js`
 * quotes a token the reader typed, which no table can hold. So this is the other half of that invariant, taken from the
 * side this repository does not get to author.
 */

import { expect, test } from 'vitest';

import { read } from './search/parse.js';
import { listed, spans, ticked } from './ticked.js';

/**
 * Both halves of what `spans` promises: for any message at all, an odd number of pieces, so the last one is prose and
 * every `<code>` the sentence opened is one it closed; and a join on the tick that gives back a message whose code is
 * between single ones, so nothing has been dropped or merged away on the way.
 */
const faithful = (message: string) => ({
  message,
  prose: spans(message).length % 2 === 1,
  joined: spans(message).join('`'),
});

const kept = (message: string) => ({ message, prose: true, joined: message });

test('a sentence is split on its backtick pairs', () => {
  expect(spans('the game has no `gen1`')).toEqual(['the game has no ', 'gen1', '']);
  expect(spans('`a` and `b`')).toEqual(['', 'a', ' and ', 'b', '']);
  expect(spans('no ticks at all')).toEqual(['no ticks at all']);
});

test('no empty text is drawn beside a span at either end, as Preact would write it over again with the page', () => {
  expect(ticked('`a` and `b`').filter((part) => typeof part !== 'object')).toEqual([' and ']);
  expect(ticked('no ticks at all')).toEqual(['no ticks at all']);
  expect(ticked('')).toEqual([null]);
});

test('a list of names gives a very long one cut short, and the rest as they are', () => {
  const words = (names: readonly string[]) =>
    listed(names, 'or')
      .map((part) => (typeof part === 'object' ? part.props.children : part))
      .join('');

  const pasted = 'Bulbasaur Ivysaur Venusaur Charmander Charmeleon Charizard Squirtle';
  const cut = 'Bulbasaur Ivysaur Venusaur Charmander Ch…';

  expect(words([pasted])).toBe(cut);
  expect(words(['Ace', pasted])).toBe(`Ace or ${cut}`);
  expect(words(['x'.repeat(40)])).toBe('x'.repeat(40));
  expect(words(['⭐'.repeat(41)])).toBe(`${'⭐'.repeat(40)}…`);
});

test('an unpaired tick leaves the sentence prose rather than opening a span it cannot close', () => {
  for (const message of ['a`b', '`', '``', 'a `b` c', 'a `b` c`', '`a`b`c`', '']) {
    expect(faithful(message)).toEqual(kept(message));
  }
});

test('a refusal sets what the reader typed as code whole, whatever ticks are in it', () => {
  const coded = (typed: string) => spans(read(typed).error ?? '').filter((_, index) => index % 2 === 1);

  expect(coded('a`b(c)')).toEqual(['a`b']);
  expect(coded('(shiny)`a')).toEqual(['&', ',', '`a']);
  expect(coded('(shiny) a``b `c`')).toEqual(['&', ',', 'a``b `c`']);
  expect(coded('tag(a`b, c)')).toEqual(['tag(…)', 'tag(a`b),tag(c)']);
  expect(coded('iv(4`0)')).toEqual(['4`0', '40-45', '40..']);
  expect(coded('caught(`)')).toEqual(['`', '2024-06', '2024-06-01..2024-06-15']);
});
