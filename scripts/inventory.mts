#!/usr/bin/env node

/**
 * `scan` writes every Pokémon in storage as JSON Lines, one object per Pokémon: species, form, costume, shiny, lucky,
 * size, Dynamax or Gigantamax, CP, HP, level, IVs and moves, with the raw game IDs each was derived from beside it. It
 * reads them off PGSharp's export — the whole account, decoded, which PGSharp writes to a file on the phone once its
 * inventory export is switched on in its own settings. `dex` reads the screen with Tesseract, to walk the Pokédex,
 * which the export does not carry.
 *
 * The export is `PGSStats.json`, found by name wherever PGSharp's settings put it, read with `cat` over the shell and
 * turned into rows by `src/tools/inventory/snapshot.mts`: the species is the number the game gives it, the form is
 * named off the export's own form name, the level is the exact CP multiplier, and the IVs, shininess, luckiness, size,
 * shadow, purified, Dynamax, Gigantamax, the moves and the tags come straight off it.
 *
 * PGSharp is a modified client, and reading the game's data out of it — like driving the phone for `dex` — breaks
 * Niantic's terms of service. These only read, but the risk to the account is the user's to weigh.
 *
 * Usage, from the repository root, with the phone plugged in and USB debugging on, or for `scan` alone connected over
 * wireless debugging; `dex` also wants Pokémon GO open and in English, and refuses a phone off USB, whose screen comes
 * too slowly over Wi-Fi to read:
 *
 *   pnpm inventory dex [OPTIONS]
 *     Walk the Pokédex and write one line of JSON for each species, then check the record against the counts each
 *     tab prints. Fails naming each region and tab that disagrees, keeping the lines it wrote.
 *
 *     --out FILE          write to FILE rather than pokedex.jsonl
 *     --from N, --to M    walk only numbers N to M, replacing just their lines of --out
 *     --keep-screens DIR  save each screen read to DIR
 *     also the shared --config, --serial, --user and --refresh
 *
 *   pnpm inventory scan [OPTIONS]
 *     Pull PGSharp's inventory export off the phone and write one line of JSON for each stored Pokémon. Switch the
 *     export on in PGSharp's settings first.
 *
 *     --out FILE   write to FILE rather than inventory.jsonl, replacing what it held
 *     also the shared --serial and --refresh
 *
 * Shared options:
 *
 *   --config FILE    take taps, swipes and waits from FILE, over `DEFAULTS` in `src/tools/inventory/config.mts`
 *   --serial SERIAL  the phone to drive, where more than one is plugged in
 *   --user N         the Android user whose copy of the game to drive: 0 personal, 10 a work profile
 *   --refresh        download the game data again rather than use a copy less than a week old
 *
 * A flag a command does not list is refused rather than ignored. `help`, or `--help` or `-h` beside any command, prints
 * this.
 */

import { said } from '../src/errors.ts';
import { adbCli, adbHeld, usbOnly } from '../src/core/node/adb-cli.mts';
import { Device, type Transport } from '../src/core/adb.mts';
import { configWith, DEFAULTS, type Config, type Point } from '../src/tools/inventory/config.mts';
import { CACHE, cachedIcon, loadGameData } from '../src/core/node/download.mts';
import { contentsOf } from '../src/core/node/files.mts';
import { tesseractCli } from '../src/core/node/ocr-cli.mts';
import { useEngine } from '../src/core/ocr.mts';
import { encodePng } from '../src/core/png.mts';
import { LAST_DEX } from '../src/pokemon/generations.ts';
import { pokedex, TABS, type Entry } from '../src/tools/inventory/pokedex-walk.mts';
import { PGSTATS, readExport, unreadExport } from '../src/tools/inventory/pgstats.mts';
import { parseSnapshot, rowsOf } from '../src/tools/inventory/snapshot.mts';
import { touchscreen } from '../src/core/touchscreen.mts';
import { refuse, refuseBlankSerial, usageOf } from '../src/core/node/usage.mts';
import { accessSync, constants, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs, type ParseArgsConfig } from 'node:util';

/**
 * The synopsis out of this file's own header. Read once rather than where it is printed, because an argument error
 * wants it as much as `help` does: a complaint about a flag is most useful beside the list the flag was not on.
 */
const USAGE = usageOf(import.meta.url);

/** Fails with the usage before the phone is reached, for a flag or an argument a command cannot take. */
function fail(message: string): never {
  return refuse(USAGE, message);
}

/**
 * `parseArgs`, with a flag it refuses — one it does not know, or one without its value — handed to `fail` rather than
 * thrown as a stack trace. A function rather than a `try` around the call, so that the options stay the literal at the
 * top level that `cli.test.mts` reads.
 */
function parsed<T extends ParseArgsConfig>(config: T) {
  try {
    return parseArgs(config);
  } catch (error) {
    return fail(said(error));
  }
}

const { values: options, positionals } = parsed({
  allowPositionals: true,
  options: {
    'out': { type: 'string' },
    'keep-screens': { type: 'string' },
    'from': { type: 'string' },
    'to': { type: 'string' },
    'config': { type: 'string' },
    'serial': { type: 'string' },
    'user': { type: 'string' },
    'refresh': { type: 'boolean' },
    'help': { type: 'boolean', short: 'h' },
  },
});

// `--help` stands in for the command rather than going beside it, so `scan --help` prints the usage instead of being
// refused as a flag `scan` does not act on.
const [command = 'help', ...stray] = options.help ? [] : positionals;

/**
 * Which flags each command acts on. `parseArgs` takes one flat set of options, so nothing else says where a flag
 * belongs: `scan --keep-screens DIR` would read the export and say nothing about a flag it does not act on. Stated once
 * here, so the rejection below and the usage block above cannot drift apart without a test noticing.
 *
 * `--config` is on `dex` alone, which drives the phone out of it, reading `taps`, `swipes` and `waits`; the fields are
 * named so the claim can be grepped for. `scan` reads the whole account from PGSharp's export in one pull, so it takes
 * none of the walk's flags — only where to write and which phone to read.
 */
const HONOURED: Record<string, readonly string[]> = {
  scan: ['out', 'serial', 'refresh'],
  dex: ['out', 'from', 'to', 'keep-screens', 'config', 'serial', 'user', 'refresh'],
};

// `hasOwn` rather than the lookup alone, because a plain object inherits from `Object.prototype`: `HONOURED.toString`
// answers a function, which is truthy, so `toString --refresh` reached `.includes` on it and threw where it should have
// fallen through to the usage. Only ever with a flag alongside, an empty list never invoking the filter.
const honoured = Object.hasOwn(HONOURED, command) ? HONOURED[command] : undefined;
const ignored = honoured ? Object.keys(options).filter((flag) => !honoured.includes(flag)) : [];

// Only for a command that has a list: `help` and a typo fall through to the foot of the script, which answers both.
if (ignored.length > 0) {
  fail(`${command} does not act on ${ignored.map((flag) => `--${flag}`).join(', ')}`);
}

// Refused for the reason a flag is: `scan backup.jsonl` would write `inventory.jsonl` and `dex 150 151` walk the whole
// Pokédex, each looking like it did what was asked.
if (honoured && stray.length > 0) {
  fail(`${command} takes no arguments, only flags: ${stray.join(' ')}`);
}

if (honoured) {
  refuseBlankSerial(USAGE, options.serial);
}

/**
 * A flag's whole-number value, or `fallback` where it was not given; refused where it is not a whole number. A blank
 * one is refused too, though `Number` reads it as 0: `--user=$PROFILE` with the variable unset would otherwise launch
 * user 0's copy of the game, the guess `onlyInstall` refuses to make (#594).
 */
function count(option: string, value: string | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }

  const n = Number(value);

  if (value.trim() === '' || !Number.isInteger(n) || n < 0) {
    throw new Error(`--${option} takes a whole number, not ${value}`);
  }

  return n;
}

// The CLI reads with the Tesseract on `PATH`; the pages install the WebAssembly build in its place.
useEngine(tesseractCli);

/**
 * What `read` makes of the JSON in `file`, the file named in whatever is wrong with it. `hint` goes after a complaint
 * that it is not JSON, for one that may be cut short.
 */
function inFile<T>(file: string, read: () => T, hint = ''): T {
  try {
    return read();
  } catch (error) {
    const reason = error instanceof SyntaxError ? `not JSON (${error.message})${hint}` : said(error);

    throw new Error(`${file}: ${reason}`, { cause: error });
  }
}

/**
 * The settings in `file` over `DEFAULTS`. The file is read outside `inFile`, since the message for one that cannot be
 * read names it already.
 */
function configIn(file: string): Config {
  const text = contentsOf(file).toString();

  return inFile(file, () => configWith(JSON.parse(text)));
}

/**
 * The walk's taps, swipes and waits, read here rather than in `configWith`, `config.mts` being shared with the browser,
 * which has no file to read. `--user` goes over the file's `"user"`, as a flag typed for one run should over a file
 * kept for every run.
 */
function dexConfig(): Config {
  return {
    ...(options.config === undefined ? DEFAULTS : configIn(options.config)),
    ...(options.user === undefined ? {} : { user: count('user', options.user, 0) }),
  };
}

/**
 * The whole box as `inventory.jsonl`, read off PGSharp's export: every Pokémon the game has in hand, decoded, read with
 * `cat` over the shell and turned into rows. The export is switched on in PGSharp's own settings, and a phone without
 * it there fails naming it, having written nothing. The game master's load follows the pull, so a cold-cache run with
 * no network fails before it writes.
 */
async function scan() {
  const out = options.out ?? 'inventory.jsonl';
  const device = new Device(adbCli(options.serial));

  // So that an unplugged, unauthorised or offline phone is named as that rather than reported as a missing export.
  await device.check();

  let text: string;

  // A present-but-corrupt export is not caught here: it reads fine and fails the parse below, a different thing to say
  // than that there is nothing to read.
  try {
    text = await readExport(device);
  } catch (error) {
    throw new Error(unreadExport(error), { cause: error });
  }

  const snapshot = inFile(PGSTATS, () => parseSnapshot(text), '; try again once PGSharp has finished writing it');
  const data = await loadGameData(CACHE, options.refresh);
  const rows = rowsOf(snapshot, data);

  writeFileSync(out, rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length > 0 ? '\n' : ''));
  console.error(`Wrote ${rows.length} Pokémon to ${out}`);
}

/**
 * The numbers `--from` and `--to` cover, read ahead of the phone so a typo is refused before anything is driven or
 * leased. Neither given is every number there is.
 */
function dexRange() {
  const from = count('from', options.from, 1);
  const to = count('to', options.to, LAST_DEX);

  if (from < 1 || from > to || from > LAST_DEX) {
    throw new Error(
      `--from ${from} --to ${to} covers no species: ` +
        `--from is at least 1, no more than --to and no more than ${LAST_DEX}`,
    );
  }

  return { from, to };
}

/**
 * The file the walk writes and the entries already in it, read ahead of the phone as the numbers above are. The file
 * itself is left alone, though one that could not be written is refused.
 */
function dexRecord() {
  const out = options.out ?? 'pokedex.jsonl';
  const exists = existsSync(out);

  accessSync(exists ? out : dirname(out), constants.W_OK);

  const earlier: Entry[] = exists
    ? contentsOf(out)
        .toString()
        .split('\n')
        .flatMap((line, i) => (line ? [inFile(`${out} line ${i + 1}`, () => JSON.parse(line) as Entry)] : []))
    : [];

  return { out, earlier };
}

/**
 * Walks the Pokédex from `from` to `to` and writes a line for each species it reaches, then checks the whole record
 * against what the game counts. The file is rewritten as each line is read, each species read replacing its own line
 * and every other line left as it was, so a run cut short keeps what it read and leaves the rest of the record alone;
 * and it is not touched until the first entry has been read, so a run that cannot start leaves an earlier one where it
 * was.
 *
 * `held` is the shell the touchscreen is made on, which the caller closes once the walk is over.
 */
async function dex(
  held: Transport,
  { from, to }: ReturnType<typeof dexRange>,
  config: Config,
  { out, earlier }: ReturnType<typeof dexRecord>,
) {
  const device = new Device(adbCli(options.serial));
  await device.check();
  await usbOnly(options.serial);
  const data = await loadGameData(CACHE, options.refresh);

  // The touchscreen because `input swipe` drops a swipe in ten, and a dropped one reads here as the end of the Pokédex.
  const touch = await touchscreen(held).catch((error: unknown) => {
    console.error(
      `${said(error)}; swiping with \`input swipe\` instead, which can drop a swipe and end the walk early`,
    );

    return null;
  });

  // In fractions of the screen, which the touchscreen takes as they are and `input swipe` wants in pixels.
  const { width, height } = await device.screenshot();
  const drag = async (start: Point, end: Point, ms: number) =>
    touch
      ? touch.swipe(start, end, ms)
      : device.swipe([start[0] * width, start[1] * height], [end[0] * width, end[1] * height], ms);

  const screens = options['keep-screens'];

  if (screens) {
    mkdirSync(screens, { recursive: true });
  }

  const { walk, tally } = pokedex({
    device,
    config,
    data,
    icon: cachedIcon(CACHE, options.refresh),
    drag,
    keep: (name, image) => screens && writeFileSync(join(screens, `${name}.png`), encodePng(image)),
    say: console.error,
  });

  const read = new Map<number, Entry>();

  // The record as far as the walk has got: each species read replaces its own line, and every other line stays as it
  // was. A species the walk did not read is one it passed over, never reached, or stopped on, and from here those look
  // alike; only reading it says anything new about it, and a line gone stale is the count's to name.
  const record = () => [...earlier.filter((e) => !read.has(e.dex)), ...read.values()].sort((a, b) => a.dex - b.dex);

  for await (const entry of walk(from, to)) {
    read.set(entry.dex, entry);
    writeFileSync(
      out,
      record()
        .map((e) => `${JSON.stringify(e)}\n`)
        .join(''),
    );

    const tabs = TABS.slice(1)
      .filter((tab) => tab.counts(entry))
      .map((tab) => tab.label.toLowerCase());
    const registered = tabs.length > 0 ? ` — ${tabs.join(', ')}` : '';
    const notes = entry.notes.length > 0 ? ` (${entry.notes.join('; ')})` : '';
    const forms = entry.forms.length > 1 ? `, ${entry.forms.length} forms` : '';
    const costumes = entry.costumes.length > 0 ? `, ${entry.costumes.length} costumes` : '';
    console.error(
      `#${entry.dex} ${entry.species} ${entry.caught ? 'caught' : 'seen'}${forms}${costumes}${registered}${notes}`,
    );
  }

  console.error(`Wrote ${read.size} species to ${out}; checking them against the Pokédex's own counts`);

  const { mismatches, unread } = await tally(record());

  for (const { tab, regions } of unread) {
    console.error(`  ${tab}: no count read for ${regions.join(', ')}, so the record there was not checked`);
  }

  for (const { tab, region, game, record: written } of mismatches) {
    console.error(`  ${tab} in ${region}: the game counts ${game}, the record ${written}`);
  }

  if (mismatches.length > 0) {
    throw new Error(
      `the record disagrees with the game in ${mismatches.length} place${mismatches.length === 1 ? '' : 's'}; ` +
        `every line read is kept in ${out}, and a region outside --from and --to that disagrees is one to walk again`,
    );
  }
}

// Last, so that everything above is initialised before anything runs.
if (command === 'scan' || command === 'dex') {
  try {
    if (command === 'scan') {
      await scan();
    } else {
      const range = dexRange();
      const config = dexConfig();
      const record = dexRecord();
      const held = adbHeld(options.serial);

      try {
        await dex(held, range, config, record);
      } finally {
        held.close();
      }
    }
  } catch (error) {
    console.error(said(error));
    process.exitCode = 1;
  }
} else if (command === 'help') {
  console.log(USAGE);
} else {
  fail(`no command is called ${JSON.stringify(command)}`);
}
