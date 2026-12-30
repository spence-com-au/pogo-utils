/**
 * The phone, driven over ADB. Everything a battle, the phone button or `pnpm phone` asks of it is a method of `Device`
 * over one `Transport`, the only part that differs between the CLI and the pages: `node/adb-cli.mts` runs the `adb`
 * binary and `src/core/browser/webusb.ts` speaks the protocol over WebUSB from the browser.
 */

import { decodeScreencap, type Image } from './png.mts';

/**
 * How a `Device` reaches the phone: its state as `adb get-state` names it, a shell command's output, and a screenshot,
 * as `decodeScreencap` reads one. The screenshot is its own method because it is the one binary answer, and a transport
 * has to keep it clear of anything written to stderr, which the CLI and the page both do by adb's shell protocol.
 */
export interface Transport {
  state(): Promise<string>;
  shell(args: readonly string[]): Promise<Uint8Array>;
  screencap(): Promise<Uint8Array>;
}

/**
 * How long a transport waits on one call before failing it. Far longer than any call takes, so it only fires on a
 * device or `adb` server that has wedged — an `offline` phone, a stalled USB link — which would otherwise hang the
 * battle rather than fail the one call.
 */
export const TIMEOUT_MS = 30_000;

/** What a call given up on after `TIMEOUT_MS` fails with. */
export const NO_ANSWER = `no answer after ${TIMEOUT_MS / 1000}s; is the phone still connected?`;

/** What a call over WebUSB fails with once the connection is over, as it is as soon as the phone is unplugged. */
export const CLOSED = 'the connection to the phone closed; is it still plugged in?';

/** The game's Android package, which **Send to phone** launches and the battle finds PGSharp's views under. */
export const GAME_PACKAGE = 'com.nianticlabs.pokemongo';

/**
 * Whether `type` would send this rather than refuse it: a space, and the characters a storage search is made of — `<`
 * and `>` among them for the type-effectiveness searches, and `.` for Mr. Mime. `type` single-quotes the text, so none
 * of them reaches the shell as anything but itself; a `'` would end the quote, and is refused with the rest. Text with
 * any other character goes into a box by `writeText` in `src/tools/adb/views.mts`.
 */
export const typeable = (text: string) => /^[\w &,!@#*+<>.-]*$/.test(text);

/**
 * `pkg` where it is an Android package name, dot-separated segments that each begin with a letter, and a refusal
 * otherwise, before anything reaches the shell. Nothing in that grammar is read by the shell as anything but itself, so
 * a name that fits needs no quoting.
 */
function launching(pkg: string): string {
  if (!/^[A-Za-z]\w*(\.[A-Za-z]\w*)+$/.test(pkg)) {
    throw new Error(`refusing to launch ${JSON.stringify(pkg)}: only an Android package name is passed to the shell`);
  }

  return pkg;
}

/**
 * `text` as one word to the phone's shell, whatever it holds: single-quoted, each `'` in it closing the quote, escaped
 * and reopened. For a path, which comes from the phone or the user and may hold anything a folder name can.
 */
const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/** A `find -name` pattern that `name` alone matches, with a backslash ahead of each character it would read as one. */
const literally = (name: string) => name.replace(/[*?[\]\\]/g, '\\$&');

/** The app in front: its package, and the Android user — the profile — whose copy of it that is. */
export interface Focus {
  package: string;
  user: number;
}

/** What a phone says of itself, each part left out where it said nothing of it, as the demo phone says of none. */
export interface About {
  maker?: string;
  model?: string;
  android?: string;

  /** The width and height apps draw at, in pixels. */
  screen?: readonly [number, number];

  /** The charge, as a percentage. */
  battery?: number;
}

/** Where a search of a phone's storage last found a file, which whoever asks `Device.locate` for it can keep. */
export interface LastFound {
  get(): Promise<string | undefined>;
  set(path: string | undefined): Promise<void>;
}

export class Device {
  readonly #transport: Transport;

  constructor(transport: Transport) {
    this.#transport = transport;
  }

  /** Fails with a readable message when there is no device, or more than one and no `--serial`. */
  async check(): Promise<void> {
    const state = (await this.#transport.state()).trim();

    if (state !== 'device') {
      throw new Error(`adb reports the phone as "${state}"; is USB debugging on and the computer authorised?`);
    }
  }

  async screenshot(): Promise<Image> {
    return decodeScreencap(await this.#transport.screencap());
  }

  async tap([x, y]: readonly [number, number]): Promise<void> {
    await this.#shell('input', 'tap', String(Math.round(x)), String(Math.round(y)));
  }

  async swipe(from: readonly [number, number], to: readonly [number, number], ms = 300): Promise<void> {
    await this.#shell('input', 'swipe', ...[...from, ...to, ms].map((n) => String(Math.round(n))));
  }

  /** Typed into whatever has focus. `input text` takes `%s` for a space and nothing else survives the shell. */
  async type(text: string): Promise<void> {
    if (!typeable(text)) {
      throw new Error(`refusing to type ${JSON.stringify(text)}: only search-term characters are passed to the shell`);
    }

    await this.#shell('input', 'text', `'${text.replaceAll(' ', '%s')}'`);
  }

  async key(...codes: number[]): Promise<void> {
    await this.#shell('input', 'keyevent', ...codes.map(String));
  }

  /**
   * Starts `pkg` for Android user `user`, as the launcher would: its launcher activity, a task brought forward where
   * one is already running. The user is not optional because the phone's default is not a safe one. A work profile is a
   * user of its own, 10 where there is one, holding its own copy of every app installed there; a launch naming no user,
   * as `monkey` does, starts user 0's, so a game played in a work profile would come back up signed in to whatever
   * trainer the personal profile's copy holds (#594). `am start` takes the user it is given, and the trailing package
   * is the intent's own rather than a component, so no activity name has to be known.
   */
  async launch(pkg: string, user: number): Promise<void> {
    await this.#shell(
      'am',
      'start',
      '--user',
      String(user),
      '-a',
      'android.intent.action.MAIN',
      '-c',
      'android.intent.category.LAUNCHER',
      '-f',
      '0x10200000',
      launching(pkg),
    );
  }

  /**
   * The Android users `pkg` is installed for, in the order `dumpsys package` lists them: one per profile holding a
   * copy, `[0]` on a phone with no work profile and `[0, 10]` on one that has the app in both. Each user is a line of
   * the package's dump, `User 10: ceDataInode=… installed=true hidden=false …`, and a user the package was uninstalled
   * for keeps its line with `installed=false`, so that is the field read rather than the line's presence.
   */
  async installs(pkg: string): Promise<number[]> {
    const dump = new TextDecoder().decode(await this.#shell('dumpsys', 'package', launching(pkg)));
    const users = [...dump.matchAll(/^\s*User (\d+):.*\binstalled=true\b/gm)].map(([, user]) => Number(user));

    // A package's dump lists each user once, but a phone that has the package as an update over a system image lists
    // the package twice, under `Packages:` and `Hidden system packages:`, users and all.
    return [...new Set(users)];
  }

  /**
   * The package of the window that has focus, and the Android user it runs as, which is how a caller can tell whether
   * the app it wants is in front without launching it to find out. `dumpsys window displays` is the cheapest place to
   * read it — 23 KB and 33ms against 72 KB for `dumpsys window` and 76 KB for `dumpsys activity activities`, all three
   * carrying the same single `mCurrentFocus` line.
   *
   * The user is the `u10` in `Window{81ff99a u10 com.example/.MainActivity}`, and is half the answer rather than a
   * detail: an app in a work profile and the same app in the personal profile have one package name and are different
   * installs, signed in to different accounts.
   *
   * A system window belongs to no package and so reads as null rather than as a name:
   * `Window{6b23334 u0 NotificationShade}` is what a phone reports once its screen has been off, against
   * `Window{81ff99a u0 com.example/.MainActivity}` for an app. Null therefore means no app is in front, which is the
   * question callers have — and not that the phone is locked, which this cannot answer: the keyguard fields in the same
   * dump read `isKeyguardShowing=false` over exactly that window.
   */
  async focused(): Promise<Focus | null> {
    const dump = new TextDecoder().decode(await this.#shell('dumpsys', 'window', 'displays'));
    const [, user, pkg] = /mCurrentFocus=Window\{\S+ u(\d+) ([\w.]+)\//.exec(dump) ?? [];

    return user === undefined || pkg === undefined ? null : { package: pkg, user: Number(user) };
  }

  /**
   * The views on the screen, as `uiautomator dump` writes them: XML of every view of the window in front, each with its
   * resource ID and bounds, which is where an app drawing views over a game's own, as PGSharp does, can be found. Some
   * 4s on a Pixel 4 XL. Written to `/dev/stdout` rather than the `/dev/tty` usually given, through a pipe: a shell held
   * open without a terminal, as the battle's is, has no tty, and its stdout is the connection, which `/dev/stdout`
   * cannot open again. Either way the dump said where it went with nothing before it.
   */
  async views(): Promise<string> {
    return new TextDecoder().decode(await this.#shell('uiautomator', 'dump', '/dev/stdout', '|', 'cat'));
  }

  /**
   * Whether the keyboard is up, for a text box having taken focus: `mInputShown` in `dumpsys input_method`, which read
   * as `uiautomator dump` did on all nine opens of the game's storage search box on a Pixel 8 Pro, in 0.3s against the
   * dump's 2.2s. The dump runs to 960 KB there, so the line is picked out on the phone; `grep` finding none exits 1.
   */
  async keyboard(): Promise<boolean> {
    const line = new TextDecoder().decode(
      await this.#shell('dumpsys', 'input_method', '|', 'grep', 'mInputShown=', '||', 'true'),
    );

    return line.includes('mInputShown=true');
  }

  /**
   * One file off the phone, `cat` over the shell so its exit status comes back: shell protocol 2 carries it where
   * `exec-out` does not, so a file the phone does not have fails here rather than reading back as `cat`'s own `No such
   * file` for the caller to tell from the real thing. The shell is a raw one — a command with no `-t` asks for none,
   * so there is no terminal to turn a `\n` into `\r\n` on the phones this tool supports.
   */
  async read(path: string): Promise<Uint8Array> {
    return this.#shell('cat', quoted(path));
  }

  /**
   * The newest file called `name` on the phone's shared storage, or null where there is none, for a file an app writes
   * to a folder the user picks. MediaStore is asked first, which indexes shared storage as it is written and answers in
   * about a second; where it cannot be asked, or none of the files it lists is still there, the storage is searched
   * with `find`, which took 3 to 8 seconds over 24 000 files on a Pixel 8 Pro. Every file either lists is checked with
   * `stat`, the newest winning: MediaStore keeps a row for a deleted file until its next scan on Android 10 and older,
   * leaves a fresh file's `date_modified` empty until it scans it, and an old copy left in a folder the user moved away
   * from is the likely second.
   *
   * What `find` finds is kept in `last`, and answered from then on with neither asked, for as long as a file is there.
   * So on such a phone an old copy left where the file last was hides a newer one elsewhere. What MediaStore lists is
   * not kept: it is quick to ask again, and finds the newer one.
   */
  async locate(name: string, last?: LastFound): Promise<string | null> {
    const text = async (...args: string[]) => new TextDecoder().decode(await this.#shell(...args));

    // `|| true` on `stat` and `find` both, which fail for a file that is gone and a folder they may not read,
    // `Android/data` among them, after printing what they could.
    const newest = async (paths: readonly string[]) => {
      if (paths.length === 0) {
        return null;
      }

      const stats = await text('stat', '-c', quoted('%Y %n'), ...paths.map(quoted), '2>/dev/null', '||', 'true');
      const [found] = [...stats.matchAll(/^(\d+) (.*)$/gm)].sort(([, a], [, b]) => Number(b) - Number(a));

      return found?.[2] ?? null;
    };

    const before = await last?.get();

    if (before !== undefined && (await newest([before])) !== null) {
      return before;
    }

    const indexed = await text(
      'content',
      'query',
      '--uri',
      'content://media/external/file',
      '--projection',
      '_data',
      '--where',
      quoted(`_display_name=${quoted(name)}`),
    )
      .then((rows) => [...rows.matchAll(/^Row: \d+ _data=(.*)$/gm)].map(([, path]) => path as string))
      .catch((): string[] => []);

    const listed = await newest(indexed);

    const searched =
      listed === null
        ? await newest(
            (
              await text(
                'find',
                '/sdcard/',
                '-type',
                'f',
                '-name',
                quoted(literally(name)),
                '2>/dev/null',
                '||',
                'true',
              )
            )
              .split('\n')
              .filter(Boolean),
          )
        : null;

    if (searched !== (before ?? null)) {
      await last?.set(searched ?? undefined);
    }

    return listed ?? searched;
  }

  /**
   * What the phone says of itself: its maker, model and Android version among the properties `getprop` lists as
   * `[ro.product.model]: [Pixel 8 Pro]`, its screen from `wm size`, and its charge from `dumpsys battery`. A display
   * scaled in the phone's settings lists an `Override size:` after its `Physical size:`, and the last listed is the
   * one apps draw at — and so the one a screenshot comes at.
   */
  async about(): Promise<About> {
    const text = async (...args: string[]) => new TextDecoder().decode(await this.#shell(...args));
    const [props, size, battery] = await Promise.all([text('getprop'), text('wm', 'size'), text('dumpsys', 'battery')]);

    const prop = new Map([...props.matchAll(/^\[(.+?)\]: \[(.+)\]/gm)].map(([, key, value]) => [key, value]));
    const [, width, height] = [...size.matchAll(/size: (\d+)x(\d+)/g)].at(-1) ?? [];
    const [, level] = /^\s*level: (\d+)/m.exec(battery) ?? [];

    return {
      maker: prop.get('ro.product.manufacturer'),
      model: prop.get('ro.product.model'),
      android: prop.get('ro.build.version.release'),
      screen: width === undefined || height === undefined ? undefined : [Number(width), Number(height)],
      battery: level === undefined ? undefined : Number(level),
    };
  }

  #shell(...args: string[]): Promise<Uint8Array> {
    return this.#transport.shell(args);
  }
}

export const KEY = { BACK: 4, ENTER: 66, DEL: 67 } as const;

/**
 * How many backspaces clear the game's battle-party search box — one number on purpose, the box having no length of
 * its own: all 234 characters of a patterned run landed with no sign of a cap, so what bounds it is what is typed into
 * it.
 *
 * Longer than any term typed into it, since a clear shorter than the term leaves its tail in the box and the next term
 * is typed onto the end of it. The failure is silent, which is why the bound is generous: the field scrolls, so a
 * merged term looks exactly like a clean one and the only symptom is a result count quietly wrong.
 *
 * Generous because generosity is free — `device.key` sends every code in one `input keyevent`, and a backspace on an
 * empty field does nothing. A term typed into the box by hand can still exceed it; clear it by hand too.
 */
const CLEAR_KEYS = 300;

/**
 * Replaces what the focused search box holds with `term`: cleared by `CLEAR_KEYS`, typed unless empty, and entered.
 *
 * The box opens with its cursor at the end, so no `MOVE_END` goes first. It is a navigation key, which the keyboard
 * leaves to the window, and which takes the phone out of touch mode: where nothing in the game's window holds focus, as
 * after a page of PGSharp's has closed, Android then gives it to the view the game is drawn on and lays its focus
 * highlight, `#1f000000`, over the whole game, which stays until the game is restarted (#974). Backspaces, text and
 * Enter go to the keyboard and leave touch mode alone.
 */
export async function replaceSearch(device: Device, term: string): Promise<void> {
  await device.key(...Array<number>(CLEAR_KEYS).fill(KEY.DEL));

  if (term) {
    await device.type(term);
  }

  await device.key(KEY.ENTER);
}
