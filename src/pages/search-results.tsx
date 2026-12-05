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
 * The overlay icon for each status flag the card can carry, keyed by the kind `badgesOf` returns. Each icon reads
 * [pokemongotrading.com's][pgt] dex apart from purified — PGT draws no purified icon, since its dex lists variants
 * rather than instances, so this reaches for the cleansing-star shape the game uses — and Gigantamax, which carries
 * Dynamax's particle cluster plus the red clouds the game draws around a Gigantamax. Each icon takes `currentColor`,
 * which the stylesheet sets.
 *
 * [pgt]: https://pokemongotrading.com/pokedex
 */
const OVERLAYS: Record<string, VNode> = {
  // framework7io's `sparkles`, three sparkles of different sizes around a shared point: PGT's own shiny mark.
  shiny: (
    <svg viewBox="0 0 56 56" fill="currentColor" aria-hidden="true">
      <path d="M26.6875 12.6602C26.9687 12.6602 27.1094 12.4961 27.1797 12.2383C27.9062 8.3242 27.8594 8.2305 31.9375 7.457C32.2187 7.4102 32.3828 7.2461 32.3828 6.9648C32.3828 6.6836 32.2187 6.5195 31.9375 6.4726C27.8828 5.6524 28 5.5586 27.1797 1.6914C27.1094 1.4336 26.9687 1.2695 26.6875 1.2695C26.4062 1.2695 26.2656 1.4336 26.1953 1.6914C25.375 5.5586 25.5156 5.6524 21.4375 6.4726C21.1797 6.5195 20.9922 6.6836 20.9922 6.9648C20.9922 7.2461 21.1797 7.4102 21.4375 7.457C25.5156 8.2774 25.4687 8.3242 26.1953 12.2383C26.2656 12.4961 26.4062 12.6602 26.6875 12.6602ZM15.3438 28.7852C15.7891 28.7852 16.0938 28.5039 16.1406 28.0821C16.9844 21.8242 17.1953 21.8242 23.6641 20.5821C24.086 20.5117 24.3906 20.2305 24.3906 19.7852C24.3906 19.3633 24.086 19.0586 23.6641 18.9883C17.1953 18.0977 16.9609 17.8867 16.1406 11.5117C16.0938 11.0899 15.7891 10.7852 15.3438 10.7852C14.9219 10.7852 14.6172 11.0899 14.5703 11.5352C13.7969 17.8164 13.4687 17.793 7.0469 18.9883C6.625 19.0821 6.3203 19.3633 6.3203 19.7852C6.3203 20.2539 6.625 20.5117 7.1406 20.5821C13.5156 21.6133 13.7969 21.7774 14.5703 28.0352C14.6172 28.5039 14.9219 28.7852 15.3438 28.7852ZM31.2344 54.7305C31.8438 54.7305 32.2891 54.2852 32.4062 53.6524C34.0703 40.8086 35.875 38.8633 48.5781 37.457C49.2344 37.3867 49.6797 36.8945 49.6797 36.2852C49.6797 35.6758 49.2344 35.207 48.5781 35.1133C35.875 33.707 34.0703 31.7617 32.4062 18.918C32.2891 18.2852 31.8438 17.8633 31.2344 17.8633C30.625 17.8633 30.1797 18.2852 30.086 18.918C28.4219 31.7617 26.5938 33.707 13.914 35.1133C13.2344 35.207 12.7891 35.6758 12.7891 36.2852C12.7891 36.8945 13.2344 37.3867 13.914 37.457C26.5703 39.1211 28.3281 40.8321 30.086 53.6524C30.1797 54.2852 30.625 54.7305 31.2344 54.7305Z" />
    </svg>
  ),

  // lucide's `flame`, which PGT uses for shadow.
  shadow: (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4" />
    </svg>
  ),

  // A four-point burst: the game's own cleansing mark on a purified Pokémon.
  purified: (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2l1.8 8.2L22 12l-8.2 1.8L12 22l-1.8-8.2L2 12l8.2-1.8z" />
    </svg>
  ),

  // A ring of particles around a central point: the stamp behind a Pokémon that carries a background, in PGT's shape.
  background: (
    <svg viewBox="32 58 335 335" fill="currentColor" aria-hidden="true">
      <g>
        <ellipse cx="219.8" cy="233.8" rx="41.6" ry="20.9" transform="rotate(0.5 219.8 233.8)" />
        <ellipse cx="198.0" cy="285.2" rx="41.6" ry="20.9" transform="rotate(45.5 198.0 285.2)" />
        <ellipse cx="146.3" cy="306.1" rx="41.6" ry="20.9" transform="rotate(90.5 146.3 306.1)" />
        <ellipse cx="94.9" cy="284.3" rx="41.6" ry="20.9" transform="rotate(135.5 94.9 284.3)" />
        <ellipse cx="74.0" cy="232.6" rx="41.6" ry="20.9" transform="rotate(180.5 74.0 232.6)" />
        <ellipse cx="95.8" cy="181.2" rx="41.6" ry="20.9" transform="rotate(225.5 95.8 181.2)" />
        <ellipse cx="147.5" cy="160.3" rx="41.6" ry="20.9" transform="rotate(270.5 147.5 160.3)" />
        <ellipse cx="198.9" cy="182.1" rx="41.6" ry="20.9" transform="rotate(315.5 198.9 182.1)" />
        <circle cx="146.9" cy="233.2" r="22.7" />
      </g>
    </svg>
  ),

  // Dynamax: the particle cluster the game draws over a Dynamax-capable Pokémon, four orbs around a core.
  dynamax: (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <circle cx="5" cy="7" r="2" />
      <circle cx="19" cy="7" r="2" />
      <circle cx="5" cy="17" r="2" />
      <circle cx="19" cy="17" r="2" />
    </svg>
  ),

  // Gigantamax: Dynamax's cluster plus the red clouds the game paints around a Gigantamax.
  gigantamax: (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path
        d="M3 18q-1 0-1-1.3t1-1.3q0-1.6 2.6-1.6t2.6 1.6q1 0 1 1.3t-1 1.3zm11 2q-1.2 0-1.2-1.4t1.2-1.4q0-1.7 2.8-1.7t2.8 1.7q1.2 0 1.2 1.4t-1.2 1.4z"
        opacity="0.55"
      />
      <circle cx="12" cy="10" r="2.6" />
      <circle cx="6" cy="6" r="1.8" />
      <circle cx="18" cy="6" r="1.8" />
      <circle cx="6" cy="14" r="1.6" />
      <circle cx="18" cy="14" r="1.6" />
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
    row.max === 'dynamax' && { kind: 'dynamax', label: 'Dynamax' },
    row.max === 'gigantamax' && { kind: 'gigantamax', label: 'Gigantamax' },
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
