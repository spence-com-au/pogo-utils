/**
 * PGSharp's export turned into rows, off a phone, from a file the reader opened or from the copy kept. Apart from
 * `inventory-store.ts`, which the phone button loads on every page, so that the parser and the game-master fetch load
 * only once a read starts or a kept export is restored, which a visitor who has never read one does not pay for.
 */

import { Device } from './core/adb.mts';
import { gameData } from './core/browser/fetch.js';
import type { Phone } from './core/browser/webusb.js';
import { said } from './errors.js';
import { readExport, unreadExport } from './tools/inventory/pgstats.mts';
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

/** The export's `text` parsed to rows, a trainer and the day it was written, or why it could not be. */
export async function textRows(text: string): Promise<Result> {
  let corrupt = true;

  try {
    const snapshot = parseSnapshot(text);
    corrupt = false;

    return {
      rows: rowsOf(snapshot, await gameData()),
      trainer: trainerOf(snapshot),
      exportedOn: exportedOn(snapshot),
      text,
    };
  } catch (error) {
    return { reason: `could not read the inventory: ${said(error)}`, corrupt };
  }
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
