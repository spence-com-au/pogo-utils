#!/usr/bin/env node

/**
 * Plays Pokémon GO's trainer battles on an Android phone over `adb`, watching the screen as H.264 from `screenrecord`
 * rather than screenshot by screenshot — a screenshot takes longer than a turn. Team Leader training is what it is
 * built against: a battle with nothing at stake, which is where its timing and its reading of the screen are tuned. GO
 * Battle League plays the same battles against other trainers, with the game's Recommended Battle Party.
 *
 * On a terminal, which a run takes over until it stops, a table shows the battle, ours at the left and the opponent's
 * at the right, and what each side does under it, with how the run stands above it and the menus it taps through
 * below, and the phone's screen down the left where the terminal draws Kitty graphics and is wide enough, unless
 * `--no-graphics` leaves it out. `--verbose` writes the same as lines where stderr is not a terminal, each after how
 * long the run has gone on.
 *
 * `--debug` writes the phone log to stderr: each command sent to the phone and each process started on it, how long it
 * took and how much came back, though never what came back, a line apiece after how long the command has gone on. The
 * touchscreen's taps and swipes are only counted, and each recording's frames. On a terminal the lines take the
 * table's place, which they would tear, and `--verbose` adds the run's own; `phone battle { event: 'run started' }`
 * says when the time `--verbose` and the kept frames count from began.
 *
 * `--keep-frames DIR` is given the frames from a second before each faint, ours or theirs, and each shield prompt to a
 * second after it, named by when they were seen and for what, as `0012.437s-shield.png`, and the last frames before a
 * run stops for nothing recognised. `--keep-video FILE` is given the whole of the screen the run watched, battles and
 * menus alike, as the MPEG-TS video `mpv FILE` or `ffplay FILE` plays, its time the seconds since the run began that
 * `--verbose` and the frames' names are timed by. It is the H.264 the run decodes, kept rather than recorded twice:
 * about 15 MB a minute at most, and less for a still screen.
 *
 * Automating input breaks Niantic's terms of service, and this taps through battles. Run it on an account whose loss
 * you would accept.
 *
 * Usage, from the repository root, with the phone plugged in, USB debugging on and Pokémon GO in English. A phone
 * reached over wireless debugging is refused, since the screen stays awake only while USB powers it and comes too
 * slowly over Wi-Fi to play by:
 *
 *   pnpm battle record [OPTIONS] OUT
 *     Save the screen to OUT as the raw H.264 a battle decodes, which is what the recognition fixtures are cut from.
 *
 *     --seconds N        how long to record, from 1 to 180 (30 when not given)
 *     --serial SERIAL    the phone to drive, where more than one is plugged in
 *     --debug            write the phone log to stderr
 *
 *   pnpm battle run [OPTIONS]
 *     Play Team Leader or GO Battle League battles one after another, from the map or anywhere between one battle's
 *     result and the next one's start, until Ctrl-C or --count. Stops where nothing on screen has been recognised
 *     for 20s, and GO Battle League at the end of a set with a reward to collect, which is left to be caught by hand,
 *     or once the day's battles are all played.
 *
 *     --mode MODE        training against a Team Leader, or gbl for GO Battle League (training when not given)
 *     --leader LEADER    the Team Leader to train against: blanche, candela or spark
 *     --league LEAGUE    great, ultra or master for training; for gbl, how the title of a league on now starts, as
 *                        ultra or fantasy cup
 *     --party NAME       for gbl, a party saved for the league to battle with rather than whichever the screen opens
 *                        on; one not saved stops the run. Its Pokémon's moves are remembered for the next run, in
 *                        .cache/inventory/parties, and one is read again only where its species or CP has changed
 *     --recheck          read every Pokémon in --party again, as after changing one or its moves
 *     --count N          stop once N battles have finished
 *     --keep-frames DIR  save the frames around each faint and shield prompt, and before a stop, to DIR
 *     --keep-video FILE  save everything the run watched to FILE as MPEG-TS video, about 15 MB a minute at most
 *     --no-graphics      leave the phone's screen out of the terminal's table
 *     --verbose          write the table as timed lines where stderr is not a terminal, or with --debug
 *     --debug            write the phone log to stderr, in the table's place on a terminal
 *     --serial SERIAL    the phone to drive, where more than one is plugged in
 *
 * Kept frames and video show the account's trainer names, so neither is to be committed as it is.
 *
 * A flag a command does not list is refused rather than ignored. `help`, or `--help` or `-h` beside any command, prints
 * this.
 */

import { said } from '../src/errors.ts';
import { typeIcons } from '../src/tools/battle/assets.mts';
import { loadMeta } from '../src/tools/battle/meta.mts';
import { readOptions } from '../src/tools/battle/options.mts';
import { partyMemory } from '../src/tools/battle/party-memory.mts';
import { together } from '../src/tools/battle/node/downloads.mts';
import { pictures } from '../src/tools/battle/node/kitty.mts';
import { live, plain } from '../src/tools/battle/node/report.mts';
import { phoneOf } from '../src/tools/battle/phone.mts';
import { ending, tallied, type Reporter } from '../src/tools/battle/reporter.mts';
import { keepFrames } from '../src/tools/battle/node/keep-frames.mts';
import { keepVideo } from '../src/tools/battle/node/keep-video.mts';
import { partyFiles } from '../src/tools/battle/node/party-files.mts';
import { Lost, run, type Clock, type Tally } from '../src/tools/battle/run.mts';
import { RECORD_LIMIT_S, streamSize } from '../src/tools/battle/record-command.mts';
import { Screen } from '../src/tools/battle/screen.mts';
import { putStayOn, readStayOn, stayOnUsb } from '../src/tools/battle/stay-on.mts';
import { feed, ffmpegReady, screenrecord } from '../src/tools/battle/node/stream.mts';
import { adbCli, adbHeld, serialOf, usbOnly } from '../src/core/node/adb-cli.mts';
import { stderrLog } from '../src/core/node/debug-log.mts';
import { phoneDebug, setPhoneLog } from '../src/core/phone-log.mts';
import { Device } from '../src/core/adb.mts';
import { touchscreen } from '../src/core/touchscreen.mts';
import { CACHE, cachedAs, FORM_ICONS, loadGameData } from '../src/core/node/download.mts';
import type { Download } from '../src/core/fetch-ok.mts';
import type { GameData } from '../src/core/game-master.mts';
import { formIcons, silhouettesFor, type Icon } from '../src/core/silhouettes.mts';
import { useEngine } from '../src/core/ocr.mts';
import { MODEL, MODEL_SHA256, tesseractWasm } from '../src/core/ocr-wasm.mts';
import { refuse, refuseBlankSerial, usageOf } from '../src/core/node/usage.mts';
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import { constants } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs, type ParseArgsConfig } from 'node:util';

/** The synopsis out of this file's own header. */
const USAGE = usageOf(import.meta.url);

/** Fails with the usage rather than driving the phone, for anything a command cannot take. */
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
    'mode': { type: 'string', default: 'training' },
    'leader': { type: 'string' },
    'league': { type: 'string' },
    'party': { type: 'string' },
    'recheck': { type: 'boolean', default: false },
    'count': { type: 'string' },
    'keep-frames': { type: 'string' },
    'keep-video': { type: 'string' },
    'no-graphics': { type: 'boolean', default: false },
    'verbose': { type: 'boolean', default: false },
    'debug': { type: 'boolean', default: false },
    'seconds': { type: 'string', default: '30' },
    'serial': { type: 'string' },
    'help': { type: 'boolean', short: 'h', default: false },
  },
});

// `--help` stands in for the command rather than going beside it, so `run --help` prints the usage instead of being
// refused as a flag `run` does not act on.
const [command = 'help', ...rest] = options.help ? [] : positionals;

/** Which flags each command acts on, so that one it does not is refused rather than quietly ignored. */
const HONOURED: Record<string, readonly string[]> = {
  run: [
    'mode',
    'leader',
    'league',
    'party',
    'recheck',
    'count',
    'serial',
    'keep-frames',
    'keep-video',
    'no-graphics',
    'verbose',
    'debug',
  ],
  record: ['seconds', 'serial', 'debug'],
};

const passed = process.argv.slice(2).flatMap((arg) => /^--([a-z-]+)/.exec(arg)?.[1] ?? []);
const honoured = Object.hasOwn(HONOURED, command) ? HONOURED[command] : undefined;
const ignored = honoured ? passed.filter((flag) => !honoured.includes(flag)) : [];

if (ignored.length > 0) {
  fail(`${command} does not act on ${ignored.map((flag) => `--${flag}`).join(', ')}`);
}

if (honoured) {
  refuseBlankSerial(USAGE, options.serial);
}

if (options.debug) {
  setPhoneLog(stderrLog());
}

/** What `meta.mts` fetches, kept for a week as the game master is. */
const cache: Download = (file, url, decode) => cachedAs(CACHE, file, url, decode);

/**
 * Every form's outline, which the party screen is read against, outlined from the icons out of the game master the run
 * reads rather than read from the vended `data/silhouettes.json` the site publishes, so a form released since the last
 * vend is read on its card from the day this game master names it. One that cannot be had leaves its form unmatched
 * rather than stopping the run.
 */
async function silhouettes(data: GameData, warn: (line: string) => void): Promise<Icon[]> {
  const wanted = formIcons(data).size;
  const read = await together({ dir: FORM_ICONS, what: 'form icons', total: wanted }, (download) =>
    silhouettesFor(data, download),
  );

  if (read.size < wanted) {
    warn(`${wanted - read.size} of ${wanted} form icons could not be had; those forms go unmatched`);
  }

  // None at all is every party read against nothing. Where no form even names an icon, it is the listing of the artwork
  // that failed, which `loadGameData` reports and carries on from.
  if (read.size === 0) {
    throw new Error(
      wanted === 0
        ? "the listing of the game's artwork could not be had, so no party could be read"
        : 'no form icon could be had, so no party could be read',
    );
  }

  return [...read.values()];
}

if (command === 'run') {
  if (rest.length > 0) {
    fail('run takes no arguments beyond its flags');
  }

  let asked: ReturnType<typeof readOptions>;

  try {
    asked = readOptions(options);
  } catch (error) {
    fail(said(error));
  }

  const { mode, count } = asked;

  // Taps and swipes go through one held shell, six swipes a second being too many to start a process for each; the
  // settings put back on every way out go a process each, so that a shell gone with the connection still tries.
  const transport = adbCli(options.serial);
  const held = adbHeld(options.serial);
  const device = new Device(held);

  // What fails before the run begins is said in a line, as what fails in it is, rather than thrown as a trace: the
  // setting is not yet changed, so there is nothing to put back.
  const ready = <T,>(step: Promise<T>): Promise<T> =>
    step.catch((error: unknown) => {
      console.error(said(error));
      process.exit(1);
    });

  await ready(device.check());
  await ready(usbOnly(options.serial));
  await ready(ffmpegReady());

  // OCR in long-lived tesseract.js workers rather than a `tesseract` started for each read, which spent most of its
  // 100ms of CPU loading the model: a worker reads a battle's band for about 30ms. Two, so the banner and the
  // `Get Ready!` read, each at most one at a time, and the names and moves, one at a time but for a dropped read still
  // finishing, rarely need more than two at once, and a third queues behind them for a few tens of milliseconds. The
  // model is the one the pages read with, cached for a week beside the game master and checked as it is read off disk,
  // so a copy cut short fails here and is fetched again next run rather than failing the first read mid-run.
  const tessdata = join(CACHE, 'tessdata');
  await ready(
    cachedAs(tessdata, 'eng.traineddata', `${MODEL}/eng.traineddata`, (bytes) => {
      if (createHash('sha256').update(bytes).digest('hex') !== MODEL_SHA256) {
        throw new Error("not tessdata_fast 4.1.0's model");
      }
    }),
  );
  const ocr = tesseractWasm({ langPath: tessdata, workers: 2, cache: false });
  useEngine(ocr);

  // Which move is worth the most per energy, out of the game master, downloaded and cached for a week.
  const data = await ready(loadGameData(CACHE));

  // What is warned of from here on, told again in the panel: that takes the terminal over too soon after for it to be
  // read here until the run is over.
  const warned: string[] = [];

  const warn = (line: string) => {
    console.error(line);
    warned.push(line.trim());
  };

  const icons = await ready(silhouettes(data, warn));

  // The type icons are 18 small files, cached beside the form icons.
  const types = await ready(
    together({ dir: join(CACHE, 'types'), what: 'type icons', total: data.types.length }, (download) =>
      typeIcons(data, download, warn),
    ),
  );

  // What GO Battle League's players run in the league, out of PvPoke's rankings; Training allows for every move.
  // Loaded for `--league` as a fallback that stands until the run taps a card, since `--league` names only the start of
  // the title: `master` taps `Master League: Mega Edition` while that is on, which PvPoke ranks apart from the open
  // league, and the run calls `metaOf` again on the tapped title to replace this.
  const metaOf = (league: string, unranked: (line: string) => void) => loadMeta(cache, data, league, unranked);
  const meta = mode.mode === 'gbl' ? await ready(metaOf(mode.league, warn)) : null;

  // A write to a pipe whose reader has gone, as `| head` leaves it, fails as an `error` event. With no listener that is
  // an uncaught exception, which ends the run without putting the setting back. The run plays on unread instead.
  for (const stream of [process.stdout, process.stderr]) {
    stream.on('error', () => undefined);
  }

  // Awake for as long as it runs: the setting is read first and put back as found on every way out, `restore` and the
  // signal handler in place before it is changed.
  const before = await ready(readStayOn(transport));

  // A phone gone, unplugged mid-battle, cannot be put back: said in a line rather than thrown over the error that
  // stopped the run.
  const restore = () =>
    putStayOn(transport, before).then(
      () => undefined,
      (error: unknown) => console.error(`stay_on_while_plugged_in not put back to ${before}: ${said(error)}`),
    );
  let screen: Screen | undefined;

  // A terminal is drawn the panel whether or not `--verbose` asks, unless `--debug` writes the phone log there, which
  // would tear it; anything else is written lines, and only if `--verbose` asks. The phone goes beside the panel where
  // the terminal can draw it, asked over stdin, the terminal's own answers coming there; with `--no-graphics` the
  // terminal is not asked, and is left as one that cannot.
  const panelled = process.stderr.isTTY && !options.debug;
  const drawn =
    panelled && process.stdin.isTTY && !options['no-graphics']
      ? await ready(pictures(process.stdin, process.stderr))
      : undefined;

  // The frame, or none once the recording has failed: `run` hears of that from `phone.frame` and stops, where thrown
  // from a redraw it would be uncaught and leave the phone's setting unrestored.
  const frame = () => {
    try {
      return screen?.latest();
    } catch {
      return undefined;
    }
  };

  // The run's clock, which the written lines are timed by too, from here.
  const clock: Clock = { now: () => performance.now(), sleep };
  const started = clock.now();

  phoneDebug('battle', { event: 'run started' });

  const panel = panelled ? live(process.stderr, drawn && { pictures: drawn, frame }) : undefined;
  const drawing: Reporter | undefined =
    panel ??
    (options.verbose
      ? plain(
          (line) => console.error(line),
          () => clock.now() - started,
        )
      : undefined);

  // The tally as the run last told it, for the ways out that `run` does not answer on: a signal, and an error thrown
  // from it. Nothing is said where no battle finished, as where it failed before it began.
  let tally: Tally | undefined;

  const tellTally = () => {
    if (tally && tally.battles > 0) {
      console.log(tallied(tally));
    }
  };

  const report: Reporter = {
    event: (...told) => drawing?.event(...told),
    status: (status) => {
      tally = status;
      drawing?.status(status);
    },
  };

  const dir = options['keep-frames'];
  let frames: ReturnType<typeof keepFrames> | undefined;

  if (dir !== undefined) {
    try {
      frames = keepFrames(dir, started, clock.now);
    } catch (error) {
      console.error(`could not keep frames in ${dir}: ${said(error)}`);
      drawn?.close();
      process.exit(1);
    }
  }

  const videoFile = options['keep-video'];
  let kept: ReturnType<typeof keepVideo> | undefined;

  if (videoFile !== undefined) {
    try {
      kept = keepVideo(videoFile, started, clock.now);
    } catch (error) {
      console.error(`could not write ${videoFile}: ${said(error)}`);
      drawn?.close();
      process.exit(1);
    }
  }

  // Ctrl-C closes the held shell while the run is still sending to it: what then fails is no error of the run's, and
  // the setting is put back by the handler alone. A `kill`, a `timeout` or the terminal closed stops it the same way,
  // since nothing else would put the setting back, and the next run would take the one left behind as the one found.
  // The first signal alone is handled, so a second still stops a run whose way out hangs.
  let interrupted = false;
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

  // What both the ways out let go of, the signal handler and `finally`, which an interrupted run reaches both of.
  const release = () => {
    frames?.flush();
    screen?.close();
    kept?.close();
    held.close();
  };

  const stop = (signal: (typeof signals)[number]) => {
    signals.forEach((other) => process.off(other, stop));
    interrupted = true;
    panel?.done();
    tellTally();
    release();
    void restore().finally(() => process.exit(128 + constants.signals[signal]));
  };

  signals.forEach((signal) => process.on(signal, stop));

  try {
    await stayOnUsb(transport);

    // A screenshot for the screen's size, which the stream takes its shape from.
    const size = streamSize(await device.screenshot());
    const recording = new Screen(() => {
      const recorded = screenrecord(options.serial, size);

      return feed(kept ? kept.watch(recorded) : recorded, size);
    });
    screen = recording;
    const touch = await touchscreen({ ...held, shell: held.unlogged });

    const phone = phoneOf(recording, device, touch);
    const memory = await partyMemory(mode, await serialOf(options.serial), partyFiles(join(CACHE, 'parties')), (line) =>
      report.event(line),
    );

    // Started once the phone has a frame to draw, so the panel's first draw already has the phone beside it.
    await recording.first();
    warned.forEach((line) => panel?.event(line));

    const finished = await run(
      phone,
      { mode, data, icons, typeIcons: types, meta, metaOf, memory, count, ...(frames && { keep: frames.keep }) },
      clock,
      report,
    ).finally(() => panel?.done());

    ending(finished).forEach((line) => console.log(line));
  } catch (error) {
    // The terminal back first, from a run that failed before it began as from one that failed in it: the reason written
    // into the screen taken over would go with it.
    panel?.done();
    process.exitCode = 1;

    if (!interrupted) {
      console.error(said(error));
      tellTally();
    }

    if (error instanceof Lost) {
      frames?.last(error.frames);
    }
  } finally {
    release();
    await ocr.terminate();

    if (!interrupted) {
      await restore();
    }
  }
} else if (command === 'record') {
  const [out, ...extra] = rest;
  const seconds = Number(options.seconds);

  if (out === undefined || extra.length > 0) {
    fail('record takes one OUT file');
  }

  // `screenrecord` caps a recording rather than refusing a longer one, which would save less than was asked for.
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > RECORD_LIMIT_S) {
    fail(`--seconds takes a whole number from 1 to ${RECORD_LIMIT_S}, screenrecord's own limit`);
  }

  await usbOnly(options.serial).catch((error: unknown) => {
    console.error(said(error));
    process.exit(1);
  });

  // The size `screenrecord` records at, an override where one is set and the screen's own otherwise, for the stream's
  // shape: what a battle would decode.
  let sizes: string;

  try {
    sizes = new TextDecoder().decode(await adbCli(options.serial).shell(['wm', 'size']));
  } catch (error) {
    console.error(`could not read the screen's size: ${said(error)}`);
    process.exit(1);
  }

  const [, width, height] = /Override size: (\d+)x(\d+)/.exec(sizes) ?? /Physical size: (\d+)x(\d+)/.exec(sizes) ?? [];

  if (!width || !height) {
    console.error(`wm size answered ${JSON.stringify(sizes.trim())} rather than the screen's size`);
    process.exit(1);
  }

  const recording = screenrecord(options.serial, streamSize({ width: Number(width), height: Number(height) }), seconds);
  let stderr = '';
  recording.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));

  // `error` rather than `close` where `adb` could not start, which with no listener would be an uncaught exception.
  const exited = new Promise<number | null>((resolve) => {
    recording.once('close', resolve);
    recording.once('error', (error) => {
      stderr ||= error.message;
      resolve(null);
    });
  });

  console.error(`recording ${seconds}s to ${out}`);

  let file: FileHandle | undefined;
  let written = 0;

  // An OUT that cannot be written fails here, with `adb` still recording into a pipe nobody reads, which would keep the
  // script alive until `--seconds` ran out. It is waited for once killed, so that the script has reaped it on exit
  // rather than leave a zombie for whatever adopts it, which can take seconds to.
  try {
    // Opened once the first bytes have come, since opening it empties it: a recording that fails before then leaves an
    // earlier one at OUT as it was, or no file where there was none. Nothing is awaited ahead of the loop, because Node
    // throws away the output of a process that has exited with nobody yet reading it.
    for await (const chunk of recording.stdout as AsyncIterable<Buffer>) {
      file ??= await open(out, 'w');
      await file.appendFile(chunk);
      written += chunk.length;
    }

    // A named pipe is opened even where nothing came, because whatever reads it waits until it has been.
    if (!file && statSync(out, { throwIfNoEntry: false })?.isFIFO()) {
      file = await open(out, 'w');
    }

    await file?.close();
  } catch (error) {
    recording.kill();
    console.error(`could not write ${out}: ${said(error)}`);
    await exited;
    process.exit(1);
  }

  const code = await exited;

  // `screenrecord` refuses with exit 0 and its reason on stderr, so nothing written is the failure to look for too. The
  // bytes are counted on the way out rather than read back, since OUT can be a pipe, which reading back would wait on
  // for good.
  if (code !== 0 || written === 0) {
    console.error(`screenrecord failed: ${stderr.trim() || `exit ${code}, nothing recorded`}`);
    process.exit(1);
  }
} else if (command === 'help') {
  console.log(USAGE);
} else {
  fail(`no command is called ${JSON.stringify(command)}`);
}
