/**
 * `scripts/pgsdata.mts` driven as a subprocess, reading a file one way and standard input the other.
 */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, onTestFinished, test } from 'vitest';

import { encrypt, plain, sectionHash } from '../core/hlxbkup.mts';
import { DEFAULT_BACKUP_PASSWORD } from './password.js';

const SCRIPT = fileURLToPath(new URL('../../scripts/pgsdata.mts', import.meta.url));

/** The script's exit code and output; output as bytes since a backup is not text. */
const pgsdata = (args: string[], input?: Uint8Array) => spawnSync('node', [SCRIPT, ...args], { input });

/** A payload like the one the site writes, small enough to pin as text. */
const PAYLOAD = JSON.stringify({ scope: 'gameplay_and_app', personal: { version: 1, sections: {} } });

/** The same as `to-json` writes it. */
const INDENTED = `{
  "scope": "gameplay_and_app",
  "personal": {
    "version": 1,
    "sections": {}
  }
}
`;

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'pgsdata-'));
  onTestFinished(() => rmSync(dir, { recursive: true }));

  return dir;
}

test('to-json reads a plain backup and writes its JSON', async () => {
  const dir = fixture();
  const file = join(dir, 'PGSBackup.dat');
  writeFileSync(file, plain(new TextEncoder().encode(PAYLOAD)));

  const { status, stdout, stderr } = pgsdata(['to-json', file]);

  expect(stderr.toString()).toBe('');
  expect(status).toBe(0);
  expect(stdout.toString()).toBe(INDENTED);
});

test("to-json reads a backup sealed with the site's default password and no --password", async () => {
  // The page seals with DEFAULT_BACKUP_PASSWORD, so the common case — a backup the reader built with the page — has
  // to open with no --password.
  const dir = fixture();
  const file = join(dir, 'PGSBackup.dat');
  writeFileSync(file, await encrypt(new TextEncoder().encode(PAYLOAD), DEFAULT_BACKUP_PASSWORD));

  const { status, stdout, stderr } = pgsdata(['to-json', file]);

  expect(stderr.toString()).toBe('');
  expect(status).toBe(0);
  expect(stdout.toString()).toBe(INDENTED);
});

test('to-json reads a password backup given its password, and rejects the wrong one', async () => {
  const dir = fixture();
  const file = join(dir, 'PGSBackup.dat');
  writeFileSync(file, await encrypt(new TextEncoder().encode(PAYLOAD), 'horse'));

  const good = pgsdata(['to-json', file, '--password', 'horse']);
  expect(good.stderr.toString()).toBe('');
  expect(good.status).toBe(0);
  expect(good.stdout.toString()).toBe(INDENTED);

  const wrong = pgsdata(['to-json', file, '--password', 'donkey']);
  expect(wrong.status).toBe(1);
  expect(wrong.stderr.toString()).toMatch(/password is wrong/);
});

test('to-json points the reader at --password when a backup needs one they did not give', async () => {
  // A backup sealed under some password other than the default, which the default read cannot open. The reader is
  // told the backup is password-protected rather than that the password is wrong — the password they did not give
  // cannot be.
  const dir = fixture();
  const file = join(dir, 'PGSBackup.dat');
  writeFileSync(file, await encrypt(new TextEncoder().encode(PAYLOAD), 'horse'));

  const missing = pgsdata(['to-json', file]);

  expect(missing.status).toBe(1);
  expect(missing.stderr.toString()).toMatch(/password-protected.*--password/);
});

test('to-dat packs JSON back, round-tripping through to-json', async () => {
  const dir = fixture();
  const file = join(dir, 'PGSBackup.dat');
  writeFileSync(file, plain(new TextEncoder().encode(PAYLOAD)));
  const json = pgsdata(['to-json', file]).stdout;

  const dat = pgsdata(['to-dat', '-'], json);
  expect(dat.stderr.toString()).toBe('');
  expect(dat.status).toBe(0);

  const again = pgsdata(['to-json', '-'], new Uint8Array(dat.stdout));
  expect(again.stdout.toString()).toBe(INDENTED);
});

test('to-dat with --password seals a backup only that password reads back', async () => {
  const dir = fixture();
  const file = join(dir, 'payload.json');
  writeFileSync(file, PAYLOAD);
  const dat = pgsdata(['to-dat', file, '--password', 'horse']);

  expect(dat.status).toBe(0);
  const bytes = new Uint8Array(dat.stdout);
  expect([...bytes.subarray(8, 10)]).toEqual([2, 1]); // version 2, password flag 1

  const back = pgsdata(['to-json', '-', '--password', 'horse'], bytes);
  expect(back.status).toBe(0);
  expect(back.stdout.toString()).toBe(INDENTED);
});

test('to-dat refuses an empty --password, which to-json still reads a backup with', async () => {
  const dir = fixture();
  const file = join(dir, 'payload.json');
  writeFileSync(file, PAYLOAD);
  const refused = pgsdata(['to-dat', file, '--password=']);

  expect(refused.status).toBe(1);
  expect(refused.stdout.toString()).toBe('');
  expect(refused.stderr.toString()).toMatch(/\n--password is empty/);

  const sealed = await encrypt(new TextEncoder().encode(PAYLOAD), '');
  expect(pgsdata(['to-json', '-', '--password='], sealed).stdout.toString()).toBe(INDENTED);
});

test('to-dat recomputes each section count and sha256, so a hand-edited backup is one the app will import', async () => {
  // Pack a payload with a `points` section whose stored count and hash are plain wrong: the only way to tell `to-dat`
  // is fixing them is if what comes back out agrees with the items that were actually written.
  const edited = {
    scope: 'gameplay_and_app',
    personal: {
      version: 1,
      sections: {
        points: { version: 1, count: 99, items: [{ name: 'Zoo', lat: 1, lng: 2 }], sha256: 'deadbeef' },
      },
    },
  };
  const dat = pgsdata(['to-dat', '-'], new TextEncoder().encode(JSON.stringify(edited)));
  expect(dat.status).toBe(0);

  const back = JSON.parse(pgsdata(['to-json', '-'], new Uint8Array(dat.stdout)).stdout.toString()) as {
    personal: { sections: { points: { version: number; count: number; items: unknown[]; sha256: string } } };
  };
  const section = back.personal.sections.points;

  expect(section.count).toBe(1);
  expect(section.sha256).toBe(
    await sectionHash({ version: section.version, count: section.count, items: section.items }),
  );
});

test('a whole number too large for JavaScript keeps its digits both ways, and in the hash', async () => {
  const items = '[{"id":1234567890123456789,"lat":1.5}]';
  const json = `{"personal":{"sections":{"points":{"version":1,"items":${items}}}}}`;
  const back = pgsdata(
    ['to-json', '-'],
    new Uint8Array(pgsdata(['to-dat', '-'], new TextEncoder().encode(json)).stdout),
  );

  expect(back.stderr.toString()).toBe('');
  expect(back.stdout.toString()).toContain('"id": 1234567890123456789,');
  expect(back.stdout.toString()).toContain(
    await sectionHash({ version: 1, count: 1, items: [{ id: 1234567890123456789n, lat: 1.5 }] }),
  );
});

test('to-dat passes through a section shape it does not recognise', async () => {
  // An empty sections map, and one whose section is a bare array rather than a {version, count, items, sha256} object,
  // both have to survive untouched: the rehash walks what it knows and hands the rest through.
  for (const payload of [
    { scope: 'gameplay_and_app', personal: { version: 1, sections: {} } },
    { scope: 'gameplay_and_app', personal: { version: 1, sections: { points: [] } } },
  ]) {
    const dat = pgsdata(['to-dat', '-'], new TextEncoder().encode(JSON.stringify(payload)));
    expect(dat.status, JSON.stringify(payload)).toBe(0);

    const back = JSON.parse(pgsdata(['to-json', '-'], new Uint8Array(dat.stdout)).stdout.toString());
    expect(back).toEqual(payload);
  }
});

test('what is not a backup fails with the reason alone', () => {
  const { status, stdout, stderr } = pgsdata(['to-json', '-'], new TextEncoder().encode('{"a": 1}'));

  expect(status).toBe(1);
  expect(stdout.toString()).toBe('');
  expect(stderr.toString().trimEnd()).toBe('standard input: not a PGSharp HLXBKUP backup');
});

test.each(['null', '42', '"str"', '[1,2]', '{}', '{"personal": null}', '{"personal": []}'])(
  'to-dat refuses %s, which is JSON but no backup’s',
  (json) => {
    const { status, stdout, stderr } = pgsdata(['to-dat', '-'], new TextEncoder().encode(json));

    expect(status).toBe(1);
    expect(stdout.length).toBe(0);
    expect(stderr.toString()).toMatch(/^standard input: not the JSON of a PGSharp backup/);
  },
);

test('to-json names a directory given for a file', () => {
  const dir = fixture();
  const { status, stderr } = pgsdata(['to-json', dir]);

  expect(status).toBe(1);
  expect(stderr.toString()).toBe(`${dir} is a directory, not a file\n`);
});

test('to-dat names the file whose JSON is broken', () => {
  const file = join(fixture(), 'payload.json');
  writeFileSync(file, '{"personal": ');

  const { status, stdout, stderr } = pgsdata(['to-dat', file]);

  expect(status).toBe(1);
  expect(stdout.length).toBe(0);
  expect(stderr.toString()).toContain(`${file}: Unexpected end of JSON input`);
});

test.each([
  [['to-json'], 'to-json takes one FILE'],
  [['to-xml', 'file'], 'no command is called "to-xml"'],
  [['to-dat', 'file', 'extra'], 'to-dat takes one FILE'],
])('refuses %j with the usage, and why under it', (args, reason) => {
  const { status, stderr } = pgsdata(args);

  expect(status).toBe(1);
  expect(stderr.toString()).toContain('pnpm pgsdata to-json FILE');
  expect(stderr.toString().endsWith(`\n\n${reason}\n`), stderr.toString()).toBe(true);
});

test.each([[['help']], [['--help']], [['to-json', '--help']], [['to-dat', 'file', '--help']]])(
  'prints the usage to standard output and succeeds for %j',
  (args) => {
    const { status, stdout, stderr } = pgsdata(args);

    expect(status).toBe(0);
    expect(stderr.toString()).toBe('');
    expect(stdout.toString()).toContain('pnpm pgsdata to-json FILE');
  },
);

test('to-dat refuses a terminal for standard output, since a backup is binary', () => {
  const dir = fixture();
  const file = join(dir, 'payload.json');
  writeFileSync(file, PAYLOAD);

  // The script asks only `isTTY`, so a preload that sets it stands in for a terminal, which a pipe from `spawnSync`
  // never is.
  const tty = `data:text/javascript,${encodeURIComponent('process.stdout.isTTY = true')}`;
  const { status, stdout, stderr } = spawnSync('node', ['--import', tty, SCRIPT, 'to-dat', file]);

  expect(status).toBe(1);
  expect(stdout.toString()).toBe('');
  expect(stderr.toString()).toContain('a backup is binary, so send it to a file');
});
