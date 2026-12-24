/**
 * The smaller pieces of the Search page's state that stand on their own: the export and the game data the box and the
 * results are judged against, and the *Copy* button's label and clipboard fallback.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import { gameData } from '../core/browser/fetch.js';
import type { GameData } from '../core/game-master.mts';
import { said } from '../errors.js';
import { useInventory } from '../inventory-store.js';
import { copyHint } from '../platform.js';
import { ownedBy, possible } from '../search/complete.js';
import { judging } from '../search/judge.js';

/**
 * How old the judge may grow before another takes its place, in milliseconds. `age` counts whole days, so an hour is
 * near enough, and no less: another judge is another list of matches, for which the results throw away the stand-in
 * search the reader copied and may be coming back from the game to copy again.
 */
const STALE = 60 * 60 * 1000;

/**
 * The export's Pokémon, the game data it was read against and the judge over them.
 *
 * The game data is fetched once by the read and so answered from memory here, and the judge is what the results are
 * found by: inside an atom's brackets the box offers the names on the Pokémon the rest of the query finds. With no
 * export open it is fetched once the box is opened instead, for the costumes and forms the box offers in place of the
 * export's.
 *
 * The judge goes by the time it was made, which `age` counts back from, so a page left open makes another once it is
 * `STALE`: as the page comes back into view, or on a timer where it never left it.
 */
export function useExport(editing: boolean) {
  const { rows } = useInventory();
  const [data, setData] = useState<GameData | null>(null);
  const held = rows !== null;

  /**
   * How many judges have been made for their age, and when the last was made. The time is read as each is made rather
   * than kept in the state: an export read again since would be judged by a time before its newest Pokémon were caught.
   */
  const [renewals, setRenewals] = useState(0);
  const madeRef = useRef(0);

  useEffect(() => {
    const renew = () => {
      if (!document.hidden && Date.now() - madeRef.current >= STALE) {
        setRenewals((count) => count + 1);
      }
    };

    const timer = setInterval(renew, STALE);

    document.addEventListener('visibilitychange', renew);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', renew);
    };
  }, []);

  useEffect(() => {
    if (held || editing) {
      gameData().then(setData, (cause: unknown) =>
        console.error(`game data: ${said(cause)} — ${held ? 'no results to show' : 'no costumes or forms to offer'}`),
      );
    }
  }, [held, editing]);

  return {
    rows,
    data,

    /**
     * The costumes, forms, nicknames, tags, events, balls and backgrounds the export holds, which the values of the
     * seven atoms that look for a name are offered from. While no export is open, every costume, form, ball and
     * background the game has.
     */
    owned: useMemo(() => (rows === null ? possible(data) : ownedBy(rows)), [rows, data]),

    judge: useMemo(() => {
      if (rows === null || data === null) {
        return null;
      }

      madeRef.current = Date.now();

      return judging({ rows, data, now: madeRef.current });
    }, [rows, data, renewals]),
  };
}

/**
 * The *Copy* button: its label, which says how the copy went for a moment, and the copy itself.
 *
 * The clipboard fallback selects from `ref`, a hidden `<code>` that always holds `query` whatever the box is showing:
 * the reader is told to press Ctrl+C over the string the game reads rather than over their own brackets.
 */
export function useCopy(query: string) {
  const [label, setLabel] = useState('Copy');
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (label === 'Copy') {
      return;
    }

    const restore = setTimeout(() => setLabel('Copy'), 1400);

    return () => clearTimeout(restore);
  }, [label]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(query);
      setLabel('Copied');
    } catch {
      const node = ref.current;

      if (node !== null) {
        const range = document.createRange();
        range.selectNodeContents(node);

        const selection = getSelection();

        selection?.removeAllRanges();
        selection?.addRange(range);
      }

      setLabel(copyHint(navigator));
    }
  }

  return { label, ref, copy };
}

/** `value`, kept as it last was for as long as it is to hold `still`. */
export function useHeld<T>(value: T, still: boolean): T {
  const ref = useRef(value);

  if (!still) {
    ref.current = value;
  }

  return ref.current;
}
