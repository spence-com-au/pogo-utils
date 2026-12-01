/**
 * A Pokémon GO stood up for a test: a `Peripheral` that answers the reads, records the writes and, like the real game,
 * reacts to them — it echoes back the application id and nonce it was given, because that echo is what the flow checks.
 * The two message builders it uses are exported too, so a protocol test can hand `decodeServerSend` and
 * `decodeServerFinalize` the bytes a game would send without a second protobuf writer.
 *
 * It is deliberately a separate encoder from `protocol.ts`: the production code never builds a server message, so
 * having the game's side here keeps that out of it and lets a test that encodes wrongly prove the decoder rejects it.
 */

import { IndicationQueue, type Characteristic, type Peripheral, type Subscription } from './flows.js';

const utf8 = new TextEncoder();

function varint(value: bigint): Uint8Array {
  let rest = value;
  const bytes: number[] = [];

  while (rest > 0x7fn) {
    bytes.push(Number((rest & 0x7fn) | 0x80n));
    rest >>= 7n;
  }

  bytes.push(Number(rest));

  return Uint8Array.from(bytes);
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;

  for (const part of parts) {
    result.set(part, at);
    at += part.length;
  }

  return result;
}

function varintField(field: number, value: bigint): Uint8Array {
  return concat([varint(BigInt(field << 3)), varint(value)]);
}

function bytesField(field: number, value: Uint8Array): Uint8Array {
  return concat([varint(BigInt((field << 3) | 2)), varint(BigInt(value.length)), value]);
}

function stringField(field: number, value: string): Uint8Array {
  return bytesField(field, utf8.encode(value));
}

/** The bytes the game sends on the first DATA indication of an exchange. */
export function serverSendBytes(message: {
  pattern: bigint;
  transactionId: bigint;
  applicationId: string;
  nonce: string;
}): Uint8Array {
  const prep = concat([
    varintField(1, message.pattern),
    varintField(2, message.transactionId),
    stringField(3, message.applicationId),
    stringField(4, message.nonce),
  ]);

  return concat([bytesField(1, prep), bytesField(2, new Uint8Array(256))]);
}

/** The bytes the game sends to finalize an exchange. */
export function serverFinalizeBytes(message: { applicationId: string; nonce: string }): Uint8Array {
  const complete = concat([stringField(1, message.nonce), stringField(2, message.applicationId)]);

  return concat([bytesField(1, complete), bytesField(2, new Uint8Array(256))]);
}

/** Where the finalize indication is sent, or that it is withheld — the unconfirmed end this project's key meets. */
export type FinalizeOn = 'data' | 'stage' | 'none';

export interface FakeGameOptions {
  playerName?: string;
  mode?: number;
  pattern?: bigint;
  transactionId?: bigint;
  finalizeOn?: FinalizeOn;

  /** Echo a nonce in the finalize that does not match the one the central sent, so `validateFinalize` rejects it. */
  badFinalize?: boolean;
}

export class FakeGame implements Peripheral {
  readonly writes = new Map<Characteristic, Uint8Array[]>();

  readonly #playerName: string;
  readonly #mode: number;
  readonly #pattern: bigint;
  readonly #transactionId: bigint;
  readonly #finalizeOn: FinalizeOn;
  readonly #badFinalize: boolean;
  readonly #subscriptions = new Map<Characteristic, IndicationQueue>();

  #applicationId: string | undefined;
  #nonce: string | undefined;

  constructor(options: FakeGameOptions = {}) {
    this.#playerName = options.playerName ?? 'Ash';
    this.#mode = options.mode ?? 0x01;
    this.#pattern = options.pattern ?? 7n;
    this.#transactionId = options.transactionId ?? 123456789012n;
    this.#finalizeOn = options.finalizeOn ?? 'data';
    this.#badFinalize = options.badFinalize ?? false;
  }

  read(characteristic: Characteristic): Promise<Uint8Array> {
    if (characteristic === 'protocol') {
      return Promise.resolve(Uint8Array.of(0x01));
    }

    if (characteristic === 'name') {
      return Promise.resolve(utf8.encode(this.#playerName));
    }

    if (characteristic === 'mode') {
      return Promise.resolve(Uint8Array.of(this.#mode));
    }

    throw new Error(`${characteristic} is not a readable characteristic`);
  }

  write(characteristic: Characteristic, value: Uint8Array): Promise<void> {
    const recorded = this.writes.get(characteristic) ?? [];
    recorded.push(value);
    this.writes.set(characteristic, recorded);

    if (characteristic === 'applicationId') {
      // Trailing NUL padding off the fixed-width field, back to the identifier the central sent.
      this.#applicationId = new TextDecoder().decode(value).replace(/\0+$/, '');
    } else if (characteristic === 'initialNonce') {
      // The initial nonce carries one NUL terminator.
      this.#nonce = new TextDecoder().decode(value.subarray(0, value.length - 1));
    } else if (characteristic === 'complete' && this.#finalizeOn !== 'none') {
      const subscription = this.#subscriptions.get(this.#finalizeOn);

      if (subscription && this.#applicationId !== undefined && this.#nonce !== undefined) {
        const nonce = this.#badFinalize ? `${this.#nonce}xx` : this.#nonce;
        subscription.push(serverFinalizeBytes({ applicationId: this.#applicationId, nonce }));
      }
    }

    return Promise.resolve();
  }

  subscribe(characteristic: Characteristic): Promise<Subscription> {
    const queue = new IndicationQueue(() => this.#subscriptions.delete(characteristic));
    this.#subscriptions.set(characteristic, queue);

    if (characteristic === 'data' && this.#applicationId !== undefined && this.#nonce !== undefined) {
      queue.push(
        serverSendBytes({
          pattern: this.#pattern,
          transactionId: this.#transactionId,
          applicationId: this.#applicationId,
          nonce: this.#nonce,
        }),
      );
    }

    return Promise.resolve(queue);
  }
}
