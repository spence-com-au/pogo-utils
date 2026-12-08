/**
 * Tesseract's answer to each read a test run makes, kept for the rest of the run. The tests read the same images over
 * and over — each `phone-dex-*.test.mts` walk reads every tab's list the walk before it read, `areas.test.mts` reads a
 * screen whole in one test and again in the next — and Tesseract answers an image the same way every time, so asking
 * it again spends the run's time on an answer already had. Over the five `phone-dex-*.test.mts`, 226 reads were of 86
 * images.
 *
 * `vitest.config.mjs` runs this as a global setup, which makes the run a directory for the answers and names it in
 * `TESSERACT_READS` to every test file and to every process a test starts, so that a file is answered what another
 * file, or a `pnpm inventory` a test ran, has read already. A test reading through Tesseract to see what Tesseract
 * does, as `ocr.test.mts` and `ocr-wasm.test.mts` do, reads through an engine `remembered` has not wrapped.
 */

import { type Engine } from '../ocr.mts';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';

/** The environment variable naming the run's directory of answers. */
const READS = 'TESSERACT_READS';

/**
 * Makes the run's directory, and clears it as a watched run reruns, since what changed may be how an engine reads: an
 * answer is only kept for as long as nothing has changed that could change it.
 */
export default function setup(project: TestProject): () => void {
  const dir = mkdtempSync(join(tmpdir(), 'tesseract-reads-'));

  process.env[READS] = dir;
  project.onTestsRerun(() => {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir);
  });

  return () => rmSync(dir, { recursive: true, force: true });
}

/**
 * `engine` answering a read it has answered before, in this process or in any other of the run, from what it answered
 * then. `name` keeps one engine's answers from another's, the CLI and the WebAssembly build reading differently.
 *
 * A read is told by its pixels and how it was asked, so a crop of one screen is answered what the same crop of another
 * was where the two are the same. One that fails is not kept, and is asked again.
 */
export function remembered<T extends Engine>(engine: T, name: string): T {
  const read = engine.tsv.bind(engine);
  const held = new Map<string, Promise<string>>();

  const tsv: Engine['tsv'] = (image, psm, whitelist) => {
    const key = createHash('sha1')
      .update(JSON.stringify([name, image.width, image.height, psm, whitelist ?? null]))
      .update(image.data)
      .digest('hex');
    let answer = held.get(key);

    if (!answer) {
      const kept = recall(key);

      answer = kept === undefined ? read(image, psm, whitelist).then((said) => keep(key, said)) : Promise.resolve(kept);
      answer.catch(() => held.delete(key));
      held.set(key, answer);
    }

    return answer;
  };

  return { ...engine, tsv };
}

/** The answer the run has kept under `key`, if any. */
function recall(key: string): string | undefined {
  const dir = process.env[READS];

  try {
    return dir === undefined ? undefined : readFileSync(join(dir, key), 'utf8');
  } catch {
    return undefined;
  }
}

/**
 * `tsv`, kept under `key` for the rest of the run. Written beside its name and renamed into place, so that a process
 * looking for it as it is written finds all of it or none, and two processes reading the same image at once each write
 * the whole of the same answer.
 */
function keep(key: string, tsv: string): string {
  const dir = process.env[READS];

  if (dir !== undefined) {
    const file = join(dir, key);

    try {
      writeFileSync(`${file}.${process.pid}`, tsv);
      renameSync(`${file}.${process.pid}`, file);
    } catch {
      // The run's directory gone, as it is once the run is over: the answer is still this process's to keep.
    }
  }

  return tsv;
}
