/**
 * The command line itself, driven as a subprocess. `scripts/inventory.mts` is the one part of the scanner no unit test
 * reaches — nothing imports it, so the whole suite passes a script that cannot start, a `parseArgs` that rejects a flag
 * the usage advertises, and a usage block the script can no longer find in its own source.
 *
 * Driven rather than imported because importing it runs it: `parseArgs` and the command dispatch are both at the top
 * level, so a test that loaded the module would parse Vitest's own argv and then try to drive a phone. A subprocess is
 * also the interface a person uses.
 *
 * Nothing here reaches the network or a phone: every test is refused on the flag gate, the usage or the argument checks
 * before `scan` or `dex` opens one. Driving those two to their end, which both need a phone, is the job of
 * `phone.test.mts` and the `phone-dex-*.test.mts` against a stand-in.
 */

import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, onTestFinished, test } from 'vitest';
import { cliSource, offered } from '../../core/node/test-cli-source.mts';

const run = promisify(execFile);

const SCRIPT = fileURLToPath(new URL('../../../scripts/inventory.mts', import.meta.url));
const SOURCE = readFileSync(SCRIPT, 'utf8');

const { options: OPTIONS, flags: FLAGS, entries: ENTRIES, table: TABLE, honoured: HONOURED } = cliSource(SOURCE);

test('the flags are read off `parseArgs` whole, not some readable subset of it', () => {
  expect(OPTIONS, 'the `options` block was not found, so every claim about flags below is vacuous').not.toBe('');
  expect(FLAGS.length, 'an option is declared in a form the flag pattern cannot read').toBe(ENTRIES);
  expect(FLAGS).toEqual(expect.arrayContaining(['out', 'refresh', 'serial']));
});

const ADVERTISED = run(process.execPath, [SCRIPT, 'help']).then(({ stdout }) => offered(stdout, 'inventory'));

/**
 * That `help` answers at all, which is less obvious than it looks: the synopsis is cut out of the script's own source
 * with a regular expression, and `?.[0]` on a miss makes `console.log(undefined)` print `undefined` and exit 0. So a
 * usage block reworded past that pattern breaks the help text and reports success.
 *
 * On stdout, as `pnpm phone` and `pnpm battle` print theirs, so that `help | less` or `help > usage.txt` has it to
 * read; the usage beside a refusal goes to stderr with the refusal.
 */
test('`help` prints the synopsis and exits 0', async () => {
  const { stdout, stderr } = await run(process.execPath, [SCRIPT, 'help']);

  expect(stdout).toContain('pnpm inventory scan');
  expect(stdout).toContain('pnpm inventory dex');
  expect(stderr).toBe('');
});

/** `--help` is `help` wherever it goes, rather than a flag refused because the command beside it does not act on it. */
test.each([[[]], [['scan']], [['dex']]])('`--help` after %j prints the synopsis and exits 0', async (args) => {
  const { stdout, stderr } = await run(process.execPath, [SCRIPT, ...args, '--help']);

  expect(stdout).toContain('pnpm inventory scan');
  expect(stderr).toBe('');
});

/**
 * That `HONOURED` names every flag `parseArgs` accepts and invents none: a flag in neither list is one no command acts
 * on, and one in the table but not the options is one no command could be given.
 *
 * It is also what keeps the two patterns above honest. A source reader that stops matching returns *less*, so the
 * comparisons would agree about a shrinking set; here the union has to equal the options block, which a half-read
 * table cannot do.
 *
 * `--help` is the one flag outside it, standing in for the `help` command rather than being acted on by one.
 */
test('`HONOURED` accounts for every flag `parseArgs` accepts, and no others', () => {
  const acted = FLAGS.filter((flag) => flag !== 'help');

  expect(TABLE, 'the `HONOURED` table was not found, so every claim about commands below is vacuous').not.toBe('');
  expect([...new Set([...HONOURED.values()].flatMap((flags) => [...flags]))].sort()).toStrictEqual(acted.sort());
});

/**
 * The table and the synopsis name the same commands, which is what makes the per-command comparison below total. Each
 * direction is a live bug otherwise: a table entry with no synopsis line is a command whose flags are undocumented, and
 * a synopsis line with no table entry is a command with no gate at all, silently ignoring every flag given to it — the
 * very thing the table is here to stop.
 */
test('the table and the synopsis name the same commands', async () => {
  const advertised = await ADVERTISED;

  expect([...HONOURED.keys()].sort(), 'a command is in the table or the synopsis but not both').toStrictEqual(
    [...advertised.keys()].sort(),
  );
});

/**
 * Each command's synopsis line lists exactly the flags that command acts on. Compared as sets per command, because both
 * weaker forms have already let real drift through: a substring search is prefix-blind, so `--out` read as documented
 * the moment `--output` was, and a flat set over the whole synopsis could not see `--serial` sitting on the `scan` line
 * while `dex` honoured it too.
 */
test('the synopsis lists each command the flags it acts on, and only those', async () => {
  const advertised = await ADVERTISED;

  for (const [command, honoured] of HONOURED) {
    const usage = advertised.get(command) ?? new Set<string>();

    expect([...honoured].sort(), `the ${command} synopsis disagrees with what ${command} acts on`).toStrictEqual(
      [...usage].sort(),
    );
  }
});

/**
 * A flag a command does not act on is refused rather than ignored: a flag that reads as accepted and does nothing is
 * worse than one rejected, because the run looks like it worked. The refusal comes before `scan` opens the phone, so no
 * device or network is reached. `--keep-screens` is a real flag `dex` acts on, so this is a flag on the wrong command
 * rather than a typo the parser turns away on its own.
 */
test('a flag its command does not act on is refused, not ignored', async () => {
  const failure = await run(process.execPath, [SCRIPT, 'scan', '--keep-screens', 'x']).catch((error: unknown) => error);

  expect(failure).toMatchObject({ code: 1 });
  expect((failure as { stderr: string }).stderr).toContain('scan does not act on --keep-screens');

  // The usage goes with the complaint, since the list the flag was not on is what answers it.
  expect((failure as { stderr: string }).stderr).toContain('pnpm inventory scan');
});

/**
 * A flag `parseArgs` cannot read — one no command lists, or one without its value — is refused the same way, in the
 * last line and under the usage, rather than thrown as a stack trace. Last, since the usage is longer than most
 * terminals are tall, and a reason above it has scrolled off.
 */
test.each([
  [['scan', '--bogus'], /^Usage[^]*\n\nUnknown option '--bogus'[^\n]*\n$/],
  [['dex', '--out'], /^Usage[^]*\n\nOption '--out <value>' argument missing\n$/],
])('`%j` is refused in a line, not a stack trace', async (args, refusal) => {
  const failure = await run(process.execPath, [SCRIPT, ...args]).catch((error: unknown) => error);

  expect(failure).toMatchObject({ code: 1 });
  expect((failure as { stderr: string }).stderr).toMatch(refusal);
  expect((failure as { stderr: string }).stderr).not.toContain('    at ');
});

/**
 * An argument after the command is refused for the same reason: `scan backup.jsonl` would replace `inventory.jsonl`
 * and `dex 150 151` walk the whole Pokédex, each looking like it did what was asked.
 */
test.each([[['scan', 'backup.jsonl']], [['dex', '150', '151']]])('`%j` is refused, not ignored', async (args) => {
  const failure = await run(process.execPath, [SCRIPT, ...args]).catch((error: unknown) => error);

  expect(failure).toMatchObject({ code: 1 });
  expect((failure as { stderr: string }).stderr).toContain(
    `${args[0]} takes no arguments, only flags: ${args.slice(1).join(' ')}`,
  );
});

/** `adb` would take it as no phone named, and so reach whichever is attached. */
test.each([['scan'], ['dex']])('`%s` refuses a blank `--serial`', async (command) => {
  const failure = await run(process.execPath, [SCRIPT, command, '--serial', '']).catch((error: unknown) => error);

  expect(failure).toMatchObject({ code: 1 });
  expect((failure as { stderr: string }).stderr).toMatch(/\n\n--serial is blank; [^\n]*\n$/);
});

/**
 * A command the script does not know is a failure rather than a silent no-op, and it says what the commands are. The
 * exit code is the half that matters: `help` and a typo print the same text.
 *
 * The names off `Object.prototype` are here because they got through. `HONOURED` is a plain object, so looking one up
 * answered an inherited function, the guard found it truthy, and the flag filter called `.includes` on a function and
 * threw a `TypeError` over the usage. Each needs a flag beside it to show it, an empty list never invoking the filter.
 */
test('an unknown command prints the usage and fails', async () => {
  for (const command of ['scna', 'toString', 'constructor', 'valueOf', 'hasOwnProperty', '__proto__']) {
    const failure = await run(process.execPath, [SCRIPT, command, '--refresh']).catch((error: unknown) => error);

    expect(failure, `\`${command}\` did not fail`).toMatchObject({ code: 1 });
    expect((failure as { stderr: string }).stderr, `\`${command}\` printed no usage`).toContain('pnpm inventory scan');
  }
});

/**
 * A number the script cannot walk is refused before the phone is leased: `--from` and `--to` and `--user` take whole
 * numbers, and the range has to hold a species. Each of these reached the phone if its check went, so the refusal is
 * what keeps a typo from driving one. `=` joins the value because `parseArgs` takes a leading `-` in `--user -1` for
 * another flag.
 */
test.each([
  [['--from=1.5'], '--from takes a whole number, not 1.5'],
  [['--to=-1'], '--to takes a whole number, not -1'],
  [['--user=-1'], '--user takes a whole number, not -1'],
  [['--user=x'], '--user takes a whole number, not x'],
  [['--user='], '--user takes a whole number, not \n'],
  [['--user= '], '--user takes a whole number, not  \n'],
  [['--from=0'], 'covers no species'],
  [['--from=5', '--to=3'], '--from 5 --to 3 covers no species'],
  [['--from=99999'], 'covers no species'],
])('`dex %j` is refused before the phone is touched', async (args, message) => {
  const failure = await run(process.execPath, [SCRIPT, 'dex', ...args]).catch((error: unknown) => error);

  expect(failure).toMatchObject({ code: 1 });
  expect((failure as { stderr: string }).stderr).toContain(message);
});

/** The file is named, since the reader may not know that a file is at fault at all, and it is the one they typed. */
test.each([
  ['{bad', /: not JSON \(.+\)\n$/],
  ['null', ': refusing null: it is not an object of settings\n'],
  ['{"tap": {"mainMenu": [0.1, 0.1]}}', ': refusing "tap": it is not one of package, user, taps, swipes, waits\n'],
])('a `--config` file holding %s is refused by its name', async (text, reason) => {
  const dir = mkdtempSync(join(tmpdir(), 'config-'));
  const file = join(dir, 'config.json');

  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(file, text);

  const failure = await run(process.execPath, [SCRIPT, 'dex', '--config', file]).catch((error: unknown) => error);

  expect(failure).toMatchObject({ code: 1 });
  expect((failure as { stderr: string }).stderr).toMatch(reason);
  expect((failure as { stderr: string }).stderr.startsWith(`${file}: `)).toBe(true);
});

test.each([
  ['missing', join(tmpdir(), 'no-such-config.json')],
  ['a directory', fileURLToPath(new URL('.', import.meta.url))],
])('a `--config` file that is %s is named once', async (_what, file) => {
  const failure = await run(process.execPath, [SCRIPT, 'dex', '--config', file]).catch((error: unknown) => error);

  expect(failure).toMatchObject({ code: 1 });
  expect((failure as { stderr: string }).stderr.split(file)).toHaveLength(2);
});

/** A walk would otherwise drive the phone as far as its first entry before it looked at what `--out` names. */
test('`dex` refuses an `--out` it could not write, and one it cannot read, before it reaches the phone', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dex-'));
  const record = join(dir, 'dex.jsonl');

  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(record, '{"dex": 1}\n{"dex"\n');

  const nowhere = join(dir, 'nope', 'dex.jsonl');

  for (const [out, reason] of [
    [nowhere, `no such file or directory, access '${join(dir, 'nope')}'`],
    [record, `${record} line 2: not JSON`],
  ] as const) {
    // With no `adb` on the PATH, so that a command which went on to the phone would fail over that instead.
    const failure = await run(process.execPath, [SCRIPT, 'dex', '--out', out], { env: { PATH: dir } }).catch(
      (error: unknown) => error,
    );

    expect(failure).toMatchObject({ code: 1 });
    expect((failure as { stderr: string }).stderr).toContain(reason);
  }
});
