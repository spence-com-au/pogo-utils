import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';
import { together } from './downloads.mts';

const FILES = ['a.png', 'b.png', 'c.png'];

/**
 * What `together` writes while the three files are read one after another, `respond` answering for the network and
 * `kept` the days old each file on disk is. What `cachedAs` says of a file on its own fails the test.
 */
async function told({
  isTTY = false,
  kept = {},
  respond = async () => new Response('new'),
}: {
  isTTY?: boolean;
  kept?: Record<string, number>;
  respond?: () => Promise<Response>;
}) {
  const dir = mkdtempSync(join(tmpdir(), 'pogo-together-'));
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const written: string[] = [];

  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  onTestFinished(() => void vi.unstubAllGlobals());
  onTestFinished(() => error.mockRestore());
  vi.stubGlobal('fetch', vi.fn(respond));

  for (const [file, days] of Object.entries(kept)) {
    const when = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    writeFileSync(join(dir, file), 'old');
    utimesSync(join(dir, file), when, when);
  }

  const out = { isTTY, write: (text: string | Uint8Array) => written.push(String(text)) > 0 };

  const read = await together({ dir, what: 'icons', total: FILES.length, out }, async (download) => {
    const texts: string[] = [];

    for (const file of FILES) {
      texts.push(await download(file, `https://example.com/${file}`, (bytes) => new TextDecoder().decode(bytes)));
    }

    return texts;
  });

  expect(error).not.toHaveBeenCalled();

  return { read, written: written.join('') };
}

test('says once that it is downloading, where there is no terminal to count on', async () => {
  expect(await told({})).toEqual({ read: ['new', 'new', 'new'], written: 'Downloading up to 3 icons\n' });
});

test('counts in place on a terminal, and leaves the count behind', async () => {
  const { written } = await told({ isTTY: true });

  expect(written).toBe(
    ['1 of 3\r', '2 of 3\r', '3 of 3\r', '3 of 3\n'].map((count) => `\x1b[KDownloading icons: ${count}`).join(''),
  );
});

test.each([false, true])('says nothing where every file is to hand, on a terminal %j', async (isTTY) => {
  const kept = { 'a.png': 1, 'b.png': 1, 'c.png': 1 };

  expect(await told({ isTTY, kept })).toEqual({ read: ['old', 'old', 'old'], written: '' });
});

test('says once how many were read from the copies from before, and why', async () => {
  const kept = { 'a.png': 8, 'b.png': 1, 'c.png': 8 };

  const respond = async () => {
    throw new TypeError('fetch failed');
  };

  expect(await told({ kept, respond })).toEqual({
    read: ['old', 'old', 'old'],
    written: 'Downloading up to 3 icons\n  2 of them: fetch failed; using the copies from before\n',
  });
});
