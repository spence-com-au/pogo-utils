/**
 * The reader's own Pokémon the search finds, drawn under the query as cards in a grid of three, the way the game's
 * storage screen lays them out: CP over the picture, the name under it, then the HP bar and the badges. Read from the
 * PGSharp export the 📱 panel holds, so nothing shows until one is read or opened there.
 *
 * **Only the cards in view are drawn.** An account holds thousands of Pokémon, and every pill pressed judges them all
 * again, so a grid that drew each one would rebuild thousands of cards a press. Every card is the same height, which
 * lets the grid stand at its full height while it holds only the rows near the window, the rest of it empty space a
 * scroll brings rows into.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { type VNode } from 'preact';

import { gameData } from '../core/browser/fetch.js';
import type { GameData } from '../core/game-master.mts';
import { said } from '../errors.js';
import { Sprite } from '../sprite.js';
import { useInventory } from '../inventory-store.js';
import { judging } from '../search/judge.js';
import { loadSort, resultsOf, shownName, SORTS, sorted, sprites, storeSort, type Sort } from '../search/results.js';
import { LEGACY_MOVES } from '../search/terms.js';
import type { Node } from '../search/tree.js';
import type { Moves } from '../core/moves.mts';
import type { Row } from '../tools/inventory/snapshot.mts';

/** Columns the virtualizer assumes before the first measurement comes back; the real count is read off the grid. */
const COLUMNS = 3;

/** The rows of cards drawn past each edge of the window, so a quick scroll does not outrun them. */
const OVERSCAN = 4;

/** The rows drawn before the first card has been measured: enough to fill a tall window. */
const FIRST_ROWS = 8;

const STAR = (
  <svg class="fav" viewBox="0 0 24 24" width="18" height="18" role="img" aria-label="Favourite">
    <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.5L12 17.3 6.1 20.5l1.3-6.5L2.5 9.4l6.6-.8z" />
  </svg>
);

/**
 * The overlay icon for each status flag the card can carry, keyed by the kind `badgesOf` returns. Hand-drawn in the
 * shape pokemongotrading.com uses — a 4-point sparkle for shiny, a droplet for shadow and purified, an eight-point
 * starburst for a Pokémon that has a background — plus a bold `M` for Max, where no site offers one to lift. Lucky has
 * no overlay: the sprite already wears its gold ring. Each icon reads as `currentColor`, which the stylesheet sets.
 */
const OVERLAYS: Record<string, VNode> = {
  shiny: (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M11 2l1.5 7.5L20 11l-7.5 1.5L11 20l-1.5-7.5L2 11l7.5-1.5z" />
      <path d="M19.5 2.5l.6 2.4L22.5 5.5l-2.4.6L19.5 8.5l-.6-2.4L16.5 5.5l2.4-.6z" />
    </svg>
  ),
  shadow: (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 3C8 9 6 12 6 15a6 6 0 0012 0c0-3-2-6-6-12z" />
    </svg>
  ),
  purified: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
      <path d="M12 3C8 9 6 12 6 15a6 6 0 0012 0c0-3-2-6-6-12z" stroke-linejoin="round" />
    </svg>
  ),
  max: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <text
        x="12"
        y="19"
        fill="currentColor"
        font-family="inherit"
        font-weight="800"
        font-size="20"
        text-anchor="middle"
      >
        M
      </text>
    </svg>
  ),
  background: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="M12 2v20M2 12h20M5 5l14 14M5 19L19 5" />
    </svg>
  ),
};

/**
 * The moves `terms.ts` lists a species as carrying only when the Pokémon was taught them before even an Elite TM could,
 * by dex and lowercased name, which is what the card reads to mark a move `(legacy)` the way p337's list reads a
 * species. The `@` and the `1` fast-slot marker are stripped, since the game master stores each move by its name alone.
 */
const LEGACY_BY_DEX = ((): Map<number, Set<string>> => {
  const map = new Map<number, Set<string>>();

  for (const [pokemon, term] of LEGACY_MOVES) {
    const name = term.replace(/^@\d*/, '').toLowerCase();
    const set = map.get(pokemon.dex) ?? new Set<string>();

    set.add(name);
    map.set(pokemon.dex, set);
  }

  return map;
})();

/**
 * The storm move each of Tornadus, Thundurus and Landorus taught any Pokémon before Elite TMs reached. The Incarnate
 * form is the only one that holds it as a legacy move: the Therian form can still learn it from an Elite TM, which
 * `terms.ts` warns about where it would show in the search's `legacymovesets` preset.
 */
const THERIAN_LEARNABLE: Record<number, string> = {
  641: 'bleakwind storm',
  642: 'wildbolt storm',
  645: 'sandsear storm',
};

const isLegacyMove = (dex: number | null, form: string | null, name: string): boolean => {
  if (dex === null) {
    return false;
  }

  const lowered = name.toLowerCase();

  if (form === 'Therian' && THERIAN_LEARNABLE[dex] === lowered) {
    return false;
  }

  return LEGACY_BY_DEX.get(dex)?.has(lowered) ?? false;
};

/**
 * The moves on a Pokémon's card: the fast and charged moves the export read, slash-separated, each one marked
 * `(legacy)` where [the list in `terms.ts`](../search/terms.ts) names it. Null where the export recorded no move at all.
 */
function MovesLine({ dex, form, moves }: { dex: number | null; form: string | null; moves: Moves }) {
  const names = [moves.fast, ...moves.charged].filter((name): name is string => name !== null && name !== '');

  if (names.length === 0) {
    return null;
  }

  return (
    <span class="moves">
      {names.map((name, index) => (
        <span key={index} class="move">
          {index > 0 && ' / '}
          {name}
          {isLegacyMove(dex, form, name) && <em> (legacy)</em>}
        </span>
      ))}
    </span>
  );
}

/** The badges a card carries under its HP, each named in words, as a chip's colour alone would not say which it is. */
function badgesOf(row: Row): { kind: string; label: string }[] {
  return [
    row.shiny && { kind: 'shiny', label: 'Shiny' },
    row.lucky && { kind: 'lucky', label: 'Lucky' },
    row.shadow && { kind: 'shadow', label: 'Shadow' },
    row.purified && { kind: 'purified', label: 'Purified' },
    row.max !== null && { kind: 'max', label: row.max === 'gigantamax' ? 'G-Max' : 'Dynamax' },
    (row.background ?? false) && { kind: 'background', label: 'Background' },
  ].filter((badge) => badge !== false);
}

function Card({ row, sprite, place, of }: { row: Row; sprite: string | null; place: number; of: number }) {
  // Lucky stays as the sprite's gold ring, so it is not drawn in the overlays beside it.
  const overlays = badgesOf(row).filter(({ kind }) => kind !== 'lucky' && kind in OVERLAYS);

  return (
    <li class={row.lucky ? 'mon lucky' : 'mon'} aria-posinset={place} aria-setsize={of}>
      {row.lucky && <span class="sr">Lucky</span>}
      <span class="top">
        <span class="overlays">
          {overlays.map(({ kind, label }) => (
            <span key={kind} class={`overlay ${kind}`} role="img" aria-label={label}>
              {OVERLAYS[kind]}
            </span>
          ))}
        </span>
        <span class="cp">
          <small>CP</small> {row.cp ?? '?'}
        </span>
        {row.favourite && STAR}
      </span>
      <span class="portrait">
        {sprite === null ? (
          <span class="unknown" aria-hidden="true">
            ?
          </span>
        ) : (
          <Sprite src={sprite} size={256} />
        )}
      </span>
      <span class="name">{shownName(row)}</span>
      {row.costume && row.costume.length > 0 && <span class="costume">{row.costume.join(', ')}</span>}
      <MovesLine dex={row.dex} form={row.form} moves={row.moves} />
    </li>
  );
}

/**
 * Which rows of cards are near the window, how tall a row is with the gap under it, and how many columns the grid is
 * laying out at the current width — read off the stylesheet, since the breakpoint drops from three to two on a phone.
 */
interface View {
  first: number;
  last: number;
  height: number;
  columns: number;
}

/**
 * The rows of cards `[first, last)` to draw of a grid of `lines` rows, `height` apart, whose top is `top` pixels below
 * the top of a window `tall` pixels high. Never none while the grid has a row: a grid drawing no card has none to
 * measure, so it is held to at least the row nearest the window, even far above or below it.
 */
export function linesInView(top: number, tall: number, height: number, lines: number) {
  const first = Math.min(Math.max(0, Math.floor(-top / height) - OVERSCAN), Math.max(0, lines - 1));
  const last = Math.min(lines, Math.max(first + 1, Math.ceil((tall - top) / height) + OVERSCAN));

  return { first, last };
}

/**
 * A grid of `rows` that draws only the rows of cards near the window. It measures a card rather than knowing its size,
 * since the stylesheet sizes cards to the column, and measures again whenever the window scrolls or resizes or the
 * rows change, which is when the cards near the window can.
 */
function Grid({
  rows,
  spriteOf,
  label,
}: {
  rows: readonly Row[];
  spriteOf: (row: Row) => string | null;
  label: string;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const [view, setView] = useState<View>({ first: 0, last: FIRST_ROWS, height: 0, columns: COLUMNS });
  const lines = Math.ceil(rows.length / view.columns);

  useLayoutEffect(() => {
    const list = listRef.current;

    if (list === null) {
      return;
    }

    let frame = 0;

    const measure = () => {
      const cards = list.querySelectorAll('li');
      const style = getComputedStyle(list);
      const columns = style.gridTemplateColumns.split(/\s+/).filter(Boolean).length || view.columns;

      // Cards vary in height — costume, moveset and overlays each add a row where present — so the virtualizer takes
      // the tallest it has drawn so far rather than any one card's. An over-estimate leaves a little extra whitespace
      // between rows; an under-estimate would skip cards near the window.
      const tallest =
        cards.length === 0 ? 0 : Math.max(...Array.from(cards, (card) => (card as HTMLElement).offsetHeight));
      const height = tallest === 0 ? view.height : tallest + (parseFloat(style.rowGap) || 0);

      if (height === 0) {
        return;
      }

      const colLines = Math.ceil(rows.length / columns);
      const { first, last } = linesInView(list.getBoundingClientRect().top, innerHeight, height, colLines);

      setView((was) =>
        was.first === first && was.last === last && was.height === height && was.columns === columns
          ? was
          : { first, last, height, columns },
      );
    };

    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };

    measure();
    addEventListener('scroll', later, { passive: true });
    addEventListener('resize', later);

    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('scroll', later);
      removeEventListener('resize', later);
    };
  }, [rows, lines, view.height, view.columns]);

  const start = Math.min(view.first, Math.max(0, lines - 1));
  const end = Math.min(lines, Math.max(start + 1, view.last));
  const shown = rows.slice(start * view.columns, end * view.columns);

  /*
   * The space the undrawn rows would take, as padding above and below the drawn ones, so the scrollbar and the page
   * under the grid sit where they would with every card drawn. None until a card has been measured.
   */
  const above = start * view.height;
  const below = (lines - end) * view.height;

  return (
    <ul ref={listRef} class="mons" aria-label={label} style={{ paddingTop: `${above}px`, paddingBottom: `${below}px` }}>
      {shown.map((row, index) => (
        <Card
          key={row.index}
          row={row}
          sprite={spriteOf(row)}
          place={start * view.columns + index + 1}
          of={rows.length}
        />
      ))}
    </ul>
  );
}

/** The pills that left a Pokémon unsure, as code the reader can find among their cards. */
function Unchecked({ terms }: { terms: readonly string[] }) {
  return (
    <>
      {terms.map((term, index) => (
        <span key={term}>
          {index > 0 && (index === terms.length - 1 ? ' or ' : ', ')}
          <code>{term}</code>
        </span>
      ))}
    </>
  );
}

/** The results of `tree` against the export the 📱 panel holds. */
export function Results({ tree }: { tree: Node }) {
  const { rows, status } = useInventory();
  const [data, setData] = useState<GameData | null>(null);
  const [sort, setSort] = useState<Sort>(loadSort);
  const held = rows !== null;

  // The game data the export was read against, fetched once by the read and so answered from memory here.
  useEffect(() => {
    if (held) {
      gameData().then(setData, (error: unknown) => console.error(`game data: ${said(error)} — no results to show`));
    }
  }, [held]);

  const judge = useMemo(() => (rows && data ? judging({ rows, data, now: Date.now() }) : null), [rows, data]);
  const spriteOf = useMemo(() => (data ? sprites(data) : null), [data]);
  const found = useMemo(() => (rows && judge ? resultsOf(tree, rows, judge) : null), [tree, rows, judge]);
  const sure = useMemo(() => (found ? sorted(found.sure, sort) : []), [found, sort]);
  const unsure = useMemo(() => (found ? sorted(found.unsure, sort) : []), [found, sort]);

  if (rows === null || found === null || spriteOf === null) {
    return (
      <section class="results" aria-label="Your Pokémon">
        <p class="empty">
          {status.state === 'reading' || held
            ? 'Reading your Pokémon…'
            : 'Open your PGSharp export with 📱 in the top bar to see which of your Pokémon match.'}
        </p>
      </section>
    );
  }

  return (
    <section class="results" aria-labelledby="resultsLabel">
      <div class="results-head">
        <h2 id="resultsLabel" aria-live="polite">
          {sure.length} of {rows.length} match
        </h2>
        <label class="sort">
          <span class="sr">Sort by</span>
          <select
            value={sort}
            onChange={(event) => {
              const picked = event.currentTarget.value as Sort;

              setSort(picked);
              storeSort(picked);
            }}
          >
            {SORTS.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <Grid rows={sure} spriteOf={spriteOf} label="Matches" />

      {unsure.length > 0 && (
        <div class="unsure">
          <h3>Might match ({unsure.length})</h3>
          <p class="help">
            Can't check <Unchecked terms={found.unchecked} /> against the export.
          </p>
          <Grid rows={unsure} spriteOf={spriteOf} label="Might match" />
        </div>
      )}
    </section>
  );
}
