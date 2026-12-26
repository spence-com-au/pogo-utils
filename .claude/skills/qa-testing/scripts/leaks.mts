#!/usr/bin/env node

/**
 * Whether text bound for somewhere public holds anything out of the real export, asked of a script rather than of
 * somebody reading it through, as one friend's name among thousands is easily missed.
 *
 * Usage, from the repository root:
 *
 *   node .claude/skills/qa-testing/scripts/leaks.mts EXPORT FILE...
 *     Look in each FILE for every name, id and time that EXPORT holds, and for where each gym holding one of its
 *     Pokémon is. A name is found in any case and inside a link to a search, and an id as code writes it, `1_234n`, or
 *     as `JSON.parse` rounds it. Prints the file, the line and the field of each one found, never the value, and fails
 *     where there is any.
 *
 *     What turns up by chance is left out: a word that `README.md`, `GLOSSARY.md` or the game master uses, text under
 *     four characters and a number under ten digits, unless it says where a gym is or whose a Pokémon was. A nickname
 *     can be an ordinary word all the same, so read the line before calling it a leak. What is not seen is a date, as
 *     the export has only milliseconds, and a name of two words with a line break between them, so read for those
 *     yourself.
 *
 * `--help` or `-h` prints this.
 */

import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { contentsOf } from '../../../../src/core/node/files.mts';
import { refuse, usageOf } from '../../../../src/core/node/usage.mts';
import { said } from '../../../../src/errors.ts';
import { GAME_MASTER } from '../../../../src/generated.ts';
import { parseSnapshot, type Snapshot } from '../../../../src/tools/inventory/snapshot.mts';

/** What this repository already says to everybody, whose words give nobody away. */
const PUBLISHED = ['README.md', 'GLOSSARY.md', GAME_MASTER]
  .map((path) => readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8'))
  .join('\n')
  .toLowerCase();

/** Text the game wrote rather than anybody playing it, the same in every account. */
const GAMES_OWN = new Set([
  'combatLeagueId',
  'currencyType',
  'formName',
  'itemName',
  'limitedPokemonIdentifier',
  'originEvents',
]);

/** A shorter number is a count, a CP or a species. An id has 15 digits or more, and a time 13. */
const LONG_NUMBER = /^\d{10,}$/;

/** Telling however short, unless it is nought: where the gym holding a Pokémon is, and which trainer it came from. */
const TELLING = /^(?:deployedGym(?:Lat|Lng)Degree|tradingOriginalOwnerHash)$/;

/** Each text and number in `value`, with the field it is in. One in a list goes by the list's. */
function* fieldsOf(value: unknown, field = ''): Generator<[field: string, value: number | string]> {
  if (typeof value === 'string' || typeof value === 'number') {
    yield [field, value];
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, one] of Object.entries(value)) {
      yield* fieldsOf(one, Array.isArray(value) ? field : key);
    }
  }
}

/** What tells this account from another, in lower case and without a number's sign, each with the field it is in. */
function identifying(mine: Snapshot): Map<string, string> {
  const found = new Map<string, string>();

  for (const [field, read] of fieldsOf(mine)) {
    const value = String(read)
      .trim()
      .toLowerCase()
      .replace(/^-(?=[\d.]+$)/, '');
    const isNumber = typeof read === 'number' || /^\d+$/.test(value);
    const telling = isNumber
      ? LONG_NUMBER.test(value) || (TELLING.test(field) && read !== 0)
      : value.length >= 4 && !GAMES_OWN.has(field);

    if (!telling) {
      continue;
    }

    // An id is past what a number holds exactly, so a script that read the export with `JSON.parse` writes it rounded.
    for (const written of isNumber ? [value, String(Number(value))] : [value]) {
      if (!found.has(written)) {
        found.set(written, field);
      }
    }
  }

  return found;
}

/** The export in `file`. What `JSON.parse` says of a file that holds none can quote it, so it is not repeated. */
function exportIn(file: string): Snapshot {
  const text = contentsOf(file).toString('utf8');

  try {
    return parseSnapshot(text);
  } catch (error) {
    throw new Error(`${file} is no export, which is what the first argument has to be`, { cause: error });
  }
}

/** `text` out of the escapes of a link, once. One that stands for no text is left as it is. */
const unescaped = (text: string) =>
  text.replaceAll(/(?:%[\da-f]{2})+/gi, (escaped) => {
    try {
      return decodeURIComponent(escaped);
    } catch {
      return escaped;
    }
  });

/**
 * `line` as it stands, as a link and as code. A name goes into a link to a search after an `N` and escaped twice,
 * `#keep` as `A1_N%2523keep`. Code writes a line break as `\n` and may write the number 1234 as `1_234n`.
 */
const readings = (line: string) => [
  line,
  unescaped(unescaped(line).replaceAll('_N', ' ')),
  line.replaceAll(/\\[nrt]/g, ' ').replaceAll(/(?<=\d)(?:_(?=\d)|n\b)/g, ''),
];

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
    refuse(usageOf(import.meta.url), 'name the export, then each file to look in');
  }

  const telling = [...identifying(exportIn(mine))];

  for (const file of files) {
    const lines = contentsOf(file).toString('utf8').split('\n');
    const read = lines.map((line) => readings(line).join('\n').toLowerCase());
    const text = read.join('\n');
    const held = telling.filter(([value]) => holds(text, value) && !holds(PUBLISHED, value));

    for (const [at, line] of read.entries()) {
      for (const [value, field] of held.filter(([one]) => holds(line, one))) {
        console.log(`${file}:${at + 1} holds a ${field} of ${value.length} characters`);
        process.exitCode = 1;
      }
    }
  }

  console.log(
    `looked in ${files.length} file(s) for ${telling.length.toLocaleString('en')} names, ids, times and places`,
  );
}

try {
  run();
} catch (error) {
  console.error(said(error));
  process.exitCode = 1;
}
