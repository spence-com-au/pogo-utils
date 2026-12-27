/**
 * The tables `build:sprites` writes for the pages to fetch: which icon a species is drawn with, and the types it has.
 */

import { useEffect, useState } from 'preact/hooks';

import { fetchOrCached } from '../core/fetch-ok.mts';
import { said } from '../errors.js';

/** The table at `path`, with the path named where it cannot be had. `patience` is as for `fetchOrCached`. */
export async function loadTable<T extends object>(path: string, patience?: number): Promise<T> {
  try {
    return await (await fetchOrCached(path, patience)).json();
  } catch (e) {
    throw new Error(`${path}: ${said(e)}`, { cause: e });
  }
}

/**
 * The table at `path`, empty until it arrives.
 *
 * The icons are most of a page visit's wait on anything. A fetch that fails leaves the derived name on every tile —
 * right for most of the dex, and the rest keep their number — and an entry without its types loses its colour and
 * badges and is not found by them, so neither missing table is worth withholding the grid over. `without` is what is
 * lost, for the console.
 */
export function useTable<T extends object>(path: string, without: string): T | Record<string, never> {
  const [table, setTable] = useState<T | Record<string, never>>({});

  useEffect(() => {
    void (async () => {
      try {
        setTable(await loadTable<T>(path));
      } catch (e) {
        console.error(`${said(e)} — ${without}`);
      }
    })();
  }, [path, without]);

  return table;
}
