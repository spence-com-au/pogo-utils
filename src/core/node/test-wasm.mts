/**
 * The WebAssembly build of Tesseract as a test runs it, handed the model an installed Tesseract keeps rather than a
 * download, so a test reaches no network. `tesseractWasm` refuses any model but the one the page fetches, so a
 * Tesseract installed with another fails here rather than reading differently from the page.
 *
 * Its reads are `remembered` for the run, since the readers' tests read the same screens and bands again and again.
 */

import { useEngine } from '../ocr.mts';
import { tesseractWasm } from '../ocr-wasm.mts';
import { remembered } from './test-reads.mts';
import { execFileSync } from 'node:child_process';
import { availableParallelism } from 'node:os';

/** Where the installed Tesseract keeps its models, as it says itself, following `TESSDATA_PREFIX`. */
export function tessdata(): string {
  const listing = execFileSync('tesseract', ['--list-langs'], { encoding: 'utf8' });
  const dir = /"([^"]+)"/.exec(listing)?.[1];

  if (dir === undefined) {
    throw new Error(`could not find the Tesseract models in: ${listing}`);
  }

  return dir;
}

export const wasmEngine = () =>
  remembered(tesseractWasm({ langPath: tessdata(), workers: availableParallelism(), cache: false }));

/** Installs `wasmEngine`, and answers what to call once the file's reads are done. */
export function useWasmEngine(): () => Promise<void> {
  const engine = wasmEngine();
  useEngine(engine);

  return () => engine.terminate();
}
