import { createHash } from 'node:crypto';
import type { Rule } from 'eslint';

/** What a real export gives away without a name to go with it, by the message each is reported with. */
const SHAPES = {
  // A Pokémon's ID, a tag's or the S2 cell a Pokémon was caught in. Each is a 64-bit number, so it has at most 20
  // digits and next to never fewer than 16. The ends leave out the digits of a hash, a hexadecimal number and a
  // decimal, but not an ID straight after a `\n`.
  id: /(?<![\da-fx.]|\d_)\d(?:_?\d){15,19}n?(?!\w|\.\d)/gi,

  // A time in milliseconds, from 2001 to 2033, that is not on the second.
  milliseconds: /(?<![\da-fx.]|\d_)1(?:_?\d){9}(?!_?000)(?:_?\d){3}(?!\w|\.\d)/gi,

  // When PGSharp wrote the export, as `2026-12-04 10:15:00 AEDT`, but not on the minute.
  written: /(?<!\d)\d{4}-\d{2}-\d{2} \d{2}:\d{2}:(?!00)\d{2}(?!\d)/g,
};

/**
 * What a number made up by hand has and a real one next to never does: a run of zeros or of another digit, or the
 * digits in order. At most six digits come before the run, since a cell's first digits are its place: six give it to
 * the nearest 15 km or so, and ten, with zeros after them, to the street.
 */
const MADE_UP = /^\d{0,6}(\d)\1{7}|12345678/;

/** A word that could be a trainer's name, which is 4 to 15 letters and digits. One straight after a `\n` counts. */
const WORD = /(?:(?<=\\[bnrt])|(?<![a-z\d\\]))[a-z\d]{4,15}(?![a-z\d])/gi;

/** The start of each word's hash, kept since the files share most of their words. */
const hashes = new Map<string, string>();

/**
 * Reports an ID or a time that looks copied from a real export, and any of the trainer names given, wherever in the
 * file it is: a string, a number, a comment or a fixture's JSON.
 *
 * It goes by the shape of an ID or a time, so that it needs no list of the real ones for this repository to publish. A
 * name has no shape to go by, so `names` lists the ones to look for, each by the first six digits of the SHA-256 of it
 * in lower case. The whole hash of a name so short is soon guessed, where a great many names share its first six digits
 * and next to no word in these files does. A name nobody has listed is past what this can check.
 */
export const personallyIdentifiableInformation: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: { description: 'Refuse an ID, a time or a name that looks copied from a real export' },
    schema: [
      {
        type: 'object',
        properties: { names: { type: 'array', items: { type: 'string', pattern: '^[\\da-f]{6}$' } } },
        additionalProperties: false,
      },
    ],
    defaultOptions: [{ names: [] }],
    messages: {
      id: 'This looks like an ID from a real export. Make one up that shows it, such as `3000000000000000001`.',
      milliseconds: 'This looks like a time from a real export. Make one up that is on the second.',
      written: 'This looks like a time from a real export. Make one up that is on the minute.',
      name: 'This looks like the name of a real trainer. Use a made-up one, such as Alice.',
    },
  },
  create({ options, report, sourceCode }) {
    const names = new Set<string>(options[0].names);

    const refuse = (messageId: string, { 0: value, index }: RegExpExecArray) => {
      const start = sourceCode.getLocFromIndex(index);
      const end = sourceCode.getLocFromIndex(index + value.length);

      report({ loc: { start, end }, messageId });
    };

    const check = () => {
      for (const [messageId, shape] of Object.entries(SHAPES)) {
        for (const match of sourceCode.text.matchAll(shape)) {
          if (!MADE_UP.test(match[0].replaceAll('_', ''))) {
            refuse(messageId, match);
          }
        }
      }

      for (const match of sourceCode.text.matchAll(WORD)) {
        if (names.has(hashOf(match[0].toLowerCase()))) {
          refuse('name', match);
        }
      }
    };

    // The root of a script, and of a JSON file.
    return { Program: check, Document: check };
  },
};

function hashOf(word: string): string {
  const hash = hashes.get(word) ?? createHash('sha256').update(word).digest('hex').slice(0, 6);

  hashes.set(word, hash);

  return hash;
}
