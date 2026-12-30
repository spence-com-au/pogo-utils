/**
 * The phone's screen as a live picture, which is what a battle needs and a screenshot cannot give: `screencap` takes
 * 0.8–1.9s a frame on a Pixel 4 XL, against a PvP turn of 0.5s. `screenrecord` sends H.264 instead, 30 frames a second,
 * and `ffmpeg` decodes it here into the same `Image` the inventory readers take.
 *
 * `decodeFrames` is the half that knows nothing of the phone, so a test can hand it a recording off disk and exercise
 * the very decoder a battle runs on. `screenrecord` is the half that does. `feed` makes whatever process it is handed
 * into the `Feed` that the `Screen` in `screen.mts` watches, which keeps one recording going after another and answers
 * the latest frame.
 */

import { phoneWarn, spawned } from '../../../core/phone-log.mts';
import { type Image } from '../../../core/png.mts';
import { said } from '../../../errors.ts';
import { type Size } from '../layout.mts';
import { decodeArgs, RECORD_LIMIT_S, recordCommand } from '../record-command.mts';
import { type Feed } from '../screen.mts';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { type Readable } from 'node:stream';
import { promisify } from 'node:util';

/** A process writing H.264 to its stdout, and why it stopped to its stderr. */
export type Recording = ChildProcess & { stdout: Readable; stderr: Readable };

/** `adb` addressed at one phone, or at the only one plugged in. */
const adbArgs = (serial: string | undefined, ...args: string[]) => [...(serial ? ['-s', serial] : []), ...args];

/**
 * `screenrecord` writing H.264 to its stdout, for `seconds`. Over the shell protocol, which keeps what it says on
 * stderr out of the video and on the process's own stderr, where `Feed.reason()` hears why a recording ended.
 */
export function screenrecord(serial: string | undefined, size: Size, seconds = RECORD_LIMIT_S): Recording {
  const command = recordCommand(size, seconds);
  const recording = spawn('adb', adbArgs(serial, 'shell', ...command), { stdio: ['ignore', 'pipe', 'pipe'] });
  const ended = spawned(command.join(' '));

  // Told to the phone log as it ends, or as it fails to start, which `feed` hears of on its own as well.
  recording.once('close', (code, signal) => ended(code === null ? { signal: signal ?? '' } : { exit: code }));
  recording.once('error', (error) => phoneWarn('spawn', { command: command.join(' ') }, error));

  return recording;
}

/** Refuses a computer `ffmpeg` cannot be run on, so that a run says so before it downloads or changes anything. */
export async function ffmpegReady(): Promise<void> {
  try {
    await promisify(execFile)('ffmpeg', ['-version']);
  } catch (error) {
    throw new Error(`could not run ffmpeg (${said(error)}); install it and put ffmpeg on PATH`, { cause: error });
  }
}

/** Each frame of an H.264 stream as `ffmpeg` decodes it with `decodeArgs`, ending with the stream. */
export async function* decodeFrames(h264: Readable, { width, height }: Size): AsyncGenerator<Image> {
  const ffmpeg = spawn('ffmpeg', decodeArgs({ width, height }), { stdio: ['pipe', 'pipe', 'pipe'] });

  let stderr = '';
  ffmpeg.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));

  // Resolved with the error rather than rejected: nothing awaits this until the frames stop, and a rejection waiting
  // that long — `ffmpeg` missing from `PATH` rejects at once — is unhandled, and ends the process before it is heard.
  const exited = new Promise<number | null | Error>((resolve) => {
    ffmpeg.once('error', resolve);
    ffmpeg.once('close', resolve);
  });

  // Ended rather than piped through `pipe`'s own `end`, so that a source destroyed mid-stream — a recording `Screen`
  // has stopped — still lets `ffmpeg` flush what it has and exit, rather than leaving it waiting on a stdin nobody
  // ends.
  h264.on('error', () => ffmpeg.stdin.end());
  h264.on('close', () => ffmpeg.stdin.end());
  ffmpeg.stdin.on('error', () => {});
  h264.pipe(ffmpeg.stdin);

  const size = width * height * 4;

  // Each chunk is copied straight into its frame, and a frame's memory is decoded into again two frames on. Memory
  // allocated outside V8's heap is what brings on its full collections, about one for each 64 MB, so a megabyte for
  // each of thirty frames a second was one a second. A frame is good until the next is yielded, the next decoding
  // meanwhile into the one before, and is then emptied: its memory taken back by `transfer`, which leaves the frame
  // zero-length rather than showing a later frame's pixels to anything that kept it — a frame kept is a frame copied.
  let previous: Uint8Array<ArrayBuffer> | undefined;
  let frame = new Uint8Array(size);
  let filled = 0;

  try {
    for await (const chunk of ffmpeg.stdout as AsyncIterable<Buffer>) {
      for (let at = 0; at < chunk.length;) {
        const taken = Math.min(size - filled, chunk.length - at);
        frame.set(chunk.subarray(at, at + taken), filled);
        filled += taken;
        at += taken;

        if (filled === size) {
          const image = { width, height, data: frame };

          [previous, frame] = [frame, previous ? new Uint8Array(previous.buffer.transfer()) : new Uint8Array(size)];
          filled = 0;

          yield image;
        }
      }
    }
  } finally {
    ffmpeg.kill();
  }

  const code = await exited;

  if (code instanceof Error) {
    throw new Error(`ffmpeg failed: ${code.message}`);
  }

  // A signal is `null`, and is `ffmpeg` being stopped rather than failing.
  if (code !== 0 && code !== null) {
    throw new Error(`ffmpeg exited ${code}: ${stderr.trim() || 'no output'}`);
  }
}

/**
 * `recording` as `Screen` watches it, decoded by `ffmpeg` at `size`. Heard from at once, before this turn of the event
 * loop ends: a process that could not start — `adb` missing from `PATH` — says so only through `error`, which unheard
 * is an uncaught exception. Heard, it is the reason the recording ended, its streams having closed empty.
 */
export function feed(recording: Recording, size: Size): Feed {
  let stderr = '';
  let unstarted: Error | undefined;

  recording.once('error', (error) => (unstarted = error));
  recording.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));

  return {
    frames: decodeFrames(recording.stdout, size),
    reason: () => unstarted?.message || stderr.trim() || undefined,
    stop: () => recording.kill(),
  };
}
