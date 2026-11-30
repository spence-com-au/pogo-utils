#!/usr/bin/env node

/**
 * PGSharp's backup, `PGSData.dat`, converted to JSON and back.
 *
 * Usage, from the repository root, where a FILE of `-` is standard input:
 *
 *   pnpm pgsdata to-json FILE > backup.json
 *     Write the backup as JSON. A plain number is a Java `Float`, `{"I": 5}` an `Integer` and `{"J": "5"}` a `Long`.
 *
 *   pnpm pgsdata to-dat FILE > PGSData.dat
 *     Write the JSON as a backup. A backup the site built gives back the same bytes if its JSON is not edited.
 *
 * `help`, or `--help` beside either command, prints this.
 */

import { said } from '../src/errors.ts';
import { datToJson, jsonToDat } from '../src/pgsharp/pgsdata-json.ts';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: 'boolean', default: false },
  },
});

const [command = 'help', file, ...rest] = options.help ? [] : positionals;

/** The synopsis out of this file's own header, as `inventory.mts` reads its own. */
const USAGE = readFileSync(new URL(import.meta.url), 'utf8')
  .match(/Usage[^]*?(?=\n \*\/)/)?.[0]
  .replace(/^ \* ?/gm, '');

if ((command === 'to-json' || command === 'to-dat') && file !== undefined && rest.length === 0) {
  try {
    if (command === 'to-dat' && process.stdout.isTTY) {
      throw new Error('a backup is binary, so send it to a file: pnpm pgsdata to-dat FILE > PGSData.dat');
    }

    const input = readFileSync(file === '-' ? 0 : file);
    process.stdout.write(command === 'to-json' ? datToJson(input) : jsonToDat(input.toString()));
  } catch (error) {
    console.error(said(error));
    process.exitCode = 1;
  }
} else {
  (command === 'help' ? console.log : console.error)(USAGE);
  process.exitCode = command === 'help' ? 0 : 1;
}
