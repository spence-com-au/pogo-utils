import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';
import { barredLines, hashOf } from './barred-words.mts';

/** The lines barred for holding `Mallory9` in a git repository of `files`, all of them tracked but `new.txt`. */
function barredIn(files: Record<string, string | Uint8Array>) {
  const cwd = mkdtempSync(join(tmpdir(), 'pogo-words-'));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));

  for (const [path, contents] of Object.entries(files)) {
    writeFileSync(join(cwd, path), contents);
  }

  execFileSync('git', ['init', '--quiet'], { cwd });
  execFileSync('git', ['add', '--', '.', ':!new.txt'], { cwd });

  return barredLines(cwd, new Set([hashOf('Mallory9')]));
}

test('a barred word is found by line, however it is capitalised and whatever is around it', () => {
  const lines = [
    'Alice',
    "{ name: 'Mallory9' }",
    'Trade to mallory9,…',
    'to_MALLORY9_from',
    String.raw`'TRADE\nMallory9'`,
  ];

  expect(barredIn({ 'a.ts': lines.join('\n') })).toEqual(['a.ts:2', 'a.ts:3', 'a.ts:4', 'a.ts:5']);
});

test('a longer word that holds a barred one is not barred', () => {
  expect(barredIn({ 'a.ts': 'Mallory99 aMallory9 Mallory' })).toEqual([]);
});

test('a file not yet added is read, and an ignored or a binary one is not', () => {
  const files = {
    '.gitignore': 'ignored.txt',
    'binary.png': Buffer.from('\0Mallory9'),
    'ignored.txt': 'Mallory9',
    'new.txt': 'Mallory9',
  };

  expect(barredIn(files)).toEqual(['new.txt:1']);
});
