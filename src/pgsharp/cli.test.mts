/**
 * `scripts/pgsdata.mts` driven as a subprocess, reading a file one way and standard input the other.
 */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, onTestFinished, test } from 'vitest';

import { JavaSer, type JavaValue } from '../java-serialization.ts';

const SCRIPT = fileURLToPath(new URL('../../scripts/pgsdata.mts', import.meta.url));

/** The script's exit code and output, the output as bytes since a backup is not text. */
const pgsdata = (args: string[], input?: Uint8Array) => spawnSync('node', [SCRIPT, ...args], { input });

test('a backup of every kind of value comes back byte for byte', () => {
  const { box, dumps } = JavaSer;
  const bytes = dumps(
    new Map<JavaValue, JavaValue>([
      ['null', null],
      ['string', '🇧🇷 São Paulo\u0000'],
      ['float', box('F', 0.1)],
      ['int', box('I', -5)],
      ['long', box('J', 2n ** 53n + 1n)],
      ['bool', box('Z', false)],
      ['map', new Map([['nested', box('F', 785.09375)]])],
    ]),
  );

  const dir = mkdtempSync(join(tmpdir(), 'pgsdata-'));
  onTestFinished(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'PGSData.dat');
  writeFileSync(file, bytes);

  const json = pgsdata(['to-json', file]);
  expect(json.stderr.toString()).toBe('');
  expect(json.status).toBe(0);

  const dat = pgsdata(['to-dat', '-'], json.stdout);
  expect(dat.stderr.toString()).toBe('');
  expect(dat.status).toBe(0);
  expect(new Uint8Array(dat.stdout)).toEqual(bytes);
});

test('what is not a backup fails with the reason alone', () => {
  const { status, stdout, stderr } = pgsdata(['to-json', '-'], new TextEncoder().encode('{"a": 1}'));

  expect(status).toBe(1);
  expect(stdout.toString()).toBe('');
  expect(stderr.toString()).toBe('not a Java serialization stream (bad magic/version)\n');
});

test.each([[['to-json']], [['to-xml', 'file']], [['to-dat', 'file', 'extra']]])('refuses %j with the usage', (args) => {
  const { status, stderr } = pgsdata(args);

  expect(status).toBe(1);
  expect(stderr.toString()).toContain('pnpm pgsdata to-json FILE');
});
