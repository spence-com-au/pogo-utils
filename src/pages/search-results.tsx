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
 * The Max `X` — two sweeping blades crossing, a crown between the upper arms and three strikes below the centre —
 * traced from the game's own emblem. Dynamax wears it alone and Gigantamax wears it under red clouds.
 */
const MAX_X =
  'M9.5 14.3Q9.5 13.7 19.3 17.6Q29.1 21.5 36.6 26.3Q44.1 31 45 30.7Q45.8 30.4 47.8 22.9Q49.7 15.4 50.6 16.5Q51.4 17.6 53.1 24.3Q54.7 31 55.6 31Q56.4 31 57.6 29.9Q58.7 28.8 66.8 24.3Q74.9 19.8 81.9 17Q88.8 14.2 89.7 14.5Q90.5 14.8 85.5 18.2Q80.4 21.5 75.1 26.6Q69.8 31.6 69.3 31.6Q68.7 31.6 61.7 38.9Q54.7 46.1 53.4 48.4Q52 50.6 50.9 51.2Q49.7 51.7 41.9 42.8Q34.1 33.8 33.6 33.8Q33 33.8 26.9 28Q20.7 22.1 16.2 18.8Q11.7 15.4 10.6 15.1Q9.5 14.8 9.5 14.3ZM28 53.9Q38 44.4 41.4 47.8Q44.7 51.1 46.1 53.6Q47.5 56.1 44.7 59.8Q41.9 63.4 38.8 69.6Q35.8 75.7 35.2 76.3Q34.6 76.8 24 78.8Q13.4 80.7 6.7 83.5Q0 86.3 9 74.9Q17.9 63.4 28 53.9ZM57.6 49.5Q62 44.4 63.4 45.3Q64.8 46.1 65.4 47.2Q65.9 48.3 60.9 54.2Q55.9 60.1 54.8 58.7Q53.6 57.3 53.4 55.9Q53.1 54.5 57.6 49.5ZM63.7 56.7Q68.7 50.6 69.3 50.6Q69.8 50.6 71.5 52.8Q73.2 55 67.1 61.7Q60.9 68.4 59.8 65.6Q58.7 62.8 63.7 56.7ZM70.1 64Q76 57.3 84.1 65.9Q92.2 74.6 96.1 80.4Q100 86.3 92.5 83.3Q84.9 80.2 75.2 78.5Q65.4 76.8 64.6 75.2Q63.7 73.5 64 72.1Q64.2 70.7 70.1 64Z';

/**
 * The overlay icon for each status flag the card can carry, keyed by the kind `badgesOf` returns, each after Pokémon
 * GO's own mark: three concave-sided stars for shiny, the shadow flame, a cleansing four-point burst for purified, a
 * daisy cluster for background, and the Max `X`. The flame, the `X` and the Gigantamax clouds are traced from the
 * game's artwork; the rest are drawn to its shapes. Each takes `currentColor`, which the stylesheet sets, but for the
 * clouds, whose red the stylesheet sets apart.
 */
const OVERLAYS: Record<string, VNode> = {
  // Three concave-sided four-point stars in a cluster — the game's own shiny mark.
  shiny: (
    <svg viewBox="0 0 48 48" fill="currentColor" aria-hidden="true">
      <path d="M14 2 Q 15.5 11 25 13 Q 15.5 15 14 25 Q 12.5 15 3 13 Q 12.5 11 14 2 Z" />
      <path d="M38 18 Q 39 24 46 26 Q 39 28 38 34 Q 37 28 30 26 Q 37 24 38 18 Z" />
      <path d="M22 28 Q 23 34 29 36 Q 23 38 22 46 Q 21 38 15 36 Q 21 34 22 28 Z" />
    </svg>
  ),

  // The game's shadow flame: a tall tongued body with a lick to its left and one curling off its base.
  shadow: (
    <svg viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
      <path d="M41.9 1.9Q45 0 45.8 0Q46.6 0 46.6 0.9Q46.6 1.7 45.8 2.8Q45 3.8 44.4 5.7Q43.7 7.6 44.4 9.9Q45 12.2 47.7 14.7Q50.4 17.2 54.8 19.5Q59.2 21.8 61.1 24Q63 26.1 63.5 29Q63.9 31.9 63.1 36.8Q62.2 41.6 62.2 44.1Q62.2 46.6 62.6 49Q63 51.3 64.5 54Q66 56.7 67.1 57.6Q68.1 58.4 68.9 58.4Q69.7 58.4 70.4 57.8Q71 57.1 71 56.1Q71 55 69.8 53.2Q68.5 51.3 68.9 48.6Q69.3 45.8 69.1 43.3Q68.9 40.8 69.3 40.8Q69.7 40.8 72.3 42.3Q74.8 43.7 77.3 46Q79.8 48.3 79.8 48.8Q79.8 49.2 81.1 50.7Q82.4 52.1 83.2 55.3Q84 58.4 83.2 62.4Q82.4 66.4 81.1 69.1Q79.8 71.8 74.6 77.5Q69.3 83.2 67.2 87.8Q65.1 92.4 62.2 94.8Q59.2 97.1 55.7 98.4Q52.1 99.6 49.6 99.6Q47.1 99.6 42.7 98.1Q38.2 96.6 33.2 96.2Q28.2 95.8 24 94.8Q19.7 93.7 17.2 91.8Q14.7 89.9 13.9 88.5Q13 87 12.4 84.5Q11.8 81.9 11.8 81.3Q11.8 80.7 12.4 80.5Q13 80.3 13.9 81.1Q14.7 81.9 17.2 83.2Q19.7 84.5 22 85.1Q24.4 85.7 25.9 85.7Q27.3 85.7 26.9 84.7Q26.5 83.6 25.9 83.2Q25.2 82.8 25.2 82.4Q25.2 81.9 22.7 78.8Q20.2 75.6 20.2 73.9Q20.2 72.3 20.8 71Q21.4 69.7 21.4 67.2Q21.4 64.7 20.2 60.9Q18.9 57.1 18.7 52.9Q18.5 48.7 20.2 45.2Q21.8 41.6 22.3 41.6Q22.7 41.6 23.3 43.5Q23.9 45.4 25.2 47.5Q26.5 49.6 26.9 50Q27.3 50.4 28.2 50.4Q29 50.4 29 50Q29 49.6 29.4 49.4Q29.8 49.2 31.5 45.6Q33.2 42 34.1 39.1Q34.9 36.1 34.9 33Q34.9 29.8 33.8 25.2Q32.8 20.6 33 16Q33.2 11.3 34.5 9Q35.7 6.7 37.2 5.3Q38.7 3.8 41.9 1.9ZM21 16.6Q24.4 15.5 25 15.5Q25.6 15.5 25.9 16.4Q26.1 17.2 23.8 18.3Q21.4 19.3 19.5 21.6Q17.6 23.9 17.6 25.6Q17.6 27.3 19.1 29.2Q20.6 31.1 21 32.8Q21.4 34.5 21 35.8Q20.6 37 20 37.4Q19.3 37.8 17 42.2Q14.7 46.6 14.3 46.6Q13.9 46.6 12.2 45Q10.5 43.3 8.4 39.3Q6.3 35.3 6.3 30.9Q6.3 26.5 7 25.5Q7.6 24.4 10.1 22.3Q12.6 20.2 15.1 18.9Q17.6 17.6 21 16.6ZM89.3 76.3Q89.5 73.5 91.2 75.4Q92.9 77.3 93.3 78.8Q93.7 80.3 93.7 83Q93.7 85.7 93.1 87.2Q92.4 88.7 90.8 90.4Q89.1 92 86.2 93.5Q83.2 95 83 95.4Q82.8 95.8 82.2 95.8Q81.5 95.8 78 97.7Q74.4 99.6 72.9 99.8Q71.4 100 71.2 99Q71 97.9 71.7 95.2Q72.3 92.4 73.8 89.5Q75.2 86.6 77.3 84.9Q79.4 83.2 83.4 82.2Q87.4 81.1 88.3 80.1Q89.1 79 89.3 76.3Z" />
    </svg>
  ),

  // A four-point burst: the game's own cleansing mark on a purified Pokémon.
  purified: (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2l1.8 8.2L22 12l-8.2 1.8L12 22l-1.8-8.2L2 12l8.2-1.8z" />
    </svg>
  ),

  // A daisy cluster — the game's special-background stamp. One large daisy and two smaller, each eight petals round a
  // centre dot, as it reads over the sprite in Pokémon GO's storage.
  background: (
    <svg viewBox="0 0 48 48" fill="currentColor" aria-hidden="true">
      <g transform="translate(14, 22)">
        <ellipse cx="0" cy="-8" rx="2.5" ry="5" />
        <ellipse cx="0" cy="-8" rx="2.5" ry="5" transform="rotate(45)" />
        <ellipse cx="0" cy="-8" rx="2.5" ry="5" transform="rotate(90)" />
        <ellipse cx="0" cy="-8" rx="2.5" ry="5" transform="rotate(135)" />
        <ellipse cx="0" cy="-8" rx="2.5" ry="5" transform="rotate(180)" />
        <ellipse cx="0" cy="-8" rx="2.5" ry="5" transform="rotate(225)" />
        <ellipse cx="0" cy="-8" rx="2.5" ry="5" transform="rotate(270)" />
        <ellipse cx="0" cy="-8" rx="2.5" ry="5" transform="rotate(315)" />
        <circle cx="0" cy="0" r="2.5" />
      </g>
      <g transform="translate(35, 14)">
        <ellipse cx="0" cy="-5" rx="1.5" ry="3" />
        <ellipse cx="0" cy="-5" rx="1.5" ry="3" transform="rotate(45)" />
        <ellipse cx="0" cy="-5" rx="1.5" ry="3" transform="rotate(90)" />
        <ellipse cx="0" cy="-5" rx="1.5" ry="3" transform="rotate(135)" />
        <ellipse cx="0" cy="-5" rx="1.5" ry="3" transform="rotate(180)" />
        <ellipse cx="0" cy="-5" rx="1.5" ry="3" transform="rotate(225)" />
        <ellipse cx="0" cy="-5" rx="1.5" ry="3" transform="rotate(270)" />
        <ellipse cx="0" cy="-5" rx="1.5" ry="3" transform="rotate(315)" />
        <circle cx="0" cy="0" r="1.6" />
      </g>
      <g transform="translate(36, 36)">
        <ellipse cx="0" cy="-3.5" rx="1" ry="2.2" />
        <ellipse cx="0" cy="-3.5" rx="1" ry="2.2" transform="rotate(45)" />
        <ellipse cx="0" cy="-3.5" rx="1" ry="2.2" transform="rotate(90)" />
        <ellipse cx="0" cy="-3.5" rx="1" ry="2.2" transform="rotate(135)" />
        <ellipse cx="0" cy="-3.5" rx="1" ry="2.2" transform="rotate(180)" />
        <ellipse cx="0" cy="-3.5" rx="1" ry="2.2" transform="rotate(225)" />
        <ellipse cx="0" cy="-3.5" rx="1" ry="2.2" transform="rotate(270)" />
        <ellipse cx="0" cy="-3.5" rx="1" ry="2.2" transform="rotate(315)" />
        <circle cx="0" cy="0" r="1.1" />
      </g>
    </svg>
  ),

  dynamax: (
    <svg viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
      <path d={MAX_X} />
    </svg>
  ),

  // The `X` shrunk under the red clouds the game draws over a Gigantamax, traced from its artwork.
  gigantamax: (
    <svg viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
      <path
        class="cloud"
        transform="translate(5 -33.8) scale(0.9)"
        d="M7.2 38.4Q8.9 37.6 12.6 38.4Q16.3 39.1 16.3 39.6Q16.3 40.1 17.3 40.1Q18.3 40.1 18.6 40.6Q18.8 41.1 20.3 41.6Q21.8 42.1 22.3 42.6Q22.8 43.1 22.6 44.8Q22.3 46.5 23.3 46.5Q24.3 46.5 24.8 48Q25.2 49.5 25.7 49.8Q26.2 50 26.2 50.8Q26.2 51.5 25.5 52.3Q24.8 53 22.8 53.3Q20.8 53.5 19.8 52.8Q18.8 52 18.1 53Q17.3 54 16.8 56.2Q16.3 58.4 15.8 58.4Q15.3 58.4 14.1 59.9Q12.9 61.4 11.2 61.2Q9.4 60.9 8.4 59.9Q7.4 58.9 5.2 58.4Q3 57.9 1.5 55.2Q0 52.5 0.3 48.8Q0.5 45 2.8 43.1Q5 41.1 5.2 40.1Q5.4 39.1 7.2 38.4ZM66.6 38.6Q67.8 37.6 70.6 38.1Q73.3 38.6 74.1 39.6Q74.8 40.6 76.8 39.1Q78.7 37.6 81.2 37.6Q83.7 37.6 84.4 38.4Q85.1 39.1 86.1 38.6Q87.1 38.1 89.6 38.4Q92.1 38.6 93.6 39.4Q95 40.1 95 40.6Q95 41.1 96 41.9Q97 42.6 97.3 44.3Q97.5 46 98.5 46.8Q99.5 47.5 99.8 49.8Q100 52 99.5 52.5Q99 53 97.5 52.8Q96 52.5 94.1 54.2Q92.1 55.9 91.4 55.9Q90.6 55.9 89.6 57.7Q88.6 59.4 87.1 59.7Q85.6 59.9 85.4 60.7Q85.1 61.4 83.9 61.9Q82.7 62.4 80.7 62.2Q78.7 61.9 78.2 60.7Q77.7 59.4 77.2 59.4Q76.7 59.4 75.8 60.7Q74.8 61.9 73.3 62.2Q71.8 62.4 70.3 61.9Q68.8 61.4 68.3 60.4Q67.8 59.4 66.8 59.4Q65.8 59.4 65.4 58.9Q64.9 58.4 63.4 58.9Q61.9 59.4 59.2 59.2Q56.4 58.9 55.9 58.2Q55.4 57.4 53.5 56.7Q51.5 55.9 50.3 54.2Q49 52.5 48.8 50.3Q48.5 48 47.3 46.8Q46 45.5 46 44.1Q46 42.6 47.5 42.1Q49 41.6 49.5 40.9Q50 40.1 51.8 40.1Q53.5 40.1 54.7 39.4Q55.9 38.6 58.7 38.4Q61.4 38.1 63.4 38.9Q65.3 39.6 66.6 38.6ZM39.6 46.5Q40.6 45.5 42.4 45.8Q44.1 46 44.1 47.8Q44.1 49.5 43.6 50.5Q43.1 51.5 41.4 51.5Q39.6 51.5 39.1 51Q38.6 50.5 38.6 49Q38.6 47.5 39.6 46.5Z"
      />
      <path transform="translate(7.5 14.4) scale(0.85)" d={MAX_X} />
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
