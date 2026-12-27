/**
 * The battle's Worker, from the page. One context at a time can claim the phone's USB device, and the page holds it in
 * `phoneStore` from the phone button's connect on. So for a run the page lets it go and tells the Worker its serial,
 * the Worker opens it again from the devices the site was granted, and once the Worker says it has stopped, having let
 * it go in turn, the page opens it again and holds it as before. Neither open asks anything of the user, nor of the
 * phone, and other tabs see no phone held meanwhile.
 */

import { loadChunk } from '../chunks.js';
import { said } from '../errors.js';
import { BATTLE_WORKER } from '../generated.js';
import type { Phone } from '../core/browser/webusb.js';
import { DEMO_SERIAL, type PhoneStore } from '../phone-store.js';
import { type Reporter } from '../tools/battle/reporter.mts';
import { type Tally } from '../tools/battle/run.mts';
import { type Image } from '../core/png.mts';
import { putBack } from './awake.js';
import { type Command, type Message, type Play } from './protocol.js';

/** What the page posts to and hears from: the Worker, or a channel's end in a test. */
export interface Endpoint {
  postMessage(command: Command): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<Message>) => void): void;
  addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
  terminate(): void;
}

export interface Run {
  /**
   * The latest frame the phone has sent, for a canvas, which stays its last once the run has stopped. A Worker that
   * throws hands over no last frame, so that is then the last one asked for, or `undefined` where none was.
   */
  frame(): Promise<Image | undefined>;
  stop(): void;

  /**
   * Settles once the run has stopped and the phone has been taken back: with how the battles went where it finished on
   * its own, with nothing where it was stopped, and rejecting with why the run failed, or with why the phone could not
   * be taken back.
   */
  ended: Promise<Tally | undefined>;
}

/**
 * Hands the phone `store` holds to the Worker `start` starts, for a run of `play`, answering once the phone's screen
 * has sent its first frame, and telling `report` what the run does as it goes. Where it never does, it fails once the
 * phone has been taken back, with why, or with why the phone could not be. The Worker is ended with the run.
 *
 * `signal` calls it off before that first frame, which fails it with the signal's reason once the phone has been taken
 * back, or with why the phone could not be. `engine` is told before then that the OCR engine is loading, which can take
 * minutes where it has to be downloaded, and then that it is ready.
 */
export async function lend(
  store: PhoneStore,
  play: Play,
  report: Reporter,
  start: () => Endpoint = () => new Worker(BATTLE_WORKER, { type: 'module' }),

  // `webusb.ts` fetched only once a run takes the phone back: it brings Tango, which a page that merely imports this
  // need not load. The demo phone comes back as the phone button holds it, its battle being the Worker's alone.
  reconnect: (serial: string) => Promise<Phone> = async (wanted) =>
    wanted === DEMO_SERIAL
      ? (await loadChunk(() => import('../demo-phone.js'))).demoPhone()
      : (await loadChunk(() => import('../core/browser/webusb.js'))).reconnect(wanted),
  signal?: AbortSignal,
  engine: (ready: boolean) => void = () => {},
): Promise<Run> {
  // Out of the store before anything is awaited, so that a second `lend` meanwhile finds none to lend.
  const phone = store.lend();

  if (!phone) {
    throw new Error('no phone is connected');
  }

  const { serial } = phone;

  const another = () => store.phone !== null;

  /**
   * The phone held by the page again, unless the phone button connected another meanwhile: that one is the user's
   * choice and stays held, so this one is not reopened, or is let go of again where the connect landed while it was
   * being. Failing to come back is told after `error`, the run's own failure, where there is one, that being the news,
   * and is no failure at all where a phone was connected meanwhile, which may be why it failed.
   *
   * Taken back, it is connected again as far as `awake.ts` is concerned: a setting the Worker could not put back, its
   * shell gone with the run, is put back now, and where that fails too it is told and kept for the connect after.
   */
  const reopen = async (error?: string) => {
    if (another()) {
      return;
    }

    await reconnect(serial)
      .then(async (back) => {
        if (another()) {
          return back.close();
        }

        await store.hold(back);
        await putBack(back).catch((failure: unknown) =>
          report.event(`Stay-awake setting still not put back, so kept for the next connect: ${said(failure)}`),
        );
      })
      .catch((failure: unknown) => {
        if (another()) {
          return;
        }

        throw error === undefined
          ? failure
          : new Error(`${error}; the phone could not be taken back: ${said(failure)}`);
      });
  };

  /** `reopen`, with the store told the run is over however it ends, so the site's other browser tabs stop saying so. */
  const takeBack = async (error?: string) => {
    try {
      await reopen(error);
    } finally {
      store.returned();
    }
  };

  // Started only once the phone is let go of, which fails where it is already gone and leaves nothing to end.
  try {
    await phone.close();
  } catch (error) {
    store.returned();
    throw error;
  }

  if (signal?.aborted) {
    await takeBack();
    throw signal.reason;
  }

  let worker: Endpoint;

  try {
    worker = start();
  } catch (error) {
    await takeBack(said(error));
    throw error;
  }

  // Frames are answered in the order they were asked for, the Worker taking each message in turn.
  const asked: ((image: Image | undefined) => void)[] = [];
  let started = false;
  let over = false;
  let last: Image | undefined;
  let running = () => {};
  const first = new Promise<void>((resolve) => (running = resolve));

  const ended = new Promise<Tally | undefined>((resolve, reject) => {
    const end = (error: string | undefined, tally?: Tally) => {
      if (over) {
        return;
      }

      over = true;
      worker.terminate();
      asked.splice(0).forEach((answer) => answer(last));

      takeBack(error).then(() => (error === undefined ? resolve(tally) : reject(new Error(error))), reject);
    };

    worker.addEventListener('message', ({ data }) => {
      if (data.type === 'engine') {
        engine(data.ready);
      } else if (data.type === 'started') {
        started = true;
        running();
      } else if (data.type === 'frame') {
        last = data.image ?? last;
        asked.shift()?.(data.image);
      } else if (data.type === 'event') {
        report.event(data.line, data.side, data.why);
      } else if (data.type === 'status') {
        report.status(data.status);
      } else {
        last = data.image;
        end(data.error, data.tally);
      }
    });

    // A Worker that failed to load, which never claimed the device, or that threw past `host`, which `terminate` ends.
    // The device goes with its context, which may not have happened by the time the page reconnects: that fails
    // `ended` with why, rather than leaving the page waiting on a device that may never come free.
    worker.addEventListener('error', (event) => end(event.message || 'the battle Worker failed'));

    // The demo phone's Worker holds no device, so it is ended without waiting for the recording it may be fetching. A
    // real phone's has to put the phone back as it was and let its device go first.
    signal?.addEventListener('abort', () =>
      serial === DEMO_SERIAL ? end(undefined) : worker.postMessage({ type: 'stop' }),
    );
  });

  worker.postMessage({ type: 'start', serial, ...play });
  await Promise.race([first, ended]);

  // Stopped cleanly before the phone sent a frame, which `signal` alone asks for: every stop of the Worker's own before
  // then carries why. The other error is kept so that a `Run` is never one already over.
  if (!started) {
    signal?.throwIfAborted();
    throw new Error('the run stopped before the phone sent a frame');
  }

  return {
    frame: () =>
      over
        ? Promise.resolve(last)
        : new Promise((answer) => {
            asked.push(answer);
            worker.postMessage({ type: 'frame' });
          }),
    stop: () => worker.postMessage({ type: 'stop' }),
    ended,
  };
}
