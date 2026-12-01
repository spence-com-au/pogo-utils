import { expect, test } from 'vitest';

import { serverFinalizeBytes, serverSendBytes } from './fake-game.js';
import { PLACEHOLDER_KEY } from './placeholder-key.js';
import {
  applicationIdValue,
  decodePlayerName,
  decodeServerFinalize,
  decodeServerSend,
  encodeComplete,
  finalNonceValue,
  generateApplicationId,
  initialNonceValue,
  nonceFromSeed,
  randomNonce,
  rsaSign,
  validateFinalize,
  validateSend,
} from './protocol.js';

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/** The placeholder key as a WebCrypto public key, so a signature can be verified the way the game would verify it. */
async function placeholderPublicKey() {
  const modulus = new Uint8Array(256);

  for (let i = 255, n = PLACEHOLDER_KEY.modulus; i >= 0; i--, n >>= 8n) {
    modulus[i] = Number(n & 0xffn);
  }

  return crypto.subtle.importKey(
    'jwk',
    { kty: 'RSA', n: base64url(modulus), e: 'AQAB' },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
}

/** The top-level length-delimited fields of a message, for asserting about one this module does not decode. */
function topFields(data: Uint8Array): Map<number, Uint8Array> {
  const fields = new Map<number, Uint8Array>();
  let at = 0;

  function varint(): number {
    let value = 0;
    let shift = 0;

    for (;;) {
      const byte = data[at++] ?? 0;
      value |= (byte & 0x7f) << shift;

      if ((byte & 0x80) === 0) {
        return value;
      }

      shift += 7;
    }
  }

  while (at < data.length) {
    const field = varint() >> 3;
    const length = varint();
    fields.set(field, data.slice(at, at + length));
    at += length;
  }

  return fields;
}

test('a nonce is FNV-1a of the seed, as hex with no zero-padding', () => {
  expect(nonceFromSeed(0n)).toBe('7875f47453e1e0e5');
  expect(nonceFromSeed(1n)).toBe('597b2d6b48f296c4');
  expect(nonceFromSeed(0x0123456789abcdefn)).toBe('b59e74bdb305ff5');
});

test('a random nonce is lowercase hex within 64 bits', () => {
  for (let i = 0; i < 100; i++) {
    expect(randomNonce()).toMatch(/^[0-9a-f]{1,16}$/);
  }
});

test('an application id fills the fixed field and is read back off the padding', () => {
  const id = generateApplicationId();

  expect(id).toMatch(/^[0-9a-f-]{36}\+titan$/);

  const value = applicationIdValue(id);

  expect(value).toHaveLength(69);
  expect(new TextDecoder().decode(value).replace(/\0+$/, '')).toBe(id);
});

test('an application id without the suffix, or too long for the field, is refused', () => {
  expect(() => applicationIdValue('no-suffix')).toThrow(/\+titan/);
  expect(() => applicationIdValue(`${'x'.repeat(64)}+titan`)).toThrow(/69 bytes/);
});

test('the initial nonce is terminated and the final nonce is not', () => {
  expect([...initialNonceValue('abc')]).toEqual([0x61, 0x62, 0x63, 0x00]);
  expect([...finalNonceValue('abc')]).toEqual([0x61, 0x62, 0x63]);
});

test('a player name is 4 to 15 bytes', () => {
  expect(decodePlayerName(new TextEncoder().encode('Misty'))).toBe('Misty');
  expect(() => decodePlayerName(new TextEncoder().encode('Ash'))).toThrow();
  expect(() => decodePlayerName(new TextEncoder().encode('x'.repeat(16)))).toThrow();
});

test('a signature is deterministic and verifies against the key as the game would', async () => {
  const message = new TextEncoder().encode('transaction and nonce');
  const signature = await rsaSign(message, PLACEHOLDER_KEY);
  const again = await rsaSign(message, PLACEHOLDER_KEY);

  expect(signature).toHaveLength(256);
  expect([...signature]).toEqual([...again]);

  const verified = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    await placeholderPublicKey(),
    Uint8Array.from(signature),
    Uint8Array.from(message),
  );

  expect(verified).toBe(true);
});

test('the completion carries the signed share and the firmware signature is its first 16 bytes', async () => {
  const complete = await encodeComplete(123456789012n, 'deadbeef', PLACEHOLDER_KEY);
  const fields = topFields(complete);

  const share = fields.get(1) ?? new Uint8Array();
  const signature = fields.get(2) ?? new Uint8Array();
  const firmware = fields.get(3) ?? new Uint8Array();

  expect(signature).toHaveLength(256);
  expect([...firmware]).toEqual([...signature.slice(0, 16)]);

  const verified = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    await placeholderPublicKey(),
    Uint8Array.from(signature),
    Uint8Array.from(share),
  );

  expect(verified).toBe(true);
});

test('a server send decodes to its pattern, transaction, id and nonce', () => {
  const send = decodeServerSend(
    serverSendBytes({ pattern: 12n, transactionId: 999n, applicationId: 'uuid+titan', nonce: 'abc123' }),
  );

  expect(send).toEqual({ pattern: 12n, transactionId: 999n, applicationId: 'uuid+titan', nonce: 'abc123' });
});

test('a server finalize decodes to the echoed id and nonce', () => {
  const finalize = decodeServerFinalize(serverFinalizeBytes({ applicationId: 'uuid+titan', nonce: 'abc123' }));

  expect(finalize).toEqual({ applicationId: 'uuid+titan', nonce: 'abc123' });
});

test('validation passes a matching echo and fails a changed one', () => {
  expect(() =>
    validateSend({ pattern: 0n, transactionId: 1n, applicationId: 'a+titan', nonce: 'n' }, 'a+titan', 'n'),
  ).not.toThrow();
  expect(() =>
    validateSend({ pattern: 0n, transactionId: 1n, applicationId: 'a+titan', nonce: 'n' }, 'a+titan', 'other'),
  ).toThrow();
  expect(() => validateFinalize({ applicationId: 'a+titan', nonce: 'n' }, 'a+titan', 'n')).not.toThrow();
  expect(() => validateFinalize({ applicationId: 'other+titan', nonce: 'n' }, 'a+titan', 'n')).toThrow();
});
