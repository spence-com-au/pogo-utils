/**
 * A party card's moves, off the game's own screens: tapping a card on the party screen opens the Pokémon selection
 * screen, to swap the card's Pokémon for another, and holding a Pokémon there shows a panel of its types, HP, fast move
 * and charged moves for as long as it is held. The release selects nothing, and CANCEL leaves the party as it was.
 *
 * The selection screen lists the whole storage in the order it was last sorted, opened at the top, so the Pokémon
 * tapped is in view only where it is near the top. It is searched for instead, by the species and CP its card shows,
 * and is the cell tinted pink: the card being swapped. The rest of the party is tinted green, and anything else the
 * search finds is white. The game keeps a search for the screen's next opening, so one seen to take is cleared before
 * CANCEL, and one OCR did not see take is cleared by keys before the next is typed.
 *
 * Positions are widths from the anchor each is pinned to, as `layout.mts` places them, measured on a Pixel 8 Pro's
 * full-size screenshots: the header, search field and grid pinned to the top, CANCEL to the foot.
 */

import { closest, fielded, type Form, type GameData, type Move } from '../../core/game-master.mts';
import { around, BOTTOM, down, place, tall, TOP, type Area, type Point, type Size } from '../../core/layout.mts';
import { readMoves, type Moves } from '../../core/moves.mts';
import { fold, ocr, type Line } from '../../core/ocr.mts';
import { crop, rgb, type Image } from '../../core/png.mts';
import { FINGER, onParty, SAMPLE } from './menus.mts';
import type { CardMoves } from './party.mts';
import { formsOf, isMegaMove } from './strategy.mts';

/** The search field, tapped right of its middle, which is inside it whether or not a search has drawn `<` before it. */
const SEARCH: Point = [0.556, 0.536];

/** The ⊗ at the search field's right end, drawn once a search is in force, which clears it. */
const CLEAR: Point = [0.92, 0.536];

/** CANCEL, left of DONE at the foot of the screen. */
const CANCEL: Point = [0.278, -0.1558];

/**
 * Whether `lines`, OCR of a whole screenshot, are the selection screen's: `POKÉMON` over the grid, read as `pokemon`,
 * and `CANCEL` at the foot. DONE is no help, being white on the green, which OCR reads as nothing.
 */
export function isSelection(lines: readonly Line[]): boolean {
  const words = new Set(lines.map((line) => fold(line.text)));

  return words.has('pokemon') && words.has('cancel');
}

/** Whether a search is in force: the toggle that shows each result's evolutionary line is drawn only then. */
export const searched = (lines: readonly Line[]) =>
  lines.some((line) => fold(line.text).includes('show evolutionary line'));

/**
 * How far above the CP a card shows its Pokémon's own may be, which the game searches by. Master League draws one past
 * level 50 as it would be at 50, under "A Pokémon's CP has been adjusted for this league": on a Pixel 11 Pro XL on
 * 2026-12-31, a best buddy Mega Mewtwo Y at Super Max shown at 7267 was found by `cp7441` alone, its CP at level 52.
 *
 * CP goes by the square of the level's multiplier, 0.8403 at 50 and 0.8503 at 52, so that is 1.0239 times the CP at 50
 * for any Pokémon. The rest is headroom for the CP shown being rounded down: 1.024 can end 1 short, as at 375, and
 * 1.025 does at no CP from 10 to 10,000.
 */
const BOOSTED = 1.025;

/**
 * What to search for to find the card of the species numbered `dex` at `cp`: `376&cp3986-4086` for Metagross, up to
 * `BOOSTED` of it, or the CP alone where the species was not read. A dex number finds the species alone, where its name
 * would find nicknames too, and is a term for every species, Ho-Oh's and Mr. Mime's as much as Metagross's. The CP
 * alone can find a crowd, a Great League storage holding many at CP 1500, so it is searched for as shown.
 */
export const query = (dex: number | undefined, cp: number) =>
  dex === undefined ? `cp${cp}` : `${dex}&cp${cp}-${Math.ceil(cp * BOOSTED)}`;

/**
 * The grid: three columns centred across the screen, rows of cells from 0.715 widths down from the top, a row every
 * 0.361 widths, each cell 0.339 tall. The CP lines of the first rows were read at 0.326, 0.488, 0.651 and 0.813 of the
 * Pixel 8 Pro's height with a search in force and without, so the grid starts in the same place either way.
 */
const COLUMNS = [0.185, 0.5, 0.815];
const GRID_TOP = 0.715;
const ROW = 0.361;
const CELL = 0.339;

/** Where the white bar holding CANCEL and DONE begins, in widths above the foot, which no cell is read below. */
const BAR = -0.267;

/**
 * Where a cell's tint is sampled: left of its centre, clear of the Pokémon drawn there, at three heights down it, since
 * an overlay at the screen's left edge — PGSharp's star, at about 1.1 widths down — can cover one of them.
 */
const TINT_X = 0.125;
const TINT_YS = [0.1, 0.17, 0.24];

/** The pink of the card being swapped, 255/228/228 on every capture, against 228/246/218 for the rest of the party. */
const isPink = ([r, g, b]: readonly [number, number, number]) =>
  r >= 245 && Math.abs(g - 228) <= 12 && Math.abs(b - 228) <= 12;

/** Where to hold the cell tinted pink, the card being swapped, at its centre; `undefined` where none is in view. */
export function pinkCell(image: Image): Point | undefined {
  const bar = down(BAR, BOTTOM, image);

  for (let row = 0; down(GRID_TOP + row * ROW + CELL, TOP, image) <= bar; row++) {
    const top = GRID_TOP + row * ROW;

    for (const x of COLUMNS) {
      const pink = TINT_YS.filter((y) =>
        isPink(rgb(image, (x - TINT_X) * image.width, down(top + y, TOP, image) * image.height)),
      );

      if (pink.length >= 2) {
        return place([x, top + CELL / 2], TOP, image);
      }
    }
  }

  return undefined;
}

/**
 * The panel a held Pokémon shows: white, 255 in every channel, over the rest of the screen dimmed to 186 or so. A row
 * is the panel's where `PANEL` of it is that white, the rest being its text, icons and energy bars; the panel is the
 * longest run of such rows above the bar at the foot, across gaps of up to `RULE` widths, and no shorter than
 * `PANEL_TALL` widths, its types and a single move. The gaps are the rule under its types, 4 px across the four
 * captured panels, and the edge of an energy bar, 1 px under Xerneas's Moonblast.
 */
const WHITE = 252;
const PANEL = 0.4;
const RULE = 0.01;
const PANEL_TALL = 0.15;

/** Whether the pixel at a point is the panel's own white. */
const isWhite = (image: Image, x: number, y: number) => rgb(image, x, y).every((c) => c >= WHITE);

function panelBand(image: Image): { top: number; height: number } | undefined {
  const bottom = Math.round(down(BAR, BOTTOM, image) * image.height);
  const step = Math.max(1, Math.round(image.width / 120));
  const gap = RULE * image.width;
  let best: { top: number; height: number } | undefined;
  let run: { top: number; last: number } | undefined;

  for (let y = 0; y <= bottom; y++) {
    let white = 0;
    let all = 0;

    for (let x = 0; y < bottom && x < image.width; x += step, all++) {
      white += isWhite(image, x, y) ? 1 : 0;
    }

    // A run past its gap is closed before this row can start another.
    if (run && (y === bottom || y - run.last > gap)) {
      const height = run.last + 1 - run.top;
      best = !best || height > best.height ? { top: run.top, height } : best;
      run = undefined;
    }

    if (y < bottom && white >= all * PANEL) {
      run = run ? { ...run, last: y } : { top: y, last: y };
    }
  }

  return best && best.height >= tall(PANEL_TALL, image) * image.height ? best : undefined;
}

/**
 * A panel's rows, in widths: under its types and the rule, `TYPES_TALL` together, each is `MOVE_ROW` tall, the last
 * centred `LAST_ROW` above the panel's foot. A move's has its type's icon at the left. The caption under a move with a
 * stat change, `DEFENSE DROP`, is a row as tall, indented past the icons, so a panel of one move and its caption is as
 * tall as one of two moves. The icon is looked for on its ring, either side of the white glyph in its middle, and the
 * panel's top and foot down its right margin, clear of everything drawn on it, by where it gives way to the dimmed
 * screen, nothing of which is as light as `DIMMED`. The four committed captures and the six panels in the video of two
 * GBL sets on a Pixel 4 XL all come to within 0.03 of a whole number of rows.
 */
const TYPES_TALL = 0.1175;
const MOVE_ROW = 0.067;
const LAST_ROW = 0.0475;
const ICON_RING = [0.032, 0.076];
const MARGIN_X = 0.982;
const DIMMED = 220;

/**
 * The top and foot of the panel at `band`, down its margin: a row under `PANEL` white cuts `band` short at about the
 * height of a panel a move shorter, as a long energy bar's does, `Future Sight+`'s on a Mega Mewtwo Y's.
 */
function marginOf(image: Image, band: { top: number; height: number }): { top: number; foot: number } {
  const onPanel = (y: number) => rgb(image, MARGIN_X * image.width, y).every((c) => c >= DIMMED);
  const middle = band.top + Math.floor(band.height / 2);
  let [top, foot] = [middle, middle];

  while (onPanel(top - 1)) {
    top--;
  }

  while (onPanel(foot)) {
    foot++;
  }

  return { top, foot };
}

/** How many moves the panel whose margin runs from `top` to `foot` lists, whether or not OCR read them. */
function movesListed(image: Image, { top, foot }: { top: number; foot: number }): number {
  const { width } = image;
  const rows = Math.max(0, Math.round(((foot - top) / width - TYPES_TALL) / MOVE_ROW));
  const centres = Array.from({ length: rows }, (_, row) => foot - (LAST_ROW + row * MOVE_ROW) * width);

  return centres.filter((y) => ICON_RING.some((x) => !isWhite(image, x * width, y))).length;
}

/**
 * A card's Pokémon as its panel shows it: the species its search proved or its types and moves name, where they name
 * one, and its moves.
 */
export interface Panel extends CardMoves {
  species: string | null;
}

const same = (a: readonly string[], b: ReadonlySet<string>) => a.length === b.size && a.every((t) => b.has(t));

/**
 * What the panel on `image`, a screenshot taken while a Pokémon is held, says of it: its fast move and charged moves,
 * whether its second charged move is locked, and its species. `species` is the Pokémon's where a search by its dex
 * number found it, and its moves are matched among that species' own whatever types were read: a type OCR missed leaves
 * the moves read to fit another, a Metagross whose Steel went unread holding Shadow Claw and Psychic as Mew does. Null,
 * the moves are matched among every move and name the species: the one whose forms of the panel's types hold them all.
 * A Pokémon whose moves two species of its types can hold is named by neither, and one whose moves no form of its types
 * holds, by none. Undefined where no panel is drawn, its moves went unread, or, `species` being null, its types did.
 */
export async function readPanel(
  image: Image,
  data: GameData,
  species: string | null,
  read: (image: Image) => Promise<Line[]> = ocr,
): Promise<Panel | undefined> {
  const band = panelBand(image);

  if (!band) {
    return undefined;
  }

  const margin = marginOf(image, band);
  const panel = crop(image, 0, band.top, image.width, Math.max(band.height, margin.foot - band.top));
  const lines = [...(await read(panel))].sort((a, b) => a.top - b.top);
  const [first] = lines;

  if (!first) {
    return undefined;
  }

  // The first row, `Steel / Psychic` and `166/166 HP`, which OCR can split in two and run each type's icon into its
  // name: `OSteel /`, one edit from Steel.
  const head = lines.filter((line) => line.top < first.top + first.height);
  const types = new Set(
    head.flatMap((line) => line.text.split(/[\s/]+/).flatMap((word) => closest(word, data.types, (t) => t) ?? [])),
  );
  const typed = fielded(data).forms.filter((form) => same(form.types, types));

  // The moves' rows, their names in title case: the captions under a move with a stat change, `DEFENSE DROP`, are
  // capitals throughout.
  const rows = lines.filter((line) => !head.includes(line) && /[a-z]/.test(line.text));
  const pool = (forms: readonly Form[]) => [...new Set(forms.flatMap((form) => form.moves))];
  const of = (name: string) => pool(typed.filter((form) => form.species === name));

  // The mega moves a pool holds, a Mega's its own and an ordinary form's none, for the row below its charged moves; or
  // every one there is where there is no pool, the species unread.
  const megaMovesOf = (among: readonly Move[]) =>
    (among.length > 0 ? among : data.moves).filter((move) => isMegaMove(data, move.name));
  const movesAmong = (among: readonly Move[]) => readMoves(rows, data, among, panel, megaMovesOf(among));

  // The one species whose forms of these types hold every move read, or null. A Mega only where its mega move was
  // read, which no other form holds: otherwise every Charizard's panel would be as much Mega Charizard Y's.
  const speciesOf = ({ fast, charged }: Moves) => {
    const known = [fast, ...charged].filter((move) => move !== null);
    const fits = new Set(
      typed
        .filter((form) => !data.megas.includes(form) || (form.megaMove !== undefined && known.includes(form.megaMove)))
        .filter((form) => known.every((move) => form.moves.some((m) => m.name === move)))
        .map((form) => form.species),
    );

    return known.length > 0 && fits.size === 1 ? ([...fits][0] ?? null) : null;
  };

  // A Mega shares its dex number with its base form, so the search that proved `species` proves only the dex, and a
  // Mega's card read as its base form is told by the mega move its panel lists, which names the Mega.
  const own = formsOf(data, { species });
  const megas = data.megas.filter((form) => own.some((o) => o.dex === form.dex));
  let moves = await movesAmong(pool([...own, ...megas]));
  const told = megas.find((form) => form.megaMove !== undefined && moves.charged.includes(form.megaMove));
  let named = told?.species ?? species ?? speciesOf(moves);

  // Matched among every move there is: read again among the moves of the species they name, which affords slack the
  // whole list cannot, for a row the first pass lost. A Mega's mega move is neither of its two charged moves.
  const taught = ({ charged }: Moves) => charged.filter((move) => !isMegaMove(data, move)).length;

  if (species === null && named !== null && (moves.fast === null || taught(moves) < 2)) {
    moves = await movesAmong(of(named));
    named = speciesOf(moves);
  }

  // The one charged move read is all it has where the panel lists only that, a Mega's mega move where it has one, and
  // the fast move every panel does.
  const locked = taught(moves) === 1 && movesListed(image, margin) === moves.charged.length + 1;

  return (species === null && types.size === 0) || (moves.fast === null && moves.charged.length === 0)
    ? undefined
    : { species: named, ...moves, ...(locked && { locked }) };
}

/** What reading a card needs of the phone, as the `Phone` in `phone.mts` gives it. */
export interface Hands {
  screenshot(): Promise<Image>;
  tap(at: Point): Promise<void>;
  hold(at: Point): Promise<Image>;
  search(text: string): Promise<void>;
}

/**
 * How long each step is given to draw, in milliseconds: a screen sliding in after a card's tap or CANCEL, as a menu's
 * tap is; the keyboard after the search field's tap; the results after a search; and the grid after the search is
 * cleared.
 */
const OPENS_MS = 1_500;
const KEYBOARD_MS = 1_000;
const RESULTS_MS = 1_500;
const CLEARED_MS = 1_000;

/**
 * Reads the party card at `card` by its panel: tap it, search for it, hold the pink cell, then clear the search and
 * CANCEL. `species` is the card's as its silhouette was read, which it is searched for by, with `cp`, and which that
 * search finding it proves, as its panel's species; otherwise the panel names it, and where the panel names nobody, the
 * silhouette's species stands unless that search ruled it out. A silhouette misread names a species the search finds
 * nothing of, so a search by it that shows no pink cell is followed by one by the CP alone. Answers the panel, or why
 * it went unread, and whether the party screen is showing again for certain. A tap meant for the party screen that
 * lands on the selection screen swaps a Pokémon in, so the screen is read after the card's tap, after each search and
 * after CANCEL; the taps between those reads, on the search field, its ⊗ and CANCEL, land above or below the grid,
 * where no tap swaps anything. A selection screen not showing after the card's tap is looked for once more, a phone at
 * work being slower to draw it, and may yet be on its way after that, so the party screen still showing then is not
 * taken for certain.
 */
export async function readCard(
  hands: Hands,
  sleep: (ms: number) => Promise<void>,
  card: Point,
  { species, cp }: { species: string | null; cp: number },
  data: GameData,
  read: (image: Image) => Promise<Line[]> = ocr,
): Promise<{ panel?: Panel; why?: string; back: boolean }> {
  await hands.tap(card);
  await sleep(OPENS_MS);

  const opened = await hands.screenshot();
  const at = (point: Point, anchor: number) => place(point, anchor, opened);
  const [form] = formsOf(data, { species });
  const bySpecies = form && query(form.dex, cp);
  const terms = [...(bySpecies === undefined ? [] : [bySpecies]), query(undefined, cp)];
  let lines = await read(opened);
  let cell: Point | undefined;
  let found: string | undefined;
  let took = false;
  let refuted = false;

  if (!isSelection(lines)) {
    await sleep(OPENS_MS);
    lines = await read(await hands.screenshot());
  }

  if (!isSelection(lines)) {
    return { why: 'the selection screen did not open', back: false };
  }

  for (const term of terms) {
    await hands.tap(at(SEARCH, TOP));
    await sleep(KEYBOARD_MS);
    await hands.search(term);
    await sleep(RESULTS_MS);

    const results = await hands.screenshot();
    lines = await read(results);
    cell = isSelection(lines) ? pinkCell(results) : undefined;
    took ||= searched(lines);
    refuted ||= isSelection(lines) && !cell && searched(lines) && term === bySpecies;

    if (cell || !searched(lines)) {
      found = cell && searched(lines) ? term : undefined;
      break;
    }
  }

  // Found by the dex number only where that search was seen to take: unsearched, the party's own cells are in view.
  const proven = found !== undefined && found === bySpecies;
  const held = cell && (await readPanel(await hands.hold(cell), data, proven ? species : null, read));

  // Named by nothing on the panel, the card keeps its silhouette's species unless the search by its dex number ruled it
  // out, taking and showing no pink cell.
  const panel = held && { ...held, species: held.species ?? (refuted ? null : species) };

  // Only where a search took: with none in force there is no ⊗, and the field's end opens the keyboard over CANCEL. One
  // that took stays in force under a second that OCR does not see take. A pink cell is no sign of one, the party often
  // being at the top of storage, in view unsearched: taken for one, a search that did not take would end the run, where
  // one left over is cleared by keys before the next is typed.
  if (took) {
    await hands.tap(at(CLEAR, TOP));
    await sleep(CLEARED_MS);
  }

  await hands.tap(at(CANCEL, BOTTOM));
  await sleep(OPENS_MS);

  const back = onParty(await hands.screenshot());
  const why = cell
    ? 'its panel went unread'
    : !isSelection(lines)
      ? 'the selection screen went unrecognised after the search'
      : searched(lines)
        ? `no pink cell for ${terms.join(' or ')}`
        : 'the search did not take';

  return panel ? { panel, back } : { why, back };
}

/**
 * Where the panel of a Pokémon held in the grid's first row is drawn, in widths down from the top: from above
 * Xerneas's, the tallest of the four committed held captures, to the row, across the whole width it is cropped to.
 * PGSharp's timer, where it sits until dragged, near the top left, lies across it: between Xerneas's types and its
 * moves on a Pixel 8 Pro, and at the height of its types on a Pixel 4 XL.
 */
const HELD = { top: 0.2, bottom: GRID_TOP };

const SIDES = ['left', 'middle', 'right'];

/**
 * What the selection screen is read off and tapped at, for `overlay.mts`. A search puts the card searched for in the
 * first row, which is where its tint is sampled, at heights two of which are enough, and where it is held: one that did
 * not take leaves the whole of storage in view, the card anywhere in it, which is not allowed for.
 */
export function areas(screen: Size): Area[] {
  const cells = COLUMNS.flatMap((x, column) => {
    const name = `the selection grid's ${SIDES[column] ?? ''} column`;
    const tints = TINT_YS.map((y) => around([x - TINT_X, GRID_TOP + y], SAMPLE, TOP, screen));

    return [
      { name, boxes: tints, need: 2 },
      { name, boxes: [around([x, GRID_TOP + CELL / 2], FINGER, TOP, screen)] },
    ];
  });
  return [
    {
      name: "the selection screen's search field",
      boxes: [SEARCH, CLEAR].map((at) => around(at, FINGER, TOP, screen)),
    },
    {
      name: 'CANCEL',
      boxes: [[0.17, down(CANCEL[1] - 0.05, BOTTOM, screen), 0.39, down(CANCEL[1] + 0.05, BOTTOM, screen)]],
    },
    { name: "the selection screen's heading", boxes: [[0.6, down(0.08, TOP, screen), 0.86, down(0.15, TOP, screen)]] },
    ...cells,
    { name: "a held Pokémon's panel", boxes: [[0, down(HELD.top, TOP, screen), 1, down(HELD.bottom, TOP, screen)]] },
  ];
}
