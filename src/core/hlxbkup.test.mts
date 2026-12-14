/**
 * The `HLXBKUP` codec. The crypto is Web Crypto's and the gzip fflate's, both of which Node has, so these run as they
 * are. The canonical-text and section-hash vectors are literals derived from a real backup's own hashes, so a change
 * to how either is computed fails here rather than silently producing a backup PGSharp reads wrongly.
 */

import { expect, test } from 'vitest';

import { canonicalize, encrypt, isBackup, plain, read, sectionHash } from './hlxbkup.mts';

const bytes = (text: string) => new TextEncoder().encode(text);
const PAYLOAD = bytes(JSON.stringify({ scope: 'gameplay_and_app', personal: { sections: { points: [] } } }));

test('a no-password backup opens with the magic and a zero flag, and reads back unchanged', async () => {
  const backup = plain(PAYLOAD);

  expect([...backup.subarray(0, 8)]).toEqual([0x48, 0x4c, 0x58, 0x42, 0x4b, 0x55, 0x50, 0x00]);
  expect(backup[9]).toBe(0); // flag: no password
  expect(isBackup(backup)).toBe(true);
  expect(await read(backup)).toEqual(PAYLOAD);
});

test('a password backup reads back only with its password', async () => {
  const backup = await encrypt(PAYLOAD, 'correct horse');

  expect(backup[9]).toBe(1); // flag: password
  expect(await read(backup, 'correct horse')).toEqual(PAYLOAD);
  await expect(read(backup, 'wrong')).rejects.toThrow(/password is wrong/);
  await expect(read(backup)).rejects.toThrow(/password-protected/);
});

test('a password backup built by Python opens: the format parameters match an independent implementation', async () => {
  // Built outside this codec with `hashlib.pbkdf2_hmac('sha256', b'throwaway', salt, 600000, 32)` and `cryptography`'s
  // `AESGCM`, over `gzip.compress(b'{"scope":"known_answer"}', mtime=0)`, the salt bytes 0..15, the nonce bytes
  // 100..111 and the 38-byte prefix as associated data. A round trip through `encrypt` stays self-consistent whatever
  // the iteration count, key size, tag length or offsets, so only a fixed ciphertext pins them.
  const backup = Uint8Array.from(
    atob(
      'SExYQktVUAACAQABAgMEBQYHCAkKCwwNDg9kZWZnaGlqa2xtbm8HB9Zxw1nTBA0sGcSUecG9fO1Ht/2ngoLqU2fVru2COlHfMlKhHTEysQl+' +
        'fDtp69K8Q3oqL/dNcBChJ7U=',
    ),
    (c) => c.charCodeAt(0),
  );

  expect(await read(backup, 'throwaway')).toEqual(bytes('{"scope":"known_answer"}'));
});

test('each password backup is salted and nonced afresh, so two of the same payload differ', async () => {
  const a = await encrypt(PAYLOAD, 'pw');
  const b = await encrypt(PAYLOAD, 'pw');

  expect(a).not.toEqual(b); // random salt + nonce
  expect(await read(a, 'pw')).toEqual(await read(b, 'pw'));
});

test('what does not open with the magic is not a backup', () => {
  expect(isBackup(bytes('not a backup'))).toBe(false);
  expect(isBackup(new Uint8Array(4))).toBe(false);
});

test('a newer format is rejected with the version and the password workaround', async () => {
  const backup = plain(PAYLOAD);
  backup[8] = 3; // version: a newer format than this codec knows about

  // PGSharp writes v3 with no password and v2 with a password set, so a v3 backup is told what to do about it.
  await expect(read(backup)).rejects.toThrow(/format version 3.*reads version 2.*exporting with a password/);
});

test('a backup carrying an unknown flag is rejected as unknown rather than as needing a password', async () => {
  const backup = plain(PAYLOAD);
  backup[9] = 2; // flag: neither plain (0) nor password-sealed (1)

  // Reported as unknown so a newer PGSharp's backup is not mistaken for a password-sealed v2 one.
  await expect(read(backup)).rejects.toThrow(/unknown flag \(0x02\)/);
  await expect(read(backup)).rejects.not.toThrow(/password-protected/);
});

test('tampering with a password backup fails the tag', async () => {
  const backup = await encrypt(PAYLOAD, 'pw');
  backup[backup.length - 1] = (backup.at(-1) ?? 0) ^ 0x01; // flip a tag bit

  await expect(read(backup, 'pw')).rejects.toThrow(/wrong, or the backup is corrupt/);
});

test('canonicalize sorts keys, quotes strings as org.json does, and trails every comma', () => {
  expect(
    canonicalize({
      name: 'Zoo/Park',
      lat: -37.7841,
      lng: 144.9512,
      tz: 'Australia/Melbourne',
      open: true,
      tags: ['a', 'b'],
    }),
  ).toBe(
    '{"lat":-37.7841,"lng":144.9512,"name":"Zoo\\/Park","open":true,"tags":["a","b",],"tz":"Australia\\/Melbourne",}',
  );
  expect(canonicalize([])).toBe('[]');
  expect(canonicalize({ b: 1, a: [{ z: 2, y: 3 }] })).toBe('{"a":[{"y":3,"z":2,},],"b":1,}');
});

test('numbers print as Android Double.toString: scientific below 1e-3, plain within range, integers plainly', () => {
  // The app hashes over String.valueOf of the parsed number. A non-integral double below 1e-3 goes to scientific
  // notation there, which a plain String() would miss — so a coordinate near the equator or a meridian hashes wrong.
  expect(canonicalize(-0.0005)).toBe('-5.0E-4');
  expect(canonicalize(0.0001)).toBe('1.0E-4');
  expect(canonicalize(1.5e-7)).toBe('1.5E-7');
  expect(canonicalize(0.001)).toBe('0.001'); // the boundary stays plain
  expect(canonicalize(-37.7841)).toBe('-37.7841');
  expect(canonicalize(2)).toBe('2'); // an integer parses to a Long, so no trailing .0
  expect(canonicalize(0)).toBe('0');
});

test("canonicalize follows a value's `toJSON` the way `JSON.stringify` does, and the hash with it", () => {
  // The pokemon section holds `Pokemon` instances whose `toJSON` returns the dex number — see `src/pokemon/pokemon.ts`.
  // Without this dispatch `canonicalize` would walk the empty `Object.keys` of a class whose state is all `#private`,
  // and the hash would disagree with the number `JSON.stringify` writes into the file. Dates land in ISO strings for
  // the same reason, which the second case pins.
  const asNumber = { toJSON: () => 42 };
  const asDate = new Date('2026-12-02T00:00:00Z');

  expect(canonicalize(asNumber)).toBe('42');
  expect(canonicalize(asDate)).toBe('"2026-12-02T00:00:00.000Z"');
  expect(canonicalize([asNumber, asNumber])).toBe('[42,42,]');
});

test('canonicalize drops an `undefined` property, as `JSON.stringify` leaves it out of the file', () => {
  const point = { name: 'Park', lat: 1, lng: 2, tz: undefined };

  expect(canonicalize(point)).toBe('{"lat":1,"lng":2,"name":"Park",}');
  expect(JSON.parse(JSON.stringify(point))).toEqual({ name: 'Park', lat: 1, lng: 2 });
});

test('non-ASCII is written raw, as Android org.json does, even where Crockford would escape it', () => {
  // A curly apostrophe (U+2019), an en dash (U+2013) and an accented letter: all above the space, so all raw. Were
  // any of these escaped as \uXXXX, a backup's section hash would not match the one the app computes over the raw text.
  expect(canonicalize('L’Arc – Café')).toBe('"L’Arc – Café"');
});

test('a section hash is the SHA-256 of the canonical section, matching a real backup', async () => {
  const section = {
    version: 1,
    count: 1,
    items: [{ name: '🇦🇺 Zoo', lat: -37.7841, lng: 144.9512, tz: 'Australia/Melbourne' }],
  };

  expect(await sectionHash(section)).toBe('6471117128eb5eef5696b7c09c21a9ffc3230751a6bf464b0c0713a7a467b6c6');
});

test('a section hash covers a name with a raw non-ASCII character', async () => {
  const section = { version: 1, count: 1, items: [{ name: 'L’Arc', lat: 48.8738, lng: 2.295, tz: 'Europe/Paris' }] };

  expect(await sectionHash(section)).toBe('4e5efa4372c3e0691ac7e39083dccd4df4d9e42a05d928bab6afd8649e7c27da');
});

test('a section hash covers a near-zero coordinate, which prints in scientific notation', async () => {
  const section = {
    version: 1,
    count: 1,
    items: [{ name: 'Greenwich', lat: 51.4779, lng: -0.0005, tz: 'Europe/London' }],
  };

  expect(await sectionHash(section)).toBe('bcc86bf537e945722ff38b762d11fa723801ac0b6cd64ac1d1e290017c60c702');
});
