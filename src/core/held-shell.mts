/**
 * One shell held open on the phone, commands written to it one after another, apart from whatever carries its bytes:
 * the `adb` binary's `adb shell` in `node/adb-cli.mts`, and Tango's process over WebUSB in the battle Worker. Each
 * command's end is a marker line the shell prints after it with its exit status, which no command's own output carries.
 * The shell writes stderr to stdout, so that what a command wrote to either comes back in order ahead of its marker and
 * is all its own: a command that fails is told by what it wrote, and one that succeeds answers that too, as its output,
 * where a separate stderr would arrive on its own stream in either order.
 *
 * A dropped connection must still fail loudly rather than leave commands written into nothing: the shell ending, a
 * write to it failing, or a command going unanswered for `TIMEOUT_MS` fails the command under way and every one after
 * it. `close` ends the shell once nothing more is to be sent, and anything sent after fails at once.
 */

import { said } from '../errors.ts';
import { NO_ANSWER, TIMEOUT_MS } from './adb.mts';
import { loggedAs, loggedShell, phoneDebug, phoneWarn, secondsSince } from './phone-log.mts';

/** How the shell's stdin is reached: written to, ended once nothing more is to be sent, and stopped outright. */
export interface Pipe {
  write(text: string): void;
  end(): void;
  kill(): void;
}

export interface HeldShell {
  /**
   * A command's output, its arguments joined with spaces for the shell to read as `adb shell` joins them, the command
   * written to the phone log.
   */
  shell(args: readonly string[]): Promise<Uint8Array>;

  /**
   * As `shell`, but only counted in the phone log, which says how many there were as the shell ends: for a
   * touchscreen's taps and swipes, dozens a second through a battle.
   */
  unlogged(args: readonly string[]): Promise<Uint8Array>;
  close(): void;

  /** Whether it still takes commands: false once it has failed, ended or been closed, and from that moment on. */
  open(): boolean;

  /** What the shell wrote to its stdout, as it comes. */
  output(chunk: Uint8Array): void;

  /** The connection failing, which fails the command under way and every one after it. */
  fail(error: Error): void;

  /** The shell having ended, with what its carrier wrote of why, where it wrote anything. */
  exited(detail: string): void;
}

/** A command that exited other than 0, its message what it printed: its stderr too, which `exec 2>&1` sends there. */
class Exited extends Error {
  readonly status: number;

  constructor(printed: string, status: number) {
    super(printed || `exited ${status}`);
    this.status = status;
  }
}

/** Where `needle` first occurs in `bytes`, or -1: its first byte found natively, and the rest compared there. */
function indexOf(bytes: Uint8Array, needle: Uint8Array): number {
  for (let at = bytes.indexOf(needle[0] ?? 0); at >= 0; at = bytes.indexOf(needle[0] ?? 0, at + 1)) {
    if (needle.every((byte, i) => bytes[at + i] === byte)) {
      return at;
    }
  }

  return -1;
}

/** The shell `pipe` reaches, called `name` in what it fails with: `adb shell` where the `adb` binary runs it. */
export function holdShell(pipe: Pipe, name: string): HeldShell {
  const encoder = new TextEncoder();
  const marker = `__held_shell_${Date.now()}_${Math.random().toString(36).slice(2)}__`;
  const lead = encoder.encode(`\n${marker} `);
  let output = new Uint8Array(0);
  let dead: Error | undefined;
  let closing = false;
  let queue: Promise<unknown> = Promise.resolve();
  const started = performance.now();
  let commands = 0;
  let unlogged = 0;
  let told = false;

  /**
   * The phone log told the shell has ended, once: how many commands it ran, how many of those unlogged, and for how
   * long. Closed is the end it was meant to have; anything else is a failure, warned of with why.
   */
  const ended = (error?: Error) => {
    if (!told) {
      told = true;
      const fields = { event: 'ended', commands, unlogged, seconds: secondsSince(started) };

      if (error) {
        phoneWarn('held shell', fields, error);
      } else {
        phoneDebug('held shell', fields);
      }
    }
  };

  let current:
    | { resolve: (out: Uint8Array) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }
    | undefined;

  const fail = (error: Error) => {
    ended(closing ? undefined : error);
    dead ??= error;
    current?.reject(dead);
    clearTimeout(current?.timer);
    current = undefined;
  };

  const heard = (chunk: Uint8Array) => {
    const joined = new Uint8Array(output.length + chunk.length);
    joined.set(output);
    joined.set(chunk, output.length);
    output = joined;

    // `\n<marker> <status>\n`: the newline before it is the shell's, put there in case the output ended without one.
    const at = indexOf(output, lead);
    const end = at < 0 ? -1 : output.indexOf(0x0a, at + lead.length);

    if (current && end >= 0) {
      const status = Number(new TextDecoder().decode(output.subarray(at + lead.length, end)));
      const out = output.subarray(0, at);
      const { resolve, reject, timer } = current;

      output = output.subarray(end + 1);
      clearTimeout(timer);
      current = undefined;

      if (status === 0) {
        resolve(out);
      } else {
        reject(new Exited(new TextDecoder().decode(out).trim(), status));
      }
    }
  };

  const send = (args: readonly string[]): Promise<Uint8Array> => {
    commands++;

    const run = queue.then(
      () =>
        new Promise<Uint8Array>((resolve, reject) => {
          if (dead || closing) {
            reject(dead ?? new Error(`${name} closed`));
            return;
          }

          const timer = setTimeout(() => {
            fail(new Error(NO_ANSWER));
            pipe.kill();
          }, TIMEOUT_MS);

          current = { resolve, reject, timer };

          // `echo` rather than `printf`, which is no builtin of the phone's shell but a process of its own, 14ms a
          // call. The marker on a line of its own, so that a `#` in the command comments out none of it. One `echo` for
          // the newline before it and the marker both, since two small writes in a row can wait on the `adb` client's
          // delayed ACK of the first: 1 command in 6 answered 40ms late, through 300 swipes on a Pixel 4 XL, as two.
          pipe.write(`${args.join(' ')}\ns=$?; echo "\n${marker} $s"\n`);
        }),
    );

    queue = run.catch(() => undefined);

    // A command cut short where it runs on, as a swipe's hundreds of escaped bytes do: its start tells which it was.
    const command = args.join(' ');
    const shown = command.length > 60 ? `${command.slice(0, 60)}…` : command;

    // What a command that failed printed is told the reader, and only how it exited the phone log.
    return run.catch((error: unknown) => {
      const failure = new Error(`${name} ${shown}: ${said(error)}`);

      throw error instanceof Exited
        ? loggedAs(failure, new Error(`${name} ${shown}: exited ${error.status}`))
        : failure;
    });
  };

  pipe.write('exec 2>&1\n');

  return {
    shell: loggedShell({ shell: send }, 'held shell').shell,
    unlogged: (args) => {
      unlogged++;
      return send(args);
    },
    open: () => dead === undefined && !closing,
    close: () => {
      closing = true;
      ended();
      pipe.end();
    },
    output: heard,
    fail,
    exited: (detail) =>
      fail(
        new Error(
          closing ? `${name} closed` : `${name} exited${detail ? `: ${detail}` : ''}; is the phone still connected?`,
        ),
      ),
  };
}
