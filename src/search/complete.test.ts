/**
 * What the Search box offers as a reader types, and what taking a row does to the text — read as the page reads it,
 * the word at a caret first and the row taken in its place after.
 */

import { expect, test } from 'vitest';

import { ATOMS } from './atoms.js';
import { awaiting, completions, finished, joined, taken, tints, wordAt } from './complete.js';
import { read } from './parse.js';
import { GROUPS, RANGES, TERMS_BY_ID } from './terms.js';
import { isGroup, leafText } from './tree.js';

/** The rows a word is offered, as what each writes. */
const writes = (typed: string) => completions(typed).map((row) => row.writes);

/** The text after the row writing `chosen` is taken at the caret, which `|` marks in `text`. */
function take(text: string, chosen: string) {
  const caret = text.indexOf('|');
  const bare = text.replace('|', '');
  const word = wordAt(bare, caret);
  const row = word && completions(word.typed).find((one) => one.writes === chosen);

  if (!word || !row) {
    throw new Error(`${chosen} is not offered at ${text}`);
  }

  const after = taken(bare, word, row);

  return `${after.text.slice(0, after.caret)}|${after.text.slice(after.caret)}`;
}

test('a word not yet started is offered every term, range, atom, named level and move slot', () => {
  const offered = new Set(writes(''));

  for (const { term } of TERMS_BY_ID.values()) {
    expect(offered).toContain(term);
  }

  for (const name of ATOMS.keys()) {
    expect(offered).toContain(`${name}()`);
  }

  expect(offered).toContain('cp');
  expect(offered).toContain('attack');
  expect(offered).toContain('buddy3');
  expect(offered).toContain('@4');
});

test('no two rows share a kind and a label, which is what the list tells them apart by', () => {
  /*
   * Not what they write: the HP range and the HP IV range both write `hp`, the one with the caret after it and the
   * other before. A pair the page keys two rows alike by would draw one of them in the other's place.
   */
  for (const typed of ['', 'hp', 'dra', 'bud', 'a']) {
    const keys = completions(typed).map((row) => `${row.kind}:${row.label}`);

    expect(
      keys.filter((key, at) => keys.indexOf(key) !== at),
      typed,
    ).toEqual([]);
  }

  expect(completions('hp').filter((row) => row.writes === 'hp')).toHaveLength(2);
});

test('the rows leading with the word come first, then the species, then the rest', () => {
  expect(writes('dra').slice(0, 6)).toEqual(['dragon', '<dragon', '>dragon', '@dragon', 'dratini', '+dratini']);
});

test('a chip is found by a word it answers to as well as by its label', () => {
  expect(writes('alolan')).toContain('alola');
  expect(writes('Alolan')).toContain('alola');
});

test('a named level is found by its name and writes its number', () => {
  expect(writes('great')).toContain('buddy3');
  expect(completions('great').find((row) => row.writes === 'buddy3')).toMatchObject({ label: 'Great Buddy' });
});

test('a move slot is found by what it is called', () => {
  expect(writes('fast')).toContain('@1');
  expect(writes('@')).toEqual(expect.arrayContaining(['@special', '@3move', '@fire', '@1', '@4']));
});

test('a family row says what it adds to the species', () => {
  expect(completions('pika').find((row) => row.writes === '+pikachu')?.help).toBe(
    '`+pikachu` also matches its evolutions.',
  );
});

test('a term row carries its group’s help, and a range row says how to write a span', () => {
  const status = GROUPS.find((group) => group.id === 'status');

  expect(completions('shiny').find((row) => row.writes === 'shiny')?.help).toBe(status?.help);
  expect(completions('cp').find((row) => row.writes === 'cp')?.help).toMatch(/span/);
  expect(completions('attack').find((row) => row.writes === 'attack')?.help).toMatch(/bars/);
});

test('every row that writes a whole search reads back as the pill it names', () => {
  /*
   * A range's own row writes its bare phrase for a reader to finish, an atom's row its empty call and a slot row its
   * mark, so none of them is a search yet. Everything else is text the box hands straight to the parser, and a row
   * reading back as anything but its own pill would put a different search on the cards than the one the list said it
   * would.
   */
  const unfinished = new Set(['Ranges', 'Local only', 'Move slots']);
  const whole = completions('').filter((row) => !unfinished.has(row.kind));

  for (const row of whole) {
    const { tree } = read(row.writes);
    const only = tree && isGroup(tree) ? tree.parts : [];

    expect(only, row.writes).toHaveLength(1);
    expect(only[0] && !isGroup(only[0]) ? leafText(only[0]) : null, row.writes).toBe(row.writes);
    expect(only[0]?.kind, row.writes).not.toBe('name');
  }
});

test('the word at the caret runs between two pieces of punctuation, the spaces either side left out', () => {
  expect(wordAt('shiny & dra', 11)).toEqual({ start: 8, end: 11, typed: 'dra' });
  expect(wordAt('shiny & dragon,water', 10)).toEqual({ start: 8, end: 14, typed: 'dr' });
  expect(wordAt('shiny & ', 8)).toEqual({ start: 8, end: 8, typed: '' });
  expect(wordAt('', 0)).toEqual({ start: 0, end: 0, typed: '' });
  expect(wordAt('!sh', 3)).toEqual({ start: 1, end: 3, typed: 'sh' });
});

test('a caret inside an atom is in no word, the call’s brackets and commas being its own', () => {
  const half = 'shiny & costume(go';
  const whole = 'costume(gofest, x) & dra';

  // Half typed, and with the caret on the name, in the arguments or past a comma inside them.
  expect(wordAt(half, half.length)).toBeNull();
  expect(wordAt(half, 'shiny & cost'.length)).toBeNull();
  expect(wordAt(whole, 'costume(gofest, '.length)).toBeNull();

  // Once the call is closed, the words around it are words again.
  expect(wordAt(whole, whole.length)).toEqual({ start: 21, end: 24, typed: 'dra' });
  expect(wordAt(half, 'shi'.length)).toEqual({ start: 0, end: 5, typed: 'shi' });
});

test('a row takes the place of the whole word, leaving what is around it', () => {
  expect(take('shiny & dra|', 'dragon')).toBe('shiny & dragon|');
  expect(take('shiny & dr|a,water', 'dragon')).toBe('shiny & dragon|,water');
  expect(take('!sh|', 'shiny')).toBe('!shiny|');
  expect(take('|', 'cp')).toBe('cp|');
});

test('an IV range leaves the caret in front of its phrase, where the span is typed', () => {
  expect(take('shiny & att|', 'attack')).toBe('shiny & |attack');
});

test('an atom’s row writes its empty call with the caret between the brackets, and a value typed there reads', () => {
  const after = take('shiny & cost|', 'costume()');

  expect(after).toBe('shiny & costume(|)');
  expect(take('|', 'caught()')).toBe('caught(|)');

  const { tree } = read(after.replace('|', 'gofest'));

  expect(tree && isGroup(tree) ? tree.parts[1] : null).toMatchObject({
    kind: 'atom',
    name: 'costume',
    value: 'gofest',
  });
});

test('a typed word finds an atom’s row beside the term it shares letters with, which is left as it was', () => {
  const status = GROUPS.find((group) => group.id === 'status');

  expect(writes('cost')).toEqual(expect.arrayContaining(['costume', 'costume()']));
  expect(writes('iv')).toContain('iv()');
  expect(completions('cost').find((row) => row.writes === 'costume')).toEqual({
    writes: 'costume',
    label: 'Costume',
    kind: status?.label,
    help: status?.help,
  });
});

test('an atom’s row carries its own label, is headed as local-only, and says what goes between the brackets', () => {
  const rows = completions('');

  for (const atom of ATOMS.values()) {
    expect(rows.find((row) => row.writes === `${atom.name}()`)).toMatchObject({
      label: atom.label,
      kind: 'Local only',
      help: atom.help,
    });
  }

  const help = (name: string) => ATOMS.get(name)?.help;

  expect(help('costume')).toMatch(/part of a name/);
  expect(help('iv')).toMatch(/0 to 45/);
  expect(help('attack')).toMatch(/0 to 15/);
  expect(help('caught')).toMatch(/\.\./);
});

test('a caret between the brackets of an empty call is awaiting its value, and nowhere else is', () => {
  expect(awaiting('shiny & costume()', 'shiny & costume('.length)).toBe(true);
  expect(awaiting('costume(  )', 'costume( '.length)).toBe(true);
  expect(awaiting('costume(  )', 'costume(  '.length)).toBe(true);
  expect(awaiting('costume(', 'costume('.length)).toBe(true);
  expect(awaiting('!iv()', '!iv('.length)).toBe(true);

  // Past the `)` of a call typed whole, which is read on the pause, and on its name, up to the `(` itself.
  expect(awaiting('shiny & iv()', 'shiny & iv()'.length)).toBe(false);
  expect(awaiting('iv()', 'i'.length)).toBe(false);
  expect(awaiting('iv()', 'iv'.length)).toBe(false);

  // A value typed, the caret gone on to another word, or no call at all.
  expect(awaiting('costume(g)', 'costume(g'.length)).toBe(false);
  expect(awaiting('costume() & shiny', 'costume() & shiny'.length)).toBe(false);
  expect(awaiting('shiny', 3)).toBe(false);
});

test('a joiner left at the end says nothing yet, and is dropped', () => {
  expect(finished('shiny & ')).toBe('shiny');
  expect(finished('fire,')).toBe('fire');
  expect(finished('shiny|lucky;')).toBe('shiny|lucky');
  expect(finished('!')).toBe('!');
  expect(finished('')).toBe('');
});

test('text is made ready for another clause with one `&`, and an empty box with none', () => {
  expect(joined('shiny')).toBe('shiny & ');
  expect(joined('shiny & ')).toBe('shiny & ');
  expect(joined('fire,')).toBe('fire & ');
  expect(joined('  ')).toBe('');
});

test('each word is tinted by what it reads as, its group’s hue for a term', () => {
  const text = 'shiny & !fire,pikachu & cp1500- & costume(gofest)';
  const hue = (id: string) => GROUPS.find((group) => group.terms.some((term) => term.id === id))?.hue;

  expect(tints(text).map(({ start, end, kind, hue: tint }) => [text.slice(start, end), kind, tint])).toEqual([
    ['shiny', 'term', hue('shiny')],
    ['fire', 'term', hue('fire')],
    ['pikachu', 'name', undefined],
    ['cp1500-', 'range', undefined],
    ['costume(gofest)', 'atom', undefined],
  ]);
});

test('a query half typed is still tinted, and its words are found where a caret would find them', () => {
  const text = '🐉 nick, (shiny & costume(go';

  expect(tints(text).map(({ start, end }) => text.slice(start, end))).toEqual(['🐉 nick', 'shiny', 'costume(go']);
  expect(read(text).error).toMatch(/costume\(.*never closed/);
});

test('every range with a phrase has a row', () => {
  const offered = new Set(writes(''));

  for (const range of RANGES) {
    expect(offered.has(`${range.prefix}${range.suffix ?? ''}`) || range.prefix + (range.suffix ?? '') === '').toBe(
      true,
    );
  }
});
