/**
 * PGSharp's inventory export, as the web pages read it off the phone. A module of its own so the phone button can name
 * the file without loading the parser in `snapshot.mts` on every page.
 */

import type { Device } from '../../core/adb.mts';
import { said } from '../../errors.ts';

/** What PGSharp names the export, in whichever folder of shared storage its settings point it at. */
export const PGSTATS = 'PGSStats.json';

/** Where in shared storage PGSharp writes it unless the reader picked another folder. */
export const EXPORT_FOLDER = 'Download/PGSharp';

/**
 * The export off the phone as text, found wherever PGSharp was told to write it: `EXPORT_FOLDER` unless the user picked
 * another folder, which PGSharp keeps in its own storage where `adb` cannot read it, so the file is looked for by name
 * instead. Throws where there is none, or it cannot be read.
 */
export async function readExport(device: Pick<Device, 'locate' | 'read'>): Promise<string> {
  const path = await device.locate(PGSTATS);

  if (path === null) {
    throw new Error(`found no ${PGSTATS} on the phone`);
  }

  return new TextDecoder().decode(await device.read(path));
}

/**
 * Why `readExport` failed, the reason leading and the export hint only offered: no export is the likely cause, but a
 * slow link timing out or an export too big for the read fail the same way, so the hint is not asserted.
 */
export const unreadExport = (error: unknown) =>
  `could not read the export off the phone: ${said(error)} — switch PGSharp's inventory export on if it is off`;
