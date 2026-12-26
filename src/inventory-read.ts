/**
 * PGSharp's export turned into rows, off a phone, from a file the reader opened or from the copy kept. Apart from
 * `inventory-store.ts`, which the phone button loads on every page, so that the parser and the game-master fetch load
 * only once a read starts or a kept export is restored, which a visitor who has never read one does not pay for.
 */

import { Device } from './core/adb.mts';
import { gameData } from './core/browser/fetch.js';
import type { Phone } from './core/browser/webusb.js';
import { type GameData } from './core/game-master.mts';
import { said } from './errors.js';
import { otherFile } from './site-files.js';
import { PGSTATS, readExport, unreadExport } from './tools/inventory/pgstats.mts';
import { SchemaError } from './tools/inventory/schema.mts';
import { exportedOn, parseSnapshot, rowsOf, trainerOf, type Row, type Trainer } from './tools/inventory/snapshot.mts';

/**
 * The rows an export holds, the trainer it belongs to, the day PGSharp wrote it and the export itself kept to parse
 * again on the next visit; or why there are none, `corrupt` where the export does not parse, which reading it again
 * would not change. The trainer is null for an export older than the `account` block or one whose block names no
 * trainer, and the day for one whose `time` is missing or not a date.
 */
export type Result =
  | { rows: readonly Row[]; trainer: Trainer | null; exportedOn: Date | null; text: string }
  | { reason: string; corrupt?: boolean };

/** The rows, the trainer and the day the export's `text` holds, read against the game master `data`. */
function parse(text: string, data: GameData) {
  const snapshot = parseSnapshot(text);

  return { rows: rowsOf(snapshot, data), trainer: trainerOf(snapshot), exportedOn: exportedOn(snapshot) };
}

type Asked = Parameters<typeof parse>;
type Parsed = ReturnType<typeof parse>;

// `parseInWorker` runs this module as a Worker too, which has no document. The page hears a throw here as an `error`.
if (!('document' in globalThis)) {
  globalThis.onmessage = ({ data }: MessageEvent<Asked>) => globalThis.postMessage(parse(...data));
}

/**
 * `parse` in a Worker, since 10,000 Pokémon take it a third of a second, in which the page would answer nothing. The
 * Worker runs this module from the chunk the page loaded it from, so the two are always of the same build.
 */
async function parseInWorker(...asked: Asked): Promise<Parsed> {
  const worker = new Worker(import.meta.url, { type: 'module' });

  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<Parsed>) => resolve(data);
      worker.onerror = reject;
      worker.postMessage(asked);

      // The Worker's file is fetched again once the browser's copy is stale, and a stalled connection never says so.
      setTimeout(reject, 30_000);
    });
  } finally {
    worker.terminate();
  }
}

/** The export's `text` parsed to rows, a trainer and the day it was written, or why it could not be. */
export async function textRows(text: string): Promise<Result> {
  let corrupt = false;

  try {
    const data = await gameData();
    corrupt = true;

    // Where the Worker fails, the page parses the export itself, so it still lands where no Worker could start, and one
    // that does not parse throws here, to say why.
    const parsed = await parseInWorker(text, data).catch(() => parse(text, data));

    return { ...parsed, text };
  } catch (error) {
    // Only of the export: a game master cut short is no fault of it.
    const wrong = corrupt ? wrongWith(error, text) : null;

    if (wrong !== null) {
      console.error(`could not read the inventory: ${said(error)}`);
    }

    return { reason: `could not read the ${wrong ?? `inventory: ${said(error)}`}`, corrupt };
  }
}

/**
 * What the reader can make of an export's `text` that does not parse, or null where `error` is neither of the two ways
 * one is known not to. Which character or field it broke on goes to the console, for whoever keeps the site.
 */
function wrongWith(error: unknown, text: string): string | null {
  const broke =
    error instanceof SyntaxError
      ? 'it is damaged or cut short.'
      : error instanceof SchemaError
        ? `it is not a ${PGSTATS} this site knows.`
        : null;

  return broke && `export: ${otherFile(text, 'export') ?? broke}`;
}

/**
 * The export off `phone` parsed to rows, or why it could not be. Only the read itself carries the export hint: a
 * corrupt export or a failed game-master fetch reads fine and fails after, a different cause than there being nothing
 * to read.
 */
export async function phoneRows(phone: Phone): Promise<Result> {
  let text: string;

  try {
    text = await readExport(new Device(phone.transport));
  } catch (error) {
    return { reason: unreadExport(error) };
  }

  return textRows(text);
}

/** A copy of the export the reader opened, parsed to rows, or why it could not be. */
export async function fileRows(file: Blob): Promise<Result> {
  let text: string;

  try {
    text = await file.text();
  } catch (error) {
    return { reason: `could not open that file: ${said(error)}` };
  }

  return textRows(text);
}
