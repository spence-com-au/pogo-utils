/**
 * The helpers callers find text with and how a TSV becomes lines, pinned with a synthetic TSV rather than a Tesseract.
 * Reading real captures is left to the readers that have them.
 */

import { centre, findLine, fold, ocr, ocrLine, useEngine, type Line } from './ocr.mts';
import { expect, test, vi } from 'vitest';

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

test('an empty image holds no text, rather than being a PNG Tesseract refuses', async () => {
  useEngine({ tsv: () => Promise.reject(new Error('Tesseract was handed an empty image')) });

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

/** What `ocr` makes of `rows`, with an engine that answers every read with them. */
function read(...rows: string[]): Promise<Line[]> {
  useEngine({ tsv: () => Promise.resolve(rows.join('\n')) });

  return ocr({ width: 1, height: 1, data: new Uint8Array(4) });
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

  expect(await ocrLine({ width: 1, height: 1, data: new Uint8Array(4) })).toBe('high');
});

test('nothing is read before an engine is installed', async () => {
  vi.resetModules();
  const fresh = await import('./ocr.mts');

  await expect(fresh.ocr({ width: 1, height: 1, data: new Uint8Array(4) })).rejects.toThrow(/no OCR engine/);
});
