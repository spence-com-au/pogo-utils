#!/usr/bin/env node

/**
 * Convert a PGSharp backup (HLXBKUP) between the raw bytes PGSharp reads and the JSON payload inside, so one can be
 * read, diffed or edited and packed back.
 *
 * Usage, from the repository root. A FILE of `-` is standard input.
 *
 *   pnpm pgsdata to-dat FILE [--password PW] > PGSBackup.dat
 *     Pack a JSON payload as a backup. With no --password it seals under AES-256-GCM with the site's default
 *     password, as the page itself does — PGSharp refuses the plain envelope on import and empty-password backups
 *     at the import prompt. With one, the backup is sealed under that password instead.
 *
 *   pnpm pgsdata to-json FILE [--password PW] > backup.json
 *     Decrypt a backup and write the JSON it holds, indented. With no --password it reads the plain envelope or one
 *     sealed with the site's default password (`pogo-utils`); a backup sealed with anything else needs that password.
 *
 * `help`, or `--help` or `-h` beside any command, prints this.
 */

import { encrypt, read, sectionHash, WrongPassword } from '../src/core/hlxbkup.mts';
import { said } from '../src/errors.ts';
import { DEFAULT_BACKUP_PASSWORD } from '../src/pgsharp/password.ts';
import { contentsOf } from '../src/core/node/files.mts';
import { refuse, usageOf } from '../src/core/node/usage.mts';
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

/** The synopsis out of this file's own header. */
const USAGE = usageOf(import.meta.url);

// Everything that can throw, `parseArgs` on a bad flag included, runs in here so the one `catch` below reports it.
async function run() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      password: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  const [command = 'help', file, ...rest] = options.help ? [] : positionals;

  if (command === 'help') {
    console.log(USAGE);

    return;
  }

  if (command !== 'to-json' && command !== 'to-dat') {
    refuse(USAGE, `no command is called ${JSON.stringify(command)}`);
  }

  if (file === undefined || rest.length > 0) {
    refuse(USAGE, `${command} takes one FILE`);
  }

  // As `--password="$PASSWORD"` gives it with the variable unset. `to-json` takes one, which is how a backup already
  // sealed under it is read.
  if (command === 'to-dat' && options.password === '') {
    refuse(USAGE, '--password is empty, which PGSharp refuses on import; pass a password, or leave the flag out');
  }

  if (command === 'to-dat' && process.stdout.isTTY) {
    throw new Error('a backup is binary, so send it to a file: pnpm pgsdata to-dat FILE > PGSBackup.dat');
  }

  const input = file === '-' ? readFileSync(0) : contentsOf(file);

  try {
    process.stdout.write(await (command === 'to-json' ? unpack : pack)(input, options.password));
  } catch (error) {
    throw new Error(`${file === '-' ? 'standard input' : file}: ${said(error)}`, { cause: error });
  }
}

/**
 * The JSON a backup holds, indented so that it can be read, diffed and edited: it is sealed all on one line. `pack`
 * writes it back that way.
 */
async function unpack(backup: Uint8Array, password?: string): Promise<string> {
  let payload: Uint8Array;

  // The default matches the password the page seals with, so the common case — a backup the reader built with the
  // page — opens with no --password. When the reader left --password off and the default doesn't decrypt, the backup is
  // sealed under some other password rather than corrupt, so tell them so instead of leaving them to read "the password
  // is wrong" and wonder which password that is.
  try {
    payload = await read(backup, password ?? DEFAULT_BACKUP_PASSWORD);
  } catch (error) {
    if (password === undefined && error instanceof WrongPassword) {
      throw new Error('this backup is password-protected: pass --password with the password it was sealed under', {
        cause: error,
      });
    }

    throw error;
  }

  return `${written(parsed(payload), 2)}\n`;
}

/** The backup a JSON payload makes, refusing JSON that is not one's rather than sealing it without a word. */
async function pack(json: Uint8Array, password = DEFAULT_BACKUP_PASSWORD): Promise<Uint8Array> {
  const payload = parsed(json);

  if (!isPayload(payload)) {
    throw new Error('not the JSON of a PGSharp backup, which holds an object called `personal`');
  }

  return encrypt(new TextEncoder().encode(written(await rehash(payload))), password);
}

/**
 * What JSON says, with a whole number too large for a JavaScript number to hold as a `bigint`, which keeps every digit
 * of it for `written`.
 */
const parsed = (json: Uint8Array): unknown =>
  JSON.parse(new TextDecoder().decode(json), (_key, value: unknown, context?: { source: string }) =>
    Number.isInteger(value) && !Number.isSafeInteger(value) && /^-?\d+$/.test(context?.source ?? '')
      ? BigInt(context?.source ?? '')
      : value,
  );

/** The JSON of what `parsed` answered, a `bigint` in it as the number it was read from. */
const written = (value: unknown, indent?: number): string =>
  JSON.stringify(value, (_key, held: unknown) => (typeof held === 'bigint' ? rawJSON(String(held)) : held), indent);

/** `JSON.rawJSON`, which TypeScript's own library does not declare yet. */
const { rawJSON } = JSON as unknown as { rawJSON: (text: string) => unknown };

/** What a backup's JSON is known by: the site writes `personal` in every one, and `rehash` looks in it. */
interface Payload {
  personal: { sections?: Record<string, unknown> };
}

function isPayload(value: unknown): value is Payload {
  const personal = (value as Partial<Payload> | null)?.personal;

  return typeof personal === 'object' && personal !== null && !Array.isArray(personal);
}

/**
 * Walk every section under `personal.sections` and set its `count` and `sha256` to what the items now are. Half of
 * what `to-dat` is for is packing a hand-edited JSON back as a backup, but a section's `sha256` is over the items the
 * file carries, and PGSharp refuses an import whose stored hash does not match — so an edited `backup.json` with the
 * old hash left in place writes a backup PGSharp reads wrongly rather than reads at all. A section the file hands
 * through that is not of that shape (missing `items`, a hash the reader has already overwritten, or an entry someone
 * added to the top level) is passed on unchanged, so the common `sections: {}` on an empty profile does not throw.
 */
async function rehash(payload: Payload): Promise<Payload> {
  const { sections } = payload.personal;

  if (!sections || typeof sections !== 'object') {
    return payload;
  }

  for (const [name, section] of Object.entries(sections)) {
    if (section && typeof section === 'object' && !Array.isArray(section)) {
      const s = section as { version?: unknown; items?: unknown; count?: number; sha256?: string };

      if (typeof s.version === 'number' && Array.isArray(s.items)) {
        sections[name] = {
          ...s,
          count: s.items.length,
          sha256: await sectionHash({ version: s.version, count: s.items.length, items: s.items }),
        };
      }
    }
  }

  return payload;
}

try {
  await run();
} catch (error) {
  console.error(said(error));
  process.exitCode = 1;
}
