/**
 * The smaller pieces of the Search page's state that stand on their own: the export and the game data the box and the
 * results are judged against, which the Organise page works its plan out from too.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';

import { loadChunk } from '../chunks.js';
import { gameData } from '../core/browser/fetch.js';
import type { GameData } from '../core/game-master.mts';
import { said } from '../errors.js';
import { useInventory } from '../inventory-store.js';
import { ownedBy, possible } from '../search/complete.js';
import { judging, megaAt } from '../search/judge.js';
import type { Row } from '../inventory/snapshot.mts';

/**
 * How old the judge may grow before another takes its place, in milliseconds. `age` counts whole days, so an hour is
 * near enough, and no less: another judge is another list of matches, for which the results throw away the stand-in
 * search the reader copied and may be coming back from the game to copy again.
 */
const STALE = 60 * 60 * 1000;

/** The Pokémon of an export, each with the country it was caught in where that is asked for and has loaded. */
type Placed = (rows: readonly Row[]) => readonly Row[];

const unplaced: Placed = (rows) => rows;

/** What `shownAt` last made of the Pokémon of each export. An export that is let go goes. */
const lastShown = new WeakMap<readonly Row[], readonly Row[]>();

/**
 * `rows` with the CP the game shows each at, which is its Mega's while it is Mega Evolved, or its own where the export
 * leaves the Mega's out. The same array as the last time where none has changed, since Organise keeps what it works out
 * by it.
 */
function shownAt(rows: readonly Row[], now: number): readonly Row[] {
  const last = lastShown.get(rows) ?? rows;
  const shown = rows.map((row, at) => {
    const was = last[at] ?? row;
    const cp = megaAt(row, now)?.cp ?? row.cp;

    return was.cp === cp ? was : { ...row, cp };
  });

  if (shown.every((row, at) => row === last[at])) {
    return last;
  }

  lastShown.set(rows, shown);

  return shown;
}

/**
 * The export's Pokémon, the game data it was read against and the judge over them.
 *
 * The store's Pokémon have no country, since the borders that say it load for this alone, so for a page that wants
 * `countries` each is given its own here. The judge waits for that as it does for the game data, or a search for a
 * country would find none at first. Nor does the store say which of them are Mega Evolved, which goes by the clock: one
 * that is has its Mega's CP here, by the time the judge goes by, so a page shows it at the CP a search finds it by.
 *
 * The game data is fetched once by the read and so answered from memory here, and the judge is what the results are
 * found by: inside an atom's brackets the box offers the names on the Pokémon the rest of the query finds. With no
 * export open it is fetched once the box is opened instead, for the costumes and forms the box offers in place of the
 * export's.
 *
 * The judge goes by the time it was made, which `age` counts back from, so a page left open makes another once it is
 * `STALE`: as the page comes back into view, or on a timer where it never left it.
 */
export function useExport({ editing, countries }: { editing: boolean; countries: boolean }) {
  const { rows: read, restoring } = useInventory();
  const [data, setData] = useState<GameData | null>(null);
  const [place, setPlace] = useState<Placed | null>(() => (countries ? null : unplaced));
  const exported = useMemo(() => (read && place ? place(read) : read), [read, place]);
  const held = exported !== null;

  /**
   * How many judges have been made for their age, and when the last was made. The time is read as each is made rather
   * than kept in the state: an export read again since would be judged by a time before its newest Pokémon were caught.
   */
  const [renewals, setRenewals] = useState(0);
  const madeRef = useRef(0);
  const now = useMemo(() => (madeRef.current = Date.now()), [exported, data, renewals]);
  const rows = useMemo(() => exported && shownAt(exported, now), [exported, now]);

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

  useEffect(() => {
    if (held && countries) {
      // Never reloaded for, since the export can be one that is nowhere but in this document.
      loadChunk(
        () => import('../inventory/country.mts'),
        () => Promise.resolve(false),
      ).then(
        ({ placed }) => setPlace(() => placed),
        (cause: unknown) => {
          console.error(`the borders: ${said(cause)} — no countries to show`);
          setPlace(() => unplaced);
        },
      );
    }
  }, [held, countries]);

  return {
    rows,
    data,

    /** Whether the export kept from an earlier visit is still being read back, so there is none open yet. */
    restoring,

    /**
     * The costumes, forms, nicknames, tags, countries, events, balls and backgrounds the export holds, which the values
     * of the eight atoms that look for a name are offered from. While no export is open, every costume, form, ball and
     * background the game has.
     */
    owned: useMemo(() => (rows === null ? possible(data) : ownedBy(rows)), [rows, data]),

    judge: useMemo(
      () => (rows === null || data === null || place === null ? null : judging({ rows, data, now })),
      [rows, data, place, now],
    ),
  };
}

/** `value`, kept as it last was for as long as it is to hold `still`. */
export function useHeld<T>(value: T, still: boolean): T {
  const ref = useRef(value);

  if (!still) {
    ref.current = value;
  }

  return ref.current;
}

/**
 * Keeps the focus where it is among the buttons and boxes `controls` selects when `drawn` changes, which draws them
 * afresh. Only where there are as many as before: an edit that adds or takes out a pill says itself where it goes.
 */
export function useKeptFocus(controls: string, drawn: string) {
  const listed = () => [...document.querySelectorAll<HTMLElement>(controls)];
  const drawnRef = useRef(drawn);
  const before = drawn === drawnRef.current ? [] : listed();
  const place = before.findIndex((one) => one === document.activeElement);

  useLayoutEffect(() => {
    drawnRef.current = drawn;

    if (place !== -1 && document.activeElement === document.body) {
      const after = listed();

      if (after.length === before.length) {
        after[place]?.focus();
      }
    }
  }, [drawn]);
}
