#!/usr/bin/env node

/**
 * Convert a PGSharp backup (HLXBKUP) between the raw bytes PGSharp reads and the JSON payload inside, so one can be
 * read, diffed or edited and packed back.
 *
 * Usage, from the repository root. A FILE of `-` is standard input.
 *
 *   pnpm pgsdata to-json FILE [--password PW] > backup.json
 *     Decrypt a backup and write the JSON it holds. A no-password backup takes no --password; a password-protected
 *     backup needs the password it was written with, and refuses to decrypt without it.
 *
 *   pnpm pgsdata to-dat FILE [--password PW] > PGSBackup.dat
 *     Pack a JSON payload as a backup. With no --password it writes the no-password variant, as the site does. With
 *     one, the backup is sealed under AES-256-GCM, as the app does when the user gives it a password.
 *
 * `help`, or `--help` beside any command, prints this.
 */

import { encrypt, isBackup, plain, read } from '../src/core/hlxbkup.mts';
import { said } from '../src/errors.ts';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

// A reader that closes the pipe early (e.g. `head`) is not an error this script makes noise about — the same way any
// standard Unix tool exits quietly when its stdout goes away.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') {
    process.exit(0);
  }

  throw error;
});

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    password: { type: 'string' },
    help: { type: 'boolean', default: false },
  },
});

const [command = 'help', file, ...rest] = options.help ? [] : positionals;

/** The synopsis out of this file's own header, as `inventory.mts` reads its own. */
const USAGE = readFileSync(new URL(import.meta.url), 'utf8')
  .match(/Usage[^]*?(?=\n \*\/)/)?.[0]
  .replace(/^ \* ?/gm, '');

async function run() {
  if ((command !== 'to-json' && command !== 'to-dat') || file === undefined || rest.length) {
    (command === 'help' ? console.log : console.error)(USAGE);
    process.exitCode = command === 'help' ? 0 : 1;

    return;
  }

  if (command === 'to-dat' && process.stdout.isTTY) {
    throw new Error('a backup is binary, so send it to a file: pnpm pgsdata to-dat FILE > PGSBackup.dat');
  }

  const input = readFileSync(file === '-' ? 0 : file);

  if (command === 'to-json') {
    if (!isBackup(input)) {
      throw new Error('not a PGSharp HLXBKUP backup');
    }

    const payload = await read(input, options.password);
    process.stdout.write(payload);
    process.stdout.write('\n');
  } else {
    const payload = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    const bytes = options.password === undefined ? plain(payload) : await encrypt(payload, options.password);
    process.stdout.write(bytes);
  }
}

try {
  await run();
} catch (error) {
  console.error(said(error));
  process.exitCode = 1;
}
