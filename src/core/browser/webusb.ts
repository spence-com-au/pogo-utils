/**
 * The phone over WebUSB, as a `Transport` for the same `Device` `pnpm battle` drives through the `adb` binary. Built
 * on [Tango](https://tangoadb.dev/) (`@yume-chan/adb`, MIT), which speaks the ADB protocol from the page itself: the
 * phone is picked through the browser's own device chooser and no `adb` is installed anywhere.
 *
 * The computer has to be authorised on the phone the first time, as it does for `adb`. The key that authorisation is
 * for is made by Web Crypto and kept in the origin's IndexedDB, so it is this browser that is trusted rather than the
 * machine — another browser, or this one with its site data cleared, asks again.
 *
 * Within the browser, though, it is the origin that is trusted rather than this site: the key and the WebUSB grant both
 * belong to `https://pogo-utils.com`, so a script on any page there could open a shell on the phone with no prompt.
 * That is why this site has the origin to itself rather than share `https://spence.com.au` with the organization's
 * other GitHub Pages sites.
 */

import { Adb, AdbDaemonTransport } from '@yume-chan/adb';
import AdbWebCredentialStore from '@yume-chan/adb-credential-web';
import { AdbDaemonWebUsbDevice, AdbDaemonWebUsbDeviceManager } from '@yume-chan/adb-daemon-webusb';

import { said } from '../../errors.js';
import { CLOSED, NO_ANSWER, TIMEOUT_MS, type Transport } from '../adb.mts';
import { hideSerial, logged, msSince, phoneDebug, phoneFailed, phoneWarn, spawned } from '../phone-log.mts';
import { noWebUsb } from './usb-support.js';

/** What the exit status is printed behind on a phone without the shell protocol; see `legacy` in `open`. */
const EXIT_MARK = 'pogo-utils-exit:';

/**
 * How long `open` waits for the phone to accept the key, which takes a person on the phone the first time: longer than
 * `TIMEOUT_MS`, which is for a phone that has stopped answering rather than one waiting on a tap.
 */
const ALLOW_MS = 60_000;

/**
 * Where `needle` last occurs in `bytes`, or -1: a byte search, the output it is run over being binary as often as not.
 */
function lastIndexOf(bytes: Uint8Array, needle: Uint8Array): number {
  for (let at = bytes.length - needle.length; at >= 0; at--) {
    if (needle.every((byte, i) => bytes[at + i] === byte)) {
      return at;
    }
  }

  return -1;
}

/**
 * A command's output with the exit status `legacy` printed after it cut back off, or a throw where that status is not
 * zero or never arrived. Searched for by bytes from the end, past anything the command itself wrote.
 */
export function statusCut(bytes: Uint8Array, command: readonly string[]): Uint8Array {
  const at = lastIndexOf(bytes, new TextEncoder().encode(`\n${EXIT_MARK}`));

  // Digits or nothing: a marker with the run cut off after it decodes to '', which `Number` would read as a clean 0.
  const digits = at < 0 ? '' : new TextDecoder().decode(bytes.subarray(at + EXIT_MARK.length + 1));
  const status = /^\d+$/.test(digits) ? Number(digits) : NaN;

  if (status !== 0) {
    throw new Error(`${command.join(' ')} exited ${Number.isNaN(status) ? 'without saying how' : status}`);
  }

  return bytes.subarray(0, at);
}

/**
 * A command's output, given up on after `TIMEOUT_MS` as `adb-cli.mts` gives up on `adb`: a phone that stops answering
 * fails the one call loudly rather than leaving the page waiting on it. The command itself cannot be called back, so
 * what is given up on is the wait, and a phone that wedged is one to reconnect.
 */
export function within(command: readonly string[], output: Promise<Uint8Array>): Promise<Uint8Array> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${command.join(' ')}: ${NO_ANSWER}`)), TIMEOUT_MS);
  });

  return Promise.race([output, late]).finally(() => clearTimeout(timer));
}

/**
 * What `work` answers, or a throw with why as soon as `closed` is aborted, as it is once the connection is over. Tango
 * never settles a process it is asked to start after that, or was still starting, so waiting on one alone would leave
 * the page waiting on a phone that has gone.
 */
function whileOpen<T>(closed: AbortSignal, work: Promise<T>): Promise<T> {
  let gone = () => {};

  const over = new Promise<never>((_, reject) => {
    gone = () => reject(closed.reason);
  });

  if (closed.aborted) {
    gone();
  }

  closed.addEventListener('abort', gone);

  // Taken off again, since a connection outlasts thousands of commands and would keep hold of what each answered.
  return Promise.race([work, over]).finally(() => closed.removeEventListener('abort', gone));
}

/**
 * What the shell protocol answered: the output where the command exited zero, and a throw with its stderr where not.
 */
export function answered(
  command: readonly string[],
  { stdout, stderr, exitCode }: { stdout: Uint8Array; stderr: Uint8Array; exitCode: number },
): Uint8Array {
  if (exitCode !== 0) {
    throw new Error(`${command.join(' ')} exited ${exitCode}: ${new TextDecoder().decode(stderr).trim()}`);
  }

  return stdout;
}

/**
 * Lets go of a connection no transport was built on, as where authentication fails: Tango releases its locks on the
 * streams but closes nothing, which would leave the phone's ADB interface claimed by this context until it is reloaded
 * or ended — and the `adb kill-server` advice for a busy phone useless. Closing either stream closes the device and
 * drops the listener for it being unplugged; both are tried, as one may already have errored, and neither failing is
 * worth more than the error that brought the caller here.
 */
export async function release(connection: {
  readable: { cancel(): Promise<void> };
  writable: { close(): Promise<void> };
}): Promise<void> {
  const failed = (stream: string) => (error: unknown) =>
    phoneDebug('connect', { event: 'release failed', stream, why: said(error) });

  await connection.writable.close().catch(failed('writable'));
  await connection.readable.cancel().catch(failed('readable'));
}

/** A process on the phone, its stdin held open and its stdout apart from its stderr. */
export interface Process {
  stdin: WritableStream<Uint8Array>;
  stdout: ReadableStream<Uint8Array>;
  stderr: ReadableStream<Uint8Array>;
  kill(): void;
}

/** A phone this context holds a connection to, the page or a battle's Worker, with its device's name. */
export interface Phone {
  name: string;

  /** What `reconnect` finds it again by, once the connection has been let go. */
  serial: string;
  transport: Transport;

  /**
   * `command` started and left running, for what a `Transport` cannot do: a recording read as it comes, and a shell
   * written to command after command. By the shell protocol, which keeps a recording's stderr out of its H.264, and
   * which any phone Pokémon GO runs on has, it being Android 7's.
   */
  spawn(command: readonly string[]): Promise<Process>;
  close(): Promise<void>;

  /** Settles once the connection is over: resolving where it was closed, rejecting where the phone was unplugged. */
  disconnected: Promise<void>;
}

/** WebUSB, or a throw saying why this context, a page or its Worker, has none. */
function usb(): AdbDaemonWebUsbDeviceManager {
  const manager = AdbDaemonWebUsbDeviceManager.BROWSER;

  if (manager === undefined) {
    throw new Error(noWebUsb() ?? 'This browser has no WebUSB.');
  }

  return manager;
}

/**
 * Offers the browser's device chooser and connects to whatever is picked, or answers null where the chooser was
 * dismissed. Only ADB interfaces are offered, Tango's default filter being the class ADB declares.
 *
 * Null too where the phone picked is one this context already has an interface of claimed, which is the phone held:
 * the browser hands back the same `USBDevice`, which Tango connects to again without claiming it, so a second
 * connection would contend with the first for its packets, and closing either closes the device under both.
 */
export async function connect(): Promise<Phone | null> {
  const device = await usb()
    .requestDevice()
    .catch((error: unknown) => {
      phoneWarn('connect', { event: 'chooser failed' }, error);
      throw error;
    });

  if (device === undefined) {
    phoneDebug('connect', { event: 'chooser dismissed' });
    return null;
  }

  if (device.raw.configuration?.interfaces.some((candidate) => candidate.claimed)) {
    phoneDebug('connect', { phone: nameOf(device), event: 'already held here' });
    return null;
  }

  return open(device);
}

/**
 * Connects to the phone `serial` names without the chooser, which only one the page was granted before can be: what a
 * battle's Worker reaches the phone by once the page has let it go, and what the page takes it back by after. The
 * permission is the origin's rather than the document's, so a Worker is granted what its page was, and the key
 * authorising this browser is in the origin's IndexedDB, so neither asks the phone again.
 */
export async function reconnect(serial: string): Promise<Phone> {
  hideSerial(serial);

  const device = (await usb().getDevices()).find((candidate) => candidate.serial === serial);

  if (device === undefined) {
    const error = new Error(`the phone ${serial} is unplugged, or this site has lost access to it`);

    phoneWarn('connect', { event: 'not found' }, error);
    throw error;
  }

  return open(device);
}

/**
 * What the site calls the phone `device` is: the product name it gives, or for one that gives none, a name that is not
 * its serial, which the page shows and the phone log writes out.
 */
const nameOf = (device: AdbDaemonWebUsbDevice): string => device.name || 'Android phone';

/**
 * `connected`, told to the phone log: as it starts, as it waits on the phone to allow this browser and as it ends, how
 * long it took. A failure is warned of, the phone's in use and its going unanswered among them.
 */
async function open(device: AdbDaemonWebUsbDevice): Promise<Phone> {
  const phone = nameOf(device);
  const start = performance.now();

  hideSerial(device.serial);

  phoneDebug('connect', { phone, event: 'connecting' });

  try {
    const opened = await connected(device, phone);

    phoneDebug('connect', { phone, event: 'connected', ms: msSince(start) });

    return opened;
  } catch (error) {
    phoneWarn('connect', { phone, event: 'failed', ms: msSince(start) }, error);
    throw error;
  }
}

/**
 * The phone `device` is, connected and authenticated. A phone already held cannot be claimed twice, which is the
 * commonest way for this to fail and so is the one said in full: usually by the `adb` server on this machine, but it
 * can be the site in another tab, or this site's own battle Worker, which holds it for as long as a run goes on and may
 * not yet have let it go when `reconnect` takes it back.
 */
async function connected(device: AdbDaemonWebUsbDevice, name: string): Promise<Phone> {
  let connection;

  try {
    connection = await device.connect();
  } catch (error) {
    if (error instanceof AdbDaemonWebUsbDevice.DeviceBusyError) {
      throw new Error(
        'the phone is in use, most likely by an adb server (`adb kill-server` stops it), this site in another tab or ' +
          'a battle still running',
        { cause: error },
      );
    }

    throw error;
  }

  phoneDebug('connect', { phone: name, event: 'authenticating' });

  let transport;
  let unanswered = false;

  // Tango waits on the phone's answer with no timeout and no signal, and a phone whose "Allow USB debugging?" prompt
  // was denied or ignored never answers, so the wait would hold the page's connect for good. Closing the device under
  // Tango aborts its pending transfers, which ends the wait with a throw.
  const timer = setTimeout(() => {
    unanswered = true;
    phoneDebug('connect', { phone: name, event: 'no answer', ms: ALLOW_MS });
    void device.raw
      .close()
      .catch((error: unknown) => phoneDebug('connect', { phone: name, event: 'close failed', why: said(error) }));
  }, ALLOW_MS);

  try {
    transport = await AdbDaemonTransport.authenticate({
      serial: device.serial,
      connection,
      credentialStore: new AdbWebCredentialStore('pogo-utils'),
    });
  } catch (error) {
    await release(connection);

    if (unanswered) {
      throw new Error(
        `no answer from the phone after ${ALLOW_MS / 1000}s: allow USB debugging on it, then connect again`,
        { cause: error },
      );
    }

    throw error;
  } finally {
    clearTimeout(timer);
  }

  const adb = new Adb(transport);
  const closed = new AbortController();
  const close = () => closed.abort(new Error(CLOSED));

  adb.disconnected.then(close, close);

  // Whether the connection is over, by which closing it or killing a process on it failing is no news.
  let over = false;

  adb.disconnected.then(
    () => {
      over = true;
      phoneDebug('connect', { phone: name, event: 'closed' });
    },
    (error: unknown) => {
      over = true;
      phoneDebug('connect', { phone: name, event: 'unplugged', why: said(error) });
    },
  );

  const run = (command: readonly string[]): Promise<Uint8Array> =>
    within(command, whileOpen(closed.signal, output(command)));

  /**
   * A command's output over the protocol older phones have, which carries one stream and no exit status. So stderr is
   * sent to `/dev/null`, where it cannot land in the middle of a PNG, and the status is printed after the output on a
   * line of its own — a newline, a marker and the number — then cut back off and held to zero, as the shell protocol's
   * is. A binary stdout is unharmed: the marker is found from the end, past anything the command wrote.
   */
  const legacy = async (command: readonly string[]): Promise<Uint8Array> => {
    const bytes = await adb.subprocess.noneProtocol.spawnWait(
      `${command.join(' ')} 2>/dev/null; printf '\\n${EXIT_MARK}%d' $?`,
    );
    return statusCut(bytes, command);
  };

  /**
   * A command's output, by the shell protocol where the phone has it — Android 7 on — which keeps stderr out of what is
   * answered and says how the command exited. The older protocol interleaves the two, which for a screenshot would put
   * a warning in the middle of a PNG; it is the fallback rather than the rule.
   */
  const output = async (command: readonly string[]): Promise<Uint8Array> => {
    const shell = adb.subprocess.shellProtocol;

    if (shell === undefined) {
      return legacy(command);
    }

    return answered(command, await shell.spawnWait(command));
  };

  const started = async (command: readonly string[]) => {
    const shell = adb.subprocess.shellProtocol;

    if (shell === undefined) {
      throw new Error('this phone’s adb has no shell protocol, so it needs Android 7 or later');
    }

    return whileOpen(closed.signal, shell.spawn(command));
  };

  /**
   * `command` started, told to the phone log as it starts and as it exits. A failure to kill it is no news where it has
   * exited already, or the connection is over.
   */
  const spawn = async (command: readonly string[]): Promise<Process> => {
    const line = command.join(' ');
    const process = await started(command).catch((error: unknown) => {
      phoneWarn('spawn', { command: line }, error);
      throw error;
    });

    const ended = spawned(line);
    let exited = false;

    process.exited.then(
      (exit) => {
        exited = true;
        ended({ exit });
      },
      (error: unknown) => {
        exited = true;
        ended({ why: said(error) });
      },
    );

    // Tango types its streams as its own polyfill's, which are the platform's at run time.
    return {
      stdin: process.stdin as unknown as WritableStream<Uint8Array>,
      stdout: process.stdout as unknown as ReadableStream<Uint8Array>,
      stderr: process.stderr as unknown as ReadableStream<Uint8Array>,
      kill: () =>
        void Promise.resolve(process.kill()).catch((error: unknown) =>
          phoneFailed('spawn', { command: line, event: 'kill failed' }, error, exited || over),
        ),
    };
  };

  return {
    name,
    serial: device.serial,
    transport: logged({
      // Authenticated is what `adb get-state` calls `device`; a phone that refused the key never gets this far.
      state: () => Promise.resolve('device'),

      shell: run,
      screencap: () => run(['screencap', '-p']),
    }),
    spawn,

    // Tango's `close` answers while the device is still closing, and nothing else can claim the phone until it has.
    // Failing to is no news once the connection is over, as for a phone unplugged.
    close: async () => {
      phoneDebug('connect', { phone: name, event: 'closing' });

      try {
        await adb.close();
        await adb.disconnected.catch(() => undefined);
      } catch (error) {
        phoneFailed('connect', { phone: name, event: 'close failed' }, error, over);
        throw error;
      }
    },

    disconnected: adb.disconnected,
  };
}
