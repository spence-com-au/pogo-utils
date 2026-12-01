/**
 * The Pokémon GO ↔ Nintendo Switch pairing protocol, the half of it a browser can speak: encoding and decoding the
 * messages, and signing one. Written from the writeup at <https://github.com/na-ji/pokemon-go-coin-bag> (see
 * `PROTOCOL.md` there), whose author worked it out; this is an independent implementation and credits them for the
 * protocol, not the code.
 *
 * The game is the Bluetooth peripheral and the Switch the central, which is the only reason a web page can stand in for
 * the Switch: Web Bluetooth connects out to a peripheral but cannot advertise as one. So everything here is the
 * central's side — it reads what the game offers, writes an identifier, and for a postcard signs a transaction the game
 * sends back.
 *
 * Pure and transport-free on purpose: `flows.ts` drives these over a `Peripheral`, which `bluetooth.ts` implements over
 * GATT, and the tests over a fake. The one effect is `crypto.subtle`, present in the browser and in Node, which
 * `encodeComplete` awaits to sign the transaction with the placeholder key.
 */

import { PLACEHOLDER_KEY_JWK } from './placeholder-key.js';

/**
 * The GATT identifiers the game publishes. `advertisement` is what it advertises and so what `requestDevice` filters
 * on; `service` holds the characteristics and is discovered after connecting. The rest are the characteristics, named
 * for what the central does with each.
 */
export const UUIDS = {
  advertisement: 'b6c3089a-7e4f-487d-b9f8-73a281dd718f',
  service: 'abfaf4c7-5a44-445a-a007-ad19fcb29e99',
  protocol: '291e0889-cb21-4add-a587-3bb494ca2acf',
  name: '95c33c9a-9b76-4194-8e41-3b66aa8bb021',
  mode: '8f860fd8-51e4-497d-afed-94253dbe2e0a',
  applicationId: '28fdc6ec-b073-4e4a-bf7e-91af16c3e890',
  initialNonce: '2f8b06c2-0e80-45e5-a0dd-ad34c9f7ceb0',
  complete: 'c5b318da-89e6-481f-98e4-b4e0a4203487',
  finalNonce: '6324802e-5266-4f4a-95be-3a8f811874fc',
  data: '000dd3aa-d916-4bc7-8a08-ae1a8a008e8a',
  stage: 'e35da264-384e-4db3-ae27-a1ba2b1f533d',
} as const;

/** The mode byte the game reads out, which says what this connection is for. */
export const MODE = { pair: 0x00, exchange: 0x01 } as const;

/** Appended to the UUID to make an application identifier, and the fixed width the game reads that field at. */
const APPLICATION_ID_SUFFIX = '+titan';
const APPLICATION_ID_WIDTH = 69;

const utf8 = new TextEncoder();

/** `fatal` so a malformed echo throws here rather than yielding a replacement character that fails the check later. */
const utf8Strict = new TextDecoder('utf-8', { fatal: true });

function concat(...parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;

  for (const part of parts) {
    result.set(part, at);
    at += part.length;
  }

  return result;
}

// Protobuf, the sliver of it these messages use: varints and length-delimited fields, wire types 0 and 2.

function encodeVarint(value: bigint): Uint8Array {
  let rest = value < 0n ? value & ((1n << 64n) - 1n) : value;
  const bytes: number[] = [];

  while (rest > 0x7fn) {
    bytes.push(Number((rest & 0x7fn) | 0x80n));
    rest >>= 7n;
  }

  bytes.push(Number(rest));

  return Uint8Array.from(bytes);
}

function tag(field: number, wire: 0 | 2): Uint8Array {
  return encodeVarint(BigInt((field << 3) | wire));
}

function varintField(field: number, value: bigint): Uint8Array {
  return concat(tag(field, 0), encodeVarint(value));
}

function bytesField(field: number, value: Uint8Array): Uint8Array {
  return concat(tag(field, 2), encodeVarint(BigInt(value.length)), value);
}

function stringField(field: number, value: string): Uint8Array {
  return bytesField(field, utf8.encode(value));
}

/** One field read off the wire: a varint value, or the raw bytes of a length-delimited field. */
type WireValue = { wire: 0; value: bigint } | { wire: 2; value: Uint8Array };

/**
 * Read a message into its fields by number. The last of a repeated field wins, which none of these messages has, and a
 * wire type other than varint or length-delimited is refused rather than skipped — the game sends neither, so one would
 * mean the bytes are not what we think.
 */
function readMessage(data: Uint8Array): Map<number, WireValue> {
  const fields = new Map<number, WireValue>();
  let at = 0;

  function varint(): bigint {
    let value = 0n;
    let shift = 0n;

    for (;;) {
      if (at >= data.length || shift > 63n) {
        throw new Error('Truncated protobuf varint');
      }

      const byte = data[at++] ?? 0;
      value |= BigInt(byte & 0x7f) << shift;

      if ((byte & 0x80) === 0) {
        return value;
      }

      shift += 7n;
    }
  }

  while (at < data.length) {
    const key = varint();
    const field = Number(key >> 3n);
    const wire = Number(key & 7n);

    if (wire === 0) {
      fields.set(field, { wire, value: varint() });
    } else if (wire === 2) {
      const length = Number(varint());
      const end = at + length;

      if (end > data.length) {
        throw new Error('Truncated protobuf length-delimited field');
      }

      fields.set(field, { wire, value: data.slice(at, end) });
      at = end;
    } else {
      throw new Error(`Unexpected protobuf wire type ${wire}`);
    }
  }

  return fields;
}

function takeBytes(fields: Map<number, WireValue>, field: number): Uint8Array {
  const found = fields.get(field);

  if (found?.wire !== 2) {
    throw new Error(`Protobuf field ${field} is missing or not length-delimited`);
  }

  return found.value;
}

function takeVarint(fields: Map<number, WireValue>, field: number): bigint {
  const found = fields.get(field);

  if (found?.wire !== 0) {
    throw new Error(`Protobuf field ${field} is missing or not a varint`);
  }

  return found.value;
}

/**
 * What the game sends on the first indication of an exchange. `pattern` is the Vivillon form it will grant (0–20);
 * `transactionId` is the server's, to be signed back. `applicationId` and `nonce` are our own values echoed, checked by
 * `validateSend`. The server's signature rides along but is never verified here — trust runs one way, the game
 * verifying ours.
 */
export interface ServerSend {
  pattern: bigint;
  transactionId: bigint;
  applicationId: string;
  nonce: string;
}

export function decodeServerSend(bytes: Uint8Array): ServerSend {
  const prep = readMessage(takeBytes(readMessage(bytes), 1));

  return {
    pattern: takeVarint(prep, 1),
    transactionId: takeVarint(prep, 2),
    applicationId: utf8Strict.decode(takeBytes(prep, 3)),
    nonce: utf8Strict.decode(takeBytes(prep, 4)),
  };
}

/** What the game sends to finalize: our nonce and applicationId echoed once more, checked by `validateFinalize`. */
export interface ServerFinalize {
  applicationId: string;
  nonce: string;
}

export function decodeServerFinalize(bytes: Uint8Array): ServerFinalize {
  const complete = readMessage(takeBytes(readMessage(bytes), 1));

  return {
    nonce: utf8Strict.decode(takeBytes(complete, 1)),
    applicationId: utf8Strict.decode(takeBytes(complete, 2)),
  };
}

const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;

/** The placeholder key imported once, the handle `crypto.subtle.sign` wants rather than the JWK each time. */
let signingKey: Promise<CryptoKey> | undefined;

/**
 * An RSASSA-PKCS1-v1_5/SHA-256 signature, from `crypto.subtle` rather than reimplemented: the key carries the CRT
 * fields `importKey` needs, and the padding, hashing and modular exponentiation are the platform's. `src/coin-bag/`
 * signs only with the one placeholder key, so it is imported here and reused.
 */
export async function rsaSign(message: Uint8Array): Promise<Uint8Array> {
  signingKey ??= crypto.subtle.importKey('jwk', PLACEHOLDER_KEY_JWK, RSA, false, ['sign']);

  return new Uint8Array(await crypto.subtle.sign(RSA.name, await signingKey, Uint8Array.from(message)));
}

/**
 * The completion message written back during an exchange: the signed `share` (the transaction id and nonce), the
 * signature over it, and the first 16 bytes of that signature again as the firmware signature — one key signs both on
 * the real device, so the two are the same bytes and this is simply a prefix of them.
 */
export async function encodeComplete(transactionId: bigint, nonce: string): Promise<Uint8Array> {
  const share = concat(varintField(1, transactionId), stringField(2, nonce));
  const signature = await rsaSign(share);

  return concat(bytesField(1, share), bytesField(2, signature), bytesField(3, signature.slice(0, 16)));
}

/**
 * The application identifier presented to the game, a UUID with `+titan` after it. A constant, not one generated and
 * kept per browser: the game accepts any valid UUID and ties nothing to it, and pairing and an exchange only have to
 * present the same value — which one constant does, with no round-trip through storage. The real Switch derives its own
 * per console; this one stands for the site.
 */
export const APPLICATION_ID = `5f3e9c2a-1b7d-4e6f-8a0c-2d4b6e8f1a3c${APPLICATION_ID_SUFFIX}`;

/** The applicationId as the game reads it: UTF-8, zero-padded to the fixed field width. */
export function applicationIdValue(applicationId: string): Uint8Array {
  if (!applicationId.endsWith(APPLICATION_ID_SUFFIX)) {
    throw new Error(`Application id must end with ${APPLICATION_ID_SUFFIX}`);
  }

  const encoded = utf8.encode(applicationId);

  if (encoded.length > APPLICATION_ID_WIDTH) {
    throw new Error(`Application id exceeds ${APPLICATION_ID_WIDTH} bytes`);
  }

  const value = new Uint8Array(APPLICATION_ID_WIDTH);
  value.set(encoded);

  return value;
}

/**
 * A nonce as the real Switch makes one: a 64-bit value run through FNV-1a and printed as hex with no zero-padding, so
 * its length varies. The Switch seeds it from a system tick; `randomNonce` seeds it from `crypto.getRandomValues`
 * instead, the value only needing to be unpredictable and echoed back intact.
 */
export function nonceFromSeed(seed: bigint): string {
  let hash = 0xcbf29ce484222645n;

  for (let i = 0n; i < 8n; i++) {
    hash ^= (seed >> (8n * i)) & 0xffn;
    hash = (hash * 0x100000001b3n) & ((1n << 64n) - 1n);
  }

  return hash.toString(16);
}

export function randomNonce(): string {
  const words = new Uint32Array(2);
  crypto.getRandomValues(words);

  return nonceFromSeed(BigInt(words[0] ?? 0) | (BigInt(words[1] ?? 0) << 32n));
}

/** The initial nonce is written with a NUL terminator; the final nonce without one. */
export function initialNonceValue(nonce: string): Uint8Array {
  return concat(utf8.encode(nonce), Uint8Array.of(0));
}

export function finalNonceValue(nonce: string): Uint8Array {
  return utf8.encode(nonce);
}

/** The player name the game offers, 4–15 UTF-8 bytes. */
export function decodePlayerName(bytes: Uint8Array): string {
  if (bytes.length < 4 || bytes.length > 15) {
    throw new Error('Player name must be 4 to 15 bytes');
  }

  return utf8Strict.decode(bytes);
}

/** Both exchange messages echo our applicationId and nonce; each is checked before the message is trusted. */
export function validateSend(send: ServerSend, applicationId: string, nonce: string): void {
  if (send.applicationId !== applicationId || send.nonce !== nonce) {
    throw new Error('The game echoed back a different application id or nonce');
  }
}

export function validateFinalize(finalize: ServerFinalize, applicationId: string, nonce: string): void {
  if (finalize.applicationId !== applicationId || finalize.nonce !== nonce) {
    throw new Error('The game echoed back a different application id or nonce');
  }
}
