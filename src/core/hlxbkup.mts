/**
 * PGSharp's `HLXBKUP` backup container: the bytes a backup *is*, read and written from one place.
 *
 * A backup is a gzip of a JSON object inside an envelope that opens with `HLXBKUP\0`, a version byte and a flag byte.
 * A no-password backup is the gzip straight after that 10-byte prefix. A password-protected one instead carries a
 * 16-byte salt and a 12-byte nonce, then AES-256-GCM ciphertext with its 16-byte tag: the key is PBKDF2-HMAC-SHA256 of
 * the password over the salt, and the whole 38-byte prefix is the cipher's associated data, so a byte changed anywhere
 * in the envelope fails the tag. These parameters were read from the app and checked against a real password backup —
 * the tag authenticates and the payload gunzips.
 *
 * It runs in a browser as well as under Node, so the crypto is Web Crypto's — which a browser offers only to a secure
 * context — and the gzip is [fflate](https://github.com/101arrowz/fflate)'s rather than `node:zlib`'s, as `png.mts`
 * explains for the same reason. Bytes are a `Uint8Array`, never a `Buffer`.
 */

import { gunzipSync, gzipSync } from 'fflate';

import { crc32 } from './png.mts';

/** `HLXBKUP\0` — the eight magic bytes every backup opens with. */
const MAGIC = Uint8Array.of(0x48, 0x4c, 0x58, 0x42, 0x4b, 0x55, 0x50, 0x00);

/**
 * The version byte a backup this writes carries. It is authenticated as part of the prefix, so it is written here and
 * read back from the file rather than assumed on the way in.
 */
const VERSION = 2;

/** The flag byte: whether a user password protects the backup. */
const FLAG_PLAIN = 0;
const FLAG_PASSWORD = 1;
const FLAG_OFFSET = MAGIC.length + 1;

const SALT_LEN = 16;
const NONCE_LEN = 12;
const TAG_LEN = 16;
const PLAIN_PREFIX_LEN = MAGIC.length + 2; // 10: magic(8) + version + flag
const SALT_OFFSET = PLAIN_PREFIX_LEN;
const NONCE_OFFSET = SALT_OFFSET + SALT_LEN;
const SEALED_PREFIX_LEN = NONCE_OFFSET + NONCE_LEN; // 38: the plain prefix plus salt(16) + nonce(12)

const ITERATIONS = 600_000;
const KEY_BITS = 256;
const TAG_BITS = TAG_LEN * 8;

/** The 10-byte `HLXBKUP` prefix for one flag byte. */
const header = (flag: number): Uint8Array => {
  const prefix = new Uint8Array(PLAIN_PREFIX_LEN);
  prefix.set(MAGIC, 0);
  prefix[MAGIC.length] = VERSION;
  prefix[FLAG_OFFSET] = flag;

  return prefix;
};

/** A no-password backup: the gzipped JSON payload straight after the 10-byte prefix. */
export function plain(payload: Uint8Array): Uint8Array<ArrayBuffer> {
  const gz = gzipSync(payload);
  const out = new Uint8Array(PLAIN_PREFIX_LEN + gz.length);
  out.set(header(FLAG_PLAIN), 0);
  out.set(gz, PLAIN_PREFIX_LEN);

  return out;
}

/** Web Crypto reaches the subtle API only in a secure context, so a page outside one is told up front. */
function subtle() {
  if (globalThis.crypto?.subtle === undefined) {
    throw new Error('a PGSharp backup needs a secure context: open this page from localhost or the published site');
  }

  return globalThis.crypto.subtle;
}

/**
 * The same bytes typed as the `ArrayBuffer`-backed view Web Crypto's `BufferSource` wants. Every array here is backed
 * by an ordinary `ArrayBuffer` — a `Uint8Array` reading a file or slicing one is only *typed* as possibly shared.
 */
const ab = (u: Uint8Array): Uint8Array<ArrayBuffer> => u as Uint8Array<ArrayBuffer>;

/** The AES-256 key for this salt, derived from the password the same way the app derives it. */
async function deriveKey(password: string, salt: Uint8Array) {
  const base = await subtle().importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle().deriveBits(
    { name: 'PBKDF2', salt: ab(salt), iterations: ITERATIONS, hash: 'SHA-256' },
    base,
    KEY_BITS,
  );

  return subtle().importKey('raw', bits, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/** A password-protected backup: the gzipped JSON payload sealed under `password` with AES-256-GCM. */
export async function encrypt(payload: Uint8Array, password: string): Promise<Uint8Array<ArrayBuffer>> {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_LEN));
  const nonce = globalThis.crypto.getRandomValues(new Uint8Array(NONCE_LEN));

  const prefix = new Uint8Array(SEALED_PREFIX_LEN);
  prefix.set(header(FLAG_PASSWORD), 0);
  prefix.set(salt, SALT_OFFSET);
  prefix.set(nonce, NONCE_OFFSET);

  const key = await deriveKey(password, salt);
  const sealed = new Uint8Array(
    await subtle().encrypt(
      { name: 'AES-GCM', iv: nonce, additionalData: prefix, tagLength: TAG_BITS },
      key,
      ab(gzipSync(payload)),
    ),
  );

  const out = new Uint8Array(SEALED_PREFIX_LEN + sealed.length);
  out.set(prefix, 0);
  out.set(sealed, SEALED_PREFIX_LEN);

  return out;
}

/** A sealed backup that would not open: a wrong password or a damaged backup, which AES-GCM cannot tell apart. */
export class WrongPassword extends Error {
  constructor(options?: ErrorOptions) {
    super('the password is wrong, or the backup is corrupt', options);
    this.name = 'WrongPassword';
  }
}

/** Whether these bytes open with the `HLXBKUP` magic. */
export const isBackup = (bytes: Uint8Array): boolean =>
  bytes.length >= PLAIN_PREFIX_LEN && MAGIC.every((b, i) => bytes[i] === b);

/**
 * The gzipped JSON payload of an `HLXBKUP` backup, whichever kind it is. A no-password backup needs no password; a
 * password-protected one throws if the password is missing or wrong.
 */
export async function read(bytes: Uint8Array, password?: string): Promise<Uint8Array<ArrayBuffer>> {
  if (!isBackup(bytes)) {
    throw new Error('not a PGSharp HLXBKUP backup');
  }

  // The version and the flag are each checked on its own so an unknown flag — a future PGSharp format — is reported
  // as unknown rather than folded in with the password-sealed one.
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint8(MAGIC.length);
  const flag = view.getUint8(FLAG_OFFSET);

  if (version !== VERSION) {
    throw new Error(
      `this backup is PGSharp format version ${version}: this tool reads version ${VERSION},` +
        ' which PGSharp writes when exporting with a password',
    );
  }

  if (flag === FLAG_PLAIN) {
    const zipped = bytes.subarray(PLAIN_PREFIX_LEN);
    const payload = new Uint8Array(gunzipSync(zipped));

    // The checksum ahead of the length that ends a gzip, which `gunzipSync` does not check. A sealed backup needs no
    // such check, since one damaged anywhere fails its tag.
    if (
      new DataView(zipped.buffer, zipped.byteOffset, zipped.byteLength).getUint32(zipped.length - 8, true) !==
      crc32(payload)
    ) {
      throw new Error('this backup is damaged: what it holds does not match its checksum');
    }

    return payload;
  }

  if (flag !== FLAG_PASSWORD) {
    const hex = `0x${flag.toString(16).padStart(2, '0')}`;

    throw new Error(
      `this backup carries an unknown flag (${hex}): this tool reads plain (0x00) and password-sealed (0x01)`,
    );
  }

  if (bytes.length < SEALED_PREFIX_LEN + TAG_LEN) {
    throw new Error('this backup is cut short: it ends before what it holds begins');
  }

  if (password === undefined) {
    throw new Error('this backup is password-protected: a password is needed to read it');
  }

  const salt = bytes.subarray(SALT_OFFSET, SALT_OFFSET + SALT_LEN);
  const nonce = bytes.subarray(NONCE_OFFSET, NONCE_OFFSET + NONCE_LEN);
  const prefix = bytes.subarray(0, SEALED_PREFIX_LEN);
  const key = await deriveKey(password, salt);

  let gz: Uint8Array;

  try {
    gz = new Uint8Array(
      await subtle().decrypt(
        { name: 'AES-GCM', iv: ab(nonce), additionalData: ab(prefix), tagLength: TAG_BITS },
        key,
        ab(bytes.subarray(SEALED_PREFIX_LEN)),
      ),
    );
  } catch (error) {
    // AES-GCM rejects a wrong key or a tampered backup by failing the tag rather than by returning anything.
    throw new WrongPassword({ cause: error });
  }

  return new Uint8Array(gunzipSync(gz));
}

/**
 * The canonical text the app hashes a backup section over: JSON with object keys sorted, strings quoted the way
 * `org.json` quotes them (with `/` escaped), a trailing comma inside every array and object, a boolean as itself, and
 * a number as Android's `org.json` writes it back. Matched byte-for-byte against the hashes a real backup carries.
 *
 * A `bigint` is a whole number too large for a JavaScript number to hold, which the app holds as a `Long` all the same.
 *
 * A property whose value is `undefined` is dropped, since `JSON.stringify` leaves it out of the file.
 */
export function canonicalize(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }

  if (typeof value === 'string') {
    return quote(value);
  }

  if (typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }

  if (typeof value === 'number') {
    return javaNumber(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalize(v) + ',').join('')}]`;
  }

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((k) => record[k] !== undefined)
    .sort();

  return `{${keys.map((k) => `${quote(k)}:${canonicalize(record[k])},`).join('')}}`;
}

/**
 * A number as Android's `org.json` writes it back for the hash. A whole number prints plainly, since the app parses a
 * JSON integer to a `Long` and a `String.valueOf` of that is the digits. A number with a fraction is a `Double`, and
 * `Double.toString` keeps the plain form only for `[1e-3, 1e7)` and switches to `d.dddE<exp>` (always a digit after the
 * point, no `+`, no leading zero) outside it — so a coordinate within ~110 m of the equator or a meridian prints in
 * scientific notation there, where a plain `String()` would not. `toExponential()` gives the same shortest digits a
 * modern `Double.toString` does, which is what the plain decimal range already relies on, checked on a real backup.
 */
function javaNumber(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e21) {
    return String(n);
  }

  if (Math.abs(n) >= 1e-3 && Math.abs(n) < 1e7) {
    return String(n);
  }

  const exponential = n.toExponential();
  const at = exponential.indexOf('e');
  const mantissa = exponential.slice(0, at);

  return `${mantissa.includes('.') ? mantissa : `${mantissa}.0`}E${Number(exponential.slice(at + 1))}`;
}

/**
 * Android's `org.json` string quoting, which is what the app hashes over: `"`, `\` and `/` escaped, the five C0
 * escapes, and `\uXXXX` only below the space. Every other character is written raw — accented letters, a curly
 * apostrophe, an en dash, an emoji flag alike — unlike Crockford's Java `org.json`, which also escapes some higher
 * ranges. A character in those ranges hashed differently would make a backup this built fail the app's integrity check.
 */
function quote(s: string): string {
  let out = '"';

  for (const ch of s) {
    const code = ch.codePointAt(0) as number;
    const simple = SIMPLE_ESCAPES[ch];

    if (simple !== undefined) {
      out += simple;
    } else if (code < 0x20) {
      out += '\\u' + code.toString(16).padStart(4, '0');
    } else {
      out += ch;
    }
  }

  return out + '"';
}

const SIMPLE_ESCAPES: Record<string, string> = {
  '"': '\\"',
  '\\': '\\\\',
  '/': '\\/',
  '\b': '\\b',
  '\t': '\\t',
  '\n': '\\n',
  '\f': '\\f',
  '\r': '\\r',
};

/** A backup section's `sha256`: the hex SHA-256 of `canonicalize({ version, count, items })`. */
export async function sectionHash(section: {
  version: number;
  count: number;
  items: readonly unknown[];
}): Promise<string> {
  const canon = new TextEncoder().encode(
    canonicalize({ version: section.version, count: section.count, items: section.items }),
  );
  const digest = new Uint8Array(await subtle().digest('SHA-256', canon));

  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
