/**
 * The phone log: what the site, or a command line run with `--debug`, sent to the phone, how long each took and how
 * much came back, but never what came back. The export a `cat` returns holds the trainer's name and every Pokémon, and
 * a view dump the game's whole screen, and the log is meant to be safe to paste into a public issue. Each entry is a
 * label naming its layer, as `phone shell` or `phone turn`, and a flat object of strings and numbers: DevTools previews
 * an object on one line, and that preview is what is copied out of the console, nested values showing only as
 * `Array(4)` or `{…}`. A failure carries its error beside the object, whole but for a phone's serial number, which
 * `hideSerial` keeps out of every entry.
 *
 * Nothing is written until an entry point says where to. The page and the battle's Worker write to the console, always:
 * at `debug`, which DevTools keeps under its Verbose level, out of a visitor's way, and a failure at `warn`. A command
 * line writes to stderr under `--debug`, through `node/debug-log.mts`. A test, and anything else that loads these
 * modules, writes nothing.
 */

import { said } from '../errors.ts';
import type { Transport } from './adb.mts';

/** What an entry says beside its label: strings, numbers and flags alone, so its one-line preview carries all of it. */
export type Fields = Readonly<Record<string, string | number | boolean>>;

/** Where entries go: an entry that went well, and a failure with its error. */
export interface PhoneLog {
  debug(label: string, fields: Fields): void;
  warn(label: string, fields: Fields, error: unknown): void;
}

let sink: PhoneLog | undefined;

/** The errors told of as another, by `loggedAs`. */
const standIns = new WeakMap<Error, Error>();

/**
 * `error`, which the log tells of as `standIn`: for a failure whose message is what the command printed, of which the
 * log keeps no more than of an answer.
 */
export function loggedAs<E extends Error>(error: E, standIn: Error): E {
  standIns.set(error, standIn);

  return error;
}

/** What the log tells of `error`: what `loggedAs` stood in for it, or the error itself. */
const toldOf = (error: unknown): unknown => (error instanceof Error && standIns.get(error)) || error;

/** The serial numbers `hideSerial` was given. */
const serials = new Set<string>();

/**
 * Writes `serial` as `[serial]` in every entry from now on, wherever it turns up in one. Called by whatever reaches a
 * phone by its serial, before it does, so that a failure can still tell the reader which phone it was, in words of the
 * site's own or in `adb`'s, without whoever words it having the log in mind. None, or a blank one, hides nothing.
 */
export function hideSerial(serial: string | undefined): void {
  if (serial) {
    serials.add(serial);
  }
}

/** `text` with each of `serials` hidden. */
const hidden = (text: string): string =>
  [...serials].reduce((left, serial) => left.replaceAll(serial, '[serial]'), text);

/** `fields` with each of `serials` hidden. */
const hiddenIn = (fields: Fields): Fields =>
  Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, typeof value === 'string' ? hidden(value) : value]),
  );

/**
 * What the log tells of `error` with each of `serials` hidden: in its message, its stack, which opens with the message
 * and is what the console prints, and each cause under it. The error itself where it holds none, and a copy where it
 * does, since the one thrown is the reader's. A cause met before, in `above`, is left out rather than gone round again.
 */
function hiddenFrom(error: unknown, above: readonly unknown[] = []): unknown {
  if (!(error instanceof Error)) {
    return typeof error === 'string' ? hidden(error) : error;
  }

  if (above.includes(error)) {
    return undefined;
  }

  const { name, message, stack = '' } = error;
  const told = { name, message: hidden(message), stack: hidden(stack) };
  const cause = hiddenFrom(error.cause, [...above, error]);

  if (told.message === message && told.stack === stack && cause === error.cause) {
    return error;
  }

  return Object.assign(new Error(told.message, cause === undefined ? {} : { cause }), told);
}

/** Has entries written to `next` from now on, or nowhere where it is undefined, as they are until this is called. */
export function setPhoneLog(next: PhoneLog | undefined): void {
  sink = next;
}

/** An entry for `layer`, such as `shell` or `turn`, which its label names as `phone shell`. */
export function phoneDebug(layer: string, fields: Fields = {}): void {
  sink?.debug(`phone ${layer}`, hiddenIn(fields));
}

/** A failure in `layer`, with the error it failed with. */
export function phoneWarn(layer: string, fields: Fields, error: unknown): void {
  sink?.warn(`phone ${layer}`, hiddenIn(fields), hiddenFrom(toldOf(error)));
}

/**
 * A failure that may have been expected: closing or killing what has already gone, as a phone just unplugged, which is
 * logged as news, with why, rather than warned of. Where it was not expected it is a failure like any other.
 */
export function phoneFailed(layer: string, fields: Fields, error: unknown, expected: boolean): void {
  if (expected) {
    phoneDebug(layer, { ...fields, why: said(toldOf(error)) });
  } else {
    phoneWarn(layer, fields, error);
  }
}

/**
 * The console, for the page and the battle's Worker. `where` marks the entries of anywhere but the page, as
 * `phone shell [battle worker]`, since an entry copied out of the console no longer says which context wrote it.
 */
export function consoleLog(where?: string): PhoneLog {
  const labelled = (label: string) => (where ? `${label} [${where}]` : label);

  return {
    debug: (label, fields) => console.debug(labelled(label), fields),
    warn: (label, fields, error) => console.warn(labelled(label), fields, error),
  };
}

/** Whole milliseconds since `since`, a `performance.now()`. */
export const msSince = (since: number): number => Math.round(performance.now() - since);

/** Seconds since `since`, a `performance.now()`, to a tenth. */
export const secondsSince = (since: number): number => Math.round((performance.now() - since) / 100) / 10;

/**
 * What `work` answers, with an entry for `layer` as it does: `fields`, how long it took and whatever `measured` says of
 * the answer. A failure is warned of, with how long it took to fail, and thrown on as it came.
 */
export async function timed<T>(
  layer: string,
  fields: Fields,
  work: () => Promise<T>,
  measured: (value: T) => Fields = () => ({}),
): Promise<T> {
  const start = performance.now();
  let value: T;

  try {
    value = await work();
  } catch (error) {
    phoneWarn(layer, { ...fields, ms: msSince(start) }, error);
    throw error;
  }

  phoneDebug(layer, { ...fields, ms: msSince(start), ...measured(value) });

  return value;
}

/** The most of a command an entry keeps, longer ones cut short: clearing a text box sends hundreds of key codes. */
const COMMAND_MOST = 200;

/** A command as an entry has it, its arguments joined with spaces as the shell reads them, and cut short past 200. */
export function commandOf(args: readonly string[]): string {
  const command = args.join(' ');

  return command.length > COMMAND_MOST ? `${command.slice(0, COMMAND_MOST)}…` : command;
}

/** How much an answer came to, which is all of it the log keeps. */
const sized = (out: Uint8Array): Fields => ({ bytes: out.length });

/** `transport` with each shell command logged under `layer`: the command, how long it took and how many bytes came. */
export function loggedShell<T extends Pick<Transport, 'shell'>>(transport: T, layer = 'shell'): T {
  return {
    ...transport,
    shell: (args: readonly string[]) => timed(layer, { command: commandOf(args) }, () => transport.shell(args), sized),
  };
}

/** `transport` with each shell command and screenshot logged. */
export function logged<T extends Transport>(transport: T): T {
  return { ...loggedShell(transport), screencap: () => timed('screencap', {}, () => transport.screencap(), sized) };
}

/**
 * A process `command` has started, logged now, and the call that logs it ending: how long it ran and whatever it is
 * told, as its exit status. Only the first call is logged, since a process can be heard ending more than one way.
 */
export function spawned(command: string): (ending?: Fields) => void {
  const start = performance.now();
  let told = false;

  phoneDebug('spawn', { command, event: 'started' });

  return (ending = {}) => {
    if (!told) {
      told = true;
      phoneDebug('spawn', { command, event: 'ended', seconds: secondsSince(start), ...ending });
    }
  };
}
