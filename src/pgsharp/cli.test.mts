/**
 * `scripts/pgsdata.mts` driven as a subprocess, reading a file one way and standard input the other.
 */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, onTestFinished, test } from 'vitest';

import { encrypt, plain } from '../core/hlxbkup.mts';

const SCRIPT = fileURLToPath(new URL('../../scripts/pgsdata.mts', import.meta.url));

/** The script's exit code and output; output as bytes since a backup is not text. */
const pgsdata = (args: string[], input?: Uint8Array) => spawnSync('node', [SCRIPT, ...args], { input });

/** A payload like the one the site writes, small enough to pin as text. */
const PAYLOAD = JSON.stringify({ scope: 'gameplay_and_app', personal: { version: 1, sections: {} } });

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'pgsdata-'));
  onTestFinished(() => rmSync(dir, { recursive: true }));

  return dir;
}

test('to-json reads a no-password backup and writes its JSON', async () => {
  const dir = fixture();
  const file = join(dir, 'PGSBackup.dat');
  writeFileSync(file, plain(new TextEncoder().encode(PAYLOAD)));

  const { status, stdout, stderr } = pgsdata(['to-json', file]);

  expect(stderr.toString()).toBe('');
  expect(status).toBe(0);
  expect(stdout.toString().trimEnd()).toBe(PAYLOAD);
});

test('to-json reads a password backup given its password, and refuses without one', async () => {
  const dir = fixture();
  const file = join(dir, 'PGSBackup.dat');
  writeFileSync(file, await encrypt(new TextEncoder().encode(PAYLOAD), 'horse'));

  const good = pgsdata(['to-json', file, '--password', 'horse']);
  expect(good.stderr.toString()).toBe('');
  expect(good.status).toBe(0);
  expect(good.stdout.toString().trimEnd()).toBe(PAYLOAD);

  const missing = pgsdata(['to-json', file]);
  expect(missing.status).toBe(1);
  expect(missing.stderr.toString()).toMatch(/password-protected/);

  const wrong = pgsdata(['to-json', file, '--password', 'donkey']);
  expect(wrong.status).toBe(1);
  expect(wrong.stderr.toString()).toMatch(/password is wrong/);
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
  expect(again.stdout.toString().trimEnd()).toBe(PAYLOAD);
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
  expect(back.stdout.toString().trimEnd()).toBe(PAYLOAD);
});

test('what is not a backup fails with the reason alone', () => {
  const { status, stdout, stderr } = pgsdata(['to-json', '-'], new TextEncoder().encode('{"a": 1}'));

  expect(status).toBe(1);
  expect(stdout.toString()).toBe('');
  expect(stderr.toString().trimEnd()).toBe('not a PGSharp HLXBKUP backup');
});

test.each([[['to-json']], [['to-xml', 'file']], [['to-dat', 'file', 'extra']]])('refuses %j with the usage', (args) => {
  const { status, stderr } = pgsdata(args);

  expect(status).toBe(1);
  expect(stderr.toString()).toContain('pnpm pgsdata to-json FILE');
});
