#!/usr/bin/env node

/**
 * Whether text bound for somewhere public holds anything out of the real export, asked of a script rather than of
 * somebody reading it through, as one friend's name among thousands is easily missed.
 *
 * Usage, from the repository root:
 *
 *   node .claude/skills/qa-testing/scripts/leaks.mts EXPORT FILE...
 *     Look in each FILE for every name, id and time that EXPORT holds. Prints the file, the line and the field of each
 *     one found, never the value, and fails where there is any.
 *
 *     Anything under four characters is left out, since it turns up by chance, and so is a word this repository
 *     already uses. A nickname can be an ordinary word all the same, so read the line before calling it a leak.
 *
 * `--help` or `-h` prints this.
 */

import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { usageOf } from '../../../../src/core/node/usage.mts';
import { said } from '../../../../src/errors.ts';
import { GAME_MASTER } from '../../../../src/generated.ts';

/** What this repository already says to everybody, whose words give nobody away. */
const PUBLISHED = ['README.md', 'GLOSSARY.md', GAME_MASTER]
  .map((path) => readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8'))
  .join('\n');

/** Each field of an export with text or a whole number in it. Read as text, as an id is past what a number holds. */
const FIELD = /"(\w+)":\s*(?:("(?:[^"\\]|\\.)*")|(\d+)\b(?!\.))/g;

/** Text the game wrote rather than anybody playing it, the same in every account. */
const GAMES_OWN = new Set(['formName', 'limitedPokemonIdentifier']);

/** A shorter number is a count, a CP or a species. An id has 15 digits or more, and a time 13. */
const LONG_NUMBER = 10;

/** What tells this account from another, each with the field it came out of. */
function identifying(text: string): Map<string, string> {
  const found = new Map<string, string>();

  for (const [, field = '', quoted, digits = ''] of text.matchAll(FIELD)) {
    const value = quoted === undefined ? digits : (JSON.parse(quoted) as string).trim();
    const telling = quoted === undefined ? value.length >= LONG_NUMBER : value.length >= 4 && !GAMES_OWN.has(field);

    if (telling && !found.has(value)) {
      found.set(value, field);
    }
  }

  return found;
}

/** Whether `text` has `value` in it as a word of its own, rather than as part of a longer one. */
function holds(text: string, value: string): boolean {
  for (let at = text.indexOf(value); at >= 0; at = text.indexOf(value, at + 1)) {
    if (!/[\p{L}\p{N}]/u.test(`${text[at - 1] ?? ' '}${text[at + value.length] ?? ' '}`)) {
      return true;
    }
  }

  return false;
}

function run() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { help: { type: 'boolean', short: 'h', default: false } },
  });
  const [mine, ...files] = positionals;

  if (values.help) {
    console.log(usageOf(import.meta.url));

    return;
  }

  if (mine === undefined || files.length === 0) {
    throw new Error('name the export, then each file to look in');
  }

  const telling = [...identifying(readFileSync(mine, 'utf8'))];

  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const held = telling.filter(([value]) => holds(text, value) && !holds(PUBLISHED, value));

    for (const [at, line] of text.split('\n').entries()) {
      for (const [value, field] of held.filter(([one]) => holds(line, one))) {
        console.log(`${file}:${at + 1} holds a ${field} of ${value.length} characters`);
        process.exitCode = 1;
      }
    }
  }

  console.log(`looked in ${files.length} file(s) for ${telling.length.toLocaleString('en')} names, ids and times`);
}

try {
  run();
} catch (error) {
  console.error(said(error));
  process.exitCode = 1;
}
