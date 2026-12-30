/**
 * The reader's own Pokémon the search finds, drawn under the query as cards in a grid of three (two on a phone, fewer
 * for large text), the way the game's storage screen lays them out: CP over the picture with the status marks in the
 * corners round it, then the name, the costume and the moves. Read from the PGSharp export the 📱 panel holds, so
 * nothing shows until one is read or opened there. A search the export cannot settle for every Pokémon draws no cards
 * at all, only the pills it could not check, as `results.ts` says why.
 *
 * **Only the cards in view are drawn.** An account holds thousands of Pokémon, and every pill pressed judges them all
 * again, so a grid that drew each one would rebuild thousands of cards a press. Every card is the same height, which
 * lets the grid stand at its full height while it holds only the rows near the window, the rest of it empty space a
 * scroll brings rows into.
 *
 * **Grouped, each card is a group.** The Group list gathers the matches into one card per group, with how many it holds
 * in place of a Pokémon's CP, and pressing one opens it: the grid then holds that group's Pokémon, with a way back to
 * the groups. An open group has a history entry of its own and is not in the link, so Back shuts it, or returns to it
 * from another page, and a reload or a shared link arrives on the groups. A reload with a Pokémon's detail open is the
 * exception, since its arrows step through the group. But for the line of its sort figure, a group card is as tall as a
 * Pokémon's, whose moves make room for the group's longer name.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Fragment, options, type TargetedEvent, type TargetedKeyboardEvent, type VNode } from 'preact';

import { fetchOk, once } from '../core/browser/fetch.js';
import type { GameData, IVs } from '../core/game-master.mts';
import { said } from '../errors.js';
import { copyText, copyWhenReady, stepByArrow } from '../dom.js';
import { addDays } from '../event-schedule.js';
import { isFocusLost, keepFocus } from '../focus.js';
import { useKept } from '../kept.js';
import { LOCALE } from '../locale.js';
import { Grip, movedTo, standing, useMoving } from '../moving.js';
import { copyHint } from '../platform.js';
import { POKEMON_ICONS } from '../generated.js';
import { backgroundArt, type Icons } from '../pokedex/icons.js';
import { cloudsOver, sprites } from '../pokedex/pictures.js';
import { addOpened, carryAddress, fromHash, isOpened, replaceOpened, toHash } from '../router.js';
import { Sprite } from '../sprite.js';
import { listed as listedNames } from '../ticked.js';
import { CLOUDS, CORNERS, OVERLAYS, STAR } from './search-icons.js';
import { UnreadExport, useReadButton } from './unread-export.js';
import { useInventory } from '../inventory-store.js';
import { dayOf } from '../notices.js';
import { useCanConnect } from '../phone-turn.js';
import { atomsIn } from '../search/atoms.js';
import { clausesOf } from '../search/clauses.js';
import { wornTitles } from '../search/costumes.js';
import { expanded, type Lookup } from '../search/filters.js';
import { fromFragment, lengthNote } from '../search/query.js';
import { drawnBy, groupsOf, hasPicture, sampleOf, type ResultsGroup, type Word } from '../search/groups.js';
import {
  cardLabel,
  foundAgain,
  movesOf,
  moveWords,
  pokedexLink,
  sectionsOf,
  stepFrom,
  type Fact,
  type OpenMon,
} from '../search/detail.js';
import { resultsOf, shownName, sorted, sortedBy, tellsApart, whyUnchecked, type Figure } from '../search/results.js';
import type { PictureCard } from '../search/picture.js';
import { goesByAge, standInBySlices, type Judge, type StandIn } from '../search/stand-in.js';
import {
  changedInGroup,
  falling,
  GROUP_FIELDS,
  isDefaultSort,
  sortInGroup,
  sortKeys,
  SORTS,
  sortOf,
  turned,
  withKey,
  type GroupField,
  type Sort,
  type SortKey,
  type View,
} from '../search/view.js';
import { behindPanel, closeOnBackdrop, isRepeated, useDismiss } from '../popover.js';
import { leafLabel, type Node } from '../search/tree.js';
import type { Row } from '../tools/inventory/snapshot.mts';
import { pressAgain } from './search-filters.js';
import { useHeld } from './search-hooks.js';
import { SavePicture } from './search-picture.js';

/**
 * The table `build:sprites` writes of the species whose picture the dex number cannot derive, which the Pokédex draws
 * them out of and so does a card drawn as its species. Fetched once, as the game data is, so coming back to the page
 * asks for it no more.
 */
const pokemonIcons = once(async (): Promise<Icons> => (await fetchOk(POKEMON_ICONS)).json() as Promise<Icons>);

/** Joins the names of the pills the export cannot check. */
const EITHER = new Intl.ListFormat(LOCALE, { type: 'disjunction' });

/** Columns the virtualizer assumes before the first measurement comes back; the real count is read off the grid. */
const COLUMNS = 3;

/** The rows of cards drawn past each edge of the window, so a quick scroll does not outrun them. */
const OVERSCAN = 4;

/** The rows drawn before the first card has been measured: enough to fill a tall window. */
const FIRST_ROWS = 8;

/**
 * The moves on a Pokémon's card: the fast and charged moves `movesOf` lists, slash-separated, each legacy one marked
 * `(legacy)`. The line keeps its two-line slot even when the export recorded no move, so every card stays the height
 * the grid counts on, and a set too long for two lines is cut short, whole in its title.
 */
function MovesLine({ row }: { row: Row }) {
  const { fast, charged } = movesOf(row);
  const moves = [...fast, ...charged];

  return (
    <span class={moves.length === 0 ? 'moves none' : 'moves'} title={moveWords(row).join(' / ')}>
      <span class="list">
        {moves.map(({ name, legacy }, index) => (
          <span key={index} class="move">
            {index > 0 && ' / '}
            {name}
            {legacy && <em> (legacy)</em>}
          </span>
        ))}
      </span>
    </span>
  );
}

/**
 * The status marks a card carries, each with the words a screen reader is given for its corner icon. Lucky is not among
 * them: it stays as the sprite's gold ring, so it is not drawn in the overlays beside it.
 */
function badgesOf(row: Row): { kind: string; label: string }[] {
  return [
    row.shiny && { kind: 'shiny', label: 'Shiny' },
    row.shadow && { kind: 'shadow', label: 'Shadow' },
    row.purified && { kind: 'purified', label: 'Purified' },
    row.max === 'dynamax' && { kind: 'dynamax', label: 'Dynamax' },
    row.max === 'gigantamax' && { kind: 'gigantamax', label: 'Gigantamax' },
    row.background !== 'none' && {
      kind: 'background',
      label: row.backgroundName === null ? 'Background' : `Background: ${row.backgroundName}`,
    },
  ].filter((badge) => badge !== false);
}

function Overlays({ marks, corner }: { marks: { kind: string; label: string }[]; corner: string }) {
  return (
    <span class={`overlays ${corner}`}>
      {marks
        .filter(({ kind }) => CORNERS[kind] === corner)
        .map(({ kind, label }) => (
          <span key={kind} class={`overlay ${kind}`} role="img" aria-label={label}>
            {OVERLAYS[kind]}
          </span>
        ))}
    </span>
  );
}

/**
 * The middle of a card: the picture, between the marks that go in its bottom corners, with the Gigantamax clouds over
 * it where `clouds` asks for them and its background's art behind it, as the game draws a Pokémon in front of its
 * background. Both cards draw it, at one height.
 *
 * A null `sprite` is a species with no picture, drawn as a question mark; an undefined one is a group of many species,
 * which has no one Pokémon to draw and leaves the portrait empty. The picture is keyed by what it shows, since an
 * `<img>` given a new one goes on drawing the last until it has loaded: in the details, that of the Pokémon before.
 *
 * The art is what `backgroundArt` makes of the background's `image` and `effect`, and the stage's own background rather
 * than an image of its own: a picture `pogo_assets` lacks, of which the site has no copy, draws nothing, where an image
 * would draw a broken one, and a stage the grid has not drawn fetches none. The art's path is resolved against the page
 * here, since a `url()` reached through a custom property is resolved against the stylesheet that reads it.
 */
function Stage({
  marks,
  sprite,
  clouds = false,
  image = null,
  effect = null,
}: {
  marks: { kind: string; label: string }[];
  sprite: string | null | undefined;
  clouds?: boolean;
  image?: string | null;
  effect?: string | null;
}) {
  const art = backgroundArt(image, effect);

  return (
    <span
      class={art === null ? 'stage' : 'stage art'}
      style={art === null ? undefined : { '--art': `url("${new URL(art, document.baseURI).href}")` }}
    >
      <Overlays marks={marks} corner="bottom-left" />
      <span class="portrait">
        {clouds && CLOUDS}
        {sprite === null ? (
          <span class="unknown" aria-hidden="true">
            ?
          </span>
        ) : (
          sprite !== undefined && <Sprite key={sprite} src={sprite} size={256} />
        )}
      </span>
      <Overlays marks={marks} corner="bottom-right" />
    </span>
  );
}

/** The line under a card's name: the costume it wears and the background it shows, each where it has one. */
const extraOf = (row: Row) =>
  [...(row.costume?.length === 1 ? wornTitles(row) : []), row.backgroundName].filter(Boolean).join(' · ');

/**
 * The sort figure of a card, if any, on a line of its own under the rest of its top row: a phone's card has no room for
 * one beside a CP, or a results group's count, between its marks and its star.
 */
const SortedBy = ({ figure }: { figure: Figure | null }) =>
  figure && (
    <span class="figure">
      <small>{figure.label}</small> {figure.text}
    </span>
  );

/**
 * One Pokémon's card. The whole card is the button that opens its detail, its label telling a screen reader what the
 * card shows, the pictures round the sprite among it. `figure` is what the cards are sorted by, where that is a figure
 * other than the CP.
 */
function Card({
  row,
  figure,
  sprite,
  place,
  of,
  onOpen,
}: {
  row: Row;
  figure: Figure | null;
  sprite: string | null;
  place: number;
  of: number;
  onOpen: (event: MouseEvent) => void;
}) {
  const marks = badgesOf(row);

  return (
    <li class="slot" aria-posinset={place} aria-setsize={of}>
      <button
        type="button"
        class={row.lucky ? 'mon lucky' : 'mon'}
        aria-label={cardLabel(
          row,
          marks.map(({ label }) => label),
          figure,
        )}
        onClick={onOpen}
      >
        <span class="top">
          <Overlays marks={marks} corner="top-left" />
          <span class="cp">
            <small>CP</small> {row.cp}
          </span>
          {row.favourite && STAR}
          <SortedBy figure={figure} />
        </span>
        <Stage
          marks={marks}
          sprite={sprite}
          clouds={cloudsOver(row, sprite)}
          image={row.backgroundImage}
          effect={row.backgroundEffect}
        />
        <span class="name">{shownName(row)}</span>
        {/* Only a costume the export settled on: an enum it gives without a name lists every candidate, as the sprite
         * and the judge both read it. The line stays, empty, without either, so every card keeps the same height. */}
        <span class="extra" title={extraOf(row) || undefined}>
          {extraOf(row)}
        </span>
        <MovesLine row={row} />
      </button>
    </li>
  );
}

/** What the results picture shows of a Pokémon, or of a group's `sample`, beside the words that differ between them. */
const pictured = (
  row: Row,
  sprite: string | null | undefined,
  words: Pick<PictureCard, 'number' | 'name' | 'extra'>,
): PictureCard => ({
  ...words,
  marks: badgesOf(row).map(({ kind }) => kind),
  lucky: row.lucky,
  clouds: typeof sprite === 'string' && cloudsOver(row, sprite),
  sprite,
  art: backgroundArt(row.backgroundImage, row.backgroundEffect),
});

/**
 * How tall a row of cards is with the gap under it, and how many columns the grid is laying out at the current width —
 * read off the stylesheet, which drops them from three to two on a phone, and to fewer where the text is large.
 */
interface Shape {
  height: number;
  columns: number;
}

/** Which rows of cards are near the window, by the shape the grid had when they were worked out. */
interface Lines extends Shape {
  first: number;
  last: number;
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

/** What the reader's place in a grid is kept by as its rows change shape. */
interface Anchor {
  /** The first card of the row at the reader's place, counting from 0. */
  card: number;

  /** How much of that row is above the place, from 0 for none of it to just under 1. */
  share: number;
}

/** The anchor `down` pixels below the top of a grid of this shape, or null above the grid and before it has a shape. */
export function anchorAt(down: number, { height, columns }: Shape): Anchor | null {
  const rows = down / height;

  return height === 0 || down < 0 ? null : { card: Math.floor(rows) * columns, share: rows % 1 };
}

/** How many pixels below the top of a grid of this shape `anchor` is. */
export const downTo = ({ card, share }: Anchor, { height, columns }: Shape) =>
  (Math.floor(card / columns) + share) * height;

/**
 * Whether Tab and Shift+Tab both have a card to go to from one in `row`, of a grid drawing the rows `[first, last)` of
 * `lines`. The ends of the grid are as far as either goes in it, so a card there is not missing one.
 */
export const hasNeighbours = (row: number, first: number, last: number, lines: number) =>
  (first === 0 || row > first) && (last === lines || row < last - 1);

/**
 * What a grid of `count` cards draws next: the rows near the window by its `shape` on the page, in which anything the
 * page could not tell is as it `was`. A row counts as `least` tall or more.
 *
 * The stylesheet means every card to be one height, but the grid can measure only the cards it draws, and which those
 * are hangs on the height it counts. Where two differed, a short one would draw a tall one and that the short one
 * again, each following the last before the browser could do anything else, and the page would never answer again. So
 * measuring what a measurement drew passes the height it counted as `least`, and the height can only grow until it
 * settles.
 */
export function nextLines(was: Lines, shape: Shape, least: number, top: number, tall: number, count: number): Lines {
  const height = Math.max(shape.height || was.height, least);
  const columns = shape.columns || was.columns;

  if (height === 0) {
    return was;
  }

  const { first, last } = linesInView(top, tall, height, Math.ceil(count / columns));

  return was.first === first && was.last === last && was.height === height && was.columns === columns
    ? was
    : { first, last, height, columns };
}

/**
 * How tall a shown grid's row is, the gap under it included, and how many columns it lays out, read off the page. The
 * height is the tallest drawn card's. Either is 0 when the page cannot tell: the height while no card is drawn.
 *
 * The height keeps its fraction of a pixel, which `offsetHeight` rounds away. The padding stands in for each undrawn
 * row at this height, so a rounded one would change the page's height with the number of rows drawn, and Chrome's
 * scrollbar would slip from under the pointer dragging it.
 */
export function shapeOf(list: HTMLElement): Shape {
  const cards = [...list.querySelectorAll<HTMLElement>('.slot')];
  const style = getComputedStyle(list);

  return {
    height:
      cards.length === 0
        ? 0
        : Math.max(...cards.map((card) => card.getBoundingClientRect().height)) + (parseFloat(style.rowGap) || 0),
    columns: style.gridTemplateColumns.split(/\s+/).filter(Boolean).length,
  };
}

/** Where a card is among all of its grid's, counting from 1. */
const placeOf = (slot: Element) => Number(slot.getAttribute('aria-posinset'));

/**
 * How far down the window the card that holds the search covers the results. Only while it is pinned there: in a very
 * short window it scrolls away with the page, so a scroll takes it along with the results rather than under it.
 */
const coveredBySearch = () => {
  const output = document.querySelector('.output');

  return output !== null && getComputedStyle(output).position === 'sticky' ? output.getBoundingClientRect().bottom : 0;
};

/**
 * A grid of `items` that draws only the rows of cards near the window. It measures a card rather than knowing its size,
 * since the stylesheet sizes cards to the column, and measures again whenever the window scrolls or resizes or the
 * items change, which is when the cards near the window can.
 *
 * A `hidden` grid stops measuring, since a hidden list has no rows to measure and would read a card's height as 0 and
 * its columns off an unresolved `repeat(…)`. It keeps the rows it last drew instead, and measures again when it is
 * shown, so it comes back as tall as it was and the page can be scrolled back to where it stood.
 *
 * A new width can change how many columns there are and how tall a row is, and the height of the page above the grid,
 * so the card under the pinned search is put back there. Which card that is has to be known from before the change.
 *
 * All of them are drawn while the page is printed, since paper has no window to be near.
 *
 * A card with the keyboard's focus goes like any other once the window is far enough from it, which would drop the
 * focus to the page and have the next Tab leave the grid. So the focus is handed to a card in the window first.
 */
function Grid<T>({
  items,
  keyOf,
  card,
  label,
  hidden = false,
}: {
  items: readonly T[];
  keyOf: (item: T) => string | number;
  card: (item: T, place: number, of: number) => VNode;
  label: string;
  hidden?: boolean;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const [view, setView] = useState<Lines>({ first: 0, last: FIRST_ROWS, height: 0, columns: COLUMNS });
  const [printing, setPrinting] = useState(false);
  const whole = printing && !hidden;

  // The view on the page, for the listeners below, which outlast the draw that added them.
  const viewRef = useRef(view);
  viewRef.current = view;

  /** What is under the pinned search and how wide the grid was then, or null while the grid starts below that. */
  const anchorRef = useRef<(Anchor & { width: number }) | null>(null);

  const lines = Math.ceil(items.length / view.columns);
  const start = whole ? 0 : Math.min(view.first, Math.max(0, lines - 1));
  const end = whole ? lines : Math.min(lines, Math.max(start + 1, view.last));
  const shown = items.slice(start * view.columns, end * view.columns);

  /**
   * The card with the focus and its place, read before this draw is put on the page, which can take the card away or
   * give it another place. It has to show its focus, as `keepFocus` has it, so that a card pressed with a mouse or a
   * finger is left alone.
   */
  const focused = listRef.current?.querySelector(':focus-visible')?.closest('.slot');
  const held = focused && { slot: focused, place: placeOf(focused) };

  const measure = (least: number) => {
    const list = listRef.current;

    if (list === null || hidden) {
      // Whatever shows the grid again scrolls it to where it should be.
      anchorRef.current = null;

      return;
    }

    const was = viewRef.current;
    const { top, width } = list.getBoundingClientRect();
    const covered = coveredBySearch();
    const anchor = anchorRef.current;
    let goal = top;
    let next = nextLines(was, shapeOf(list), least, top, innerHeight, items.length);

    // The rows are drawn for where the grid is about to be scrolled to.
    if (anchor !== null && anchor.width !== width) {
      goal = covered - downTo(anchor, next);
      next = nextLines(was, next, least, goal, innerHeight, items.length);
    }

    setView(next);

    // The grid is as tall as a new shape makes it only once that is drawn, which measures it again.
    if (next.height === was.height && next.columns === was.columns) {
      if (goal !== top) {
        scrollBy({ top: top - goal });
      }

      const under = anchorAt(covered - goal, next);

      anchorRef.current = under && { ...under, width };
    }
  };

  // The cards a new height or number of columns draws can be taller than those it was measured from. Ahead of the
  // effect below, which goes by where the cards are in the window.
  useLayoutEffect(() => measure(view.height), [view.height, view.columns]);

  // The card in the window nearest the one that had the focus, or nearest the window where the page has gone past the
  // grid. Without scrolling, since the reader is.
  useLayoutEffect(() => {
    if (!held) {
      return;
    }

    const drawn = held.slot.isConnected;
    const from = drawn ? placeOf(held.slot) : held.place;

    if (drawn && hasNeighbours(Math.floor((from - 1) / view.columns), start, end, lines)) {
      return;
    }

    const covered = coveredBySearch();

    const [nearest] = [...(listRef.current?.querySelectorAll('.slot') ?? [])]
      .map((slot) => {
        const { top, bottom } = slot.getBoundingClientRect();

        return {
          slot,
          outside: Math.max(0, covered - top, bottom - innerHeight),
          apart: Math.abs(placeOf(slot) - from),
        };
      })
      .sort((a, b) => a.outside - b.outside || a.apart - b.apart);

    nearest?.slot.querySelector('button')?.focus({ preventScroll: true });
  }, [start, end]);

  useLayoutEffect(() => {
    let frame = 0;

    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => measure(0));
    };

    measure(0);
    addEventListener('scroll', later, { passive: true });
    addEventListener('resize', later);

    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('scroll', later);
      removeEventListener('resize', later);
    };
  }, [items, hidden]);

  useLayoutEffect(() => {
    // The browser lays the page out for paper as soon as `beforeprint` has been heard, so this one draw cannot wait.
    const all = () => {
      const { debounceRendering } = options;

      options.debounceRendering = (draw) => draw();
      setPrinting(true);
      options.debounceRendering = debounceRendering;
    };

    const near = () => setPrinting(false);

    addEventListener('beforeprint', all);
    addEventListener('afterprint', near);

    return () => {
      removeEventListener('beforeprint', all);
      removeEventListener('afterprint', near);
    };
  }, []);

  /*
   * The space the undrawn rows would take, as padding above and below the drawn ones, so the scrollbar and the page
   * under the grid sit where they would with every card drawn. None until a card has been measured.
   */
  const above = start * view.height;
  const below = (lines - end) * view.height;

  return (
    <ul
      ref={listRef}
      class="mons"
      aria-label={label}
      hidden={hidden}
      style={{ paddingTop: `${above}px`, paddingBottom: `${below}px` }}
    >
      {shown.map((item, index) => (
        <Fragment key={keyOf(item)}>{card(item, start * view.columns + index + 1, items.length)}</Fragment>
      ))}
    </ul>
  );
}

/** A group's label as its card and the heading show it. */
const textOf = (label: readonly Word[]) => label.map(({ text }) => text).join(' · ');

/** A group's label as a screen reader is told it, where a mark such as `♂` has a word. */
const spokenOf = (label: readonly Word[]) => label.map(({ spoken: word }) => word).join(', ');

/** How many Pokémon a group holds, as its card and its heading count them. */
const counted = (count: number) => `${count.toLocaleString(LOCALE)} Pokémon`;

/**
 * One group's card, laid out as a Pokémon's: how many it holds in a badge where a favourite's star would be, no CP but
 * the sort figure of its leader, the picture of what the group has in common, the first word of its label as the name
 * and the rest under it where a costume and a background go. A group has no moves, so the two wrap into the room those
 * would take: what tells one group from the next is often the end of a long name. That room is one height whatever is
 * in it, as the grid needs its cards to be. The whole card is the button that opens the group, its label telling a
 * screen reader the count the badge shows and the figure.
 */
function GroupCard({
  group,
  figure,
  sample,
  sprite,
  place,
  of,
  onOpen,
}: {
  group: ResultsGroup;
  figure: Figure | null;
  sample: Row;
  sprite: string | null | undefined;
  place: number;
  of: number;
  onOpen: (card: HTMLElement) => void;
}) {
  const marks = badgesOf(sample);
  const [first, ...rest] = group.label;

  return (
    <li class="slot" aria-posinset={place} aria-setsize={of}>
      <button
        type="button"
        class={sample.lucky ? 'mon group lucky' : 'mon group'}
        aria-label={[
          `${spokenOf(group.label)}: ${counted(group.rows.length)}`,
          ...(figure === null ? [] : [`${figure.label} ${figure.text}`]),
        ].join(', ')}
        title={textOf(group.label)}
        onClick={(event) => onOpen(event.currentTarget)}
      >
        <span class="top">
          <Overlays marks={marks} corner="top-left" />
          <span class="count">{group.rows.length.toLocaleString(LOCALE)}</span>
          <SortedBy figure={figure} />
        </span>
        <Stage marks={marks} sprite={sprite} image={sample.backgroundImage} effect={sample.backgroundEffect} />
        <span class="words">
          <span class="name">{first?.text ?? ''}</span>
          {rest.length > 0 && <span class="extra">{textOf(rest)}</span>}
        </span>
      </button>
    </li>
  );
}

/**
 * The Group button and the list it opens: the fields to group by, ticked in any order and kept in the list's own, since
 * a group is one card whichever field was picked first. The button names what is picked, so the grouping is on screen
 * while the list is shut. A press outside, focus leaving or Escape shuts it, as the top bar's menus do, a press outside
 * doing nothing more on a phone. **(Nothing)** is ticked while no field is, and ticking it unticks them all.
 *
 * The list stays where it opened until it is shut, so the fields can be ticked one after another: each one ticked
 * changes the words on the button and the count in the heading, which moves the button, at some widths to a line of its
 * own.
 *
 * Each field ticked is handed up with the sort as the list opened, for `withGroup` to keep.
 */
export function Grouping({
  view: { group, sort },
  onGroup,
}: {
  view: View;
  onGroup: (group: GroupField[], kept: readonly SortKey[]) => void;
}) {
  /** Where the button's bottom left corner was in the heading as the list opened, or null while it is shut. */
  const [place, setPlace] = useState<{ '--left': string; '--top': string } | null>(null);
  const open = place !== null;
  const kept = useHeld(sort, open);
  const rootRef = useRef<HTMLDivElement>(null);
  const names = GROUP_FIELDS.filter(({ id }) => group.includes(id)).map(({ label }) => label);
  const says = names.length === 0 ? 'Group' : `Group: ${names.join(', ')}`;

  useDismiss(open, () => setPlace(null), rootRef);

  /** Opens the list under the button as it is now, or moves one that is open there. */
  function hangList() {
    const root = rootRef.current;

    setPlace(root && { '--left': `${root.offsetLeft}px`, '--top': `${root.offsetTop + root.offsetHeight}px` });
  }

  // A window of another width can leave no room for the list where it opened, so there it goes back under the button.
  useEffect(() => {
    if (!open) {
      return;
    }

    let width = innerWidth;

    const resized = () => {
      if (innerWidth !== width) {
        width = innerWidth;
        hangList();
      }
    };

    addEventListener('resize', resized);

    return () => removeEventListener('resize', resized);
  }, [open]);

  /** Pressed while it is ticked already, **(Nothing)** stays so: only ticking a field takes its tick off. */
  function ungroup(event: TargetedEvent<HTMLInputElement>) {
    event.currentTarget.checked = true;
    onGroup([], kept);
  }

  return (
    <div class="grouping" ref={rootRef}>
      <button
        type="button"
        class="group-by"
        title={says}
        aria-expanded={open}
        aria-controls="groupFields"
        onClick={() => (open ? setPlace(null) : hangList())}
      >
        {says}
      </button>
      {open && <div {...behindPanel(() => setPlace(null))} />}
      <fieldset id="groupFields" class="group-fields" style={place ?? undefined} hidden={!open}>
        <legend>Group by</legend>
        <label>
          <input type="checkbox" checked={group.length === 0} onChange={ungroup} />
          (Nothing)
        </label>
        {GROUP_FIELDS.map(({ id, label }) => (
          <label key={id}>
            <input
              type="checkbox"
              checked={group.includes(id)}
              onChange={(event) =>
                onGroup(event.currentTarget.checked ? [...group, id] : group.filter((field) => field !== id), kept)
              }
            />
            {label}
          </label>
        ))}
      </fieldset>
    </div>
  );
}

/**
 * The **+** and the list of orders it opens, which shuts as the Group list does and once one is pressed. The arrow keys
 * go round the **+** and the orders, as they do in a list the browser draws, and Escape goes back to the **+**.
 */
function Adding({
  says,
  orders,
  onAdd,
}: {
  says: string;
  orders: readonly { id: Sort; label: string }[];
  onAdd: (by: Sort) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useDismiss(open, () => setOpen(false), rootRef);

  function onKeyDown(event: TargetedKeyboardEvent<HTMLDivElement>) {
    const buttons = [...event.currentTarget.querySelectorAll('button')];
    const at = buttons.findIndex((button) => button === event.target);
    const places: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Escape: 0 };
    const to = places[event.key];

    if (open && to !== undefined) {
      event.preventDefault();
      buttons.at(to % buttons.length)?.focus();
    }
  }

  /**
   * An order pressed leaves the list, so the focus moves to the **+**, or to the key before it where that was the last
   * order and the **+** goes too.
   */
  function add(by: Sort) {
    const next = orders.length > 1 ? rootRef.current : rootRef.current?.previousElementSibling;

    next?.querySelector<HTMLElement>('.turn, .add-key')?.focus();
    setOpen(false);
    onAdd(by);
  }

  return (
    <div ref={rootRef} onKeyDown={onKeyDown}>
      <button
        type="button"
        class="add-key"
        aria-label={says}
        title={says}
        aria-expanded={open}
        aria-controls="sortOrders"
        onClick={() => setOpen((was) => !was)}
      >
        +
      </button>
      {open && <div {...behindPanel(() => setOpen(false))} />}
      <fieldset id="sortOrders" class="sort-orders" hidden={!open}>
        <legend>{says}</legend>
        {orders.map(({ id, label }) => (
          <button key={id} type="button" onClick={() => add(id)}>
            {label}
          </button>
        ))}
      </fieldset>
    </div>
  );
}

/**
 * The sort as a row of pills beside the Group button, one to each key, in the order they apply: each key after the
 * first orders only what the keys before it leave level. Pressing a pill turns its key the other way, its arrow showing
 * which, or on Recent a word, and its ✕ takes it off, but for the default Recent, where there is nothing to take off.
 * **+** adds a key from the orders not in use, `withKey` saying where, but for one that `orders` says would leave the
 * cards as they are.
 *
 * With two keys or more to put in order, each has a grip to move it by, as a filter does. Recent has none, and nothing
 * lands after it: it is always the last key, since nothing after it would order anything.
 *
 * Each press is handed up as a change to the sort there is by then: one straight after typing in the Search box has the
 * box read first, and is not to undo a sort typed there.
 */
export function Sorting({
  sort,
  orders,
  onSort,
}: {
  sort: readonly SortKey[];
  orders: (by: Sort) => boolean;
  onSort: (change: (sort: readonly SortKey[]) => SortKey[]) => void;
}) {
  const unused = SORTS.filter(({ id }) => orders(id) && !sort.some(({ by }) => by === id));
  const fresh = isDefaultSort(sort);
  const movable: readonly Sort[] = sort.map(({ by }) => by).filter((by) => by !== 'recent');

  const moving = useMoving(
    movable,
    (key, spot) => {
      onSort((was) => movedTo(was, ({ by }) => by, key, spot));

      return true;
    },
    sort.length,
  );

  return (
    <div
      ref={moving.grid}
      class={moving.lift === null ? 'sorting' : 'sorting moving'}
      role="group"
      aria-labelledby="sortLabel"
      onTouchMove={moving.still}
    >
      <span id="sortLabel" class="sort-label">
        Sort
      </span>
      {sort.map((key) => {
        const order = sortOf(key.by);
        const { label, ways } = order;
        const way = ways[Number(key.reversed)];
        const other = ways[Number(!key.reversed)];
        const { classes, transform } = standing(moving, key.by);

        return (
          <span
            key={key.by}
            data-key={key.by}
            class={['sort-key', ...classes].join(' ')}
            style={transform === undefined ? undefined : { transform }}
          >
            {movable.length > 1 && movable.includes(key.by) && (
              <Grip moving={moving} of={key.by} label={label} describedBy="sortMoving" />
            )}
            <button
              type="button"
              class="turn"
              aria-label={`${label}: ${way}`}
              title={`${way}. Press for ${other}.`}
              onClick={() => onSort((was) => turned(was, key.by))}
            >
              {'short' in order ? (
                `${label}: ${order.short[Number(key.reversed)]}`
              ) : (
                <>
                  {label}{' '}
                  <span class="arrow" aria-hidden="true">
                    {falling(key) ? '↓' : '↑'}
                  </span>
                </>
              )}
            </button>
            {!fresh && (
              <button
                type="button"
                class="drop"
                aria-label={`Remove ${label}`}
                title={`Remove ${label}`}
                onClick={(event) => {
                  pressAgain(event, '.sort-key .drop');

                  // The default sort has no ✕, so the focus goes to the order itself.
                  keepFocus('.sort-key', 'button:last-child');

                  onSort((was) => was.filter(({ by }) => by !== key.by));
                }}
              >
                ✕
              </button>
            )}
          </span>
        );
      })}
      {unused.length > 0 && (
        <Adding
          says={fresh ? 'Sort by' : 'Then sort by'}
          orders={unused}
          onAdd={(by) => onSort((was) => withKey(was, by))}
        />
      )}
      <p id="sortMoving" class="sr">
        Drag it, or use the arrow keys.
      </p>
      <p class="sr" aria-live="polite">
        {moving.said}
      </p>
    </div>
  );
}

/**
 * A search the game can read that finds the same Pokémon, for a search it cannot, worked out once pressed: it judges
 * terms over every Pokémon, which is too long to spend on each change to the search. It is worked out a slice at a
 * time, with a bar to show how far it has got, and pressing again copies what it found without working it out again.
 * What it found, or is still working out, goes once the Pokémon found change.
 *
 * What draws it puts a `.stand-in` row around it, which in an open group it shares with the way back.
 */
export function StandInCopy({
  rows,
  matches,
  judge,
  search,
}: {
  rows: readonly Row[];
  matches: readonly Row[];
  judge: Judge;

  /** The reader's own search where these are only some of what it finds, for what is copied to keep. */
  search?: Node;
}) {
  const [found, setFound] = useState<{ search: StandIn | null; copied: boolean; press: number } | null>(null);

  // The search being worked out, and how far it has got once it has taken longer than a slice.
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState<number | null>(null);
  const working = useRef<AbortController | null>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const foldRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    setFound(null);
    setBusy(false);
    setShare(null);

    return () => {
      working.current?.abort();
      working.current = null;
    };
  }, [rows, matches]);

  // Where the clipboard refused, the search is opened and selected for the reader to copy themselves, as the hint
  // asks. It is opened here on every refusal rather than by an `open` prop, which Preact writes only when it changes: a
  // reader who folded it after one refusal would otherwise be told to copy a search they cannot see after the next. The
  // box is focused first, since a text box shows its selection and copies it only while focused, and scrolled back to
  // where the search starts once selecting it has scrolled to where it ends.
  useLayoutEffect(() => {
    const box = boxRef.current;

    if (found?.copied === false && box !== null) {
      if (foldRef.current !== null) {
        foldRef.current.open = true;
      }

      box.focus();
      box.setSelectionRange(0, box.value.length);
      box.scrollTop = 0;
    }
  }, [found]);

  async function copy() {
    if (found !== null && found.search !== null) {
      setFound({ search: found.search, copied: await copyText(found.search.query), press: found.press + 1 });

      return;
    }

    if (working.current !== null) {
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    const finding = standInBySlices(rows, matches, judge, { search, onShare: setShare, signal });

    working.current = controller;
    setBusy(true);

    // The clipboard is asked at once, while the press is fresh, and given the search when it lands.
    const copied = await copyWhenReady(finding.then((one) => one?.query ?? null));

    if (signal.aborted) {
      return;
    }

    working.current = null;
    setBusy(false);
    setShare(null);

    try {
      const result = await finding;

      // The button goes where there is none.
      if (result === null) {
        keepFocus('.stand-in', '[role="status"]');
      }

      setFound({ search: result, copied, press: 1 });
    } catch (error) {
      console.error(`stand-in: ${said(error)}`);
    }
  }

  const standIn = found?.search;

  const lasts =
    standIn && goesByAge(standIn.tree)
      ? 'It goes by how long ago each was caught, so use it now and copy it again later.'
      : 'It finds these Pokémon while your storage matches this export.';

  const long = standIn ? lengthNote(standIn.query) : '';

  // The search can run to thousands of characters, so once it is on the clipboard it is folded away, there to look at
  // when asked for. Where the clipboard refused, the layout effect above opens it. It sits in a read-only text box so
  // that Select All, by keys or a phone's menu, takes the search rather than the whole page.
  return (
    <>
      {standIn !== null && (
        <button type="button" class="back" aria-disabled={busy} onClick={copy}>
          Copy a search for these
        </button>
      )}
      {share !== null && <progress value={share} aria-label="Finding a search" />}
      {/*
       * Drawn empty until there is something to say, since a screen reader follows only a region already there, and
       * its words afresh for each press, or copying again would change nothing for one to read out.
       */}
      <span role="status" tabIndex={-1}>
        {found !== null && (
          <span key={found.press}>
            {standIn
              ? [long, `${found.copied ? 'Copied' : copyHint(navigator)}.`, lasts].filter(Boolean).join(' ')
              : 'Could not find a search for exactly these Pokémon.'}
          </span>
        )}
      </span>
      {standIn && (
        <details ref={foldRef}>
          <summary>Show the search</summary>
          <textarea
            ref={boxRef}
            aria-label="Search for these"
            value={standIn.query}
            rows={8}
            readOnly
            spellcheck={false}
          />
        </details>
      )}
    </>
  );
}

/**
 * The day the count is from, once that is over a day ago: the Pokémon caught since are not in the export, so a search
 * for recent ones finds fewer each day. Only the day of an export is known, and one from yesterday may be an hour old.
 */
function asOf(exportedOn: Date | null) {
  const now = new Date();

  return exportedOn !== null && addDays(exportedOn, 2) <= now ? `, as of ${dayOf(exportedOn, now)}` : '';
}

/**
 * How many Pokémon the search could not judge and the cards leave out, and `why`, or nothing for none. A search Copy is
 * off for is not sent to the game, and the stand-in finds the cards alone, so neither finds them.
 */
function NotChecked({ count, why, canCopy }: { count: number; why: string; canCopy: boolean }) {
  if (count === 0) {
    return null;
  }

  return (
    <p class="empty">
      Not checked: {counted(count)} {why}.{' '}
      {canCopy
        ? `Run this search in the game to include ${count === 1 ? 'it' : 'them'}.`
        : `${count === 1 ? "It isn't" : "They aren't"} among these.`}
    </p>
  );
}

/** The three IVs as the game's appraisal draws them, a bar out of 15 each, with the number beside it. */
function Appraisal({ ivs }: { ivs: IVs }) {
  return (
    <>
      <span class="bars">
        {(
          [
            ['Attack', ivs.attack],
            ['Defence', ivs.defense],
            ['HP', ivs.stamina],
          ] as const
        ).map(([name, value]) => (
          <span key={name} class="bar">
            <span class="stat">{name}</span>
            <span
              class={value === 15 ? 'track full' : 'track'}
              role="meter"
              aria-label={name}
              aria-valuemin={0}
              aria-valuemax={15}
              aria-valuenow={value}
            >
              <span class="fill" style={{ width: `${(value / 15) * 100}%` }} />
            </span>
            <span class="value">{value}</span>
          </span>
        ))}
      </span>
    </>
  );
}

/** One row of a section, drawn the way its kind asks. */
function FactValue({ fact }: { fact: Fact }) {
  switch (fact.kind) {
    case 'text':
      return <>{fact.text}</>;
    case 'ivs':
      return <Appraisal ivs={fact.ivs} />;
    case 'moves':
      return (
        <>
          {fact.moves.map(({ name, legacy }, index) => (
            <span key={index} class="move">
              {name}
              {legacy && <em> (legacy)</em>}
            </span>
          ))}
        </>
      );
    case 'pills':
      return (
        <span class="tags">
          {fact.pills.map((pill) => (
            <span key={pill} class="tag">
              {pill}
            </span>
          ))}
        </span>
      );
    case 'lines':
      return (
        <>
          {fact.lines.map((line, index) => (
            <span key={index} class="line">
              {line}
            </span>
          ))}
        </>
      );
  }
}

/**
 * What the detail dialog shows of one Pokémon: its card drawn large at the top, between the arrows that step through
 * the results, then everything else the export holds of it, section by section. `place` is where its card is among the
 * `of` there are, counted from 1, or 0 where a new search has left it out of them.
 *
 * The name, the CP and the place are live, so a screen reader is told which Pokémon a step came to. The next card is
 * often another of the same species, whose name is no change, and can have the same CP too, but never the same place.
 */
export function Detail({
  row,
  sprite,
  step,
  place,
  of,
}: {
  row: Row;
  sprite: string | null;
  step: (by: number) => void;
  place: number;
  of: number;
}) {
  const first = place <= 1;
  const last = place === 0 || place === of;
  const marks = badgesOf(row);
  const prevRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  /*
   * A step to either end disables the arrow just pressed, which drops the focus out of the dialog and the arrow keys
   * with it, so it is handed to the other arrow, as the Pokédex's dialog does. With one Pokémon left both are disabled,
   * and Close takes it.
   */
  useEffect(() => {
    const dialog = prevRef.current?.closest('dialog');

    if (!isFocusLost() || !dialog?.open) {
      return;
    }

    if (first && last) {
      dialog.querySelector<HTMLButtonElement>('.close')?.focus();
    } else {
      (last ? prevRef : nextRef).current?.focus();
    }
  }, [row.index, first, last]);

  return (
    <>
      <div class={row.lucky ? 'mon head lucky' : 'mon head'}>
        <span class="top">
          <Overlays marks={marks} corner="top-left" />
          <span class="cp" aria-live="polite" aria-atomic="true">
            <small>CP</small> {row.cp}
          </span>
          {row.favourite && STAR}
        </span>
        <div class="hero">
          <button
            ref={prevRef}
            type="button"
            class="step prev"
            aria-label="Previous Pokémon"
            disabled={first}
            onClick={() => step(-1)}
          >
            ‹
          </button>
          <Stage
            marks={marks}
            sprite={sprite}
            clouds={cloudsOver(row, sprite)}
            image={row.backgroundImage}
            effect={row.backgroundEffect}
          />
          <button
            ref={nextRef}
            type="button"
            class="step next"
            aria-label="Next Pokémon"
            disabled={last}
            onClick={() => step(1)}
          >
            ›
          </button>
        </div>
        <h2 id="monName" aria-live="polite">
          {shownName(row)}
        </h2>
        {row.lucky && <p class="lucky-word">Lucky</p>}
        <p class="place" aria-live="polite">
          {place > 0 && `${place.toLocaleString(LOCALE)} of ${of.toLocaleString(LOCALE)}`}
        </p>
      </div>

      {sectionsOf(row).map(({ title, facts }) => (
        <section key={title} class="facts-section">
          <h3>{title}</h3>
          <dl>
            {facts.map((fact) => (
              <Fragment key={fact.label}>
                <dt>{fact.label}</dt>
                <dd class={fact.kind}>
                  <FactValue fact={fact} />
                </dd>
              </Fragment>
            ))}
          </dl>
        </section>
      ))}
    </>
  );
}

/**
 * The group open, by its key, how far down the window its card sat when it was pressed and the address then, or that of
 * a search put in place of the one it was opened in. `since` is when the document it was opened in was loaded, by
 * `performance.timeOrigin`, which a reload changes.
 */
interface OpenGroup {
  key: string;
  top: number;
  over: string;
  since: number;
}

/** The fields an address of Search groups its results by, as one string. */
const groupingAt = (hash: string) => {
  const state = fromFragment(fromHash(hash).query);

  return (state.said.group ?? state.chosen.group).join(',');
};

/** What the current history entry has open: a Pokémon's detail, by the id the entry holds, and a group. */
function openInEntry() {
  const { mon, group = null } = (history.state ?? {}) as { mon?: unknown; group?: OpenGroup | null };

  return { mon: typeof mon === 'string' ? { id: mon } : null, group };
}

/**
 * The results of `tree` against the export the 📱 panel holds, laid out as `view` says. `folded` and `onFold` hand the
 * fold in from the page, so the collapsed set carried on storage covers both foldable Search panels through the one
 * key — the Filters heading reads and writes it the same way. Only the match-count path is foldable: the empty and
 * unchecked paths carry a single line each, so there is nothing a fold could usefully hide.
 *
 * The grouping and the sort are the page's state, since the link carries them; `onGroup` and `onSort` hand a change
 * back up. Which group is open is this panel's alone.
 */
export function Results({
  query,
  tree,
  filters,
  view,
  onGroup,
  onSort,
  folded,
  onFold,
  local,
  canCopy,
  onPast,
  rows,
  data,
  judge,
}: {
  /** The query the search is linked as, which changes whenever the reader changes what the address holds of it. */
  query: string;
  tree: Node;
  filters: Lookup;
  view: View;

  /**
   * The export's Pokémon, each with its country, which the store's lack, the game data the export was read against and
   * the judge over them, which the page's box asks too.
   */
  rows: readonly Row[] | null;
  data: GameData | null;
  judge: Judge | null;

  /**
   * Whether the search holds a function only the export can answer, so Copy is off and a stand-in is offered. An open
   * results group is offered one whatever the search holds.
   */
  local: boolean;

  /** Whether Copy is on, and so whether to send the reader to the game with the search. */
  canCopy: boolean;
  onGroup: (group: GroupField[], kept: readonly SortKey[]) => void;
  onSort: (change: (sort: readonly SortKey[]) => SortKey[]) => void;
  folded: boolean;
  onFold: () => void;

  /**
   * Told how to bring the results' heading back once it has gone up out of sight, and null once it is back, for the
   * page to offer that where the reader can see it.
   */
  onPast: (back: (() => void) | null) => void;
}) {
  const { exportedOn, madeUp, status, restoring, unread } = useInventory();
  const button = useReadButton();
  const canConnect = useCanConnect();
  const [icons, setIcons] = useState<Icons>({});
  const { group, sort } = view;
  const grouped = group.length > 0;
  const held = rows !== null;

  /*
   * The group open. A key rather than the group or its place, since every new search or order builds the groups afresh
   * and can move the open one while it is open, and where its card sat, so going back to the groups lands on that card.
   * `cameFrom` is the group being gone back from, until its card is found, and `inEntry` the one the current history
   * entry holds, for once the reader has left that.
   */
  const { mon: detailed, group: entered } = openInEntry();
  const returns = detailed !== null || entered?.since === performance.timeOrigin;
  const [openGroup, setOpenGroup] = useKept('openGroup', returns ? entered : null);
  const openKey = openGroup?.key ?? null;
  const cameFrom = useRef<OpenGroup | null>(null);
  const inEntry = useRef(entered);
  const sectionRef = useRef<HTMLElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  /*
   * The species' pictures. The cards are drawn without waiting for them, as the Pokédex's are: until they land, a card
   * drawn as its species asks for the name its dex number derives, which is right for most of the dex.
   */
  useEffect(() => {
    if (held) {
      pokemonIcons().then(setIcons, (error: unknown) =>
        console.error(`${POKEMON_ICONS}: ${said(error)} — some cards will show no picture`),
      );
    }
  }, [held]);

  const spriteOf = useMemo(() => (data ? sprites(data, icons) : null), [data, icons]);

  /*
   * The search with each `filter(…)` in it replaced by what the filter holds, so the cards are what Copy finds. It is
   * worked out on every render, as the page reads the filters afresh and a save changes what one holds, and the
   * results only again where it comes out different.
   */
  const asked = JSON.stringify(expanded(tree, filters));
  const searched = useMemo(() => JSON.parse(asked) as Node, [asked]);
  const found = useMemo(() => (rows && judge ? resultsOf(searched, rows, judge) : null), [searched, rows, judge]);
  const matches = useMemo(() => (found && 'matches' in found ? found.matches : null), [found]);
  const groups = useMemo(() => (matches && grouped ? groupsOf(matches, group, sort) : null), [matches, group, sort]);
  const looks = useMemo(() => drawnBy(matches ?? [], group), [matches, group]);
  const ungrouped = useMemo(() => (matches && !grouped ? sorted(matches, sort) : []), [matches, grouped, sort]);
  const opened = groups?.find(({ key }) => key === openKey) ?? null;

  /*
   * The Pokémon whose detail is open, and the cards its arrows step through: the open group's, or every match where the
   * cards are not grouped. A new read of the export makes every row afresh, so it is found again among them. A new
   * search can take it out of the cards while it is open, which leaves it showing with nowhere to step.
   */
  const [openMon, setOpenMon] = useState<OpenMon | null>(() => openInEntry().mon);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cards = opened?.rows ?? (groups === null ? ungrouped : []);
  const shown = openMon === null || rows === null ? null : foundAgain(openMon, rows);
  const at = shown === null ? -1 : cards.indexOf(shown);

  /** Where the Pokémon last shown is among the cards, for handing its card the focus once its detail has closed. */
  const lastAt = useRef(-1);

  /**
   * Shuts the group other than by the reader going back from it. The history entry added for it goes with it, or stays
   * as an ordinary one where the search or its layout has changed, since going back would undo that.
   */
  function dropGroup() {
    const { mon, group: shut } = openInEntry();

    setOpenGroup(null);

    if (shut === null || mon !== null) {
      return;
    }

    if (isOpened() && location.hash === shut.over) {
      history.back();
    } else {
      history.replaceState(null, '');
      inEntry.current = null;
    }
  }

  const fields = group.join(',');
  const grouping = useRef(fields);

  // A search put in place of another, as by Clear, has a history entry of its own. It takes the group that is still
  // open, for Back from a Pokémon's details to return to. Not an entry gone back to, of which `inEntry` has heard.
  useEffect(() => {
    const added = inEntry.current !== null && openInEntry().group === null;

    if (added && openGroup !== null && fields === grouping.current) {
      const carried = { ...openGroup, over: location.hash };

      setOpenGroup(carried);
      inEntry.current = carried;
      history.replaceState({ group: carried }, '');
    }
  }, [query]);

  // A new grouping is a new set of groups, none of them the one open. The page opens with the one Back returns to, and
  // one that Back or Forward brings along with its own grouping stays open too.
  useEffect(() => {
    if (fields !== grouping.current) {
      grouping.current = fields;

      if (inEntry.current === null || groupingAt(inEntry.current.over) !== fields) {
        dropGroup();
      }
    }
  }, [fields]);

  // A new search keeps the group open while it still finds some of it, and shuts it once it finds none. Not before the
  // page has the search of an entry Back or Forward has just come to.
  useEffect(() => {
    if (found !== null && openKey !== null && opened === null && location.hash === toHash('search', query)) {
      dropGroup();
    }
  }, [found, openKey, opened]);

  // A reload lands on the groups, so there the entry of the group that was open goes too.
  useEffect(() => {
    if (openGroup === null) {
      dropGroup();
    }
  }, []);

  /**
   * How far down the window the top of the panel is, and where it is with the reader at its start: below the card that
   * holds the search, which would otherwise cover the heading, and the gap the page leaves under it, read off the page
   * rather than copied out of the stylesheet.
   */
  function whereTop() {
    const section = sectionRef.current;
    const gap = section?.parentElement ? parseFloat(getComputedStyle(section.parentElement).rowGap) || 0 : 0;

    return { top: section?.getBoundingClientRect().top ?? 0, start: coveredBySearch() + gap };
  }

  /** Scrolls the top of the panel into view, where the reader is past it. */
  function toStart() {
    const { top, start } = whereTop();

    if (top < start) {
      scrollBy({ top: top - start });
    }
  }

  /*
   * Whether the heading is above what can be seen of the results. Looked at as the page scrolls rather than by an
   * `IntersectionObserver`, whose margin would have to follow the height of the card pinned over them.
   */
  const headed = matches !== null && spriteOf !== null;

  useEffect(() => {
    const label = sectionRef.current?.querySelector('#resultsLabel');

    if (!headed || !label) {
      return;
    }

    const back = () => {
      keepFocus('#resultsLabel button');
      toStart();

      // The browser may send the scroll event only after `keepFocus` has looked for a button that is gone.
      look();
    };

    const look = () => onPast(label.getBoundingClientRect().bottom <= coveredBySearch() ? back : null);

    look();
    addEventListener('scroll', look, { passive: true });
    addEventListener('resize', look);

    return () => {
      removeEventListener('scroll', look);
      removeEventListener('resize', look);
      onPast(null);
    };
  }, [headed]);

  // The card that holds the search grows as the text in it turns back into pills, and Chrome and Firefox then keep the
  // results where they were in the window, their heading now under the card. So a heading that was in sight is brought
  // back into it.
  useEffect(() => {
    const search = headed ? document.querySelector('.output') : null;

    if (search === null) {
      return;
    }

    let { height } = search.getBoundingClientRect();

    const size = new ResizeObserver(() => {
      const { top, start } = whereTop();
      const grown = search.getBoundingClientRect().height - height;

      height += grown;

      // Where they started before is worked back from where they do now, since a scroll can have moved it meanwhile.
      // Scrolled to the start, they can be a fraction of a pixel short of it.
      if (top >= start - grown - 1) {
        toStart();
      }
    });

    size.observe(search);

    return () => size.disconnect();
  }, [headed]);

  // A new search opens at its first result. By the search and not what it finds, which the export being read again can
  // change under a reader part-way down.
  const lastAsked = useRef(asked);

  useLayoutEffect(() => {
    if (asked !== lastAsked.current) {
      lastAsked.current = asked;
      toStart();
    }
  }, [asked]);

  /*
   * Opening a group brings the top of the panel into view, the group's few cards sitting where the first groups did,
   * and puts focus on the way back, the card pressed being gone. Going back puts the group's card where it sat in the
   * window and focus on it again, once the grid has drawn it. Its row is worked out from where the group is in the list
   * now and the grid's rows as they are now, so a new order, search or width while it was open still finds it. The grid
   * draws by where the window is, so it draws the card a frame or two after the scroll that brings it back, and a grid
   * whose rows changed while hidden is the right height only once it has drawn again, so the scroll is checked each of
   * those frames. A group shut by a new grouping or a search that no longer finds it has no card to go back to, so the
   * page stays where it is.
   */
  useLayoutEffect(() => {
    const back = cameFrom.current;

    cameFrom.current = null;

    if (openKey !== null) {
      backRef.current?.focus({ preventScroll: true });
      toStart();

      return;
    }

    const index = back === null ? -1 : (groups?.findIndex(({ key }) => key === back.key) ?? -1);
    const list = sectionRef.current?.querySelector<HTMLElement>('ul.mons') ?? null;

    if (back === null || index < 0 || list === null) {
      return;
    }

    const reveal = () => {
      const { height, columns } = shapeOf(list);

      if (height > 0 && columns > 0) {
        scrollBy({ top: list.getBoundingClientRect().top + Math.floor(index / columns) * height - back.top });
      }
    };

    reveal();

    let frame = 0;

    const settle = (tries: number) => {
      frame = requestAnimationFrame(() => {
        reveal();

        const card = list.querySelector<HTMLElement>(`li[aria-posinset="${index + 1}"] button`);

        if (card !== null) {
          card.focus({ preventScroll: true });
        } else if (tries > 1) {
          settle(tries - 1);
        }
      });
    };

    settle(4);

    return () => cancelAnimationFrame(frame);
  }, [openKey]);

  // A search that can no longer list Pokémon has none to show the detail of, and a new read may lack the one open.
  useEffect(() => {
    if (found !== null && (matches === null || shown === null)) {
      setOpenMon(null);
    }
  }, [found, matches, shown]);

  // An open group and the detail each have a history entry of their own, so that Back closes them one at a time.
  useEffect(() => {
    const moved = () => {
      const entry = openInEntry();
      const left = inEntry.current;

      inEntry.current = entry.group;

      // Back to the groups, and not on to another page. The search or the sort can have changed since the group was
      // opened, which shutting it is not to undo.
      if (entry.group === null && left !== null && groupingAt(location.hash) === groupingAt(left.over)) {
        cameFrom.current = left;

        if (location.hash === left.over) {
          carryAddress();
        }
      }

      setOpenMon(entry.mon);
      setOpenGroup(entry.group);
    };

    addEventListener('popstate', moved);

    return () => removeEventListener('popstate', moved);
  }, []);

  // After a reload the entry can have a Pokémon open that is not drawn until an export with it has been read. A search
  // changed before then leaves that Pokémon behind and keeps the entry, or closing the detail would go back from it and
  // lose the search. A layout effect, so that it is done before a card pressed straight after typing opens.
  const queried = useRef(query);

  useLayoutEffect(() => {
    if (query !== queried.current && openMon !== null && !dialogRef.current?.open) {
      history.replaceState(null, '');
      inEntry.current = null;
      setOpenMon(null);
    }

    queried.current = query;
  }, [query]);

  // A detail closed any other way than by Back takes its entry off.
  useEffect(() => {
    if (openMon === null && openInEntry().mon !== null) {
      history.back();
    }
  }, [openMon]);

  /*
   * The dialog is opened and shut from the state rather than beside it, as the Pokédex's is, so Escape, Close and a
   * press on the backdrop all come down to the state going back to none. The matches matter too, since a page returned
   * to with a Pokémon open draws no dialog until it has them.
   */
  useEffect(() => {
    const dialog = dialogRef.current;

    if (dialog === null) {
      return;
    }

    if (shown !== null) {
      lastAt.current = at;
    }

    if (shown !== null && !dialog.open) {
      dialog.showModal();

      // A dialog shut and opened again is still scrolled to where the last one was left.
      dialog.scrollTop = 0;
    } else if (shown === null && dialog.open) {
      dialog.close();
    }
  }, [shown, matches]);

  /** The grid of Pokémon cards on screen: the open group's, or the ungrouped matches. */
  const shownGrid = () => sectionRef.current?.querySelector<HTMLElement>('ul.mons:not([hidden])') ?? null;

  /**
   * Scrolls the page behind the dialog so the card `place` in the grid is in view, so closing the dialog lands where
   * the reader stepped to. The grid draws only the rows near the window, so the card may not be drawn yet: where it
   * goes is worked out from its row and the row height instead.
   */
  function bringIntoView(place: number) {
    const list = shownGrid();

    if (list === null) {
      return;
    }

    const { height, columns } = shapeOf(list);

    if (height === 0 || columns === 0) {
      return;
    }

    const top = list.getBoundingClientRect().top + Math.floor(place / columns) * height;
    const covered = coveredBySearch();

    if (top < covered || top + height > innerHeight) {
      scrollBy({ top: top - (covered + innerHeight - height) / 2 });
    }
  }

  // A new read can move the open Pokémon's card a long way in the list, so the page behind the dialog goes with it.
  useEffect(() => {
    if (at !== -1) {
      bringIntoView(at);
    }
  }, [rows]);

  function enterGroup(key: string, card: HTMLElement) {
    const { top } = card.getBoundingClientRect();
    const pressed = { key, top, over: location.hash, since: performance.timeOrigin };

    setOpenGroup(pressed);
    inEntry.current = pressed;
    addOpened({ group: pressed });
  }

  function leaveGroup() {
    cameFrom.current = openGroup;

    if (isOpened()) {
      setOpenGroup(null);
      history.back();
    } else {
      dropGroup();
    }
  }

  function openDetail(row: Row) {
    setOpenMon(row);
    addOpened({ mon: row.id, group: openGroup });
  }

  /** Step to the neighbouring card, so the arrows walk the cards in the order the reader sees them. */
  function step(by: number) {
    const to = stepFrom(at, by, cards.length);
    const target = to === null ? undefined : cards[to];

    if (to !== null && target) {
      setOpenMon(target);
      replaceOpened({ mon: target.id, group: openGroup });
      bringIntoView(to);
    }
  }

  /**
   * Hands the focus back to the card of the Pokémon last shown, which after stepping is not the one pressed, once the
   * grid has drawn it: it draws by where the window is, so a card scrolled to is drawn a frame or two later.
   */
  function refocus(place: number) {
    const find = (tries: number) => {
      requestAnimationFrame(() => {
        const card = shownGrid()?.querySelector<HTMLElement>(`li[aria-posinset="${place + 1}"] button`) ?? null;

        if (card !== null) {
          card.focus({ preventScroll: true });
        } else if (tries > 1) {
          find(tries - 1);
        }
      });
    };

    find(4);
  }

  if (rows === null || found === null || spriteOf === null) {
    return (
      <section class="results" aria-label="Your Pokémon" tabIndex={-1}>
        {unread !== null && !held ? (
          <UnreadExport button="back" focus=".results" />
        ) : (
          <p class="empty">
            {held || status.state === 'reading' || restoring ? (
              'Reading your Pokémon…'
            ) : button !== null ? (
              `No export open yet. Press ${button} in 📱 in the top bar to read your Pokémon.`
            ) : (
              <>
                No export open yet. {canConnect ? 'Connect your phone or open' : 'Open'} your PGSharp export with 📱 in
                the top bar to see which of your Pokémon match.
              </>
            )}
          </p>
        )}
      </section>
    );
  }

  /*
   * The same heading as the count, so the live region a screen reader is following stays the one element and reads the
   * refusal out as it would a new count.
   */
  if ('unchecked' in found) {
    const pills = EITHER.format(new Set(found.unchecked.map(leafLabel)));

    return (
      <section class="results" aria-labelledby="resultsLabel" tabIndex={-1}>
        <div class="results-head">
          <h2 id="resultsLabel" aria-live="polite">
            Can't check {pills} against your export
          </h2>
        </div>
        {whyUnchecked(found.unchecked, tree, filters).map((why) => (
          <p key={why} class="empty">
            {why}
          </p>
        ))}
        {canCopy && <p class="empty">Run this search in the game instead.</p>}
        {local && (
          <p class="empty">
            Neither your export nor the game can run all of this search. To run it in the game, take out{' '}
            {listedNames(clausesOf(searched).localOnly)}.
            {atomsIn(searched).some(({ name }) => name === 'caught') && ' Age can take the place of the catch date.'}
          </p>
        )}
      </section>
    );
  }

  const matching = `${found.matches.length.toLocaleString(LOCALE)} of ${rows.length.toLocaleString(LOCALE)} match`;
  const total = `${matching}${madeUp ? ', from the demo' : asOf(exportedOn)}`;

  // A stand-in is offered for the Pokémon of an open group, which no search Copy writes finds alone, and for those of a
  // search Copy is off for. Not for none of them, nor for all, which the empty search already finds.
  const wanted = opened?.rows ?? found.matches;
  const offered = !folded && (local || opened !== null) && wanted.length > 0 && wanted.length < rows.length;
  const groupCount =
    groups === null ? null : `${groups.length.toLocaleString(LOCALE)} ${groups.length === 1 ? 'group' : 'groups'}`;
  const headingOf = (count: string) =>
    opened === null
      ? [count, groupCount].filter(Boolean).join(' · ')
      : `${textOf(opened.label)} · ${counted(opened.rows.length)}`;
  const heading = headingOf(total);
  const listed: readonly (Row | ResultsGroup)[] = opened?.rows ?? groups ?? ungrouped;

  // Over the Pokémon of an open group the sort goes without a key they are all alike by, as those of one species are by
  // Pokédex: a press on it would move none of them, and turn round the groups the reader goes back to.
  const orders = (by: Sort) => (opened === null ? groups !== null || by !== 'count' : tellsApart(opened.rows, by));
  const shownSort = opened === null ? sortKeys(sort, groups !== null) : sortInGroup(sort, orders);

  // A Pokémon's card shows its CP whatever the sort.
  const besideCp = shownSort.filter(({ by }) => by !== 'cp');

  return (
    <section ref={sectionRef} class="results" aria-labelledby="resultsLabel" tabIndex={-1}>
      <div class="results-head">
        {/*
         * The count sits inside a button so the whole heading row is the fold control, matching the Filters panel
         * above. `aria-live` stays on the `<h2>`, so a screen reader still reads the new count out even while the grid
         * is folded — a reader editing the query can tell what a change does without unfolding.
         */}
        <h2 id="resultsLabel" aria-live="polite">
          <button type="button" class="fold" aria-controls="resultsBody" aria-expanded={!folded} onClick={onFold}>
            {heading}
          </button>
        </h2>
        {/*
         * The grouping and the sort only arrange the cards, so they are hidden with them: visible without a grid to
         * arrange, they would look like controls that do nothing.
         */}
        {!folded && (
          <div class="arrange">
            <Grouping view={view} onGroup={onGroup} />
            {/* Recent tells any two Pokémon apart, so it orders nothing only in a group of one. */}
            {orders('recent') && (
              <Sorting
                sort={shownSort}
                orders={orders}
                onSort={(change) => onSort(opened === null ? change : (was) => changedInGroup(was, orders, change))}
              />
            )}
            {matches !== null && matches.length > 0 && (
              <SavePicture
                listed={listed}
                cardOf={(one) => {
                  if (!('rows' in one)) {
                    // By its species, as its nickname is the reader's own.
                    const name = shownName({ ...one, nickname: null });

                    return pictured(one, spriteOf(one), { number: `CP ${one.cp}`, name, extra: extraOf(one) });
                  }

                  const sample = sampleOf(one, looks);
                  const [first, ...rest] = one.label;

                  return pictured(sample, hasPicture(one, looks) ? spriteOf(sample) : undefined, {
                    number: `×${one.rows.length.toLocaleString(LOCALE)}`,
                    name: first?.text ?? '',
                    extra: textOf(rest),
                  });
                }}
                title={headingOf(counted(matches.length))}
                uncounted={opened === null ? groupCount : null}
                exportedOn={exportedOn}
              />
            )}
          </div>
        )}
      </div>

      {/* Outside the fold, since a reader counting on the cards needs these whether or not they are shown. */}
      <NotChecked count={found.unknown.length} why="the site doesn't know yet" canCopy={canCopy} />
      <NotChecked
        count={found.hiddenPower.length}
        why="with Hidden Power, as your export doesn't say its type"
        canCopy={canCopy}
      />

      {offered && opened === null && judge !== null && (
        <div class="stand-in offer">
          <StandInCopy rows={rows} matches={wanted} judge={judge} />
        </div>
      )}

      {/*
       * The grid is not rendered while folded — rather than kept in the DOM under `hidden` — because its virtualiser
       * measures card height through `getBoundingClientRect` and column count off `grid-template-columns`. A hidden
       * grid gives a height of 0 (plus the computed row gap) and an unresolved `repeat(N, …)` that splits into three
       * tokens, so a measurement taken while folded commits a degenerate view — short rows, three columns — and nothing
       * re-measures on unfold (no scroll or resize fires, the layout effect's deps do not change). Unmounting and
       * remounting the grid on the fold gives it a fresh layout effect that reads real dimensions every time. The
       * body `<div>` stays with its id so `aria-controls="resultsBody"` keeps pointing at a real node.
       *
       * Each grid is keyed by what it holds, so moving between the groups and a group's Pokémon starts the one arrived
       * at from the top rather than from where the other was scrolled to. The groups' grid stays mounted, hidden, while
       * a group is open: remounted, it would start short, with no card measured, and the scroll back to a group far
       * down the list would stop at the bottom of that short page. Hidden, it keeps the rows it last drew and measures
       * again once it is shown.
       */}
      <div id="resultsBody" hidden={folded}>
        {!folded && opened !== null && (
          <>
            <div class="way-back stand-in offer">
              <button ref={backRef} type="button" class="back" onClick={leaveGroup}>
                ← All groups
              </button>
              {offered && judge !== null && (
                <StandInCopy rows={rows} matches={wanted} judge={judge} search={searched} />
              )}
            </div>
            <Grid
              key="opened"
              items={opened.rows}
              keyOf={(row) => row.index}
              card={(row, place, of) => (
                <Card
                  row={row}
                  figure={sortedBy(row, besideCp)}
                  sprite={spriteOf(row)}
                  place={place}
                  of={of}
                  onOpen={(event) => {
                    // A double click on the group's card would otherwise open the Pokémon now in its place as well.
                    if (!isRepeated(event)) {
                      openDetail(row);
                    }
                  }}
                />
              )}
              label={textOf(opened.label)}
            />
          </>
        )}
        {!folded && groups !== null && (
          <Grid
            key="groups"
            hidden={opened !== null}
            items={groups}
            keyOf={({ key }) => key}
            card={(one, place, of) => {
              const sample = sampleOf(one, looks);

              return (
                <GroupCard
                  group={one}
                  figure={sortedBy(one.leader, sort)}
                  sample={sample}
                  sprite={hasPicture(one, looks) ? spriteOf(sample) : undefined}
                  place={place}
                  of={of}
                  onOpen={(card) => enterGroup(one.key, card)}
                />
              );
            }}
            label="Groups"
          />
        )}
        {!folded && groups === null && (
          <Grid
            key="matches"
            items={ungrouped}
            keyOf={(row) => row.index}
            card={(row, place, of) => (
              <Card
                row={row}
                figure={sortedBy(row, besideCp)}
                sprite={spriteOf(row)}
                place={place}
                of={of}
                onOpen={() => openDetail(row)}
              />
            )}
            label="Matches"
          />
        )}
      </div>

      {/*
       * One dialog, filled in for whichever Pokémon is open. A modal <dialog> brings the focus trap and Escape to
       * close. Focus opens on Close rather than on the first button, which is the step back and not where a reader who
       * has just picked a Pokémon means to be.
       */}
      <dialog
        ref={dialogRef}
        class="modal mon-detail"
        aria-labelledby="monName"
        onKeyDown={(event) => stepByArrow(event, step)}
        {...closeOnBackdrop}
        onClose={() => {
          setOpenMon(null);

          if (lastAt.current !== -1) {
            refocus(lastAt.current);
          }
        }}
      >
        {shown !== null && (
          <>
            <div class="body">
              <Detail row={shown} sprite={spriteOf(shown)} step={step} place={at + 1} of={cards.length} />
            </div>
            <div class="buttons">
              {shown.dex !== null && (
                <a class="dex-link" href={pokedexLink(shown.dex)}>
                  Open in Pokédex
                </a>
              )}
              <button type="button" class="confirm close" autofocus onClick={() => dialogRef.current?.close()}>
                Close
              </button>
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}
