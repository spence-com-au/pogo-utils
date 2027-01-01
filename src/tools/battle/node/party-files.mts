/** The parties `pnpm battle` remembers, a JSON file each. */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Shelf } from '../party-memory.mts';

/** A shelf of files under `dir`, made by the first party kept. */
export function partyFiles(dir: string): Shelf {
  const path = (key: string) => join(dir, `${encodeURIComponent(key)}.json`);

  return {
    get: async (key) => JSON.parse(await readFile(path(key), 'utf8')) as unknown,
    put: async (key, party) => {
      await mkdir(dir, { recursive: true });
      await writeFile(path(key), JSON.stringify(party));
    },
  };
}
