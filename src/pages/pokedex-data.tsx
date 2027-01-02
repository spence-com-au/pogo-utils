/** The game master as the Pokédex asks for it, and what the page says where it does not load. */

import { useEffect, useState } from 'preact/hooks';

import { gameData } from '../core/browser/fetch.js';
import type { GameData } from '../core/game-master.mts';
import { said } from '../errors.js';
import { greyed, keepFocus } from '../focus.js';
import { useInventory } from '../inventory-store.js';

/**
 * The game master, fetched once something on the page wants it: `by` is the tab or the entry that does, or null where
 * neither does. Where it did not load, the next `by` asks for it again, and so does an export read since, which cannot
 * be read without it.
 */
export function useGameData(by: string | null) {
  const [data, setData] = useState<GameData | null>(null);
  const [loading, setLoading] = useState(false);

  /** Whether a try has failed. */
  const [failed, setFailed] = useState(false);

  const { rows } = useInventory();

  async function load() {
    setLoading(true);

    try {
      const loaded = await gameData();

      // Try again goes now that it has worked.
      keepFocus('.dexbar .edit, .detail .close');
      setData(loaded);
    } catch (cause) {
      setFailed(true);
      console.error(
        `game data: ${said(cause)} — entries will show fewer pictures, genders and tiles, and some tabs no totals`,
      );
    }

    setLoading(false);
  }

  useEffect(() => {
    if (by !== null && data === null && !loading) {
      void load();
    }
  }, [by, rows]);

  return {
    data,

    /** How to try again, where what wants the game master is without it as it did not load. */
    unloaded: failed && by !== null && data === null ? { retrying: loading, retry: load } : null,
  };
}

export type Unloaded = ReturnType<typeof useGameData>['unloaded'];

/** The line that says so, and a button that tries again. */
export const UnloadedData = ({ unloaded }: { unloaded: Unloaded }) =>
  unloaded && (
    <div class="unread" role="alert">
      <p>Could not load the game data. Check your connection and try again.</p>
      <button type="button" class="ghost" {...greyed(unloaded.retrying, unloaded.retry)}>
        Try again
      </button>
    </div>
  );
