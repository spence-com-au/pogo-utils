/**
 * The moves off a panel's rows — a fast move and one or two charged moves, with a mega move below them on a Mega's
 * card — each row matched against the pool its form can actually learn, which is a handful of moves rather than
 * the whole game's: the single largest thing that can be done for the reading, since a small pool affords slack a large
 * one cannot.
 */

import { closest, type GameData, type Move } from './game-master.mts';
import { ocrLine, type Line } from './ocr.mts';
import { crop, scale, type Image } from './png.mts';

export interface Moves {
  fast: string | null;
  charged: string[];
}

/**
 * The moves `rows` name, each row a move's icon, name, energy bar and power, as the panel a held Pokémon shows in a
 * trainer battle's party draws them.
 *
 * Each row is matched against `pool`, the moves its form can hold, before the whole list is considered, which is a
 * choice among a handful rather than every move and affords far more slack: `oO Tackle`, where the type icon came
 * through as two letters, is two edits from `Tackle` and is rejected outright against the full list. A row that still
 * does not match is cropped out of `image` and read again on its own, and that rescue answers only to the pool.
 *
 * A move is the fast one or a charged one by the game master's say rather than by the row it sits in. The rows are
 * where OCR is unreliable — one lost, split or read twice moves every row below it — where a move's kind is a fact.
 *
 * Two charged moves at most, and a third where a row below them names one of `megas`: a Mega's panel lists its mega
 * move there. Matched among those alone, since among every move `Future Sight+` is one edit from the Future Sight
 * Armored Mewtwo holds. None by default, the reading stopping at two.
 */
export async function readMoves(
  rows: readonly Line[],
  data: GameData,
  pool: readonly Move[],
  image: Image,
  megas: readonly Move[] = [],
): Promise<Moves> {
  const found: Move[] = [];
  let mega: Move | null = null;

  for (const row of rows) {
    // Enough once a fast move and two charged ones are in, which spares what lies below them a rescue read apiece, but
    // for a mega move, matched as the row reads.
    if (found.some((m) => m.fast) && found.filter((m) => !m.fast).length >= 2) {
      mega = moveIn(row.text, megas, MOVE_SLACK);

      if (mega !== null || megas.length === 0) {
        break;
      }

      continue;
    }

    const move =
      moveIn(row.text, pool, POOL_SLACK) ??
      moveIn(row.text, data.moves, MOVE_SLACK) ??
      (await moveUnder(image, row, pool));

    // Once however many lines it spans: a rescue band at an energy bar's height takes in the name beside the bar too.
    if (move && !found.includes(move)) {
      found.push(move);
    }
  }

  return {
    fast: found.find((m) => m.fast)?.name ?? null,
    charged: [...found.filter((m) => !m.fast).slice(0, 2), ...(mega ? [mega] : [])].map((m) => m.name),
  };
}

/**
 * The move a row names. A charged move is followed by its energy bar, which comes through as a couple of short
 * nonsense tokens — `© Energy Ball ay Ay` — and four characters of them is enough to put the row past the slack. So
 * the whole row is tried first and short trailing tokens dropped one at a time only while nothing has matched:
 * longest-first is what stops `Aqua Jet` being shortened to `Aqua`, which matches nothing at all.
 */
function moveIn(text: string, moves: readonly Move[], slack: number): Move | null {
  let words = text.replace(/\d+/g, '').split(/\s+/).filter(Boolean);

  for (;;) {
    const move = moves.length > 0 ? closest(words.join(' '), moves, (m) => m.name, slack) : null;
    const last = words.at(-1);

    if (move !== null || last === undefined || last.length > MOVE_NOISE) {
      return move;
    }

    words = words.slice(0, -1);
  }
}

/**
 * A row read again on its own, doubled, for the rows the whole-screen pass only half caught — `t Breath` for `Frost
 * Breath`, where the icon and the first letters were lost. Only the pool is offered, since a rescue read is the least
 * trustworthy text on the screen and the whole list would take almost anything.
 */
async function moveUnder(image: Image, row: Line, pool: readonly Move[]): Promise<Move | null> {
  if (pool.length === 0) {
    return null;
  }

  const band = crop(image, 0, row.top - row.height * 0.3, image.width * MOVE_WIDTH, row.height * 1.6);

  return moveIn((await ocrLine(scale(band, 2), MOVE_ALPHABET)) ?? '', pool, POOL_SLACK);
}

/** How far a row may be from a move's name, and how short a trailing token has to be to be an energy bar. */
const MOVE_SLACK = 0.2;
const MOVE_NOISE = 3;

/** A form's own pool is a handful of moves against the whole list, so a row may be much further from one of those. */
const POOL_SLACK = 0.45;

/** How much of the width a name can occupy, short of its power. */
const MOVE_WIDTH = 0.62;

/**
 * Move names are words, with a hyphen in a few — `Lock-On`, `Power-Up Punch` — and a `+` or two after the Apex ones.
 */
const MOVE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-'+ ";
