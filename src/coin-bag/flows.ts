/**
 * Pairing and postcard exchange, driven over a `Peripheral` rather than over Bluetooth directly, so the ordering of
 * reads, writes and indications is one testable thing and `bluetooth.ts` is left only the job of being a `Peripheral`.
 *
 * The game drives which of the two runs: it sets the mode byte for the screen the player is on, and `readDevice` reads
 * it. Pairing signs nothing and always works. Exchange signs the transaction, and with this project's placeholder key
 * the game rejects that signature — so `exchange` reports whether the game confirmed rather than assuming it did, and
 * an unconfirmed exchange is the expected end here, not an error. See `placeholder-key.ts`.
 */

import {
  MODE,
  applicationIdValue,
  decodePlayerName,
  decodeServerFinalize,
  decodeServerSend,
  encodeComplete,
  finalNonceValue,
  initialNonceValue,
  randomNonce,
  validateFinalize,
  validateSend,
} from './protocol.js';

/** The characteristics by the role `flows.ts` uses them in, which `bluetooth.ts` maps to UUIDs. */
export type Characteristic =
  'protocol' | 'name' | 'mode' | 'applicationId' | 'initialNonce' | 'complete' | 'finalNonce' | 'data' | 'stage';

/**
 * A live subscription to an indicating characteristic. `next` resolves with the next indication, or rejects when
 * `timeoutMs` passes with none; indications that arrive before `next` is called are queued, so none is missed between
 * awaits. `stop` ends the subscription.
 */
export interface Subscription {
  next(timeoutMs: number): Promise<Uint8Array>;
  stop(): void;
}

/** The transport `flows.ts` needs: read a characteristic, write one, and subscribe to an indicating one. */
export interface Peripheral {
  read(characteristic: Characteristic): Promise<Uint8Array>;
  write(characteristic: Characteristic, value: Uint8Array, response: boolean): Promise<void>;
  subscribe(characteristic: Characteristic): Promise<Subscription>;
}

/**
 * A `Subscription` fed by `push`, which both transports build on: the browser pushes each GATT indication, the fake
 * game pushes the messages it answers with. Indications that arrive before `next` is awaited are queued, so the
 * finalize the game may send the instant the completion is written is not lost in the gap between two awaits.
 *
 * `stop` clears a pending wait without rejecting it: the loser of the `Promise.any` race for the finalize is stopped
 * while its `next` is still outstanding, and rejecting there would be an unhandled rejection no one is waiting on. Its
 * timer is cleared, so stopping also leaves nothing holding the process open. `onStop` is where a transport tears down
 * its own listener.
 */
export class IndicationQueue implements Subscription {
  readonly #onStop: () => void;
  readonly #queued: Uint8Array[] = [];
  #waiting: { resolve: (value: Uint8Array) => void; timer: ReturnType<typeof setTimeout> } | undefined;
  #stopped = false;

  constructor(onStop: () => void = () => {}) {
    this.#onStop = onStop;
  }

  push(bytes: Uint8Array): void {
    if (this.#stopped) {
      return;
    }

    if (this.#waiting) {
      const { resolve, timer } = this.#waiting;
      this.#waiting = undefined;
      clearTimeout(timer);
      resolve(bytes);
    } else {
      this.#queued.push(bytes);
    }
  }

  next(timeoutMs: number): Promise<Uint8Array> {
    const ready = this.#queued.shift();

    if (ready) {
      return Promise.resolve(ready);
    }

    if (this.#stopped) {
      return Promise.reject(new Error('Subscription stopped'));
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#waiting = undefined;
        reject(new Error(`No indication within ${timeoutMs / 1000}s`));
      }, timeoutMs);

      this.#waiting = { resolve, timer };
    });
  }

  stop(): void {
    this.#stopped = true;

    if (this.#waiting) {
      clearTimeout(this.#waiting.timer);
      this.#waiting = undefined;
    }

    this.#onStop();
  }
}

/** What the game offers about itself before anything is written. */
export interface Device {
  playerName: string;
  mode: number;
}

/**
 * Read the protocol byte, player name and mode. The protocol byte must be `0x01`; anything else means the peripheral is
 * not a Pokémon GO offering this feature, so it fails here rather than part way through a write.
 */
export async function readDevice(peripheral: Peripheral): Promise<Device> {
  const protocol = await peripheral.read('protocol');

  if (protocol.length !== 1 || protocol[0] !== 0x01) {
    throw new Error('This device is not offering the Switch pairing protocol');
  }

  const playerName = decodePlayerName(await peripheral.read('name'));
  const mode = await peripheral.read('mode');
  const value = mode[0];

  if (mode.length !== 1 || value === undefined) {
    throw new Error('The game sent an unreadable mode');
  }

  return { playerName, mode: value };
}

/** Pairing: write the identifier and nothing more. No retry if the write's acknowledgement is lost — see below. */
export async function pair(peripheral: Peripheral, applicationId: string): Promise<void> {
  await peripheral.write('applicationId', applicationIdValue(applicationId), true);
}

/** Whether the game confirmed the postcard. Unconfirmed is the ordinary outcome with the placeholder key. */
export type ExchangeResult = { confirmed: true; pattern: bigint } | { confirmed: false };

/**
 * One postcard exchange. Write the identifier and the initial nonce, subscribe to DATA and read the transaction off it,
 * sign it, write the completion, then wait for the finalize indication — which iOS sends on STAGE and Android on DATA,
 * so both are watched and the first to arrive wins. A finalize that never comes is reported as unconfirmed rather than
 * thrown: the game may have taken the completion and simply not acknowledged, and with the placeholder signature it
 * will not acknowledge at all.
 *
 * `timeoutMs` bounds each wait for an indication. The nonce is generated here so a caller cannot reuse one across
 * exchanges.
 */
export async function exchange(
  peripheral: Peripheral,
  applicationId: string,
  timeoutMs: number,
): Promise<ExchangeResult> {
  const nonce = randomNonce();

  await peripheral.write('applicationId', applicationIdValue(applicationId), true);
  await peripheral.write('initialNonce', initialNonceValue(nonce), false);

  const data = await peripheral.subscribe('data');

  try {
    const send = decodeServerSend(await data.next(timeoutMs));
    validateSend(send, applicationId, nonce);

    const complete = await encodeComplete(send.transactionId, send.nonce);
    const stage = await peripheral.subscribe('stage');

    try {
      await peripheral.write('complete', complete, false);

      let finalize: Uint8Array;

      try {
        finalize = await Promise.any([data.next(timeoutMs), stage.next(timeoutMs)]);
      } catch {
        return { confirmed: false };
      }

      // Check the echo before the closing write, as the send path checks before it signs: a finalize that decodes
      // wrong or echoes a different id or nonce is not acknowledged.
      validateFinalize(decodeServerFinalize(finalize), applicationId, nonce);
      await peripheral.write('finalNonce', finalNonceValue(nonce), true);

      return { confirmed: true, pattern: send.pattern };
    } finally {
      stage.stop();
    }
  } finally {
    data.stop();
  }
}

export { MODE };
