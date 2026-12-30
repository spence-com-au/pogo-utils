/**
 * The smaller pieces of the Search page's state that stand on their own: the export and the game data the box and the
 * results are judged against, and the *Copy* button's label and clipboard fallback.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import { gameData } from '../core/browser/fetch.js';
import type { GameData } from '../core/game-master.mts';
import { said } from '../errors.js';
import { useInventory } from '../inventory-store.js';
import { ownedBy, possible } from '../search/complete.js';
import { expanded, type Lookup } from '../search/filters.js';
import { judging } from '../search/judge.js';
import { resultsOf } from '../search/results.js';
import type { Judge } from '../search/stand-in.js';
import type { Node } from '../search/tree.js';
import type { Row } from '../tools/inventory/snapshot.mts';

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
  const { rows, restoring } = useInventory();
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

    /** Whether the export kept from an earlier visit is still being read back, so there is none open yet. */
    restoring,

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
 * What `tree` finds among the export's Pokémon, worked out once for the results and for the count beside the box.
 *
 * `searched` is the search with each `filter(…)` in it replaced by what the filter holds, so the cards are what Copy
 * finds. It is worked out on every render, as the page reads the filters afresh and a save changes what one holds, and
 * is another object only where it comes out different, so the results are worked out again only then.
 */
export function useFound(tree: Node, filters: Lookup, rows: readonly Row[] | null, judge: Judge | null) {
  const asked = JSON.stringify(expanded(tree, filters));
  const searched = useMemo(() => JSON.parse(asked) as Node, [asked]);
  const found = useMemo(() => (rows && judge ? resultsOf(searched, rows, judge) : null), [searched, rows, judge]);

  return { searched, found };
}

/** `value`, kept as it last was for as long as it is to hold `still`. */
export function useHeld<T>(value: T, still: boolean): T {
  const ref = useRef(value);

  if (!still) {
    ref.current = value;
  }

  return ref.current;
}
