/**
 * The helpers callers find text with, how a TSV becomes lines, and how `ocr` runs the Tesseract CLI and what it does
 * when the CLI cannot start. Reading real captures is left to the readers that have them; `findLine` and `centre` have
 * no reader below the CLI, and grouping is pinned with a synthetic TSV, so they are pinned here.
 */

import { tesseractCli } from './node/ocr-cli.mts';
import { centre, findLine, fold, ocr, ocrLine, useEngine, type Line } from './ocr.mts';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { expect, test, vi } from 'vitest';

// The CLI's own failure modes are what most of this file pins, so it is the engine here whatever `INVENTORY_OCR` says.
useEngine(tesseractCli);

const line = (text: string, left = 0, top = 0): Line => ({ text, left, top, width: 100, height: 20 });

test('a pattern is matched against folded text, so it is written in lowercase and without punctuation', () => {
  const lines = [line('Pokémon'), line('CP 1,234'), line('Search')];

  expect(findLine(lines, /^search\b/)?.text).toBe('Search');
  expect(findLine(lines, /\bcp \d/)?.text).toBe('CP 1,234');
  expect(findLine(lines, /pokemon/)?.text).toBe('Pokémon');
  expect(findLine(lines, /Search/), 'a pattern with capitals can never match').toBeUndefined();
});

test('the first match is the one returned', () => {
  expect(findLine([line('eggs', 0, 10), line('eggs', 0, 20)], /eggs/)?.top).toBe(10);
});

test('a centre is the middle of the box', () => {
  expect(centre({ text: '', left: 10, top: 20, width: 30, height: 40 })).toStrictEqual([25, 40]);
});

test('a move keeps its pluses through a fold', () => {
  expect(fold('Aeroblast++')).toBe('aeroblast++');
  expect(fold('Aeroblast')).not.toBe(fold('Aeroblast+'));
});

/**
 * A Tesseract that cannot load its model exits before it reads its input, and an image bigger than a pipe holds then
 * fails to write. Without a guard on stdin that EPIPE is an unhandled error that kills the whole process rather than a
 * rejection the caller can catch, so the image here is 640 kB of raw pixels, far more than the 64 KiB a pipe holds.
 */
test('a Tesseract that fails to start is a rejection naming why, however large the image', async () => {
  const data = new Uint8Array(400 * 400 * 4);
  const previous = process.env['TESSDATA_PREFIX'];

  // A folder that exists but is empty: Tesseract 5.5 ignores one that does not exist and falls back to its own.
  const empty = mkdtempSync(join(tmpdir(), 'tessdata-'));
  process.env['TESSDATA_PREFIX'] = empty;

  try {
    await expect(ocr({ width: 400, height: 400, data })).rejects.toThrow(/tesseract exited 1: .*eng/s);
  } finally {
    if (previous === undefined) {
      delete process.env['TESSDATA_PREFIX'];
    } else {
      process.env['TESSDATA_PREFIX'] = previous;
    }

    rmSync(empty, { recursive: true });
  }
});

/** A stand-in `tesseract` that fails with the limit it was given, which is the one thing a real one would not say. */
test('Tesseract is held to one thread, whatever limit the shell exports', async () => {
  const bin = mkdtempSync(join(tmpdir(), 'tesseract-'));
  writeFileSync(join(bin, 'tesseract'), '#!/bin/sh\necho "OMP_THREAD_LIMIT=$OMP_THREAD_LIMIT" >&2\nexit 1\n', {
    mode: 0o755,
  });
  vi.stubEnv('PATH', `${bin}${delimiter}${process.env['PATH']}`);
  vi.stubEnv('OMP_THREAD_LIMIT', '8');

  try {
    await expect(ocr({ width: 1, height: 1, data: new Uint8Array(4) })).rejects.toThrow(
      /^tesseract exited 1: OMP_THREAD_LIMIT=1$/,
    );
  } finally {
    vi.unstubAllEnvs();
    rmSync(bin, { recursive: true });
  }
});

/** What `ocr` makes of a 1×1 image with `PATH` holding only a `tesseract` that runs `script`, or nothing at all. */
async function readWithStub(script?: string): Promise<Line[]> {
  const bin = mkdtempSync(join(tmpdir(), 'tesseract-'));

  if (script !== undefined) {
    writeFileSync(join(bin, 'tesseract'), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  }

  // Only the stub, so a missing one is a `PATH` with nothing to find; its shebang names `/bin/sh` by path.
  vi.stubEnv('PATH', bin);

  try {
    return await ocr({ width: 1, height: 1, data: new Uint8Array(4) });
  } finally {
    vi.unstubAllEnvs();
    rmSync(bin, { recursive: true });
  }
}

test('a Tesseract that dies of a floating-point exception reads nothing, rather than failing the scan', async () => {
  expect(await readWithStub('kill -s FPE $$')).toStrictEqual([]);
});

test('a Tesseract killed by any other signal is a rejection naming it', async () => {
  await expect(readWithStub('kill -s SEGV $$')).rejects.toThrow(/^tesseract killed by SIGSEGV: $/);
});

test('a missing Tesseract is a rejection that says to install it', async () => {
  await expect(readWithStub()).rejects.toThrow(
    /^could not run tesseract \(.*ENOENT.*\); install Tesseract and put it on PATH$/,
  );
});

test('an empty image holds no text, rather than being a PNG Tesseract refuses', async () => {
  for (const [width, height] of [
    [0, 0],
    [0, 5],
    [5, 0],
  ] as [number, number][]) {
    const empty = { width, height, data: new Uint8Array(0) };

    expect(await ocr(empty), `${width}×${height}`).toStrictEqual([]);
    expect(await ocrLine(empty), `${width}×${height}`).toBeNull();
  }
});

/** A TSV row as Tesseract writes it: level, page, block, paragraph, line, word, box, confidence and text. */
const word = (text: string, left: number, top: number, width = 10, height = 10, key = '1\t1\t1\t1'): string =>
  `5\t${key}\t1\t${left}\t${top}\t${width}\t${height}\t90\t${text}`;

/** What `ocr` makes of `rows`, with an engine that answers every read with them and then puts the CLI back. */
async function read(...rows: string[]): Promise<Line[]> {
  useEngine({ tsv: () => Promise.resolve(rows.join('\n')) });

  try {
    return await ocr({ width: 1, height: 1, data: new Uint8Array(4) });
  } finally {
    useEngine(tesseractCli);
  }
}

test('words are joined left to right into a line holding all their boxes', async () => {
  const lines = await read(word('b', 40, 12, 20, 8), word('a', 10, 10, 20, 10));

  expect(lines).toStrictEqual([{ text: 'a b', left: 10, top: 10, width: 50, height: 10 }]);
});

test('rows that are not words, or hold no text, are passed over', async () => {
  const lines = await read(
    'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',
    '4\t1\t1\t1\t1\t0\t0\t0\t50\t10\t-1\t',
    word('  ', 0, 0),
    word(' kept ', 5, 5),
  );

  expect(lines.map((l) => l.text)).toStrictEqual(['kept']);
});

test('a word repeated mostly over itself is read once, and one beside itself or differing is kept', async () => {
  const [over] = await read(word('Energy', 0, 0, 40), word('Ball', 50, 0, 30), word('Ball', 54, 0, 30));
  const [beside] = await read(word('Ball', 0, 0, 30), word('Ball', 40, 0, 30));
  const [differs] = await read(word('Ball', 0, 0, 30), word('Bell', 4, 0, 30));

  expect(over?.text).toBe('Energy Ball');
  expect(over?.width, 'the dropped word adds nothing to the box').toBe(80);
  expect(beside?.text).toBe('Ball Ball');
  expect(differs?.text).toBe('Ball Bell');
});

test('a word overlapping its twin by no more than half is a new word, not a repeat', async () => {
  const [twins] = await read(word('Ball', 0, 0, 20), word('Ball', 10, 0, 20));

  expect(twins?.text).toBe('Ball Ball');
});

test('lines are keyed by page, block, paragraph and line, and sorted top to bottom then left to right', async () => {
  const lines = await read(
    word('low', 0, 50, 10, 10, '1\t1\t1\t2'),
    word('right', 90, 10, 10, 10, '1\t2\t1\t1'),
    word('left', 0, 10, 10, 10, '1\t1\t1\t1'),
    word('also', 20, 10, 10, 10, '1\t1\t1\t1'),
  );

  expect(lines.map((l) => l.text)).toStrictEqual(['left also', 'right', 'low']);
});

test('`ocrLine` is the first line of a read', async () => {
  useEngine({ tsv: () => Promise.resolve([word('low', 0, 50, 10, 10, '1\t1\t1\t2'), word('high', 0, 0)].join('\n')) });

  try {
    expect(await ocrLine({ width: 1, height: 1, data: new Uint8Array(4) })).toBe('high');
  } finally {
    useEngine(tesseractCli);
  }
});

test('nothing is read before an engine is installed', async () => {
  vi.resetModules();
  const fresh = await import('./ocr.mts');

  await expect(fresh.ocr({ width: 1, height: 1, data: new Uint8Array(4) })).rejects.toThrow(/no OCR engine/);
});
